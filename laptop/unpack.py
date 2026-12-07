"""Rebuild SmartForm Studio from the copied text parts (studio-part-1.txt, studio-part-2.txt, ...).

Standard library only, Python 3.8+.  Usage (Windows):   py unpack.py            then follow the printed steps
    py unpack.py --out some-folder      choose the folder (default: smartform-studio next to this file)
    py unpack.py --checksum <value>     files only: write everything (incl. local/sg-lc.json), install nothing
    py unpack.py --update               update a folder this script made earlier (it has a .sfs-studio file): overwrite the
                                        project files and remove project files the new parts no longer have
                                        (never anything in local/; only local/sg-lc.json is overwritten there;
                                        an edited countries.json is first copied to local/backup/)
    py unpack.py --run                  unpack, then npm ci, npm run build, and start the Studio on port 8080

Everything is checked BEFORE anything is written: every part's checksum, every file's checksum, every path.
If one character was damaged while copying, it stops and names the part (or file).
"""
import argparse
import base64
import binascii
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import time
import zlib
from pathlib import Path

MAX_PART_BYTES = 4_000_000  # parts are ~800 KB; a bigger file is not one of ours
MAX_FILES = 2000
MAX_FILE_BYTES = 30_000_000
MAX_SEGMENT = 100  # characters in one folder or file name
MAX_RELATIVE = 180  # characters in a path inside the project
MAX_ABSOLUTE = 250  # characters in the full path on disk (Windows stops at about 260)
MAX_TOTAL_BYTES = 150_000_000
HEAD = re.compile(r"^SFS-BUNDLE 1 part (\d+) of (\d+) sha256 ([0-9a-f]{64})$")
FILE_HEAD = re.compile(r"^@@ ([0-9a-f]{64}) (\d+) (\S+)$")
PATH_OK = re.compile(r"^[A-Za-z0-9._@+-]+(/[A-Za-z0-9._@+-]+)*$")  # no drive, backslash, leading slash, spaces
# The only paths a bundle may contain (this is what the generator produces), and the only ones --update may remove.
MARKER = ".sfs-studio"  # written by unpack.py; --update refuses a folder without it
REPARSE = 0x400  # Windows FILE_ATTRIBUTE_REPARSE_POINT: junctions and other links that os.walk may follow
RESERVED = re.compile(r"^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$", re.I)  # Windows device names, with or without an extension
MANAGED_DIRS = ("src", "public", "pdfbuild", "scripts")
# local/ is NOT in MANAGED_DIRS on purpose: find_stale never looks in it, so --update never removes anything the user keeps there.
GENERATED = ("public/standard_fonts",)  # copied there by `npm run build`; --update leaves it alone
MANAGED_ROOT = re.compile(r"^(package\.json|package-lock\.json|countries\.json|vite\.config\.ts|tsconfig\.json|README\.md|\.gitignore|[^/]+\.html)$")
UTF16_BOMS = (bytes([255, 254]), bytes([254, 255]))  # Notepad's "Unicode" save


class Stop(Exception):
    pass


class Partial(Stop):
    """Something failed after writing began (disk full, file locked): the folder may be incomplete."""


def path_ok(path):
    """A relative path the generator could have produced: inside a project folder, or one of the root files."""
    if not PATH_OK.match(path):
        return False
    segs = path.split("/")
    if len(path) > MAX_RELATIVE or any(len(x) > MAX_SEGMENT for x in segs):
        return False
    if any(x in (".", "..") or x.endswith(".") or RESERVED.match(x) for x in segs):
        return False
    if len(segs) == 1:
        return bool(MANAGED_ROOT.match(path))
    if segs[0] == "local":  # the user's own folder: only a .json file directly in it (the bundled local/sg-lc.json), never deeper
        return len(segs) == 2 and segs[1].endswith(".json")
    return segs[0] in MANAGED_DIRS


def is_link(path):
    """A symlink, or on Windows a junction or any other reparse point: never followed, never changed."""
    try:
        st = os.lstat(path)
    except OSError:
        return False
    isj = getattr(os.path, "isjunction", None)
    return stat.S_ISLNK(st.st_mode) or bool(getattr(st, "st_file_attributes", 0) & REPARSE) or bool(isj and isj(path))


