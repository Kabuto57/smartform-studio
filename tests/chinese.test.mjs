// node --test (npm test). Chinese text end to end, on the Validation test form's "中文 / Chinese" card: labels keep their characters (never "?"),
// the PDF embeds a Noto subset and stays small, answer boxes take Chinese (the packed Noto font) except the SWIFT one, scripts stay ASCII, and a typed answer reaches the QR payload as UTF-8.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, decodePDFRawStream } from "pdf-lib";

const root = new URL("..", import.meta.url).pathname;
const s = await createServer({ root, server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
test.after(() => s.close());
const { DESIGNS } = await s.ssrLoadModule("/src/storage.ts");
const { sampleFor } = await s.ssrLoadModule("/src/samples.ts");
const { buildFormPdf } = await s.ssrLoadModule("/src/pdf.ts");
const { openEdited } = await s.ssrLoadModule("/src/fill.ts");
const { layout, safe, width, wrap } = await s.ssrLoadModule("/src/layout.ts");
const form = DESIGNS.find(d => d.form.title === "Validation test form").form;

const LABELS = ["申请人名称（简体）", "申請人名稱（繁體）", "Applicant name 申请人"];

test("safe keeps Chinese, and Latin-1 behaves as before", () => {
  assert.equal(safe("申请人 繁體，“quoted” – café €"), '申请人 繁體，"quoted" - café €');
  assert.equal(safe("Ω ✓"), "? ?"); // anything else is still "?"
  assert.equal(width("申请", 10), 20); // one em per character
  assert.ok(wrap("申请人名称".repeat(30), 8.5, 200).length > 1, "Chinese has no spaces: it must still wrap");
  assert.deepEqual(wrap("a b  c", 8, 500), ["a b c"]);
});

test("a Chinese label never degrades to '?' (guard bites: a '?' label would fail it)", () => {
  const drawn = layout(structuredClone(form), {}).pages.flat().filter(x => x.t === "text").map(x => x.s);
  for (const l of LABELS) assert.ok(drawn.some(t => t.startsWith(l)), `label ${l} is drawn intact`);
  assert.ok(!drawn.some(t => /^\?+$/.test(t.replace(/\s|:/g, ""))), "no label is only question marks");
  assert.ok(!LABELS.every(l => drawn.some(t => t.startsWith(l.replace(/[^\x00-\x7f]/g, "?")))), "negative control: a degraded label is not what is drawn");
});

test("the PDF embeds the Chinese fonts, stays small, and its answer boxes and scripts are right", async () => {
  const bytes = await buildFormPdf(structuredClone(form), sampleFor(form));
  assert.ok(bytes.length < 5_000_000, `PDF is ${bytes.length} bytes`);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const fonts = new Set(); let streams = [];
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (o instanceof PDFDict && o.get(PDFName.of("BaseFont"))) fonts.add(String(o.get(PDFName.of("BaseFont"))));
    if (o instanceof PDFRawStream) streams.push(o);
  }
  assert.ok([...fonts].some(f => /ArimoNoto/.test(f)), `embedded packed Arimo + Noto font: ${[...fonts]}`);
  assert.ok(!fonts.has("/STSong-Light") && fonts.has("/ArialMT"), `fonts: ${[...fonts]}`);
  const da = Object.fromEntries(doc.getForm().getFields().map(f => [f.getName(), String(f.acroField.dict.get(PDFName.of("DA")) ?? "")]));
  assert.match(da.zh_free, /^\(\/ANC 0 Tf 0 g\)$/, "Chinese-capable box: the packed Arimo + Noto font in /DA");
  assert.match(da.zh_sc, /^\(\/ANC 0 Tf 0 g\)$/);
  assert.match(da.zh_tc, /^\(\/ANT 0 Tf 0 g\)$/, "a box whose own question is Traditional uses the Traditional packed font");
  assert.match(da.zh_swift, /Helvetica/, "the SWIFT box does not take Chinese");
  assert.match(da.req_applicant_name, /^\(\/ANC 0 Tf 0 g\)$/, "a plain box takes Chinese, in the packed font");
  assert.match(da.ch_num, /Helvetica/, "a number box does not");
  // every Acrobat script (JavaScript actions) is ASCII
  for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFDict && String(o.get(PDFName.of("S"))) === "/JavaScript") {
    const js = o.lookup(PDFName.of("JS")), text = js instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(js).decode()).toString("latin1") : js.decodeText();
    assert.ok(!/[^\n\t\r\x20-\x7e]/.test(text.replace(/[ -ÿ€]/g, "")), "script is ASCII (or Latin-1 as before)");
    assert.ok(!/[　-鿿]/.test(text));
  }
});

test("a design without Chinese embeds no Noto font", async () => {
  const other = DESIGNS.find(d => d.form.title !== "Validation test form").form;
  const bytes = await buildFormPdf(structuredClone(other), {});
  assert.ok(!Buffer.from(bytes).includes("NotoSans") && !Buffer.from(bytes).includes("ArimoNoto"));
  assert.ok(Buffer.from(bytes).includes("ArialMT"));
});

