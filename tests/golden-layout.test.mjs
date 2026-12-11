// node --test (npm test). Golden snapshots: for every form (the SmartForms and the designs) a hash of its layout and of its built PDF,
// split into parts (layout / page content / widgets / scripts), kept in tests/golden/<form>.json.
// A change that intends to alter a form's output must update its golden file in the same commit:  GOLDEN_UPDATE=1 npm test
// GOLDEN_SRC=<folder> builds from another copy of the project (used to prove the test bites); the snapshots stay this repo's.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const GOLDEN = resolve(here, "golden");
const root = resolve(process.env.GOLDEN_SRC ?? resolve(here, ".."));
const update = process.env.GOLDEN_UPDATE === "1";
const req = createRequire(resolve(root, "package.json"));
const { createServer } = req("vite");
const { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, PDFDict, PDFArray } = req("pdf-lib");
const sha = s => createHash("sha256").update(s).digest("hex");

// The build reads today's date (date lists, the default date): freeze it so the hashes do not change with the day.
const RealDate = Date;
const FIXED = new RealDate(2026, 5, 15, 12, 0, 0).getTime();
globalThis.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(FIXED); } static now() { return FIXED; } };

const dec = s => Buffer.from(decodePDFRawStream(s).decode()).toString("latin1");
// What a built PDF is made of, in parts. Not hashed: the Info dictionary (dates, producer) and the file ids; they are not read here at all.
async function parts(bytes) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const page = [], widgets = [], scripts = [];
  for (const p of doc.getPages()) {
    const c = p.node.Contents();
    for (const s of c instanceof PDFArray ? c.asArray().map(r => doc.context.lookup(r)) : [c]) if (s instanceof PDFRawStream) page.push(dec(s));
    for (const a of p.node.Annots()?.asArray() ?? []) {
      const d = doc.context.lookup(a, PDFDict);
      widgets.push(JSON.stringify(Object.fromEntries(d.entries().filter(([k]) => !["P", "Parent", "AP"].includes(k.toString())).map(([k, v]) => [k.toString(), String(v)]))));
      const par = d.lookup(PDFName.of("Parent")); if (par instanceof PDFDict) widgets.push(JSON.stringify(Object.fromEntries(par.entries().filter(([k]) => !["Kids", "Parent"].includes(k.toString())).map(([k, v]) => [k.toString(), String(v)]))));
      const ap = d.lookup(PDFName.of("AP"));
      if (ap instanceof PDFDict) { const walk = x => { if (x instanceof PDFRawStream) widgets.push(dec(x)); else if (x instanceof PDFDict) for (const [, v] of x.entries()) walk(doc.context.lookup(v)); }; walk(ap.lookup(PDFName.of("N"))); }
    }
  }
  // every stream in the file: the document script, button scripts, the stored form
  for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFRawStream) scripts.push(sha(dec(o)));
  return { page: sha(page.join("\n")), widgets: sha(widgets.join("\n")), scripts: sha(scripts.sort().join("\n")) };
}

const server = await createServer({ root, logLevel: "silent", server: { middlewareMode: true }, appType: "custom" });
test.after(() => server.close());

test("every form's layout and PDF match tests/golden", async () => {
  const { buildFormPdf } = await server.ssrLoadModule("/src/pdf.ts");
  const { SMART_FORMS, DESIGNS } = await server.ssrLoadModule("/src/storage.ts");
  const { layout } = await server.ssrLoadModule("/src/layout.ts");
  const forms = [...SMART_FORMS.map(x => ({ name: x.file ?? x.form.title, form: x.form })), ...DESIGNS.map(d => ({ name: d.file, form: d.form }))];
  assert.ok(forms.length >= 16, `expected at least 16 forms, found ${forms.length}`);
  assert.equal(new Set(forms.map(f => f.name)).size, forms.length, "form names must be unique");
  mkdirSync(GOLDEN, { recursive: true });
  const problems = [], changed = [];
  for (const f of forms) {
    const got = { layout: sha(JSON.stringify(layout(structuredClone(f.form), {}))), ...await parts(await buildFormPdf(structuredClone(f.form), {})) };
    const path = resolve(GOLDEN, f.name.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/\.json$/, "") + ".json");
    const want = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
    const diff = want ? Object.keys(got).filter(k => got[k] !== want[k]) : Object.keys(got);
    if (!diff.length) continue;
    if (update) { writeFileSync(path, JSON.stringify({ form: f.name, ...got }, null, 1) + "\n"); changed.push(`${f.name}: ${want ? diff.join(", ") : "new"}`); }
    else problems.push(`${f.name}: ${want ? "changed " + diff.join(", ") : "no golden file (run GOLDEN_UPDATE=1 npm test)"}`);
  }
  if (update) console.log(changed.length ? "golden updated:\n  " + changed.join("\n  ") : "golden: nothing changed");
  assert.deepEqual(problems, [], "forms differ from tests/golden (layout / page / widgets / scripts); if intended, GOLDEN_UPDATE=1 npm test and commit the golden files:\n  " + problems.join("\n  "));
});