def read_part(path):
    """-> (number, total, body lines). Tolerates CRLF, BOM, UTF-16 (Notepad), blank lines, trailing spaces."""
    name = path.name
    with open(str(path), "rb") as f:
        raw = f.read(MAX_PART_BYTES + 1)
    if len(raw) > MAX_PART_BYTES:
        raise Stop("%s is far too big to be one of the parts. Copy it again." % name)
    try:
        text = raw.decode("utf-16" if raw[:2] in UTF16_BOMS else "utf-8-sig")
    except UnicodeDecodeError:
        raise Stop("%s is not plain text. Save it in Notepad as UTF-8 and try again." % name)
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    m = HEAD.match(lines[0]) if lines else None
    if not m:
        raise Stop("%s is damaged: its first line (SFS-BUNDLE ...) is missing or changed. Copy that page again, from the very top." % name)
    num, total, want = int(m.group(1)), int(m.group(2)), m.group(3)
    body = lines[1:]
    if hashlib.sha256(("\n".join(body) + "\n").encode()).hexdigest() != want:
        raise Stop("%s is damaged: part %d was not copied exactly (checksum mismatch). Delete it and copy that page again." % (name, num))
    if name != "studio-part-%d.txt" % num:
        raise Stop("%s holds part %d. Rename it to studio-part-%d.txt (or copy the right page into it)." % (name, num, num))
    return num, total, body


def load_parts(folder):
    found = sorted(folder.glob("studio-part-*.txt"))
    if not found:
        raise Stop("No studio-part-1.txt, studio-part-2.txt ... found next to unpack.py (%s)." % folder)
    parsed = {}
    for p in found:
        num, total, body = read_part(p)
        parsed[num] = (total, body)
    totals = {t for t, _ in parsed.values()}
    if len(totals) != 1:
        raise Stop("The parts come from different copies (they disagree on how many parts there are). Copy them all again.")
    total = totals.pop()
    for k in range(1, total + 1):
        if k not in parsed:
            raise Stop("studio-part-%d.txt is missing (there should be %d parts)." % (k, total))
    return [(k, parsed[k][1]) for k in range(1, total + 1)]


def unpack_files(parts):
    """-> [(path, bytes)], fully verified; raises Stop."""
    files, seen, total_bytes = [], set(), 0
    cur = None  # [sha, size, path, part, b64 chunks]
    ended = False

    def finish():
        nonlocal total_bytes
        sha, size, path, part, chunks = cur
        where = "%s (in studio-part-%d.txt)" % (path, part)
        try:
            packed = base64.b64decode("".join(chunks), validate=True)
            d = zlib.decompressobj()
            data = d.decompress(packed, size + 1)  # capped: a small input cannot balloon
            if not d.eof or d.unused_data or len(data) != size:
                raise ValueError
        except (binascii.Error, zlib.error, ValueError):
            raise Stop("The file %s is damaged (it does not unpack). Copy that part again." % where)
        if hashlib.sha256(data).hexdigest() != sha:
            raise Stop("The file %s is damaged (checksum mismatch). Copy that part again." % where)
        total_bytes += size
        if total_bytes > MAX_TOTAL_BYTES:
            raise Stop("The bundle unpacks to far more data than expected. Refusing.")
        files.append((path, data))

    for part, body in parts:
        for line in body:
            if ended:
                raise Stop("studio-part-%d.txt has text after the end of the bundle." % part)
            if line.startswith("@@ END"):
                if cur:
                    finish()
                    cur = None
                if line != "@@ END %d" % len(files):
                    raise Stop("studio-part-%d.txt: the bundle ends with the wrong number of files." % part)
                ended = True
            elif line.startswith("@@"):
                m = FILE_HEAD.match(line)
                if not m:
                    raise Stop("studio-part-%d.txt has a damaged line starting with @@." % part)
                if cur:
                    finish()
                sha, size, path = m.group(1), int(m.group(2)), m.group(3)
                if (not path_ok(path)
                        or path.lower() in seen or len(files) >= MAX_FILES or size > MAX_FILE_BYTES):
                    raise Stop("Refusing the file path %r in studio-part-%d.txt (not a safe relative path)." % (path, part))
                seen.add(path.lower())
                cur = [sha, size, path, part, []]
            elif cur is None:
                raise Stop("studio-part-%d.txt has data outside any file." % part)
            else:
                cur[4].append(line)
    if not ended:
        raise Stop("The bundle has no end marker: the last part is cut short. Copy the last part again.")
    return files


