// node --test (npm test). The supplementary form (Template.attach) on a design: the PDF has its Add / Remove buttons and hidden pages; the Fill step's Add
// pre-fills the attached form from the map and the QR payload gains "BE" only while it is added; the TypeScript rows give the same texts as pdfbuild/attach.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "vite";

const root = new URL("..", import.meta.url).pathname;
const { PDFDocument, PDFName, PDFDict, PDFArray } = createRequire(root + "package.json")("pdf-lib");
const s = await createServer({ root, server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
test.after(() => s.close());
const { DESIGNS, SMART_FORMS } = await s.ssrLoadModule("/src/storage.ts");
const { buildFormPdf } = await s.ssrLoadModule("/src/pdf.ts");
const { sampleFor } = await s.ssrLoadModule("/src/samples.ts");
const { openEdited, fillIn } = await s.ssrLoadModule("/src/fill.ts");
const A = await s.ssrLoadModule("/src/attach.ts");

const design = DESIGNS.find(d => d.file === "design:validation-test");
assert.ok(design?.form.attach, "the Validation test form carries a supplementary form");
const form = () => structuredClone(design.form);
const templates = async bytes => {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const names = doc.catalog.lookup(PDFName.of("Names"), PDFDict).lookup(PDFName.of("Templates"), PDFDict).lookup(PDFName.of("Names"), PDFArray);
  return { doc, names: names.asArray().filter((_, i) => i % 2 === 0).map(x => x.decodeText()) };
};

test("the Validation test PDF has the attached form's hidden pages and its Add / Remove buttons", async () => {
  const { doc, names } = await templates(await buildFormPdf(form(), {}));
  assert.ok(names.includes("BE_0"), `templates: ${names}`);
  const f = doc.getForm();
  for (const n of ["__attach_add", "__attach_remove"]) assert.ok(f.getFieldMaybe(n), `${n} is in the PDF`);
  assert.ok(f.getFieldMaybe("BE.currency"), "the attached form's boxes are BE.<key>");
  const plain = form(); delete plain.attach;
  assert.equal(doc.getPageCount(), (await PDFDocument.load(await buildFormPdf(plain, {}))).getPageCount(), "the hidden templates are not pages");
});

test("a form without attach has neither", async () => {
  const { attach: _, ...plain } = form();
  const doc = await PDFDocument.load(await buildFormPdf(plain, {}));
  assert.equal(doc.getForm().getFieldMaybe("__attach_add"), undefined);
});

test("added (the Fill step): the attached pages are real pages after the form, filled by the answers", async () => {
  const t = form(), values = sampleFor(t), before = (await PDFDocument.load(await buildFormPdf(t, values))).getPageCount();
  values[A.ADDED] = true;
  A.applyMap(t, values, [], true);
  const { doc, names } = await templates(await buildFormPdf(t, values));
  assert.equal(doc.getPageCount(), before + 1, "one more page: the Bill of Exchange");
  assert.ok(!names.includes("BE_0"), "no hidden copy while the pages are real");
  assert.equal(doc.getForm().getTextField("BE.exchange_amount").getText(), "1,250.50");
});

test("Add pre-fills the mapped boxes, locks the locked rows, and the payload has BE only while added", async () => {
  const t = form(), values = sampleFor(t);
  const eng = openEdited(t, values);
  fillIn(eng, t, values);
  const plain = JSON.parse(eng.payload());
  assert.deepEqual(Object.keys(plain), ["form", "version", "saved", "complete", "data"]);
  assert.equal(A.withAttached({ ...plain }, t, values, { currency: "x" }).BE, undefined, "not added: the payload is as it was");
  assert.equal(await A.attachReport(t, values), undefined);

  values[A.ADDED] = true;
  assert.ok(A.applyMap(t, values, [], true));
  assert.equal(values["BE.currency"], "USD");
  assert.equal(values["BE.exchange_amount"], "1,250.50");
  assert.equal(values["BE.tenor"], "90 days after sight");
  assert.equal(values["BE.drawer_1"], "Tan Engineering Pte Ltd");
  assert.equal(values["BE.drawer_2"], "Tan Engineering Pte Ltd");
  assert.deepEqual([...A.lockedIds(t, values)].sort(), ["BE.currency", "BE.exchange_amount", "BE.tenor"]);
  assert.deepEqual(A.attachedQuestions(t).slice(0, 2).map(q => q.id), ["BE.bill_no", "BE.bill_date"]);

  const open = await A.attachReport(t, values); // the Bill of Exchange's own blanks, worded as the PDF's Check form words them
  assert.ok(open.missing.includes("Bill of Exchange: Singapore, (date)"), open.missing.join("|"));
  Object.assign(values, { "BE.bill_no": "B-1", "BE.bill_date": "15/06/2026", "BE.value_received_1": "Goods", "BE.credit_no": "LC1", "BE.credit_dated": "01/06/2026", "BE.drawee_1": "Demo Bank Ltd" });
  const done = await A.attachReport(t, values);
  assert.deepEqual([done.missing, done.bad], [[], []]);
  const withBe = A.withAttached({ ...plain }, t, values, done.data);
  assert.deepEqual(Object.keys(withBe), ["form", "version", "saved", "complete", "data", "BE"]);
  assert.equal(withBe.BE.currency, "USD");
  assert.equal(withBe.BE.exchange_amount, "1,250.50");
  assert.equal(withBe.BE.tenor, "90 days after sight");
  assert.ok(withBe.BE.sum_in_words, "the amount in words the form writes");

  A.dropAttached(t, values); // Remove
  assert.equal(values[A.ADDED], undefined);
  assert.ok(!Object.keys(values).some(k => k.startsWith("BE.")));
  assert.equal(A.attachedQuestions(t).length > 0, true); // (the questions are known; the Fill page only asks them while added)
  assert.equal(A.isAdded(t, values), false);
});

test("a box typed over stays until the answer it comes from changes", () => {
  const t = form(), values = { ...sampleFor(t), [A.ADDED]: true }, last = [];
  A.applyMap(t, values, last, true);
  values["BE.drawer_1"] = "Typed over";
  assert.equal(A.applyMap(t, values, last, false), false, "nothing changed");
  assert.equal(values["BE.drawer_1"], "Typed over");
  values.sf_name = "New Name";
  assert.ok(A.applyMap(t, values, last, false));
  assert.equal(values["BE.drawer_1"], "New Name");
  delete values.sf_amt; // a row whose "need" is blank gives nothing: its boxes are blank and open
  A.applyMap(t, values, last, false);
  assert.equal(values["BE.currency"], undefined);
  assert.equal(A.lockedIds(t, values).has("BE.currency"), false);
});

test("the TypeScript rows give the texts pdfbuild/attach.js gives (OBC, EBLC and the design)", () => {
  const src = readFileSync(root + "pdfbuild/attach.js", "utf8");
  const sets = [
    {}, { currency: "JPY", amount: "1250.5" }, { currency: "USD", amount: "1250.5" }, { currency: "USD" }, { amount: "12" }, { currency: "KWD", amount: "1,234.567" },
    { tenor: "Sight" }, { tenor: "Term", term_days: "30", term_days_after: "after sight" }, { tenor: "Term", term_days: "30" }, { tenor: "Term" }, { tenor: "Date", tenor_date: "01/02/2027" }, { tenor: "Other" },
    { beneficiary_name: "Acme Pte Ltd", drawer_name: "Acme", drawee: "Bank", application_date: "01/02/2027", credit_issue_date: "01/01/2027", credit_no: "C1", draft_invoice_no: "INV 1" },
    { sf_ccy: "JPY", sf_amt: "99.9", sf_tenor: "Sight", sf_name: "Tan" }, { sf_ccy: "USD", sf_amt: "5", sf_tenor: "Term", sf_days: "90" }, { sf_tenor: "Term" },
  ];
  const forms = [["obc", SMART_FORMS.find(f => f.file === "obc_form.py").form], ["eblc", SMART_FORMS.find(f => f.file === "eblc_form.py").form], ["design", design.form]];
  let rows = 0;
  for (const [name, f] of forms) {
    const table = { code: "BE", label: f.attach.label, pages: 1, first: "x", map: f.attach.map };
    const lcAttachRow = new Function("display", "app", src.replace("__TABLE__", JSON.stringify(table)).replaceAll("__CODE__", "BE") + "\nreturn lcAttachRow;")({}, {});
    for (const answers of sets) {
      const d = { getField: k => (k in answers ? { value: answers[k] } : null) };
      f.attach.map.forEach(row => { rows++; assert.equal(A.rowText(row, answers), lcAttachRow(d, row), `${name} ${JSON.stringify(row.to)} for ${JSON.stringify(answers)}`); });
    }
  }
  assert.ok(rows > 100, `compared ${rows} rows`);
});

test("readAttach refuses a key that is not a question, and a caption with odd characters", () => {
  const ok = () => structuredClone(design.form);
  assert.doesNotThrow(() => A.readAttach(ok()));
  const bad1 = ok(); bad1.attach.map[0].from = "nope";
  assert.throws(() => A.readAttach(bad1), /not a question/);
  const bad2 = ok(); bad2.attach.map[0].to = ["nope"];
  assert.throws(() => A.readAttach(bad2), /not a question/);
  const bad3 = ok(); bad3.attach.button = "Add <b>";
  assert.throws(() => A.readAttach(bad3), /plain words/);
  const bad4 = ok(); bad4.attach.form = "no_such_form.py";
  assert.throws(() => A.readAttach(bad4), /no other smart form/);
  assert.equal(A.attachOf(bad1), undefined, "the Fill step offers nothing for a table it refuses");
});