test("typed Chinese reaches the QR payload as UTF-8, and the SWIFT box refuses it", () => {
  const values = sampleFor(form), eng = openEdited(form, values);
  for (const [k, v] of Object.entries(values)) { const f = eng.doc.getField(k); if (f && typeof v === "string") f.value = v; }
  const c = eng.check();
  assert.deepEqual(c.bad, []);
  const payload = eng.payload();
  assert.ok(String(payload).includes("新加坡陈氏工程有限公司") || JSON.stringify(payload).includes("新加坡陈氏工程有限公司"), "the answer is in the payload");
  eng.doc.getField("zh_swift").value = "钢卷 steel";
  assert.ok(eng.check().bad.some(b => b.includes("钢") || /SWIFT|character/i.test(b)), "the SWIFT box refuses Chinese: " + JSON.stringify(eng.check().bad));
});

test("every Chinese character of the packed fonts has an outline (a broken font draws blanks)", async () => {
  const fkmod = await import("@pdf-lib/fontkit"), fontkit = fkmod.default ?? fkmod; // 1.x default export, 2.x named
  const bytes = await buildFormPdf(structuredClone(form), sampleFor(form));
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  let checked = 0;
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFDict) || !String(o.get(PDFName.of("Type"))).includes("FontDescriptor") || !o.get(PDFName.of("FontFile2"))) continue;
    const ff = o.lookup(PDFName.of("FontFile2")), font = fontkit.create(Buffer.from(decodePDFRawStream(ff).decode()));
    for (const cp of font.characterSet) if (cp >= 0x4e00 && cp <= 0x9fff) { assert.ok(font.glyphForCodePoint(cp).path.commands.length > 0, `U+${cp.toString(16)} is empty`); checked++; }
  }
  assert.ok(checked >= 20, `checked ${checked} glyphs`); // collected something
});