def check_target(out, update):
    """-> True if `out` holds an earlier Studio that --update may change. Raises Stop otherwise."""
    if is_link(out) or (os.path.lexists(out) and not os.path.isdir(out)):
        raise Stop("%s exists and is not a folder (or it is a link)." % out)
    try:
        nonempty = os.path.isdir(out) and bool(os.listdir(out))
    except OSError as e:
        raise Stop("Cannot read the folder %s: %s" % (out, e))
    if not nonempty:
        return False
    if not update:
        raise Stop("The folder %s is not empty. Use --update to update a Studio folder made by this script, or --out other-folder." % out)
    marker = os.path.join(out, MARKER)
    if is_link(marker) or not os.path.isfile(marker):
        raise Stop("The folder %s was not made by this unpack.py (it has no %s file), so --update will not touch it: it would delete files. "
                   "If it is an older Studio folder from this script, create an empty file named %s in it and run again; otherwise use --out with a new folder."
                   % (out, MARKER, MARKER))
    pkg = os.path.join(out, "package.json")
    if os.path.lexists(pkg):
        try:
            with open(pkg, "rb") as f:
                name = json.loads(f.read(1000000).decode("utf-8-sig")).get("name")
        except (OSError, ValueError, AttributeError):
            name = None
        if name != "smartform-studio":
            raise Stop("The package.json in %s is not the Studio's (its name is %r), so --update will not touch the folder." % (out, name))
    return True


def check_conflicts(files):
    """A path that is also a folder of another path (src/a and src/a/b), ignoring case: one of them cannot be written."""
    names = {p.lower() for p, _ in files}
    for p, _ in files:
        segs = p.lower().split("/")
        for i in range(1, len(segs)):
            if "/".join(segs[:i]) in names:
                raise Stop("The bundle is inconsistent: %s is both a file and a folder. Copy the parts again." % "/".join(p.split("/")[:i]))


def check_destinations(files, root):
    """Every destination, before anything is written: no link, no folder/file mix-up, nothing outside the folder."""
    for path in [p for p, _ in files]:
        if len(os.path.join(root, *path.split("/"))) > MAX_ABSOLUTE:
            raise Stop("The path of %s would be too long for Windows (over %d characters). Unpack into a shorter folder, for example --out C:\\studio."
                       % (path, MAX_ABSOLUTE))
    if not os.path.lexists(root):
        return  # a new folder: nothing in it can be a link
    top = os.path.normcase(root)
    for path in [p for p, _ in files] + [MARKER]:
        cur = root
        for i, seg in enumerate(path.split("/")):
            cur = os.path.join(cur, seg)
            if not os.path.lexists(cur):
                break
            last = i == len(path.split("/")) - 1
            if is_link(cur):
                raise Stop("Refusing to write %s: %s is a link (shortcut), and it would leave the folder." % (path, seg))
            if last and os.path.isfile(cur) and os.lstat(cur).st_nlink > 1:
                raise Stop("Refusing to write %s: the file has more than one name (a hard link), so writing it would also change the other." % path)
            if last and os.path.isdir(cur):
                raise Stop("Refusing to write %s: there is a folder with that name where the file must go." % path)
            if not last and not os.path.isdir(cur):
                raise Stop("Refusing to write %s: %s is a file where a folder is needed." % (path, seg))
        up = os.path.dirname(os.path.join(root, *path.split("/")))
        while not os.path.lexists(up):
            up = os.path.dirname(up)
        real = os.path.normcase(os.path.realpath(up))
        if real != top and not real.startswith(top + os.sep):
            raise Stop("Refusing to write %s: it would leave the folder." % path)


def same_file(a, b):
    try:
        return os.path.samefile(a, b)
    except OSError:
        return False


