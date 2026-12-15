// node --test (npm test): compact LC layout, full-width QR block, 09 DRAFTS vertical stack, 128 payloadKeys, and default form (#73).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(resolve(root, "package.json"));
const { createServer } = req("vite");
const { PDFDocument, PDFDict, PDFName, PDFRawStream, decodePDFRawStream } = req("pdf-lib");
const server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
test.after(() => server.close());

const load = async () => ({
  ...(await server.ssrLoadModule("/src/storage.ts")),
  ...(await server.ssrLoadModule("/src/layout.ts")),
  ...(await server.ssrLoadModule("/src/pdf.ts")),
  ...(await server.ssrLoadModule("/src/editor-math.ts")),
  ...(await server.ssrLoadModule("/src/smartform/payload-keys.ts")),
  ...(await server.ssrLoadModule("/src/smartform/payload-checks.js")),
  ...(await server.ssrLoadModule("/src/smartform/payload-rename.js")),
});

const EXPECTED_128_KEYS = [
  "application_date", "mode_of_advising",
  "applicant_name", "applicant_name_2", "applicant_name_3", "applicant_name_4",
  "Applicant_Address_1", "Applicant_Address_2", "Applicant_Address_3", "Applicant_Address_4",
  "applicant_postal_code", "applicant_town", "applicant_country",
  "contact_name", "contact_tel", "contact_fax", "dc_no", "bank_code",
  "Advising_Bank_Name", "Advising_Bank_Address_1", "Advising_Bank_Address_2", "Advising_Bank_Address_3",
  "3rd_Party_Name", "3rd_Party_Name_2", "3rd_Party_Name_3", "3rd_Party_Name_4",
  "3rd_Party_Address_1", "3rd_Party_Address_2", "3rd_Party_Address_3", "3rd_Party_Address_4",
  "3rd_Party_Postal_Code", "3rd_Party_Town", "3rd_Party_Country",
  "Beneficiary_Name", "Beneficiary_Name_2", "Beneficiary_Name_3", "Beneficiary_Name_4",
  "Beneficiary_Address_1", "Beneficiary_Address_2", "Beneficiary_Address_3", "Beneficiary_Address_4",
  "Beneficiary_Postal_Code", "Beneficiary_Town", "Beneficiary_Country",
  "Beneficiary_Contact", "Beneficiary_Tel", "Beneficiary_Fax",
  "currency", "amount", "gst", "tolerance", "Add_value", "Minus_Value",
  "Price_Basis_Incoterm", "price_basis_other", "Partial_Shipment", "Transhipment",
  "Port_Of_Loading", "Port_Of_Loading_2", "Port_Of_Destination", "Port_Of_Destination_2",
  "Place_Of_Receipt", "Place_Of_Receipt_2", "Place_Of_Destination", "Place_Of_Destination_2",
  "Latest_Shipment_Date", "Expiry_Date", "Presentation_Period",
  "Checkbox_Back_To_Back", "master_dc_no", "master_dc_issued_by",
  "Checkbox_Drafts", "Drafts_Percent", "DC_Tenor", "DC_Tenor_Days", "DC_Tenor_Days_after", "DC_Tenor_Date", "term_prepay",
  "Special_Paragraph_Bills_of_Lading", "bl_made_out_to", "bl_made_out_to_other", "bl_freight", "bl_notify_party",
  "Special_Paragraph_Air_Waybill", "awb_freight", "awb_notify_party",
  "Special_Paragraph_Delivery_Order", "do_originals", "do_copies", "do_countersigned_by", "do_signature_verified",
  "Special_Paragraph_Insurance_Policy", "insurance_arrangement", "insurance_cover_no", "insurance_cover_with",
  "Special_Paragraph_Beneficiary_Certificate", "bencert_days",
  "Special_Paragraph_Commercial_Invoice", "invoice_copies",
  "Special_Paragraph_Packing_List", "Special_Paragraph_Packing_List_Originals", "Special_Paragraph_Packing_List_Copies",
  "Special_Paragraph_Weight_Note", "Special_Paragraph_Weight_Note_Originals", "Special_Paragraph_Weight_Note_Copies",
  "Special_Paragraph_Certificate_of_Origin", "Special_Paragraph_Certificate_of_Origin_Originals", "Special_Paragraph_Certificate_of_Origin_Copies",
  "Special_Paragraph_Other_Documents", "doc_other", "other_documents_1", "other_documents_2",
  "Goods_Description", "Special_Instructions",
  "bank_charges", "Checkbox_All_Bank_Charges_Outside_Issuing", "All_Bank_Charges_Outside_Issuing",
  "Confirmation_Required", "confirmation_charges",
  "post_shipment_financing", "financing_type", "financing_currency", "forward_contract_no",
  "advance_payment", "advance_payment_account",
  "debit_issuance_charges", "issuance_charges_account", "authorised_person",
];

const DROPPED_6 = [
  "Checkbox_Beneficiary_Certificate_Faxed",
  "Checkbox_Beneficiary_Certificate_Mailed",
  "Checkbox_Beneficiary_Certificate_Couriered",
  "Special_Paragraph_Commercial_Invoice_Originals",
  "Special_Paragraph_Certificate_Of_Origin_Country",
  "HS_Code",
];

