// ONE SMART FORM AS A FILLABLE PDF WITH ITS ACROBAT SCRIPTS, built in the browser
// A port of lc-form's pdf_writer.py: step 2 (add the events, helper fields, QR code rows and buttons to the layout) and step 3 (write
// the pages, fields, scripts and appearances). Step 1 is src/canvas/layout.ts. The script texts are acrobat-js.ts, generated from
// lc-form's acrobat_js.py; this file only fills them in. tests/smartform-parity.test.ts compares every form with lc-form's own PDF.
// The main-menu PDF (menu-pdf.ts) builds each form with addForm() too, with its scripts renamed to sit beside the others.
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFString, type PDFObject } from "pdf-lib";
import { stamp } from "../form/stored-template";
import type { Template, Values } from "../form/types";
import {
  ACCENT, H, INK, RULE, TEXT, W, WHITE, headerButtons, layout, safe, width, wrap,
  type Look, type PdfField, type Shape, type Widget,
} from "../canvas/layout";
import { MAX_PIXELS, claimedSize, imageBytes } from "../canvas/image-store";
import { BAD_CHARS, FORMATS, RULES_ON_CALC, RULES_ON_EVENT } from "./acrobat-js";
import { documentScript, rulesTable, script } from "./rules";
import { cp1252, fmt, latin1, num, pdfString, rgbText } from "./text";

// Field flags (Ff): required, read-only, multiline, comb, drop-down, radio, push button.
const REQUIRED = 2, READ_ONLY = 1, MULTILINE = 4096, COMB = 16777216, DROP_DOWN = 131072, RADIO = 32768, PUSH_BUTTON = 65536;

// ---- PDF strings. pdf-lib writes a string's characters as they are, so ( ) and \ are escaped here; text a plain string cannot hold is UTF-16.
export const lit = (s: string) =>
  /^[\n\t\x20-\x7e]*$/.test(s) ? PDFString.of(s.replace(/[\\()]/g, "\\$&").replace(/\n/g, "\\n").replace(/\t/g, "\\t")) : PDFHexString.fromText(s);
/** An action that runs JavaScript. */
export const javascript = (doc: PDFDocument, code: string) => doc.context.obj({ S: "JavaScript", JS: lit(code) });

/** One page being built: its dictionary (a page of the page tree, or a hidden template), what it draws, and the things clickable on it. */
export interface FormPage { dict: PDFDict; ref: PDFRef; ops: string[]; annots: PDFRef[] }
type BWidget = Widget & { action?: string; events?: Record<string, string> };
type BField = Omit<PdfField, "widgets"> & { widgets: BWidget[]; events?: Record<string, string>; comb?: boolean; appearance?: string };

export interface FormParts {
  pages: FormPage[];       // the form's pages, in order
  template: FormPage;      // the extra QR code page ("qrx"): a hidden template, not one of the pages
  fields: PDFRef[];        // every field, in the order made
  checks: PDFRef;          // the hidden field that re-runs the rules
  fonts: PDFDict;          // Helvetica, Helv, ZaDb: the AcroForm's default resources
  docScript: string;       // the document script ("lcRules"), after `js`
  beforeSave: string;      // the warning before saving / printing, after `js`
  laid: ReturnType<typeof layout>;
}
export interface AddOptions {
  /** A page for the form: a page of the page tree, or (in the main-menu PDF) a hidden template. "template": always a hidden one (the extra QR code page). */
  makePage: (kind: "page" | "template") => { dict: PDFDict; ref: PDFRef };
  /** Every script passes through here (the main-menu PDF renames the fields and functions in it); given the number of pages of the form. */
  js?: (pages: number) => (code: string) => string;
  /** "< Previous page" / "Next page >" run a script (this.pageNum += 1) instead of going to the page: a spawned page loses its GoTo links. */
  scriptLinks?: boolean;
  /** The drawing commands for a picture (a logo or image block); without it a picture is not drawn (lc-form's forms have none). */
  image?: (s: Extract<Shape, { t: "image" }>) => string;
}