def find_stale(root, keep):
    """Read-only. -> (files to remove, folders to remove once empty, links left alone). Paths are relative with /."""
    gone, dirs, skipped = [], [], []

    def scan(path, rel):  # True when the folder will be empty
        empty = True
        for n in sorted(os.listdir(path)):
            f, r = os.path.join(path, n), rel + "/" + n
            if r in GENERATED:
                empty = False
            elif is_link(f):
                skipped.append(r)
                empty = False
            elif os.path.isdir(f):
                if scan(f, r):
                    dirs.append(r)
                else:
                    empty = False
            elif r in keep:
                empty = False
            else:
                gone.append(r)
        return empty

    canon = {d.lower(): d for d in MANAGED_DIRS}
    for name in sorted(os.listdir(root)):
        f = os.path.join(root, name)
        cname = canon.get(name.lower())
        # "Src" counts as the project's src only where it is the very folder the writes land in (a case-insensitive disk)
        if cname and (name == cname or same_file(f, os.path.join(root, cname))):
            kind = cname
        elif MANAGED_ROOT.match(name):
            kind = name
        else:
            continue
        if is_link(f):
            skipped.append(kind)
        elif os.path.isdir(f):
            if cname and scan(f, cname):
                dirs.append(cname)
        elif kind not in keep:
            gone.append(name)
    return gone, dirs, skipped


def plan_countries_backup(files, root):
    """-> the folder (local/backup) to copy countries.json into, or None when there is nothing to keep. Raises Stop before anything is written."""
    new = dict(files).get("countries.json")
    cur = os.path.join(root, "countries.json")
    if new is None or not os.path.isfile(cur) or is_link(cur):
        return None
    with open(cur, "rb") as f:
        if f.read(MAX_FILE_BYTES + 1) == new:
            return None
    d = root
    for seg in ("local", "backup"):
        d = os.path.join(d, seg)
        if os.path.lexists(d) and (is_link(d) or not os.path.isdir(d)):
            raise Stop("Cannot keep a copy of your countries.json: %s is a link or not a folder. Move it away and run again." % d)
    return d


def write_files(files, out, update, checksum=""):
    """Validate everything, then write. Raises Stop before the first change if anything is wrong. -> (removed, links left alone)."""
    check_conflicts(files)
    existing = check_target(out, update)
    root = os.path.realpath(out)
    try:
        check_destinations(files, root)
        gone, dirs, skipped = find_stale(root, {p for p, _ in files}) if existing else ([], [], [])
        backup_dir = plan_countries_backup(files, root) if existing else None
        old_countries = existing and os.path.isdir(os.path.join(root, "countries")) and not is_link(os.path.join(root, "countries"))
    except OSError as e:
        raise Stop("Cannot read %s: %s" % (out, e))
    notes = []
    # ---- from here on, changes are made (stale files first, so a file whose name only differs in case is replaced, not deleted after)
    try:
        if backup_dir:  # the existing countries.json differs from the bundled one: keep it first (the name is new: "xb" never follows a link)
            os.makedirs(backup_dir, exist_ok=True)
            for n in range(100):
                name = "countries.%s%s.json" % (time.strftime("%Y%m%d-%H%M%S"), "-%d" % n if n else "")
                try:
                    with open(os.path.join(backup_dir, name), "xb") as f:
                        f.write(open(os.path.join(root, "countries.json"), "rb").read())
                    break
                except FileExistsError:
                    continue
            notes.append("Replaced: countries.json (your previous copy: local/backup/%s)" % name)
        if old_countries:
            notes.append("The old countries/ folder is no longer used; country versions now live in countries.json. Your old files were left in countries/.")
        for r in gone:
            os.unlink(os.path.join(root, *r.split("/")))
        for r in dirs:
            os.rmdir(os.path.join(root, *r.split("/")))
        for path, data in files:
            dest = os.path.join(root, *path.split("/"))
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as f:
                f.write(data)
        with open(os.path.join(root, MARKER), "w") as f:
            f.write("smartform-studio laptop bundle 1\nunpacked %s\nchecksum %s\n" % (time.strftime("%Y-%m-%d"), checksum))
    except OSError as e:
        raise Partial("Writing stopped part way (%s). The folder may be incomplete: delete it and run unpack.py again." % e)
    return gone, skipped, notes


