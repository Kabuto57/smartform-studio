// node --test: a form's `theme` (soft-compact | classic). Absent = the look before themes; per-question looks still win; Acrobat keeps a box's own colours.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const root = new URL("..", import.meta.url).pathname;
const s = await createServer({ root, server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
test.after(() => s.close());
const lay = await s.ssrLoadModule("/src/layout.ts"), sto = await s.ssrLoadModule("/src/storage.ts"), pdf = await s.ssrLoadModule("/src/pdf.ts"), blk = await s.ssrLoadModule("/src/blocks.ts");
const { PDFDocument, PDFRawStream, decodePDFRawStream } = (await import("module")).createRequire(root + "package.json")("pdf-lib");
const mk = (extra = {}) => ({ title: "T", note: "", sections: [{ title: "A", fields: [{ id: "n", label: "Name", kind: "text" }, { id: "d", label: "Day", kind: "date" }] }], ...extra });
const json = x => JSON.stringify(x);

test("absent theme is today's look; classic equals absent; soft-compact is the named preset", () => {
  assert.equal(json(lay.styleProfile(mk())), json(lay.styleProfile(mk({ theme: "classic" }))));
  assert.equal(json(lay.layout(mk(), {})), json(lay.layout(mk({ theme: "classic" }), {})));
  const p = lay.styleProfile(mk({ theme: "soft-compact" }));
  assert.equal(p.boxRadius, 8); assert.equal(p.boxHeight, 19); assert.equal(p.labelBeside, true); assert.equal(p.secCard, true);
  assert.notEqual(json(lay.layout(mk(), {})), json(lay.layout(mk({ theme: "soft-compact" }), {})));
});
test("the theme beats the form's old preset; a question's own look beats the theme", () => {
  assert.equal(lay.styleProfile(mk({ theme: "classic", profile: { preset: "soft" } })).secCard, false);
  const f = mk({ theme: "soft-compact" }); f.sections[0].fields[0].look = { boxRadius: 0, boxBorder: "#336699" };
  assert.equal(lay.styleProfile(f, f.sections[0], f.sections[0].fields[0]).boxRadius, 0);
  assert.equal(lay.styleProfile(f, f.sections[0], f.sections[0].fields[1]).boxRadius, 8);
});
test("cleanForm keeps a valid theme and drops a bad one; new blank soft-cards form is soft-compact", () => {
  assert.equal(sto.cleanForm(mk({ theme: "soft-compact" })).theme, "soft-compact");
  assert.equal(sto.cleanForm(mk({ theme: "classic" })).theme, "classic");
  assert.equal("theme" in sto.cleanForm(mk({ theme: "neon" })), false);
  assert.equal(blk.blankSoftForm().theme, "soft-compact");
});
async function script(form) {
  const doc = await PDFDocument.load(await pdf.buildFormPdf(form, {}), { updateMetadata: false });
  for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFRawStream) { const t = Buffer.from(decodePDFRawStream(o).decode()).toString("latin1"); if (t.includes("function paintActive")) return t; }
  throw new Error("no document script");
}
test("Acrobat: a box with its own colours keeps them when the rules repaint it; a plain form's script is untouched", async () => {
  const plain = await script(mk());
  assert.ok(!/else if \(own\)/.test(plain), "no own colours, no patch");
  const f = mk({ profile: { boxBorder: "#336699", boxFill: "#eef4fb" } });
  const t = await script(f);
  assert.match(t, /else if \(own\)/); assert.match(t, /"own":\[\[0\.2,0\.4,0\.6\],0\.75,\[0\.933/);
  assert.doesNotThrow(() => new Function("color", t.match(/function paintActive[^]*?\n  }\n/)[0]), "the patched function parses");
});
test("the own-colours patch refuses a document.js it no longer fits", async () => {
  const { withOwnLook } = await s.ssrLoadModule("/src/smartform/own-look.ts");
  assert.throws(() => withOwnLook("function paintActive(a) {}"), /no longer fits/);
});