const overlaps = (a, b, eps = 0.05) =>
  a.x < b.x + b.w - eps && a.x + a.w > b.x + eps && a.y < b.y + b.h - eps && a.y + a.h > b.y + eps;

test("qrFrame() honors custom w/h >= QR_BLOCK minimums while keeping 400x445 default unchanged", async () => {
  const L = await load();
  assert.equal(L.qrFrame(undefined), undefined);
  assert.deepEqual(L.qrFrame({ page: 1, x: 97.64, y: 492.49, w: 400, h: 445 }), { page: 1, x: 97.64, y: 492.49, w: 400, h: 445 });
  assert.deepEqual(L.qrFrame({ page: 1, x: 24, y: 492.49, w: 547, h: 445 }), { page: 1, x: 24, y: 492.49, w: 547, h: 445 });
  // Clamp below minimums to QR_BLOCK, above page bounds to W/H, and clamp x/y to keep on page
  assert.deepEqual(L.qrFrame({ page: 1, x: 100, y: 100, w: 200, h: 200 }), { page: 1, x: 100, y: L.QR_BLOCK.h, w: L.QR_BLOCK.w, h: L.QR_BLOCK.h });
  assert.deepEqual(L.qrFrame({ page: 1, x: 500, y: 900, w: 547, h: 445 }), { page: 1, x: L.W - 547, y: L.H, w: 547, h: 445 });
  assert.deepEqual(L.qrFrame({ page: 1, x: 0, y: 900, w: 9999, h: 9999 }), { page: 1, x: 0, y: L.H, w: L.W, h: L.H });
});

test("design:lc-compact-a qrBlock and card25 match section 23 (x=24, w=547) and box80 aligns with layout().qr.slots[0]", async () => {
  const L = await load();
  const form = structuredClone(L.DESIGNS.find(d => d.file === "design:lc-compact-a").form);
  const authSec = form.sections.find(s => s.fields.some(f => f.id === "Authorised_Person"));
  assert.ok(authSec?.frame, "Section 23 exists");
  assert.equal(authSec.frame.x, 24);
  assert.equal(authSec.frame.w, 547);

  assert.deepEqual(form.qrBlock, { page: 1, x: 24, y: 492.49, w: 547, h: 445 });
  const card25 = form.shapes.find(s => s.id === "card25");
  assert.ok(card25, "card25 exists");
  assert.deepEqual(card25.frame, { page: 1, x: 24, y: 492.49, w: 547, h: 445 });

  const laid = L.layout(form, {});
  assert.deepEqual(laid.qrBox, { page: 1, x: 24, y: 492.49 - 445, w: 547, h: 445 });
  assert.equal(laid.qr.page, 1);
  assert.equal(laid.qr.slots.length, 1);
  const [sx, sy, sz] = laid.qr.slots[0];
  assert.equal(sx, 127.5);
  assert.equal(sz, L.QR_SIDE);

  const box80 = form.shapes.find(s => s.id === "box80");
  assert.ok(box80, "box80 exists");
  assert.equal(box80.frame.page, 1);
  assert.equal(box80.frame.w, L.QR_SIDE);
  assert.equal(box80.frame.h, L.QR_SIDE);
  assert.ok(Math.abs(box80.frame.x - sx) < 0.01, `box80.x (${box80.frame.x}) matches slot sx (${sx})`);
  assert.ok(Math.abs(box80.frame.y - (sy + sz)) < 0.01, `box80 top y (${box80.frame.y}) matches slot top (${sy + sz})`);
});