test("Acrobat CJK font split: pages use FSC/FTC Identity-H with GIDs, AcroForm keeps ANC/ANT UCS-2 without >100-entry ToUnicode, and FontFile2 appears only twice", async () => {
  const bytes = await buildFormPdf(structuredClone(form), sampleFor(form));
  assert.ok(bytes.length < 5_000_000, `PDF is ${bytes.length} bytes`);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const dec = s => Buffer.from(decodePDFRawStream(s).decode()).toString("latin1");

  // Exactly 2 FontFile2 streams (SC and TC once each)
  const fontFiles = [];
  for (const [ref, o] of doc.context.enumerateIndirectObjects()) {
    if (o instanceof PDFDict && o.get(PDFName.of("FontFile2"))) fontFiles.push(String(o.get(PDFName.of("FontFile2"))));
  }
  assert.equal(new Set(fontFiles).size, 2, `expected 2 unique FontFile2 refs, got ${new Set(fontFiles).size}`);

  // Check page /Contents and page /Resources /Font
  let sawFsc = false, sawFtc = false;
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map(r => doc.context.lookup(r)) : [contents];
    const pageText = streams.filter(x => x instanceof PDFRawStream).map(dec).join("\n");
    assert.ok(!/\/(ANC|ANT)\s/.test(pageText), "page /Contents must not use /ANC or /ANT");
    if (/\/FSC\s/.test(pageText)) sawFsc = true;
    if (/\/FTC\s/.test(pageText)) sawFtc = true;

    const fontRes = page.node.Resources()?.lookup(PDFName.of("Font"), PDFDict);
    assert.ok(fontRes, "page has /Resources /Font");
    for (const [name, tag] of [["FSC", "SC"], ["FTC", "TC"]]) {
      const f = fontRes.lookup(PDFName.of(name), PDFDict);
      assert.ok(f, `page /Resources /Font has /${name}`);
      assert.equal(String(f.get(PDFName.of("Subtype"))), "/Type0");
      assert.equal(String(f.get(PDFName.of("Encoding"))), "/Identity-H");
      const tu = f.lookup(PDFName.of("ToUnicode"));
      if (tu instanceof PDFRawStream) {
        const counts = [...dec(tu).matchAll(/(\d+)\s+begin(?:bfchar|bfrange)/g)].map(m => Number(m[1]));
        assert.ok(counts.length > 0 && counts.every(n => n <= 100), `/${name} ToUnicode block counts <= 100: ${counts}`);
      }
      const cid = f.lookup(PDFName.of("DescendantFonts"), PDFArray).lookup(0, PDFDict);
      assert.ok(fontFiles.includes(String(cid.lookup(PDFName.of("FontDescriptor"), PDFDict).get(PDFName.of("FontFile2")))));
      assert.match(String(f.get(PDFName.of("BaseFont"))), new RegExp(`ArimoNoto${tag}`));
    }
  }
  assert.ok(sawFsc && sawFtc, `expected both /FSC and /FTC in page streams (sawFsc=${sawFsc}, sawFtc=${sawFtc})`);

  // AcroForm /DR keeps /ANC and /ANT with UCS-2 Encoding and valid ToUnicode (absent or <=100 entries/block)
  const drFonts = doc.catalog.lookup(PDFName.of("AcroForm"), PDFDict).lookup(PDFName.of("DR"), PDFDict).lookup(PDFName.of("Font"), PDFDict);
  for (const [name, tag] of [["ANC", "SC"], ["ANT", "TC"]]) {
    const f = drFonts.lookup(PDFName.of(name), PDFDict);
    assert.ok(f, `AcroForm /DR /Font has /${name}`);
    assert.equal(String(f.get(PDFName.of("Subtype"))), "/Type0");
    const enc = f.lookup(PDFName.of("Encoding"));
    assert.ok(enc instanceof PDFRawStream, `/${name} Encoding is a CMap stream`);
    const encText = dec(enc);
    assert.ok(encText.includes(`/ANC-${tag}-UCS2`), `/${name} Encoding has ANC-${tag}-UCS2`);
    const cid = f.lookup(PDFName.of("DescendantFonts"), PDFArray).lookup(0, PDFDict);
    assert.equal(String(cid.lookup(PDFName.of("FontDescriptor"), PDFDict).get(PDFName.of("Flags"))), "32");
    const tu = f.lookup(PDFName.of("ToUnicode"));
    if (tu instanceof PDFRawStream) {
      const tuText = dec(tu);
      const counts = [...tuText.matchAll(/(\d+)\s+begin(?:bfchar|bfrange)/g)].map(m => Number(m[1]));
      assert.ok(counts.length > 0 && counts.every(n => n <= 100), `/${name} ToUnicode must not have >100-entry blocks: ${counts}`);
      assert.ok(!tuText.includes("<0000> <FFFF>"), `/${name} must not have pdf-lib's broken GID ToUnicode`);
    }
  }

  // Widget /AP /N streams must also use FSC/FTC Identity-H (never ANC/ANT), otherwise Acrobat draws pre-filled boxes blank on open
  const checkedAp = [];
  for (const name of ["req_applicant_name", "zh_sc", "zh_tc", "zh_mix", "zh_free", "sf_name"]) {
    const f = doc.getForm().getField(name);
    const apN = f.acroField.getWidgets()[0].dict.lookup(PDFName.of("AP"), PDFDict)?.lookup(PDFName.of("N"));
    assert.ok(apN instanceof PDFRawStream, `${name} has /AP /N stream`);
    const apText = dec(apN);
    assert.ok(!/\/(ANC|ANT)\s/.test(apText), `${name} /AP /N must not use /ANC or /ANT: ${apText}`);
    const expectedFont = name === "zh_tc" ? "/FTC" : "/FSC";
    assert.ok(apText.includes(`${expectedFont} `), `${name} /AP /N uses ${expectedFont}: ${apText}`);
    const apRes = apN.dict.lookup(PDFName.of("Resources"), PDFDict)?.lookup(PDFName.of("Font"), PDFDict);
    assert.ok(apRes?.lookup(PDFName.of(expectedFont.slice(1)), PDFDict), `${name} /AP /N /Resources /Font has ${expectedFont}`);
    checkedAp.push(name);
  }
  assert.equal(checkedAp.length, 6, "checked all 6 pre-filled CJK-capable fields");
});

test("a non-Chinese form with Chinese answers enables Chinese typing in documentScript and field keystroke scripts", async () => {
  const other = DESIGNS.find(d => d.form.title !== "Validation test form").form;
  const bytes = await buildFormPdf(structuredClone(other), { applicant_name: "新加坡" });
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const dec = s => Buffer.from(decodePDFRawStream(s).decode()).toString("latin1");
  const scripts = [];
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (o instanceof PDFDict && String(o.get(PDFName.of("S"))) === "/JavaScript") {
      const js = o.lookup(PDFName.of("JS"));
      scripts.push(js instanceof PDFRawStream ? dec(js) : js.decodeText());
    }
  }
  const docJs = scripts.find(t => t.includes("function lcRules"));
  assert.ok(docJs && /4e00/i.test(docJs), "documentScript allows Chinese ranges when answers hold Chinese");
  const field = doc.getForm().getTextField("applicant_name");
  const kAction = field.acroField.dict.lookup(PDFName.of("AA"), PDFDict)?.lookup(PDFName.of("K"), PDFDict);
  const kJs = kAction?.lookup(PDFName.of("JS"));
  const kText = kJs instanceof PDFRawStream ? dec(kJs) : kJs?.decodeText() ?? "";
  assert.ok(/4e00/i.test(kText), "field K script allows Chinese when answers hold Chinese");
});
