// GENERATE QR CODE IN THE STUDIO'S FILL STEP. The smart forms' answers are put into the fill page's engine (src/fill/engine.ts),
// which runs lc-form's own Generate QR Code script: same checks, same text, same codes as Acrobat. The codes are then drawn on the
// QR page of the written PDF (squares as filled rectangles; codes 3 and up on extra pages) and the text is kept in the hidden
// field "__qr", as lc-form's PDF does, so Extract reads the saved form back exactly.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { SMART_FORMS } from "./canvas/forms";
import { canonical, stockForm } from "./smartform/edited";
import { H, W, isFixed, safe } from "./canvas/layout";
import { openForm, type Engine } from "./fill/engine";
import type { Template, Values } from "./pdf";

export interface Qr { key: string; text: string; codes: { rows: string[]; label: string }[]; slots: [number, number, number][]; extra?: [number, number, number][]; page: number; heading: string }
export type Result = { qr: Qr } | { message: string };

const NONE = "Generate QR Code works for the smart forms, edited or not. For an uploaded form, export the form file (the </> button) and build it with lc-form: `python build.py <form file>`.";

export { canonical };
/** What a set of codes was made from: the form and its answers. Codes are used only while this still matches. */
export const qrKey = (t: Template, values: Values) => canonical([t, values]);

/** The studio's answers into the engine's boxes (a question left out is blank). The form's own Generate QR Code script runs lcRules itself,
 *  which is all Acrobat's calculation does (onCalc), so nothing else needs firing. */
function fillIn(eng: Engine, t: Template, values: Values) {
  const qs = t.sections.flatMap(s => s.fields), doc = eng.doc;
  for (const q of qs) {
    const v = values[q.id], set = (name: string, x: string) => { const f = doc.getField(name); if (f) f.value = x; };
    if (q.kind === "check") set(q.id, v === true ? "Yes" : "Off");
    else if (q.kind === "checks") (q.options ?? []).forEach((o, i) => set(`${q.id}__${i}`, Array.isArray(v) && v.includes(o) ? "Yes" : "Off"));
    else if (q.kind === "radio") set(q.id, (q.options ?? []).map(safe).find(o => v !== undefined && o === safe(String(v))) ?? "Off");
    else if (q.kind === "select") { const o = safe(String(v ?? "")); set(q.id, doc.getField(q.id)?.options.includes(o) ? o : ""); }
    else set(q.id, typeof v === "string" ? safe(v).slice(0, q.max || undefined) : "");
  }
}

/** Generate QR Code: the form's own checks first (the message lists what is missing or wrong), then the codes. A smart form that was edited
 *  (country version, changes-file edits, new questions or sections, rules) runs its own rules and writes its own payload, which also
 *  carries the questions' wording (smartform/labels-patch.js); an unedited one runs lc-form's script copy, byte for byte as before. */
export async function generateQr(t: Template, values: Values): Promise<Result> {
  const stock = stockForm(t);
  if (!stock && !SMART_FORMS.some(s => s.file === t.file) && !isFixed(t)) return { message: NONE }; // (a copied form runs its own rules like an edited smart form)
  const eng = stock ? await openForm(stock.file) : (await import("./fill/edited")).openEdited(t, values);
  fillIn(eng, t, values);
  eng.press("generate-qr");
  const codes = eng.codes();
  if (!codes.length) return { message: eng.alerts.at(-1) ?? "The QR code could not be generated." };
  return { qr: { key: qrKey(t, values), text: eng.doc.getField("__qr")!.value, codes, slots: eng.laid.qr.slots, extra: eng.laid.qr.extra, page: eng.laid.qr.page, heading: t.formCode ?? t.title } };
}

/** One filled rectangle per run of dark squares of a code, in the slot's PDF units (origin bottom left; 4 squares quiet zone). */
export function squares(rows: string[], [x, y, size]: number[]) {
  const m = size / 185, out: [number, number, number, number][] = [];
  rows.forEach((row, r) => { for (const run of row.matchAll(/n+/g)) out.push([x + (run.index! + 4) * m, y + size - (r + 5) * m, run[0].length * m, m]); });
  return out;
}

/** The PDF with the QR codes drawn on its QR page and on extra pages after it, and the text in the hidden field "__qr".
 *  `keepText: false` leaves the field out, so only the pictures are left to read. */
export async function addQr(pdf: Uint8Array, qr: Qr, keepText = true): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const grey = rgb(0.5, 0.5, 0.5);
  const first = qr.slots.length; // codes the QR page holds itself (2; a copied form with its code in a block: 1); the rest go two to a new page after it
  qr.codes.forEach((code, k) => {
    let slot = qr.slots[k], page = doc.getPage(qr.page);
    if (k >= first) {
      const e = k - first, extra = qr.extra ?? qr.slots;
      slot = extra[e % 2];
      if (e % 2 === 0) {
        page = doc.insertPage(qr.page + 1 + (e >> 1), [W, H]);
        page.drawText("APPLICATION QR CODE (CONTINUED)", { x: 40, y: H - 56, size: 11, font: bold });
        page.drawText(qr.heading, { x: 40, y: 24, size: 7, font, color: grey });
      } else page = doc.getPage(qr.page + 1 + (e >> 1));
    }
    page.drawRectangle({ x: slot[0], y: slot[1], width: slot[2], height: slot[2], borderColor: grey, borderWidth: 0.5 });
    for (const [x, y, w, h] of squares(code.rows, slot)) page.drawRectangle({ x, y, width: w, height: h, color: rgb(0, 0, 0) });
    if (code.label) page.drawText(safe(code.label), { x: slot[0], y: slot[1] + slot[2] + 2, size: 8, font });
  });
  if (keepText) {
    const form = doc.getForm(), have = form.getFieldMaybe("__qr"); // (a form written by the smart forms' writer already has it)
    if (have) (have as import("pdf-lib").PDFTextField).setText(qr.text);
    else {
      const field = form.createTextField("__qr");
      field.setText(qr.text);
      field.addToPage(doc.getPage(qr.page), { x: 0, y: 0, width: 1, height: 1, borderWidth: 0 });
    }
  }
  return doc.save();
}

/** One code as an SVG picture (a rectangle per run of squares, sharp at any size), for the panel. */
export function codeSvg(rows: string[], n: number) {
  let d = "";
  rows.forEach((row, y) => { for (const m of row.matchAll(/n+/g)) d += `M${m.index! + 4} ${y + 4}h${m[0].length}v1h-${m[0].length}z`; });
  return `<svg viewBox="0 0 185 185" role="img" aria-label="QR code ${n}"><path d="${d}" shape-rendering="crispEdges"/></svg>`;
}

/** The codes, only while the form and answers are the ones they were made from (else undefined). */
export const usable = (q: Qr | undefined, t: Template, values: Values) => (q && q.key === qrKey(t, values) ? q : undefined);