test("Section 10 (09 DRAFTS) stacks Sight/Term/Date vertically inside 273x88 card with zero overlaps", async () => {
  const L = await load();
  const form = structuredClone(L.DESIGNS.find(d => d.file === "design:lc-compact-a").form);
  const si = form.sections.findIndex(s => s.fields.some(f => f.id === "DC_Tenor"));
  assert.ok(si >= 0);
  const sec = form.sections[si];
  assert.deepEqual(sec.frame, { page: 0, x: 298, y: 409.39, w: 273, h: 88 });

  const tenor = sec.fields.find(f => f.id === "DC_Tenor");
  assert.equal(tenor.at.x, 6);
  assert.equal(tenor.spots.length, 3);
  assert.equal(tenor.spots[0][0], 0, "Sight spot x === 0");
  assert.equal(tenor.spots[1][0], 0, "Term spot x === 0");
  assert.equal(tenor.spots[2][0], 0, "Date spot x === 0");
  assert.ok(tenor.spots[0][1] < tenor.spots[1][1] && tenor.spots[1][1] < tenor.spots[2][1], "DC_Tenor spots strictly increasing y");

  const days = sec.fields.find(f => f.id === "DC_Tenor_Days");
  const date = sec.fields.find(f => f.id === "DC_Tenor_Date");
  assert.equal(days.at.x, 38);
  assert.equal(date.at.x, 38);
  assert.equal(date.at.w, 68);

  const laid = L.layout(form, {});
  const card = { x: sec.frame.x, y: sec.frame.y - sec.frame.h, w: sec.frame.w, h: sec.frame.h };
  // All widgets in Section 10 stay strictly inside card bounds and do not overlap each other
  const secFieldIds = new Set(sec.fields.map(f => f.id));
  const widgets = [];
  for (const pf of laid.fields) {
    const base = pf.name.replace(/__list$|__ring$/, "");
    if (!secFieldIds.has(base) || pf.name.endsWith("__ring")) continue;
    for (const w of pf.widgets) {
      if (w.page !== sec.frame.page) continue;
      const box = { name: pf.name, x: w.rect[0], y: w.rect[1], w: w.rect[2] - w.rect[0], h: w.rect[3] - w.rect[1] };
      assert.ok(box.x >= card.x - 0.01 && box.x + box.w <= card.x + card.w + 0.01, `${pf.name} inside card horizontally (${box.x}..${box.x + box.w})`);
      assert.ok(box.y >= card.y - 0.01 && box.y + box.h <= card.y + card.h + 0.01, `${pf.name} inside card vertically (${box.y}..${box.y + box.h} vs ${card.y}..${card.y + card.h})`);
      widgets.push(box);
    }
  }
  assert.ok(widgets.length >= 10, `collected ${widgets.length} widgets in Section 10`);
  for (let i = 0; i < widgets.length; i++) {
    for (let j = i + 1; j < widgets.length; j++) {
      // ignore date input + its __list overlay
      if (widgets[i].name.replace(/__list$/, "") === widgets[j].name.replace(/__list$/, "") && widgets[i].name !== widgets[j].name) continue;
      assert.equal(overlaps(widgets[i], widgets[j]), false, `${widgets[i].name} must not overlap ${widgets[j].name}`);
    }
  }
  // Option rects for DC_Tenor & Term_Prepay must also fit cleanly inside card
  const tenorRects = L.optionRects(form, laid, tenor, si);
  assert.equal(tenorRects.length, 3);
  assert.ok(tenorRects[0].y > tenorRects[1].y && tenorRects[1].y > tenorRects[2].y, "DC_Tenor option rects stacked top-to-bottom (PDF y-up)");
  const prepay = sec.fields.find(f => f.id === "Term_Prepay");
  const prepayRects = L.optionRects(form, laid, prepay, si);
  assert.equal(prepayRects.length, 2);
  for (const r of [...tenorRects, ...prepayRects]) {
    assert.ok(r.x >= card.x - 0.01 && r.x + r.w <= card.x + card.w + 0.01, `option "${r.label}" fits inside card width`);
    assert.ok(r.y >= card.y - 0.01 && r.y + r.h <= card.y + card.h + 0.01, `option "${r.label}" fits inside card height`);
  }
});

test("design:lc-compact-a emits exact 128 JSON payload keys in exact order and embeds table in documentScript/PDF", async () => {
  const L = await load();
  const form = structuredClone(L.DESIGNS.find(d => d.file === "design:lc-compact-a").form);
  assert.equal(form.sfCode, "SG-LC");
  assert.deepEqual(form.checkValue, ["checked", "unchecked"]);
  assert.equal(EXPECTED_128_KEYS.length, 128);

  const ticks = L.tickSpec(form);
  assert.ok(ticks && ticks.ids.length > 0);
  const data = {};
  for (const s of form.sections) {
    for (const f of s.fields) {
      data[f.id] = f.kind === "check" ? true : "x";
    }
  }
  L.lcPayloadChecks(data, ticks.ids, ticks.cv);
  L.lcPayloadKeys(data, form.payloadKeys);
  const out = L.lcPayloadCode(data, form.sfCode);
  assert.deepEqual(Object.keys(out), ["sf_code", ...EXPECTED_128_KEYS]);
  assert.equal(out.sf_code, "SG-LC");
  for (const dropped of DROPPED_6) {
    assert.equal(dropped in out, false, `${dropped} must be dropped from payload`);
  }

  // documentScript and buildFormPdf embed the exact payloadKeys table
  const docJs = L.documentScript(form, L.rulesTable(form));
  assert.ok(docJs.includes(JSON.stringify(form.payloadKeys)), "documentScript embeds exact payloadKeys JSON");

  const bytes = await L.buildFormPdf(structuredClone(form), {});
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const dec = s => Buffer.from(decodePDFRawStream(s).decode()).toString("latin1");
  const scripts = [];
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (o instanceof PDFDict && String(o.get(PDFName.of("S"))) === "/JavaScript") {
      const js = o.lookup(PDFName.of("JS"));
      scripts.push(js instanceof PDFRawStream ? dec(js) : js.decodeText());
    }
  }
  const pdfDocJs = scripts.find(t => t.includes("function lcPayloadKeys"));
  assert.ok(pdfDocJs, "PDF embeds lcPayloadKeys");
  assert.ok(pdfDocJs.includes(JSON.stringify(form.payloadKeys)), "built PDF embeds exact payloadKeys table");
});
