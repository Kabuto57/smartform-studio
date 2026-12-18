# Run SmartForm Studio on a laptop where you can only copy text

For a laptop that cannot download files or use git, but can open github.com, has **Node.js** (the `npm` command) and **Python** (the `py` command).
You copy a few text pages from GitHub into files, run one command, and from then on the Studio runs on your own laptop, with no internet.
PDFs you download from it are made on your laptop, so the download works.

## One-time setup (about 10 minutes)

1. Make a folder, for example `C:\studio-setup`. Everything below goes into it.
2. Copy **unpack.py**:
   1. On GitHub open `laptop/unpack.py`, then click the **Raw** button (top right of the file).
   2. Click in the page, press **Ctrl+A** (select all), then **Ctrl+C** (copy).
   3. Open **Notepad**, press **Ctrl+V**, then **File > Save As**. Folder: `C:\studio-setup`. File name: `unpack.py`. Save as type: **All files**. Encoding: **UTF-8**.
3. Copy the parts, one by one, the same way (same GitHub folder `laptop/`; **Raw**, **Ctrl+A**, **Ctrl+C**, paste in Notepad, save with exactly that name, type **All files**):

<!-- parts:start (written by npm run laptop; do not edit by hand) -->
   - `studio-part-1.txt` (about 800 KB)
   - `studio-part-2.txt` (about 800 KB)
   - `studio-part-3.txt` (about 800 KB)
   - `studio-part-4.txt` (about 800 KB)
   - `studio-part-5.txt` (about 800 KB)
   - `studio-part-6.txt` (about 800 KB)
   - `studio-part-7.txt` (about 800 KB)
   - `studio-part-8.txt` (about 800 KB)
   - `studio-part-9.txt` (about 800 KB)
   - `studio-part-10.txt` (about 381 KB)

   In step 4 `py unpack.py --run` prints a line `Checksum of all parts: ...` and asks whether it matches. You should see exactly: `06d2a5d886e15cea1bdfc3bea9fec873bda9a9a1d2c34d5f3658f7abaabf3696`
   If it differs, a part is not the same as on GitHub (or is from another version): copy the parts again.
<!-- parts:end -->

   - Careful: the name must end in `.txt`, not `.txt.txt`. Keep "Save as type" on **All files** and type the full name.
   - Each part is long (about 800 KB). That is normal. Wait until the page has fully loaded before Ctrl+A.
4. Open a **Command Prompt** (Start menu, type `cmd`, Enter).

   **Files only (no install).** If you just want all the project files, and no `npm` step, run (the value is the checksum from step 3):

   ```
   cd /d C:\studio-setup
   py unpack.py --checksum <the value from step 3>
   ```

   It writes everything into `C:\studio-setup\smartform-studio` and installs and runs nothing. The Local form shows up in the Studio's form menu only when you run `npm run dev` there (after `npm install` once). It is not in the built `dist` (what `--run` serves on port 8080) and not on the website.

   **Or the full route (install, build, start):** run

   ```
   cd /d C:\studio-setup
   py unpack.py --run
   ```

   First it checks every part and prints `Checksum of all parts: ...`, then asks **Does this match the checksum in the README? Type yes to continue:**. Compare it with the value in step 3 (letter by letter at the start and the end is enough). If it matches, type `yes` and press Enter. If it does not, press Enter without typing yes: nothing is unpacked or run, and you copy the parts again. After `yes` it writes the project into `C:\studio-setup\smartform-studio`, installs what it needs (`npm ci`), builds it (`npm run build`), and starts the Studio. This takes a few minutes the first time.
   (If you would rather not be asked, add the value: `py unpack.py --run --checksum <the value from step 3>`. It stops at once if the parts do not match.)
5. Open **http://localhost:8080/** in your browser. Leave the Command Prompt window open while you use it (Ctrl+C in it stops the Studio).

If `py unpack.py` stops with a message starting **STOP**, nothing was written. The message names the part that was damaged while copying (for example `studio-part-2.txt is damaged`). Copy just that part again and re-run the same command.

If a part looks cut off when you copy it from GitHub's raw view (the end is missing, or `unpack.py` says the last part is cut short), tell the maintainer: they lower `PART_BUDGET` in `scripts/make-laptop-bundle.mjs` and regenerate smaller parts.

## Next times

```
cd /d C:\studio-setup\smartform-studio
py -I -m http.server 8080 --bind 127.0.0.1 -d dist
```

then open http://localhost:8080/.

## When the Studio is updated

Copy the new `studio-part-*.txt` files over the old ones (and `unpack.py` if it changed), then:

```
cd /d C:\studio-setup
py unpack.py --update --run
```

(It asks you to compare the checksum again, as in step 4; the value is in the list in step 3 of this page.)

`--update` only works on a folder that an earlier `unpack.py` made (it contains a small file called `.sfs-studio`, and a `package.json` named `smartform-studio`). On any other folder it stops and changes nothing, so it cannot delete your own files by mistake. If you made the folder with an older copy of `unpack.py`, the simplest fix is to unpack into a new folder instead (for example `py unpack.py --out C:\studio-setup\studio-new`) and use that one from now on. Or, to keep the old folder, create the empty marker file with these exact commands (do **not** use Notepad for this: it would save `.sfs-studio.txt`, which does not count):

```
cd /d C:\studio-setup\smartform-studio
type nul > .sfs-studio
```

Then run `py unpack.py --update --run` as above.

On such a folder `--update` replaces the project files and **removes project files that the new version no longer has** (it lists each one it removed). It only removes files inside the project's own folders (`src`, `public`, `pdfbuild`, `scripts`) and the top-level config and page files (`package.json`, `package-lock.json`, `countries.json`, `vite.config.ts`, `tsconfig.json`, `README.md`, `.gitignore`, `*.html`). `node_modules`, `dist`, `public/standard_fonts` (made by the build), shortcuts/links and any other file you put there are left alone. `local/` is yours: `--update` never removes anything in it and never overwrites anything there. Your downloaded PDFs are elsewhere and are not touched. If `--update` replaces a `countries.json` that you had changed (for example with Save as default), it first copies yours to `local/backup/countries.<date>-<time>.json` and tells you. An old `countries/` folder (from before country versions moved into `countries.json`) is no longer used; `--update` says so and leaves its files where they are.

If the page does not load, or shows something that is not the Studio, another program may already be using port 8080: close it (or the other Command Prompt window that still runs the Studio) and start again.

## Without `--run`

`py unpack.py` alone only unpacks and prints the three commands to run by hand (`npm ci`, `npm run build`, `py -I -m http.server 8080 --bind 127.0.0.1 -d dist`).
`py unpack.py --out D:\somewhere` puts the project in another folder.

## Save as default

When you start the Studio with `npm run dev`, Save as default also writes the form to disk: a Local form to its own `local/<name>.json` (the old copy goes to `local/backup/`), a smart form's changes to that country's entry in `countries.json`. The built site never writes files.

## For the maintainer

The parts are generated, never edited by hand: `npm run laptop` rewrites `laptop/studio-part-*.txt` from the repo, and they go out of date after any change to a tracked file. Run `npm run laptop` and commit the parts before you push.
The parts hold every file `git ls-files` lists except `laptop/` and `.github/`.
