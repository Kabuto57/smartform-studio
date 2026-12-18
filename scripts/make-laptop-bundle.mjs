// Writes laptop/studio-part-N.txt: the files needed to build and run the Studio, packed as text so they can be
// copied from github.com by hand. Run `npm run laptop` and commit the parts after any change to a tracked file.
// Format (laptop/unpack.py reads it): every file is deflated, base64-wrapped and cut into parts of <= ~800 KB.
//   part:  SFS-BUNDLE 1 part K of N sha256 <hash of the lines below>
//   body:  "@@ <sha256 of file> <size> <path>" then base64 lines, per file, and "@@ END <file count>" at the very end.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const PART_BUDGET = 800_000; // bytes of body per part; GitHub's raw view and a browser copy handle this easily
// Everything git tracks except laptop/ itself (the parts and unpack.py), .github/ (CI only, not needed to build or run),
// tests/ (not needed to build or run; unpack.py refuses its paths, so unpacking would stop), and .xlsx spreadsheets.
const SKIP = /^(laptop|\.github|tests)\/|\.xlsx$/i;
const sha = b => createHash("sha256").update(b).digest("hex");

export function repoFiles() {
  const names = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }).split(String.fromCharCode(0)).filter(n => n && !SKIP.test(n));
  return names.sort().map(path => ({ path, data: readFileSync(join(root, path)) }));
}

/** files: [{path, data: Buffer}] -> [{name, text}] */
export function buildParts(files, budget = PART_BUDGET) {
  const lines = [];
  for (const { path, data } of files) {
    lines.push(`@@ ${sha(data)} ${data.length} ${path}`);
    const b64 = deflateSync(data, { level: 9 }).toString("base64");
    for (let i = 0; i < b64.length; i += 76) lines.push(b64.slice(i, i + 76));
  }
  lines.push(`@@ END ${files.length}`);
  const bodies = [[]];
  let size = 0;
  for (const l of lines) {
    if (size + l.length + 1 > budget) { bodies.push([]); size = 0; }
    bodies.at(-1).push(l); size += l.length + 1;
  }
  return bodies.map((body, i) => ({
    name: `studio-part-${i + 1}.txt`,
    text: `SFS-BUNDLE 1 part ${i + 1} of ${bodies.length} sha256 ${sha(body.join("\n") + "\n")}\n${body.join("\n")}\n`,
  }));
}

/** The one number unpack.py prints ("Checksum of all parts"): sha256 over every part's body, in order. */
export function overallSha(parts) {
  const h = createHash("sha256");
  for (const p of parts) h.update(p.text.split("\n").slice(1).join("\n"));
  return h.digest("hex");
}

/** The part list and the checksum, as README text (between the parts:start / parts:end markers of laptop/README.md). */
export function readmeBlock(parts) {
  return [...parts.map(p => `   - \`${p.name}\` (about ${Math.round(p.text.length / 1000)} KB)`),
    "",
    `   In step 4 \`py unpack.py --run\` prints a line \`Checksum of all parts: ...\` and asks whether it matches. You should see exactly: \`${overallSha(parts)}\``,
    "   If it differs, a part is not the same as on GitHub (or is from another version): copy the parts again."].join("\n");
}

export function readmeWith(readme, parts) {
  const re = /(<!-- parts:start[^>]*-->\n)[\s\S]*?(\n?<!-- parts:end -->)/;
  if (!re.test(readme)) throw new Error("laptop/README.md has no parts:start / parts:end markers");
  return readme.replace(re, (_, a, b) => a + readmeBlock(parts) + "\n" + b.replace(/^\n/, ""));
}

export function writeBundle(dir = join(root, "laptop")) {
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (/^studio-part-\d+\.txt$/.test(f)) rmSync(join(dir, f));
  const parts = buildParts(repoFiles());
  for (const p of parts) writeFileSync(join(dir, p.name), p.text);
  const readme = join(dir, "README.md");
  if (existsSync(readme)) writeFileSync(readme, readmeWith(readFileSync(readme, "utf8"), parts));
  return parts;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const parts = writeBundle(process.argv[2] ? resolve(process.argv[2]) : undefined);
  for (const p of parts) console.log(p.name, Math.round(p.text.length / 1024) + " KB");
}