/** The date list's choices: every date from the 1st of this month a year ago to the end of this month two years ahead ("15 Mar 2026"). */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dateLabel = (d: Date) => `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
export function dateOptions(today = new Date()): string[] {
  const out: string[] = [], m = today.getMonth() + 1;
  const end = new Date(today.getFullYear() + 2 + (m === 12 ? 1 : 0), m % 12, 1);
  for (const d = new Date(today.getFullYear() - 1, today.getMonth(), 1); d < end; d.setDate(d.getDate() + 1)) out.push(dateLabel(d));
  return out;
}

// The Format script of a date box shown as DD Mon, YYYY: it changes only what is shown, never the answer (event.value is the answer; it is read back as DD/MM/YYYY).
const DATE_WORDS = 'var p = /^(\\d\\d)\\/(\\d\\d)\\/(\\d{4})$/.exec(event.value); var m = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]; if (p && m[p[2] - 1]) event.value = p[1] + " " + m[p[2] - 1] + ", " + p[3];';
/** Step 2: the layout's fields with their typing rules, and the helper fields, QR code rows and buttons added. */
function addScripts(form: Template, answers: Values, laid: ReturnType<typeof layout>, js: (s: string) => string) {
  const questions = form.sections.flatMap(s => s.fields), byId = new Map(questions.map(q => [q.id, q]));
  const fields: BField[] = laid.fields.map(f => ({ ...f, widgets: f.widgets.map(w => ({ ...w })) }));
  const byName = new Map<string, BField>();
  const nPages = laid.pages.length;

  // The date lists and the typing rules (layout.py place_box): K on every key press (refuse wrong keys), V when leaving the box (refuse a wrong whole answer).
  const dates = dateOptions();
  for (const f of fields) {
    const q = byId.get(f.name.replace(/__list$/, ""));
    if (f.name.endsWith("__list") && q?.kind === "date") {
      const a = answers[q.id] ?? fields.find(x => x.name === q.id)?.value, parts = typeof a === "string" && a ? a.split("/") : []; // (a default answer is in the layout's own box)
      const day = parts.length === 3 ? new Date(+parts[2], +parts[1] - 1, +parts[0]) : undefined;
      const picked = day && !isNaN(+day) ? dateLabel(day) : "";
      f.options = ["Pick a date", ...(picked && !dates.includes(picked) ? [picked, ...dates] : dates)];
      f.value = picked || "Pick a date";
    } else if (f.format === "date") {
      f.events = { K: 'AFDate_KeystrokeEx("dd/mm/yyyy");', F: 'AFDate_FormatEx("dd/mm/yyyy");' };
      if (q?.dateShow) f.events.F = DATE_WORDS; // shown as 07 Dec, 2026; the answer stays 07/12/2026
    } else if (f.type === "text" && q && (q.kind === "text" || q.kind === "long")) {
      // K: every key press (refuse or change it); V: when leaving the box (refuse the whole answer, or tidy it)
      let k = "", v = "";
      const box = (id: string) => `this.getField(${JSON.stringify(id)})`;
      if (q.needs) { // nothing can be typed until that question is answered; an answer left behind is cleared
        k += ` var n = ${box(q.needs)}; if (n && n.valueAsString === "") { event.rc = false; app.beep(0); }`;
        v += ` var n = ${box(q.needs)}; if (n && n.valueAsString === "") event.value = "";`;
      }
      if (q.with && q.total) // this answer and the other one together: at most `total` characters
        k += ` if (event.rc !== false) { var o = ${box(q.with)}; if (event.value.length - (event.selEnd - event.selStart) + event.change.length + (o ? o.valueAsString.length : 0) > ${q.total}) { event.rc = false; app.beep(0); } }`;
      if (q.decimals !== undefined) // always this many decimals, with thousands separators
        v += ` var num = Number(String(event.value).replace(/,/g, "")); if (event.value !== "" && !isNaN(num)) { var parts = num.toFixed(${q.decimals}).split("."); parts[0] = parts[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g, ","); event.value = parts.join("."); }`;
      if (q.format) {
        const [bad, ok, message] = FORMATS[q.format], said = JSON.stringify(`${safe(q.label)} ${message}.`);
        f.events = { K: `if (!event.willCommit) { if (/${bad}/.test(event.change)) { event.rc = false; app.beep(0); }${k} }`,
                     V: `if (event.value !== "" && !/${ok}/.test(event.value)) { app.alert(${said}); event.rc = false; }${v}` };
        if (!k) f.events.K = `if (!event.willCommit && /${bad}/.test(event.change)) { event.rc = false; app.beep(0); }`; // (the same text as before for a box with no extra rule)
        if (!v) f.events.V = `if (event.value !== "" && !/${ok}/.test(event.value)) { app.alert(${said}); event.rc = false; }`;
      } else {
        f.events = { K: `if (!event.willCommit) { event.change = event.change.toUpperCase(); if (/${BAD_CHARS}/.test(event.change)) { event.rc = false; app.beep(0); }${k} }` };
        if (v) f.events.V = v.trim();
      }
    }
  }
  fields.forEach(f => byName.set(f.name, f));
  const addField = (name: string, type: PdfField["type"], more: Partial<BField> = {}) => {
    const f: BField = { name, type, widgets: [], ...more };
    fields.push(f);
    byName.set(name, f);
    return f;
  };
  const addWidget = (f: BField, page: number, x: number, y: number, w: number, h: number, look: Look & { action?: string } = {}) => {
    const b = look.border ? look.bw ?? 0 : 0; // the box grows by half its border on each side
    f.widgets.push({ page, rect: [x - b / 2, y - b / 2, x + w + b / 2, y + h + b / 2], ...look });
  };

  // The rules table and the document script
  const table = rulesTable(form);
  const docScript = documentScript(form, table);

  // When the rules run: when a tick box, option or date list is clicked (U = mouse up), and when the person leaves any other box (Bl = blur).
  for (const [qid, item] of Object.entries(table)) {
    const names = item.kind === "checks" ? (item.options ?? []).map((_, i) => `${qid}__${i}`)
      : item.kind === "date" && byName.has(`${qid}__list`) ? [`${qid}__list`, qid] : [qid];
    for (const name of names)
      for (const w of byName.get(name)?.widgets ?? []) {
        const clicked = ["check", "checks", "radio"].includes(item.kind) || (item.kind === "date" && name !== qid);
        w.events = { ...w.events, [clicked ? "U" : "Bl"]: RULES_ON_EVENT };
      }
  }
  // ... and after any value changes (Acrobat's "calculate" event), as a safety net: a hidden field off the page.
  const hidden = { hidden: true, border: INK, bg: WHITE };
  addWidget(addField("__checks", "text", { size: 3, events: { C: RULES_ON_CALC } }), 0, -20, -20, 1, 1, hidden);

  // The QR codes: a hidden field "__qr" holds the answers as JSON; the document script draws each code into 177 read-only "comb" text
  // boxes, one per row of the code. Each dark square is the letter "n" in ZapfDingbats. Codes 1 and 2 sit on the QR code page; codes 3 and
  // up go on the hidden page template "qrx" (two codes), which Generate QR Code copies after the QR code page.
  const qr = laid.qr;
  addWidget(addField("__qr", "text", { size: 3 }), qr.page, -20, -20, 1, 1, hidden);
  const qrSlot = (tag: string, page: number, [x, y0, size]: [number, number, number], frame: boolean) => {
    addWidget(addField(`__${tag}_label`, "text", { readOnly: true, size: 8 }), page, x, y0 + size + 1, size, 10);
    if (frame) addWidget(addField(`__${tag}_frame`, "text", { readOnly: true }), page, x, y0, size, size, { hidden: true, border: RULE, bw: 0.5 });
    const module = size / 185; // 177 squares + 4 squares of white margin on each side
    const appearance = `/ZaDb ${fmt(Math.round((module / 0.692) * 1000) / 1000)} Tf 0 g`; // the square is 0.692 of the font size
    for (let y = 0; y < 177; y++)
      addWidget(addField(`__${tag}_${y}`, "text", { max: 177, comb: true, appearance }), page, x + 4 * module, y0 + size - (5 + y) * module, 177 * module, module);
  };
  qr.slots.forEach((slot, k) => qrSlot(`qr${k + 1}`, qr.page, slot, k > 0));
  (qr.extra ?? qr.slots).forEach((slot, k) => qrSlot(`qrx_${k + 1}`, nPages, slot, true)); // page nPages = the template, "the page after the last"

  // Buttons a section adds (buttons=[...] in the form file): what each does.
  for (const f of fields) if (f.script) for (const w of f.widgets) w.action = js(script(f.script));

  // "Check form" and "Reset form" at the top right of every page (on screen only, never printed).
  // (where they sit, their captions and whether they show come from the form's edits, as the canvas draws them; a hidden one has no field)
  const edited = headerButtons(nPages, form.buttons, laid.headerShift);
  ([["check", "__check_form", "check-form"], ["reset", "__reset_form", "reset-form"]] as const).forEach(([which, name, file]) => {
    const boxes = edited.filter(b => b.which === which && !b.hidden);
    if (!boxes.length) return;
    const button = addField(name, "button", { size: 8 });
    for (const b of boxes) addWidget(button, b.page, b.x, b.y, b.w, b.h, { caption: b.caption, border: ACCENT, bg: ACCENT, bw: 0, action: js(script(file)), flags: 0 });
  });
  // "Generate QR Code" and "Print Form", under the QR code.
  const pipe = form.qrFormat === "pipe" ? "-pipe" : "";
  if (qr.slots.length && qr.single) { // a copied form: one button, 300 pt wide (checks, makes the QR code, opens printing)
    const [bx, by] = qr.button;
    addWidget(addField("__save_print", "button", { size: 10 }), qr.page, bx, by, 300, 22, { caption: "Save and Print", border: ACCENT, bg: ACCENT, bw: 0, action: js(script("save-and-print")), flags: 0 });
  } else if (qr.slots.length) [["__generate_qr", "Generate QR Code", "generate-qr"], ["__print_form", "Print Form", "print-form"]].forEach(([name, caption, file], i) => {
    const [bx, by] = qr.button;
    addWidget(addField(name, "button", { size: 10 }), qr.page, bx + i * 162, by, 150, 22, { caption, border: ACCENT, bg: ACCENT, bw: 0, action: js(script(file + pipe)), flags: 0 });
  });
  return { fields, docScript: js(docScript) };
}

/** A page's drawing as PDF drawing commands (layout.py's Page.ops). */
export function opsOf(shapes: Shape[], image?: AddOptions["image"]): string[] {
  return shapes.map(s => {
    if (s.t === "image") return image?.(s) ?? ""; // (lc-form's forms have no pictures; the studio's own pass `image`)
    if (s.t === "text") return s.hint ? "" : `BT /${s.bold ? "F2" : "F1"} ${fmt(s.size)} Tf ${s.ls ? `${fmt(s.ls)} Tc ` : ""}${rgbText(s.color)} rg ${fmt(s.x)} ${fmt(s.y)} Td (${pdfString(s.s)}) Tj ${s.ls ? "0 Tc " : ""}ET`;
    if (s.t === "line") return `q ${rgbText(s.color)} RG ${fmt(s.w)} w ${fmt(s.x1)} ${fmt(s.y1)} m ${fmt(s.x2)} ${fmt(s.y2)} l S Q`;
    let op = "q ";
    if (s.fill) op += `${rgbText(s.fill)} rg `;
    if (s.border) op += `${rgbText(s.border)} RG ${fmt(s.bw ?? 1)} w `;
    if (s.dash) op += "[2 2] 0 d ";
    return `${op}${fmt(s.x)} ${fmt(s.y)} ${fmt(s.w)} ${fmt(s.h)} re ${s.fill && s.border ? "B" : s.fill ? "f" : "S"} Q`;
  });
}

/** The fonts every PDF reader has built in: F1 Helvetica and F2 Helvetica-Bold for page text. */
export function pageFonts(doc: PDFDocument) {
  const font = (name: string) => doc.context.register(doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: name, Encoding: "WinAnsiEncoding" }));
  return { helvetica: font("Helvetica"), bold: font("Helvetica-Bold") };
}

/** Writes a finished page's drawing and its clickable things into its dictionary. */
export function sealPage(doc: PDFDocument, page: FormPage, f: { helvetica: PDFRef; bold: PDFRef }, pictures: Record<string, PDFRef> = {}) {
  const ctx = doc.context;
  page.dict.set(PDFName.of("Resources"), ctx.obj({ Font: { F1: f.helvetica, F2: f.bold }, XObject: pictures }));
  page.dict.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(cp1252(page.ops.join(" ")))));
  if (page.annots.length) page.dict.set(PDFName.of("Annots"), ctx.obj(page.annots));
}

/** Step 3 for one form: the pages, fields, links and appearances, added to `doc`. The caller adds the scripts to the catalog (see buildFormPdf). */
export function addForm(doc: PDFDocument, form: Template, answers: Values, opt: AddOptions): FormParts {
  const ctx = doc.context;
  const laid = layout(form, answers);
  const js = opt.js ? opt.js(laid.pages.length) : (s: string) => s;
  const { fields, docScript } = addScripts(form, answers, laid, js);
  const fonts = pageFonts(doc);
  const zapf = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "ZapfDingbats" }));
  const helv = fonts.helvetica;
  const fontDict = ctx.obj({ Helvetica: helv, Helv: helv, ZaDb: zapf });

  // 1. The pages (the extra QR code page last: widgets refer to it as the page after the last)
  const page = (kind: "page" | "template", shapes: Shape[]): FormPage => ({ ...opt.makePage(kind), ops: opsOf(shapes, opt.image), annots: [] });
  const pages = laid.pages.map(shapes => page("page", shapes));
  const template = page("template", laid.qrExtra);
  const all = [...pages, template];

  // 3. Page links ("< Previous page" / "Next page >")
  for (const l of laid.links) {
    const gap = l.target - l.page;
    const action = opt.scriptLinks ? javascript(doc, `this.pageNum ${gap > 0 ? "+" : "-"}= ${Math.abs(gap)};`) : ctx.obj({ S: "GoTo", D: [pages[l.target].ref, "XYZ", null, null, null] });
    pages[l.page].annots.push(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: l.rect, Border: [0, 0, 0], A: action })));
  }

  // 4. The fields, in the order they were made
  const looks = new Map<string, PDFRef>(); // drawings already made: boxes that look the same (the QR code's thousands of rows) share one
  const appearance = (w: number, h: number, drawing: string) => {
    const key = `${num(w)}|${num(h)}|${drawing}`;
    if (!looks.has(key)) looks.set(key, ctx.register(ctx.flateStream(latin1(drawing), { Type: "XObject", Subtype: "Form", BBox: [0, 0, num(w), num(h)], Resources: { Font: fontDict } })));
    return looks.get(key)!;
  };
  const frame = (w: BWidget, wd: number, ht: number) => {
    let out = "";
    if (w.bg) out += `${rgbText(w.bg)} rg 0 0 ${fmt(wd)} ${fmt(ht)} re f `;
    if (w.under && w.border && w.bw) return out + `${rgbText(w.border)} RG ${fmt(w.bw)} w 0 ${fmt(w.bw / 2)} m ${fmt(wd)} ${fmt(w.bw / 2)} l S `; // a line to write on: the bottom edge only
    if (w.border && w.bw) out += `${rgbText(w.border)} RG ${fmt(w.bw)} w ${fmt(w.bw / 2)} ${fmt(w.bw / 2)} ${fmt(wd - w.bw)} ${fmt(ht - w.bw)} re S `;
    return out;
  };
  const circle = (c: number, r: number) => {
    const q = 0.5523 * r;
    return [c + r, c, "m", c + r, c + q, c + q, c + r, c, c + r, "c", c - q, c + r, c - r, c + q, c - r, c, "c", c - r, c - q, c - q, c - r, c, c - r, "c", c + q, c - r, c + r, c - q, c + r, c, "c"]
      .map(v => (typeof v === "number" ? fmt(v) : v)).join(" ");
  };
  const widgetLook = (f: BField, w: BWidget, wd: number, ht: number) => {
    const base = frame(w, wd, ht), size = f.size ?? TEXT;
    if (f.type === "text" || f.type === "choice") {
      const value = f.shown ?? (typeof f.value === "string" ? f.value : ""); // (a date shown as words: the words)
      const shownValue = f.name.endsWith("__list") && w.under && value === "Pick a date" ? "" : value; // a copied form's empty date line draws nothing (the old form's blank line), the list's own words only in a viewer that draws the field itself
      let body = "";
      if (shownValue && !f.comb) {
        if (f.multiline) {
          let y = ht - 2 - size;
          for (const line of wrap(shownValue, size, wd - 4)) { body += `BT /Helv ${fmt(size)} Tf 0 g 2 ${fmt(y)} Td (${pdfString(line)}) Tj ET `; y -= size * 1.2; }
        } else body = `BT /Helv ${fmt(size)} Tf 0 g 2 ${fmt((ht - size * 0.72) / 2)} Td (${pdfString(shownValue)}) Tj ET `;
      }
      if (f.type === "choice" && w.arrow) body += `q 0 g ${fmt(wd - 11)} ${fmt(ht / 2 + 1.5)} m ${fmt(wd - 4)} ${fmt(ht / 2 + 1.5)} l ${fmt(wd - 7.5)} ${fmt(ht / 2 - 2.5)} l f Q `; // the drop-down arrow
      return { N: appearance(wd, ht, `${base}/Tx BMC q ${body}Q EMC`) };
    }
    if (f.type === "check") {
      const tick = `q 0 g BT /ZaDb ${fmt(ht * 0.8)} Tf ${fmt(wd * 0.15)} ${fmt(ht * 0.22)} Td (4) Tj ET Q`, on = appearance(wd, ht, base + tick), off = appearance(wd, ht, base);
      return { N: { Yes: on, Off: off }, D: { Yes: on, Off: off } };
    }
    if (f.type === "radio") { // a ring, and when on a dot inside it
      const bw = w.bw ?? 0.75, c = wd / 2, ringR = c - bw / 2;
      let ring = "";
      if (w.bg) ring += `${rgbText(w.bg)} rg ${circle(c, ringR)} f `;
      ring += `${rgbText(w.border ?? INK)} RG ${fmt(bw)} w ${circle(c, ringR)} S `;
      const dot = appearance(wd, ht, `${ring}0 g ${circle(c, wd * 0.21)} f`), off = appearance(wd, ht, ring);
      return { N: { [w.state!]: dot, Off: off }, D: { [w.state!]: dot, Off: off } };
    }
    if (f.type === "button") { // white caption, centred
      const caption = w.caption ?? "", look = appearance(wd, ht,
        `${base}/Tx BMC q BT /Helv ${fmt(size)} Tf 1 g ${fmt((wd - width(caption, size)) / 2)} ${fmt((ht - size * 0.72) / 2)} Td (${pdfString(caption)}) Tj ET Q EMC`);
      return { N: look, D: look };
    }
    return { N: appearance(wd, ht, "") };
  };

  const fieldRefs: PDFRef[] = [], byName = new Map<string, PDFRef>();
  for (const f of fields) {
    const flags0 = (f.required ? REQUIRED : 0), d: Record<string, PDFObject | string | number | PDFObject[]> = { T: lit(f.name) };
    let flags = flags0;
    if (f.tooltip) d.TU = lit(safe(f.tooltip));
    if (f.type === "text") {
      d.FT = "Tx";
      if (f.multiline) flags |= MULTILINE;
      if (f.comb) flags |= COMB | READ_ONLY;
      if (f.readOnly) flags |= READ_ONLY;
      if (f.max) d.MaxLen = f.max;
      if (typeof f.value === "string" && f.value) d.V = lit(f.value);
      d.DA = lit(f.appearance || `0 0 0 rg\n/Helvetica ${f.shrink ? "0" : fmt(f.size ?? TEXT)} Tf`);
    } else if (f.type === "choice") { // a drop-down list
      d.FT = "Ch";
      flags |= DROP_DOWN;
      d.Opt = (f.options ?? []).map(o => ctx.obj([lit(o), lit(o)]));
      if (typeof f.value === "string") d.V = lit(f.value);
      d.DA = lit(`0 0 0 rg\n/Helvetica ${fmt(f.size ?? TEXT)} Tf`);
    } else if (f.type === "check") { // on = /Yes, off = /Off
      d.FT = "Btn";
      if (f.value) d.V = PDFName.of("Yes");
      d.DA = lit("/ZaDb 0 Tf 0 g");
    } else if (f.type === "radio") { // each option's widget has its own "on" name (/0, /1, ...)
      d.FT = "Btn";
      flags |= RADIO;
      d.Opt = (f.options ?? []).map(lit);
      if (typeof f.value === "number") d.V = PDFName.of(String(f.value));
      d.DA = lit("/ZaDb 0 Tf 0 g");
    } else if (f.type === "button") {
      d.FT = "Btn";
      flags |= PUSH_BUTTON;
      d.DA = lit(`1 1 1 rg\n/Helvetica ${fmt(f.size ?? TEXT)} Tf`);
    }
    if (f.events) d.AA = ctx.obj(Object.fromEntries(Object.entries(f.events).map(([k, code]) => [k, javascript(doc, js(code))])));
    if (flags) d.Ff = flags;
    if (d.V !== undefined) d.DV = d.V; // "Reset form" goes back to the starting answer, not blank
    const dict = ctx.obj(d) as PDFDict, ref = ctx.register(dict);
    byName.set(f.name, ref);

    const kids: PDFRef[] = [];
    for (const w of f.widgets) {
      const [x1, y1, x2, y2] = w.rect, wd = x2 - x1, ht = y2 - y1, on = w.state ?? "Yes";
      const k: Record<string, unknown> = { Type: "Annot", Subtype: "Widget", Rect: w.rect.map(num), P: all[w.page].ref, Parent: ref, F: w.flags ?? (w.hidden ? 2 : 4) };
      const mk: Record<string, unknown> = {};
      if (w.border) mk.BC = [...w.border];
      if (w.bg) mk.BG = [...w.bg];
      if (w.caption) mk.CA = lit(w.caption);
      if (Object.keys(mk).length) k.MK = mk;
      k.BS = { W: w.border ? num(w.bw ?? 0) : 0, ...(w.under ? { S: PDFName.of("U") } : {}) };
      k.AP = widgetLook(f, w, wd, ht);
      if (f.type === "check" || f.type === "radio") { // AS = which appearance shows now (on or Off)
        const lit_ = (f.type === "check" && f.value) || (f.type === "radio" && typeof f.value === "number" && String(f.value) === on);
        k.AS = lit_ ? on : "Off";
      }
      if (w.action) k.A = javascript(doc, w.action);
      if (w.events) k.AA = Object.fromEntries(Object.entries(w.events).map(([ev, code]) => [ev, javascript(doc, js(code))]));
      const wref = ctx.register(ctx.obj(k as never));
      all[w.page].annots.push(wref);
      kids.push(wref);
    }
    dict.set(PDFName.of("Kids"), ctx.obj(kids));
    fieldRefs.push(ref);
  }
  return { pages, template, fonts: fontDict, fields: fieldRefs, checks: byName.get("__checks")!, docScript, beforeSave: js(script("before-save")), laid };
}

/** A hidden page template: a page that is not in the page tree (spawned by a script when needed). */
export function hiddenPage(doc: PDFDocument) {
  const dict = doc.context.obj({ Type: "Template", MediaBox: [0, 0, W, H] }) as PDFDict;
  return { dict, ref: doc.context.register(dict) };
}

/** The finished PDF of one form: what `python build.py <form file>` makes. */
export async function buildFormPdf(form: Template, answers: Values = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  // Pictures (a logo, an image block): each distinct one is embedded once, contained in its box and centred.
  const pictures: Record<string, PDFRef> = {}, embedded = new Map<string, Awaited<ReturnType<typeof doc.embedPng>> | undefined>();
  for (const s of layout(form, answers).pages.flat()) {
    if (s.t !== "image" || embedded.has(s.ref)) continue;
    const img = await imageBytes(s.ref), claim = img && claimedSize(img.bytes, img.mime);
    if (img && !(claim && claim[0] > 0 && claim[1] > 0 && claim[0] * claim[1] <= MAX_PIXELS)) { embedded.set(s.ref, undefined); continue; } // no readable size, or a size past the cap: the grey box
    try { embedded.set(s.ref, img && (img.mime === "image/png" ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes))); }
    catch { embedded.set(s.ref, undefined); } // bytes that are not the image they say: the grey box, not a failed export
  }
  const parts = addForm(doc, form, answers, {
    makePage: kind => {
      if (kind === "page") { const p = doc.addPage([W, H]); return { dict: p.node, ref: p.ref }; }
      return hiddenPage(doc);
    },
    image: s => {
      const img = embedded.get(s.ref);
      if (!img) return `q 0.85 g ${fmt(s.x)} ${fmt(s.y)} ${fmt(s.w)} ${fmt(s.h)} re f Q`; // not found: the same grey box as the canvas
      const k = Math.min(s.w / img.width, s.h / img.height), w = img.width * k, h = img.height * k, name = `Im${Object.keys(pictures).length}`;
      pictures[name] = img.ref;
      return `q ${fmt(w)} 0 0 ${fmt(h)} ${fmt(s.x + (s.w - w) / 2)} ${fmt(s.y + (s.h - h) / 2)} cm /${name} Do Q`;
    },
  });
  const fonts = pageFonts(doc);
  for (const p of [...parts.pages, parts.template]) sealPage(doc, p, fonts, pictures);
  doc.setTitle(safe(form.title));
  doc.setCreator("PDF Template Studio");
  stamp(doc, form); // the form's own description, for the bank's workbench
  const fieldList = ctx.obj(parts.fields);
  const acro = ctx.obj({ Fields: fieldList, DR: { Font: parts.fonts }, DA: lit("/Helv 0 Tf 0 g"), CO: [parts.checks] });
  doc.catalog.set(PDFName.of("AcroForm"), ctx.register(acro));
  doc.catalog.set(PDFName.of("Names"), ctx.obj({
    JavaScript: { Names: [lit("lcRules"), { S: "JavaScript", JS: ctx.register(ctx.flateStream(cp1252(parts.docScript))) }] },
    Templates: { Names: [lit("qrx"), parts.template.ref] },
  }));
  doc.catalog.set(PDFName.of("AA"), ctx.obj({ WS: javascript(doc, parts.beforeSave), WP: javascript(doc, parts.beforeSave) }));
  return doc.save({ useObjectStreams: false });
}