def trusted_npm(out):
    """npm found on PATH, but never one sitting in the current folder, next to unpack.py or in the project folder (Windows looks there first)."""
    npm = shutil.which("npm")
    if not npm:
        raise Stop("npm was not found. Install Node.js, then run again.")
    npm = os.path.abspath(npm)  # a relative PATH entry means something else once npm runs inside the project folder
    here = os.path.normcase(os.path.realpath(os.path.dirname(npm)))
    for bad in (os.getcwd(), str(Path(__file__).resolve().parent), str(out)):
        if here == os.path.normcase(os.path.realpath(bad)) or here.startswith(os.path.normcase(os.path.realpath(bad)) + os.sep):
            raise Stop("npm was found in %s, which is not a normal place for it. Refusing to run it." % bad)
    return npm


def main(argv=None):
    ap = argparse.ArgumentParser(description="Rebuild SmartForm Studio from the copied parts.")
    ap.add_argument("--out", help="target folder (default: smartform-studio next to this file)")
    ap.add_argument("--update", action="store_true", help="overwrite files in an existing folder")
    ap.add_argument("--run", action="store_true", help="then run npm ci, npm run build and start the Studio")
    ap.add_argument("--checksum", help="the 'Checksum of all parts' from the README; unpacking stops if it differs (and --run does not ask)")
    ap.add_argument("--parts", help="folder holding the parts (default: next to this file)")
    a = ap.parse_args(argv)
    here = Path(__file__).resolve().parent
    out = Path(a.out) if a.out else here / "smartform-studio"
    try:
        parts = load_parts(Path(a.parts) if a.parts else here)
        files = unpack_files(parts)
        overall = hashlib.sha256()
        for _, body in parts:
            overall.update(("\n".join(body) + "\n").encode())
        if a.checksum and a.checksum.strip().lower() != overall.hexdigest():
            raise Stop("The checksum of the parts is %s, not the %s you gave. The parts are not the ones in the README: copy them again."
                       % (overall.hexdigest(), a.checksum.strip()))
        if a.run and not a.checksum:  # npm runs code from the parts: let the person compare first, before anything is written or run
            print("Checksum of all parts: %s" % overall.hexdigest())
            try:
                yes = input("Does this match the checksum in the README? Type yes to continue: ").strip().lower() == "yes"
            except EOFError:
                yes = False
            if not yes:
                raise Stop("You did not confirm the checksum, so nothing was unpacked or run. Copy the parts again if it differs, or run again and type yes.")
        removed, skipped, notes = write_files(files, str(out), a.update, overall.hexdigest())
    except Stop as e:
        print("\nSTOP: %s\n%s" % (e, "" if isinstance(e, Partial) else "Nothing was %s.\n" % ("changed" if a.update else "written")), file=sys.stderr)
        return 1
    print("OK: %d files unpacked into %s" % (len(files), out))
    print("Checksum of all parts: %s" % overall.hexdigest())
    for r in removed:
        print("Removed (no longer part of the Studio): %s" % r)
    for n in notes:
        print(n)
    for r in skipped:
        print("Left alone (a link or shortcut, not followed): %s" % r)
    for p, _ in files:
        if p.startswith("local/"):
            print("Written: %s (your own files in local/ are never removed; this one is replaced by the bundled version)" % p)
    win = os.name == "nt"
    serve = ["-I", "-m", "http.server", "8080", "--bind", "127.0.0.1", "-d", "dist"]  # -I: nothing in the current folder can shadow Python's own modules
    if not a.run:
        print("\nNext, in a command prompt:\n  %s %s\n  npm ci\n  npm run build\n  %s %s\nThen open http://localhost:8080/"
              % ("cd /d" if win else "cd", out, "py" if win else "python3", " ".join(serve)))
        return 0
    try:
        npm = trusted_npm(out)
    except Stop as e:
        print("STOP: %s" % e, file=sys.stderr)
        return 1
    for st in (["ci"], ["run", "build"]):
        if subprocess.call([npm] + st, cwd=str(out)) != 0:
            print("STOP: 'npm %s' failed (see above)." % " ".join(st), file=sys.stderr)
            return 1
    print("\nChecksum of all parts: %s  (compare with the README)" % overall.hexdigest())  # again, because npm's output scrolled the first one away
    print("Open http://localhost:8080/  (press Ctrl+C to stop)")
    return subprocess.call([sys.executable] + serve, cwd=str(out))


if __name__ == "__main__":
    sys.exit(main())
