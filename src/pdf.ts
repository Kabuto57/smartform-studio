// EVERY PDF THE STUDIO WRITES OR READS: the design PDF (pdf-lib), the smart forms' PDFs with their Acrobat scripts, the main-menu PDF, and reading a filled PDF back.
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/form/look.ts                   THE LOOK OF THE PDF: page size, margins, colours, and small drawing helpers.
//   src/form/stored-template.ts        THE FORM TRAVELS INSIDE ITS OWN PDF
//   src/form/dates.ts                  DATES
//   src/form/red-frames.ts             RED FRAMES AND GREY SHADING THAT NEED NO JAVASCRIPT
//   src/form/acrobat-script.ts         CHECKS INSIDE THE PDF, FOR WHEN ACROBAT RUNS JAVASCRIPT
//   src/form/build.ts                  BUILDING THE PDF (the new design)
//   src/form/read.ts                   READING A FILLED PDF BACK
//   src/form/upload.ts                 USING A PDF MADE ELSEWHERE (the studio's "Upload your PDF template")
//   src/smartform/text.ts              Small helpers the PDF builders share: numbers and text the way lc-form's layout.py writes 
//   src/smartform/rules.ts             STEP 2's TEXT: the rules table and the document script, filled in for one form (lc-form pd
//   src/smartform/form-pdf.ts          ONE SMART FORM AS A FILLABLE PDF WITH ITS ACROBAT SCRIPTS, built in the browser
//   src/smartform/menu-pdf.ts          THE MAIN-MENU PDF: one PDF with a menu page and every form, built in the browser

import {
  PDFDocument, PDFFont, PDFHexString, PDFName, PDFString, StandardFonts, rgb, PDFRawStream, decodePDFRawStream, PDFNumber, PDFObject, PDFPage,
  AcroButtonFlags, PDFCheckBox, PDFDict, PDFRadioGroup, PDFButton, PDFDropdown, PDFOptionList, PDFTextField, PDFRef,
} from "pdf-lib";
import {
  safe, activeRules, subId, BAD_CHARS, FORMATS, isRequired, hasOptions, slug, BAD_CHARS_ZH, CHINESE_RANGES, type Template, type Field, type Rule, type Values, type Kind, type Frame,
  type Section, type Value, type Extracted, type Row, type Check, type Attach,
  MENU_CODE, TODAY, SWIFT_BAD, SWIFT_BAD_ONE_LINE,
} from "./model";
import { isFixed, noteLines, headerButtons, layout, type RGB, type FixedFrame, type Look, type PdfField, type Shape, type Widget } from "./layout";
import { resolveQrButtons } from "./editor-math";
import { BUTTON_JS, DOCUMENT_JS, PIPE_JS, RULES_ON_CALC, RULES_ON_EVENT, FUNCTIONS, MENU, MENU_JS, TERMS_TEXT } from "./smartform/acrobat-js";
import { CURRENCY_DECIMALS } from "./lists";
import { tickSpec, withPayloadKeys } from "./smartform/payload-keys";
import { withQrObjects } from "./smartform/qr-objects";
import { withRing } from "./smartform/ring";
import { withOwnLook } from "./smartform/own-look";
import { show, embedCjk, needsCjk, pick, gidHex, ASC, DESC, LINE, type Cjk } from "./cjk";
import { AFTER_RESET, repeatLibrary, withRowCounts } from "./smartform/repeat";
import { expandRepeat, groupsOf, rowsId } from "./repeat";
import { MAX_PIXELS, claimedSize, imageBytes } from "./storage";
import { ADDED, beValues, readAttach } from "./attach";
import SCRIPTS_JS from "../pdfbuild/scripts.js?raw";
import ATTACH_JS from "../pdfbuild/attach.js?raw";
import * as lay from "./layout";
import METRICS from "./metrics.json";
import * as acrobatJs from "./smartform/acrobat-js";

// ===== from src/form/look.ts ====================================================================================

// THE LOOK OF THE PDF: page size, margins, colours, and small drawing helpers.
// Change the numbers here to restyle every form.

// Colours
export const RED = rgb(0.8, 0, 0);          // mandatory boxes and stars
export const INK = rgb(0, 0, 0);            // text, lines, section bars
export const GREY = rgb(0.35, 0.35, 0.35);  // footer text
export const RULE = rgb(0.75, 0.75, 0.75);  // footer line
export const WHITE = rgb(1, 1, 1);
export const ACCENT = rgb(0, 0, 0);          // header rule, question numbers, buttons (black: an official form, no brand colour)
export const TINT = rgb(0.88, 0.88, 0.88);   // grey band behind section headings

// Page (A4, in points: 1 point = 1/72 inch, about 0.35 mm). x and y count from the page's BOTTOM-left corner.
export const W = 595.28;      // page width
export const H = 841.89;      // page height
export const M = 42;          // left / right margin
export const GAP = 16;        // gap between two half-width questions
export const BOTTOM = 56;     // start a new page below this height

/** Splits text into lines that fit `width` at this font size. */
export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of safe(text).split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const longer = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(longer, size) > width) { lines.push(line); line = word; }
      else line = longer;
    }
    lines.push(line);
  }
  return lines;
}

/** Sets a field's tooltip (TU). Other software uses it as the question's label. */
export const tip = (f: { acroField: { dict: { set(k: PDFName, v: PDFHexString): void } } }, label: string) =>
  f.acroField.dict.set(PDFName.of("TU"), PDFHexString.fromText(label));

/**
 * Registers the font in the form. Acrobat looks up the font named in each field (its /DA) in the form's
 * resources (/DR); without it, clicking a field does nothing and it can't be typed in.
 * (pdf.js and browsers don't mind, so previews look fine either way.)
 */
export function finishForm(doc: PDFDocument, font: PDFFont) {
  const acroForm = doc.getForm().acroForm.dict;
  // ZaDb: the symbol font the red frames and grey shade draw with (red-frames.ts). Without it here, Windows Acrobat
  // ignores their size and colour and draws black squares.
  const zadb = doc.embedStandardFont(StandardFonts.ZapfDingbats);
  acroForm.set(PDFName.of("DR"), doc.context.obj({ Font: { Helvetica: font.ref, Helv: font.ref, ZaDb: zadb.ref } }));
  acroForm.set(PDFName.of("DA"), PDFString.of("/Helv 0 Tf 0 g"));
}


// ===== from src/form/stored-template.ts =========================================================================

// THE FORM TRAVELS INSIDE ITS OWN PDF
// When a PDF is made, the whole form description (questions, sections, rules) is stored inside it.
// When a filled PDF comes back, it is read out again, so the workbench knows every question from the PDF alone.

const KEY = PDFName.of("FormTemplate"); // a private entry in the PDF's catalog

/**
 * Stores the form (minus any uploaded PDF) inside the PDF, as compressed JSON.
 * A stream, not a string: Adobe allows at most 32,767 bytes in one PDF string, and the LC's description is
 * bigger (~33 KB). Over that limit, Acrobat would not let anyone type in the form.
 */
export const stamp = (doc: PDFDocument, t: Template) => {
  const json = JSON.stringify({ ...t, base: undefined, uploaded: !!t.base }, (k, v) => (k === "was" ? undefined : v)); // (`was`: the studio's own note of a hidden label, not for the PDF)
  doc.catalog.set(KEY, doc.context.register(doc.context.flateStream(new TextEncoder().encode(json))));
};

/** The form stored by stamp() as JSON text, or undefined. Older PDFs stored it as a string. */
export const stamped = (doc: PDFDocument) => {
  const o = doc.catalog.lookup(KEY);
  return o instanceof PDFRawStream ? new TextDecoder().decode(decodePDFRawStream(o).decode()) : text(o);
};

// pdf-lib's decodeText() overflows the stack on very long strings, so UTF-16 text is decoded here instead.
const utf16 = (b: Uint8Array) => b[0] === 0xfe && b[1] === 0xff ? new TextDecoder("utf-16be").decode(b) : undefined;

/** A PDF string object as text (or undefined if it isn't one). */
export const text = (o: unknown) =>
  o instanceof PDFHexString ? utf16(o.asBytes()) ?? o.decodeText() :
  o instanceof PDFString ? o.decodeText() :
  undefined;


// ===== from src/form/dates.ts ===================================================================================

// DATES
// Each date is a drop-down of real dates ("15 Mar 2026"). It needs no JavaScript, and 31 Feb is simply not offered.
// Under it sits a hidden date box with Acrobat's own pop-up calendar. When Acrobat runs the form's JavaScript, the
// box is shown and the list hidden (lcDates in acrobat-script.ts). Whichever one is showing holds the answer.

/** The PDF field name of a date's drop-down list. (The calendar box uses the question's own id.) */
export const dateIds = (id: string) => [`${id}__list`];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PICK = "Pick a date"; // the list's first entry: nothing picked yet
const pad = (n: number) => String(n).padStart(2, "0");
const say = (d: Date) => `${pad(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; // "15 Mar 2026"

/**
 * Every real date from a year before the form is made to two years after.
 * ponytail: the list is made fresh on each download, so it stays current.
 */
export function dateOptions(now = new Date()) {
  const dates: string[] = [];
  const first = new Date(now.getFullYear() - 1, now.getMonth(), 1);
  const last = new Date(now.getFullYear() + 2, now.getMonth() + 1, 0);
  for (let d = first; d <= last; d.setDate(d.getDate() + 1)) dates.push(say(d));
  return dates;
}

type Box = { x: number; y: number; width: number; height: number };

/**
 * Adds one date question: the drop-down list and (if `js` is given) the hidden calendar box.
 * `answer` is "DD/MM/YYYY" or empty; `style` holds border colours etc.
 */
export function addDateLists(form: ReturnType<PDFDocument["getForm"]>, page: PDFPage, id: string, label: string, answer: unknown,
  box: Box, font: PDFFont, size: number, style: object = {}, js?: (code: string) => PDFObject) {
  // The answer as it appears in the list ("15 Mar 2026"), if there is one.
  const [d, m, y] = typeof answer === "string" ? answer.split("/").map(Number) : [];
  const picked = d && m && y ? say(new Date(y, m - 1, d)) : "";

  // 1. The drop-down of real dates.
  const dates = dateOptions();
  if (picked && !dates.includes(picked)) dates.unshift(picked); // an answer outside the range is kept
  const list = form.createDropdown(dateIds(id)[0]);
  list.addOptions([PICK, ...dates]);
  list.select(picked || PICK);
  list.acroField.dict.set(PDFName.of("TU"), PDFHexString.fromText(safe(label)));
  list.addToPage(page, { ...style, ...box, font });
  list.setFontSize(size);
  if (!js) return;

  // 2. The calendar box, in the same place, hidden until Acrobat's JavaScript shows it.
  const calendar = form.createTextField(id);
  if (typeof answer === "string" && answer) calendar.setText(answer);
  calendar.acroField.dict.set(PDFName.of("TU"), PDFHexString.fromText(`${safe(label)} (DD/MM/YYYY)`));
  // Formatted as a date: Acrobat shows its calendar, and refuses dates that don't exist (31/02).
  calendar.acroField.dict.set(PDFName.of("AA"), form.doc.context.obj({
    K: js('AFDate_KeystrokeEx("dd/mm/yyyy");'), // K = on each keystroke
    F: js('AFDate_FormatEx("dd/mm/yyyy");'),    // F = how to show it
  }));
  calendar.addToPage(page, { ...style, ...box, font });
  calendar.setFontSize(size);
  calendar.acroField.getWidgets()[0].dict.set(PDFName.of("F"), PDFNumber.of(2)); // 2 = hidden
}

/**
 * The picked date back to "DD/MM/YYYY" ("" if none).
 * Also reads forms made before 4 Nov 2026, which had three lists: DD, "MM Mon", YYYY.
 */
export function joinDate(parts: string[]) {
  if (parts.length === 3) {
    const p = parts.map((s, i) => s === ["DD", "MM", "YYYY"][i] ? "" : i === 1 ? s.slice(0, 2) : s);
    return p.join("") ? p.join("/") : "";
  }
  const match = /^(\d\d) (\w{3}) (\d{4})$/.exec(parts[0] ?? ""); // "15 Mar 2026"
  return match ? `${match[1]}/${pad(MONTHS.indexOf(match[2]) + 1)}/${match[3]}` : "";
}


// ===== from src/form/red-frames.ts ==============================================================================

// RED FRAMES AND GREY SHADING THAT NEED NO JAVASCRIPT
// Many work laptops have Acrobat JavaScript switched off, so the form can't run scripts there. This uses a PDF
// feature instead: a tick box (or radio option) can have extra copies of itself, and ticking it switches every
// copy on at once.
//   Red frames: each trigger gets copies placed as four thin strips around every question its rule makes
//               mandatory, drawn red when on. Tick "Bill of lading" and its questions are framed in red.
//   Grey shade: copies under the questions that only apply once something is ticked, grey until it is.
// The copies sit underneath the real boxes, so typing and clicking still go to those.

/** Where the new design drew each question: its label, and (for options) one box around all of them. */
export type Blocks = Map<string, { page: PDFPage; label: { x: number; y: number; text: string }; box?: [number, number, number, number] }>;

export function addRedFrames(doc: PDFDocument, form: Form, t: Template, values: Values,
  look?: { blocks: Blocks; font: PDFFont }) { // new design: frame a question's options as one, and underline its label
  const ctx = doc.context, pages = doc.getPages();
  const GAP = 0.6, THICK = 1.6; // the strips sit 0.6 pt outside the box, 1.6 pt thick

  // What a copy looks like in viewers that use pictures (Chrome, Edge, Preview): nothing, red, or grey.
  const picture = (drawing: string, w: number, h: number) =>
    ctx.register(ctx.stream(drawing, { Type: "XObject", Subtype: "Form", BBox: [0, 0, w, h] }));
  const nothing = (w: number, h: number) => picture("", w, h);
  const red = (w: number, h: number) => picture(`0.85 0 0 rg 0 0 ${w} ${h} re f`, w, h);
  const grey = (w: number, h: number) => picture(`0.86 g 0 0 ${w} ${h} re f`, w, h);

  /** The tick box or radio option a rule points at: its "on" state, and whether it is on now. (Lists need JavaScript.) */
  const triggerOf = (rule: Rule) => {
    if (rule.not) return undefined;
    const trigger = form.getFieldMaybe(rule.field);
    let state: PDFName | undefined;
    if (trigger instanceof PDFCheckBox) {
      if (rule.values.includes("true")) state = trigger.acroField.getOnValue();
    } else if (trigger instanceof PDFRadioGroup) {
      const i = trigger.getOptions().indexOf(safe(rule.values[0]));
      state = i < 0 ? undefined : trigger.acroField.getOnValues()[i];
      trigger.acroField.setFlagTo(AcroButtonFlags.RadiosInUnison, true); // copies of the same option switch together
    }
    if (!state) return undefined;
    const isOn = trigger instanceof PDFCheckBox ? values[rule.field] === true : values[rule.field] === rule.values[0];
    return { owner: trigger as PDFCheckBox | PDFRadioGroup, state, isOn };
  };
  type Trigger = NonNullable<ReturnType<typeof triggerOf>>;

  /**
   * Adds one copy of the trigger at [x, y, width, height].
   * Acrobat (JavaScript off) ignores a tick box's pictures and draws its tick symbol (MK CA) in the colour and size
   * of its DA, over its background colour (MK BG), which it paints whether ticked or not. So:
   *   red:   no background; the symbol is a red square (ZapfDingbats "n") far bigger than the strip, so cut to
   *          the strip it fills it red.
   *   shade: a light grey background, and a white square when on: grey until the trigger is ticked.
   */
  const copy = (tr: Trigger, page: PDFPage, [x, y, w, h]: number[], kind: "red" | "shade" = "red") => {
    const big = Math.ceil(2 * Math.max(w, h) + 10), shade = kind === "shade";
    const on = tr.state.decodeText();
    const widget = ctx.register(ctx.obj({
      Type: "Annot", Subtype: "Widget",
      F: 64,                                  // read-only: clicks on it do nothing
      Rect: [x, y, x + w, y + h], P: page.ref, Parent: tr.owner.ref,
      AS: tr.isOn ? tr.state : PDFName.of("Off"),
      MK: shade ? { BG: [0.86], CA: PDFString.of("n") } : { CA: PDFString.of("n") },
      DA: PDFString.of(`/ZaDb ${big} Tf ${shade ? "1 g" : "0.85 0 0 rg"}`), BS: { W: 0 },
      // The same, as pictures, for every other viewer.
      AP: { N: shade ? { [on]: nothing(w, h), Off: grey(w, h) } : { [on]: red(w, h), Off: nothing(w, h) } },
    }));
    tr.owner.acroField.addWidget(widget);
    page.node.Annots()!.insert(0, widget); // underneath the real boxes, so typing and clicking still go to those
  };

  const all = t.sections.flatMap(s => s.fields);

  // Radio buttons of switchable questions are made see-through (pdf-lib paints them white), so the grey shade shows.
  // Done before any copies exist.
  for (const f of all) {
    const group = activeRules(f).length ? form.getFieldMaybe(f.id) : undefined;
    if (!(group instanceof PDFRadioGroup)) continue;
    for (const w of group.acroField.getWidgets()) w.dict.lookupMaybe(PDFName.of("MK"), PDFDict)?.delete(PDFName.of("BG"));
    group.updateAppearances();
  }

  // Each question's own boxes, noted before any copies are added (a trigger's copies are widgets of it too).
  const fieldNames = (f: Field) =>
    f.kind === "checks" ? (f.options ?? []).map((_, i) => subId(f.id, i)) :
    f.kind === "date" ? dateIds(f.id) :
    [f.id];
  const own = new Map(all.map(f => [f.id, fieldNames(f)
    .flatMap(name => form.getFieldMaybe(name)?.acroField.getWidgets() ?? [])
    .map(w => ({ w, page: pages.find(p => p.ref === w.P()) ?? pages[0], ...w.getRectangle() }))]));
  const boxes = (f: Field) => own.get(f.id) ?? [];

  // RED FRAMES: around every question a tick box or radio option makes mandatory.
  for (const f of all) for (const rule of f.requiredIf ?? []) {
    const tr = triggerOf(rule);
    if (!tr) continue; // lists and "not" rules need JavaScript; there the field still turns red
    // Four thin strips just outside the box, never over it, so clicks inside still reach the box.
    const frame = (page: PDFPage, x: number, y: number, w: number, h: number) => {
      const out = GAP + THICK;
      const top = [x - out, y + h + GAP, w + 2 * out, THICK];
      const bottom = [x - out, y - out, w + 2 * out, THICK];
      const left = [x - out, y - GAP, THICK, h + 2 * GAP];
      const right = [x + w + GAP, y - GAP, THICK, h + 2 * GAP];
      for (const strip of [top, bottom, left, right]) copy(tr, page, strip);
    };
    const block = look?.blocks.get(f.id);
    if (block?.box) frame(block.page, ...block.box);
    else for (const b of boxes(f)) frame(b.page, b.x, b.y, b.width, b.height);
    if (block && look) { // a red line under the question's label
      const { x, y, text } = block.label;
      copy(tr, block.page, [x, y - 3.5, look.font.widthOfTextAtSize(text, 8), THICK]);
    }
  }

  // GREY SHADE: under questions that only apply once something is ticked.
  // ponytail: with several switching rules, any one off shows grey; exact "any of" needs JavaScript (which also locks them).
  for (const f of all) for (const rule of activeRules(f)) {
    const tr = triggerOf(rule);
    if (tr) for (const b of boxes(f)) copy(tr, b.page, [b.x - 0.5, b.y - 0.5, b.width + 1, b.height + 1], "shade");
  }
}


// ===== from src/form/acrobat-script.ts ==========================================================================

// CHECKS INSIDE THE PDF, FOR WHEN ACROBAT RUNS JAVASCRIPT
// The same rules as rules.ts, written into the PDF as JavaScript for Adobe Acrobat / Reader (Chrome runs much of it too):
//   - after every change: each question's "required" flag, red outline when blank or wrong, locked (and cleared) when
//     it doesn't apply, and the checks across answers (dates in order, amount above zero, insurance against price basis)
//   - a "Check form" button that lists what is missing or wrong and puts the cursor on the first one
//   - a "Reset form" button (addToolbar)
//   - (JavaScript version) on a last page, a QR code of the answers as JSON, with "Generate QR Code" and "Print Form"
//   - a warning when saving or printing an incomplete form
//   - typing filters on amount / phone / account / number boxes, and upper case + SWIFT characters on the rest
// With JavaScript off, none of this runs; red-frames.ts and the workbench cover that case.
// The scripts themselves are plain JavaScript in pdfbuild/scripts.js, one section per script, each starting at a line `// ==== <name> ====`.
const SECTIONS = SCRIPTS_JS.split(/^\/\/ ==== ([\w-]+) ====\n/m); // ["", name, text, name, text, ...]; a section's last newline is the one before the next marker
const section = (name: string) => { const i = SECTIONS.indexOf(name); if (i % 2 !== 1) throw new Error(`pdfbuild/scripts.js has no section ${name}`); return SECTIONS[i + 1].replace(/\n$/, ""); };
const RULES_JS = section("rules"), PAYLOAD_JS = section("payload"), QR_JS = section("qr"), CHECK_FORM_JS = section("check-form"), BEFORE_SAVE_JS = section("before-save"),
  RESET_FORM_JS = section("reset-form"), GENERATE_QR_JS = section("generate-qr"), PRINT_FORM_JS = section("print-form");

/** A script file with its __PLACEHOLDERS__ filled in. */

type Form = ReturnType<PDFDocument["getForm"]>;
type JS = (code: string) => PDFObject;

/**
 * Typing filter for a box with a format (Acrobat, JavaScript on).
 *   K (keystroke): refuse wrong keys, e.g. letters in Amount
 *   V (validate):  refuse a wrong whole answer when leaving the box, e.g. "4,80,000.0.0"
 * Setting event.rc = false means "reject this".
 */
export const formatActions = (doc: PDFDocument, js: JS, f: Field) => {
  const format = FORMATS[f.format!];
  const message = JSON.stringify(`${safe(f.label)} ${format.say}.`);
  return doc.context.obj({
    K: js(`if (!event.willCommit && /${format.bad}/.test(event.change)) { event.rc = false; app.beep(0); }`),
    V: js(`if (event.value !== "" && !/${format.ok.source}/.test(event.value)) { app.alert(${message}); event.rc = false; }`),
  });
};

/** Typing filter for any other text box: letters upper-cased as typed (SWIFT messages are upper case), and
 *  characters the bank's SWIFT messages can't carry refused, as in the bank's smart form. */
export const swiftActions = (doc: PDFDocument, js: JS) => doc.context.obj({
  K: js(`if (!event.willCommit) { event.change = event.change.toUpperCase(); if (/${BAD_CHARS}/.test(event.change)) { event.rc = false; app.beep(0); } }`),
});

/** What the script needs to know about one question. Short keys keep the script small. */
interface Model {
  kind: Kind;
  label: string;
  hasRule?: 1;                     // has a mandatory rule
  always?: 1;                      // always mandatory
  underlined?: 1;                  // drawn as a bottom line (original look): no outline once filled
  own?: [number[], number, number[]]; // a square box with colours of its own: [border, thickness, fill], put back when the script repaints it (smartform/own-look.ts)
  options?: string[];              // "tick any" options
  requiredIf?: [string, string[], 0 | 1][];  // [field, values, not]
  activeIf?: [string, string[], 0 | 1][];
  check?: [string, string] | 1;    // typed answer: [format pattern, message], or 1 = characters only
}

/** The QR code's text (lcPayload): every answered question as JSON, keyed by field name, so the next stage can check
 *  it with the form's JSON Schema. A QR code holds about 2,300 characters: longer paragraphs are shortened and listed
 *  in "truncated" (the full text stays in the PDF's fields). */
/** The form code and version the QR code carries ("Form LC-01 · v1.0 · Nov 2026" -> LC-01, 1.0; a country version, "v1.0-HK", -> 1.0-HK). The workbench finds
 *  the form by them (form-registry.ts). */
export const formKey = (t: Pick<Template, "formCode" | "title">) =>
  ({ form: /[A-Z]+-\d+/.exec(t.formCode ?? "")?.[0] ?? safe(t.title), version: /v([\d.]+(?:-[A-Z]{2})?)/.exec(t.formCode ?? "")?.[1] ?? "1" });

export function payloadScript(t: Template) {
  const all = t.sections.flatMap(s => s.fields);
  const groups = all.filter(f => f.kind === "checks").map(f => `${JSON.stringify(f.id)}: ${JSON.stringify(f.options ?? [])}`).join(", ");
  const long = JSON.stringify(all.filter(f => f.kind === "long").map(f => f.id));
  const { form, version } = formKey(t);
  return fill(PAYLOAD_JS, { GROUPS: groups, LONG: long, FORM: JSON.stringify(form), VERSION: JSON.stringify(version) });
}

/** The QR code without Acrobat's barcode feature: lcQrMatrix makes a version 40 / error correction M code, lcDrawQr writes
 *  its rows into the 177 comb fields "__qr_0" ... "__qr_176" (ZapfDingbats "n" = a black square). */
export const qrScript = QR_JS;

/** "Generate QR Code": problems are listed and no code is made; otherwise the QR code is made from the answers and
 *  the form goes to its page. */
export const generateQr = GENERATE_QR_JS;

/** "Print Form": prints only once the QR code exists and still matches the answers. */
export const printForm = PRINT_FORM_JS;

export function addChecks(doc: PDFDocument, form: Form, page: PDFPage, font: PDFFont, t: Template, js: JS,
  underlined: Set<string> = new Set(), toolbar?: PDFPage[], qr?: { page: PDFPage; x: number; y: number; size: number; button: { x: number; y: number } }) {
  const all = t.sections.flatMap(s => s.fields), byId = new Map(all.map(f => [f.id, f]));
  const asList = (rules: Rule[]) => rules.map(r => [r.field, r.values.map(safe), r.not ? 1 : 0] as [string, string[], 0 | 1]);

  // 1. Describe every question the script must look at.
  const model: Record<string, Model> = {};
  const add = (f: Field) => model[f.id] ??= {
    kind: f.kind, label: safe(f.label),
    ...(f.kind === "checks" ? { options: (f.options ?? []).map(safe) } : {}),
    ...(underlined.has(f.id) ? { underlined: 1 as const } : {}),
  };
  for (const f of all.filter(f => f.required || f.requiredIf)) {      // mandatory questions (and what they depend on)
    Object.assign(add(f), { hasRule: 1 as const },
      f.required ? { always: 1 as const } : {},
      f.requiredIf ? { requiredIf: asList(f.requiredIf) } : {});
    for (const r of f.requiredIf ?? []) { const by = byId.get(r.field); if (by) add(by); }
  }
  for (const f of all.filter(f => activeRules(f).length)) {           // questions that only apply once something is ticked
    add(f).activeIf = asList(activeRules(f));
    for (const r of activeRules(f)) { const by = byId.get(r.field); if (by) add(by); }
  }
  for (const f of all.filter(f => f.kind === "text" || f.kind === "long" || f.kind === "date")) // typed answers
    add(f).check = f.format ? [FORMATS[f.format].ok.source, FORMATS[f.format].say] : 1;
  // In the form's order, so "Check form" lists the problems top to bottom and goes to the first one.
  const ordered = Object.fromEntries(all.filter(f => model[f.id]).map(f => [f.id, model[f.id]]));

  // 2. The rules engine, stored once in the PDF. Every box and button calls lcRules(this).
  //    (Acrobat's JavaScript is old-style: var, no arrow functions.)
  const script = fill(RULES_JS, { MODEL: JSON.stringify(ordered), DATES: JSON.stringify(all.filter(f => f.kind === "date").map(f => f.id)) });
  // Stored as a stream, not a string: no 32,767-byte limit however many rules a form has.
  const scriptRef = doc.context.register(doc.context.flateStream(Uint8Array.from(qr ? `${script}
${payloadScript(t)}
${qrScript}` : script, c => c.charCodeAt(0) & 0xff)));
  doc.catalog.set(PDFName.of("Names"), doc.context.obj({
    JavaScript: doc.context.obj({ Names: [PDFHexString.fromText("lcRules"), doc.context.obj({ S: "JavaScript", JS: scriptRef })] }),
  }));

  // 3. When to run it: the moment a box is ticked or an option picked (U = mouse up), and when leaving a box (Bl = blur).
  const run = () => js("lcRules(this);");
  for (const [id, m] of Object.entries(model)) {
    const names =
      m.kind === "checks" ? (m.options ?? []).map((_, i) => subId(id, i)) :
      m.kind === "date" && form.getFieldMaybe(dateIds(id)[0]) ? [...dateIds(id), id] :
      [id];
    for (const name of names) for (const w of form.getFieldMaybe(name)?.acroField.getWidgets() ?? []) {
      const clicked = m.kind === "check" || m.kind === "checks" || m.kind === "radio" || (m.kind === "date" && name !== id);
      const actions = w.dict.lookupMaybe(PDFName.of("AA"), PDFDict) ?? doc.context.obj({});
      actions.set(PDFName.of(clicked ? "U" : "Bl"), run());
      w.dict.set(PDFName.of("AA"), actions);
    }
  }
  // ... and after any value changes (Acrobat's recalculation), as a safety net: a hidden field that recalculates.
  const recalc = form.createTextField("__checks");
  recalc.addToPage(page, { x: -20, y: -20, width: 1, height: 1, borderWidth: 0 }); // off the page
  recalc.acroField.getWidgets()[0].dict.set(PDFName.of("F"), PDFNumber.of(2));    // hidden
  recalc.acroField.dict.set(PDFName.of("AA"), doc.context.obj({ C: run() }));      // C = calculate
  form.acroForm.dict.set(PDFName.of("CO"), doc.context.obj([recalc.ref]));

  // ... and the QR code (JavaScript version): an Acrobat barcode field (a text field with paper metadata, /PMD, as in
  // Adobe's Implementation Note E-7), filled only when "Generate QR Code" is pressed.
  if (qr) {
    // The QR code is drawn by the form's own script (lcDrawQr), not by Acrobat's barcode feature (which some
    // Acrobat installations don't have): 177 comb text fields, one per row of a version 40 code, dark modules as
    // ZapfDingbats "n" (a black square), inside the frame with a 4-module quiet zone. "__qr" (hidden) holds the JSON.
    const box = form.createTextField("__qr");
    box.addToPage(qr.page, { x: -20, y: -20, width: 1, height: 1, borderWidth: 0 });
    box.acroField.getWidgets()[0].dict.set(PDFName.of("F"), PDFNumber.of(2)); // hidden
    const zapf = doc.embedStandardFont(StandardFonts.ZapfDingbats), m = qr.size / 185; // zapf: only for the initial (empty) look
    for (let y = 0; y < 177; y++) {
      const row = form.createTextField(`__qr_${y}`);
      row.setMaxLength(177);
      row.enableCombing();
      row.enableReadOnly();
      row.addToPage(qr.page, { x: qr.x + 4 * m, y: qr.y + qr.size - (5 + y) * m, width: 177 * m, height: m, font: zapf, borderWidth: 0 });
      // The square is 0.692 em: using 0.685 slightly overlaps adjacent squares to prevent subpixel hairlines.
      const da = PDFString.of(`/ZaDb ${Math.round(m / 0.685 * 1000) / 1000} Tf 0 g`);
      row.acroField.dict.set(PDFName.of("DA"), da);
      row.acroField.getWidgets()[0].dict.set(PDFName.of("DA"), da);
      row.acroField.getWidgets()[0].dict.delete(PDFName.of("MK")); // no background, no border
    }
  }


  // 4. The "Check form" button, and the same report before saving or printing.
  const report = (always: boolean) => (always ? CHECK_FORM_JS : BEFORE_SAVE_JS);
  // "Reset form": asks first, then clears every answer back to how the form started, and re-checks.
  const reset = RESET_FORM_JS;
  // Each button is one field with a widget per page: at the top right of page 1, or (toolbar) at the top right of
  // every page, beside "Reset form", like the toolbar on the bank's smart form.
  const style = toolbar ? { font, textColor: WHITE, backgroundColor: ACCENT, borderColor: ACCENT } : { font, textColor: WHITE, backgroundColor: INK, borderColor: INK };
  // [name, caption, script, width]; laid out right to left, 4 pt apart, ending at the right margin.
  const buttons: [string, string, string, number][] = [
    ["__check_form", "Check form", report(true), 64],
    ...(toolbar ? [["__reset_form", "Reset form", reset, 64]] as [string, string, string, number][] : [])];
  buttons.forEach(([name, caption, code, width], i) => {
    const button = form.createButton(name);
    const x = W - M - buttons.slice(i).reduce((sum, b) => sum + b[3] + 4, 0) + 4;
    for (const p of toolbar ?? [page])
      button.addToPage(caption, p, toolbar ? { x, y: H - 25, width, height: 13, ...style } : { x: W - M - 84, y: H - 44, width: 84, height: 18, ...style });
    button.setFontSize(toolbar ? 8 : 9);
    for (const w of button.acroField.getWidgets()) {
      w.dict.set(PDFName.of("A"), js(code));         // A = on click
      w.dict.set(PDFName.of("F"), PDFNumber.of(0));  // shown on screen, not printed
    }
  });
  // "Generate QR Code" then "Print Form": once, at the end of the form, under the QR code.
  if (qr) ([["__generate_qr", "Generate QR Code", generateQr], ["__print_form", "Print Form", printForm]] as const).forEach(([name, caption, code], i) => {
    const button = form.createButton(name);
    button.addToPage(caption, qr.page, { x: qr.button.x + i * 162, y: qr.button.y, width: 150, height: 22, ...style });
    button.setFontSize(10);
    const w = button.acroField.getWidgets()[0];
    w.dict.set(PDFName.of("A"), js(code));
    w.dict.set(PDFName.of("F"), PDFNumber.of(0));
  });
  doc.catalog.set(PDFName.of("AA"), doc.context.obj({ WS: js(report(false)), WP: js(report(false)) })); // WS / WP = before save / print
}


// ===== from src/form/build.ts ===================================================================================

// BUILDING THE PDF (the new design)
// Turns a form description (e.g. the LC in lc.ts) into a fillable PDF with pdf-lib:
//   1. store the description inside the PDF
//   2. title and instructions
//   3. each section: a black heading bar, then its questions, two half-width questions per row
//   4. each question: its label (red * if mandatory), then its box(es)
//   5. page footers
//   6. red frames / grey shading (no JavaScript needed), then the Acrobat checks (JavaScript)
// Three versions (`mode`):
//   "no-javascript": no scripts at all (no yellow JavaScript bar). Red frames, grey shading, date lists, page links.
//   "javascript":    everything checked by Acrobat's JavaScript, like the bank's old smart form: red outlines that
//                    follow the answers, locking, typing filters, calendar dates, "Check form", warnings before
//                    save/print. Assumes JavaScript is on; with it off, only the page links and lists work.
//   "both":          the two together (the studio's preview and the samples).

export type Mode = "both" | "javascript" | "no-javascript";

/** Where everything was drawn (PDF points, y = top edge), for the studio's layout editor. `tops`: the highest a
 *  section may start on each page (under the header). `split`: a section that carried on over a page. */
export interface Geometry {
  pages: number;
  tops: number[];
  sections: (Frame & { si: number; split?: boolean })[];
  fields: (Frame & { id: string; si: number })[];
}

// Sizes, kept small so the LC fits on three pages while staying readable.
const FORM_BOTTOM = 39;   // start a new page below this height (the footer is under it)
const BOX = 15;      // height of a one-line answer box
const LABEL = 7.5;   // question labels
const TEXT = 8.5;    // answers, options and tick-box wording
const COLS = 12;     // the page is a grid of 12 narrow columns; each question takes as many as it needs
const CGAP = 4;      // gap between columns

/** Makes the blank form, or (with values) a filled one. */
/** `geo`: filled with where everything was drawn. `whole`: no section carries on over a page (when it fits one), so
 *  every section can be pinned to one page (the studio's "Arrange by hand"). */
export async function buildPdf(t: Template, values: Values = {}, mode: Mode = "both", geo?: Geometry, whole = false): Promise<Uint8Array> {
  if (t.base) return fillBase(t, values); // an uploaded PDF: fill its own fields instead
  // Laid out once, then again with the room left at the end of the last page shared out to the paragraph boxes
  // (e.g. additional conditions) on that page, so the form ends without a blank stretch. Kept only if the page
  // count stays the same.
  // Only the boxes already on the last page grow, so nothing earlier moves.
  const first = await layoutPdf(t, values, mode, new Map(), whole);
  let done = first;
  if (first.lastLongs.length && first.spare >= 20 && !t.sections.some(s => s.frame)) {
    const each = Math.min(90, Math.floor((first.spare - 10) / first.lastLongs.length)); // ponytail: capped so one box doesn't dwarf the rest
    const second = await layoutPdf(t, values, mode, new Map(first.lastLongs.map(id => [id, each])), whole);
    if (second.pages === first.pages) done = second;
  }
  if (geo) Object.assign(geo, done.geo);
  return done.bytes;
}

async function layoutPdf(t: Template, values: Values, mode: Mode, flowExtra: Map<string, number>, keepWhole: boolean) {
  // A paragraph box sized by hand in the layout editor: its whole question is at.h tall (label 10 + box).
  const longExtra = new Map(flowExtra);
  for (const f of t.sections.flatMap(s => s.fields)) if (f.kind === "long" && f.at?.h) longExtra.set(f.id, f.at.h - 60);

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();
  const script = (code: string) => doc.context.obj({ S: "JavaScript", JS: PDFHexString.fromText(code) }); // a script, as a PDF action
  const js = mode === "no-javascript" ? undefined : script;
  doc.setTitle(safe(t.title));
  doc.setCreator("PDF Template Studio");

  // 1. Store the form's description inside the PDF.
  stamp(doc, t);

  // 2. The header: the issuer on every page (the buttons sit at its right in the JavaScript version), then on page 1
  //    the title, the form's reference, the instructions and what the red marks mean. `top` is the pen: it starts
  //    near the top of the page and moves down.
  let page: PDFPage = doc.addPage([W, H]), top = 0;
  const strip = (first: boolean) => {
    const who = safe(t.issuer ?? "").toUpperCase();
    if (who) page.drawText(who, { x: M, y: H - 22, size: first ? 9 : 7, font: bold, color: ACCENT });
    if (!first) page.drawText(safe(t.title), { x: M + (who ? bold.widthOfTextAtSize(who, 7) + 8 : 0), y: H - 22, size: 7, font, color: GREY });
    page.drawLine({ start: { x: M, y: H - 29 }, end: { x: W - M, y: H - 29 }, thickness: first ? 1.5 : 0.5, color: ACCENT });
  };
  const newPage = () => { page = doc.addPage([W, H]); strip(false); top = H - 34; };
  strip(true);
  page.drawText(safe(t.title), { x: M, y: H - 48, size: 14, font: bold, color: INK });
  if (t.formCode) page.drawText(safe(t.formCode), { x: W - M - font.widthOfTextAtSize(safe(t.formCode), 7), y: H - 47, size: 7, font, color: GREY });
  top = H - 54;
  const key = `${safe(t.note)}  * Mandatory. Boxes outlined in red must be completed; a red note under a question says when it becomes mandatory.`;
  for (const line of wrap(key, font, 7, W - 2 * M)) {
    page.drawText(line, { x: M, y: top - 7.5, size: 7, font, color: GREY });
    top -= 9;
  }
  top -= 5;
  const firstTop = top;
  const geo: Geometry = { pages: 0, tops: [], sections: [], fields: [] };
  const pageNo = () => doc.getPages().indexOf(page);

  // Box styles. A mandatory box is outlined in red (not only starred) until it is answered.
  const plain = { borderColor: INK, borderWidth: 0.75, backgroundColor: WHITE };
  const mandatory = { ...plain, borderColor: RED, borderWidth: 1.25 };
  const blocks: Blocks = new Map(); // where each question was drawn, for the red frames
  const shrink: ReturnType<typeof form.createTextField>[] = []; // boxes whose text shrinks to fit in Acrobat
  const longsOn = new Map<string, PDFPage>(); // the page each paragraph box landed on
  // Every question numbered by section, "3.1", "3.2", ..., so a question can be referred to ("see 14.3").
  const number = new Map(t.sections.flatMap((s, si) => s.fields.map((f, qi) => [f.id, `${si + 1}.${qi + 1}`] as const)));

  /**
   * 4. Lays out one question at (x, top) in width w. Draws it only when `draw` (otherwise just measures it).
   * Returns the height it takes.
   */
  function place(f: Field, x: number, w: number, draw: boolean, inline = false, lw?: number): number {
    const answer = values[f.id], required = isRequired(f, values);
    // Acrobat outlines "required" boxes in red itself. Only always-mandatory boxes get the flag: the others get the
    // red frame (red-frames.ts), which follows the tick; both would draw two red lines.
    const flag = required && !!f.required;
    const blank = answer === undefined || answer === "" || answer === false || (Array.isArray(answer) && !answer.length);
    const style = required && blank ? mandatory : plain;
    // Questions that can be switched off are see-through, so the grey "not yet" shade under them shows.
    const look = activeRules(f).length ? { ...style, backgroundColor: undefined } : style;

    // A single tick box: the box, then its label beside it.
    if (f.kind === "check") {
      const no = number.get(f.id) ?? "", noW = no ? bold.widthOfTextAtSize(no, LABEL) + 4 : 0;
      const lines = wrap(f.label, font, TEXT, w - 14 - noW);
      if (draw) {
        const box = form.createCheckBox(f.id);
        box.addToPage(page, { x, y: top - 10, width: 9, height: 9, ...look });
        tip(box, f.label);
        if (required) { // the red * after the label's first line
          if (flag) box.enableRequired();
          page.drawText("*", { x: x + 14 + noW + font.widthOfTextAtSize(lines[0] ?? "", TEXT) + 2, y: top - 8, size: 8.5, font: bold, color: RED });
        }
        if (answer === true) box.check();
        if (no) page.drawText(no, { x: x + 14, y: top - 8, size: LABEL, font: bold, color: ACCENT });
        lines.forEach((l, i) => page.drawText(l, { x: x + 14 + noW, y: top - 8 - i * 10, size: TEXT, font, color: INK }));
      }
      return Math.max(11, lines.length * 10);
    }

    // Pick one / tick any whose label and options fit on one line: "Confirmation charges: *  ( ) Applicant  ( ) Beneficiary".
    const no = number.get(f.id) ?? "", noW = no ? bold.widthOfTextAtSize(no, LABEL) + 4 : 0;
    const inlineSaid = safe(f.label).replace(/\n/g, " ");
    const inlineW = noW + font.widthOfTextAtSize(`${inlineSaid}:`, TEXT) + (required ? 8 : 0) + 10;
    const choices = f.kind === "radio" || f.kind === "checks"; // (a drop-down list has options too, but is one box)
    if (choices && inlineW + (f.options ?? []).reduce((sum, o) => sum + optionWidth(o), 0) <= w) {
      const options = f.options ?? [], ox = x + inlineW;
      if (draw) {
        if (no) page.drawText(no, { x, y: top - 9, size: LABEL, font: bold, color: ACCENT });
        blocks.set(f.id, { page, label: { x: x + noW, y: top - 9, text: `${inlineSaid}:` } });
        page.drawText(`${inlineSaid}:`, { x: x + noW, y: top - 9, size: TEXT, font, color: INK });
        if (required) page.drawText("*", { x: x + noW + font.widthOfTextAtSize(`${inlineSaid}:`, TEXT) + 2, y: top - 9, size: 8.5, font: bold, color: RED });
        const group = f.kind === "radio" ? form.createRadioGroup(f.id) : undefined;
        if (group) { tip(group, f.label); if (flag) group.enableRequired(); }
        let cx = ox;
        options.forEach((option, i) => {
          const box = { x: cx, y: top - 10.5, width: 9, height: 9, ...look };
          if (group) group.addOptionToPage(safe(option), page, box);
          else {
            const tickBox = form.createCheckBox(subId(f.id, i));
            tickBox.addToPage(page, box);
            tip(tickBox, `${f.label}: ${option}`);
            if (Array.isArray(answer) && answer.includes(option)) tickBox.check();
          }
          page.drawText(safe(option), { x: cx + 12, y: top - 9, size: TEXT, font, color: INK });
          cx += optionWidth(option);
        });
        if (group && typeof answer === "string" && options.includes(answer)) group.select(safe(answer));
        blocks.get(f.id)!.box = [ox - 3, top - 13, cx - ox - 4, 16]; // all the options, framed as one
      }
      return 13;
    }

    // A one-line box whose label is short enough: the label beside it, "Name: [          ]", as on the smart form.
    // (Only when the whole line is set this way, so a line never mixes labels beside and above their boxes.)
    const said = shown(f), labelW = lw ?? inlineLabelW(f);
    if (inline && canInline(f, w, lw)) {
      if (draw) {
        if (no) page.drawText(no, { x, y: top - 10.5, size: LABEL, font: bold, color: ACCENT });
        blocks.set(f.id, { page, label: { x: x + noW, y: top - 10.5, text: `${said}:` } });
        page.drawText(`${said}:`, { x: x + noW, y: top - 10.5, size: LABEL, font, color: INK });
        if (required) page.drawText("*", { x: x + noW + font.widthOfTextAtSize(`${said}:`, LABEL) + 2, y: top - 10.5, size: 8.5, font: bold, color: RED });
        drawBox(f, x + labelW, top - 1 - BOX, w - labelW, BOX, answer, look, flag);
      }
      return BOX + 2;
    }

    // Everything else: the label on top (with a red * if mandatory), the box(es) below.
    const labLines = said.split("\n"), labDrop = 10 + (labLines.length - 1) * 9;
    if (draw) {
      const lx = x + noW;
      if (no) page.drawText(no, { x, y: top - 7, size: LABEL, font: bold, color: ACCENT });
      blocks.set(f.id, { page, label: { x: lx, y: top - 7, text: labLines[0] ?? "" } });
      labLines.forEach((l, k) => page.drawText(l, { x: lx, y: top - 7 - k * 9, size: LABEL, font, color: INK }));
      if (required) page.drawText("*", { x: lx + font.widthOfTextAtSize(labLines[labLines.length - 1] ?? "", LABEL) + 2, y: top - 7 - (labLines.length - 1) * 9, size: 8.5, font: bold, color: RED });
    }
    let y = top - labDrop;

    // A drop-down list.
    if (f.kind === "select") {
      if (draw) drawBox(f, x, y - BOX, w, BOX, answer, look, flag);
      return labDrop + BOX;
    }

    // Pick one (radio buttons) or tick any (one tick box per option), wrapping onto more lines when needed.
    if (hasOptions(f.kind)) {
      const options = f.options ?? [];
      const group = f.kind === "radio" && draw ? form.createRadioGroup(f.id) : undefined;
      if (group) { tip(group, f.label); if (flag) group.enableRequired(); }
      let cx = x, right = x;
      options.forEach((option, i) => {
        const span = optionWidth(option);
        if (cx > x && cx + span > x + w) { cx = x; y -= 12; } // next line
        if (draw) {
          const box = { x: cx, y: y - 10.5, width: 9, height: 9, ...look };
          if (group) {
            group.addOptionToPage(safe(option), page, box);
          } else {
            const tickBox = form.createCheckBox(subId(f.id, i));
            tickBox.addToPage(page, box);
            tip(tickBox, `${f.label}: ${option}`);
            if (Array.isArray(answer) && answer.includes(option)) tickBox.check();
          }
          page.drawText(safe(option), { x: cx + 12, y: y - 9, size: TEXT, font, color: INK });
        }
        right = Math.max(right, cx + span - 10);
        cx += span;
      });
      if (group && typeof answer === "string" && options.includes(answer)) group.select(safe(answer));
      if (draw) blocks.get(f.id)!.box = [x - 3, y - 13, right - x + 6, top - 10 - y + 16]; // all the options, framed as one
      return top - y + 12;
    }

    // A date, or a text box (one line, or a paragraph).
    const h = f.kind === "long" ? 50 + (longExtra.get(f.id) ?? 0) : BOX;
    if (draw && f.kind === "long") longsOn.set(f.id, page);
    if (draw) drawBox(f, x, y - h, w, h, answer, look, flag);
    return labDrop + h;
  }

  /** The answer box itself: a drop-down list, a date, or a text box (one line or a paragraph), at (x, y) w by h. */
  function drawBox(f: Field, x: number, y: number, w: number, h: number, answer: Value | undefined, look: object, flag: boolean) {
    if (f.kind === "select") {
      const list = form.createDropdown(f.id);
      list.addOptions((f.options ?? []).map(safe));
      tip(list, f.label);
      if (flag) list.enableRequired();
      if (typeof answer === "string" && f.options?.includes(answer)) list.select(safe(answer));
      list.addToPage(page, { x, y, width: w, height: h, font, ...look });
      list.setFontSize(TEXT);
    } else if (f.kind === "date") {
      addDateLists(form, page, f.id, f.label, answer, { x, y, width: w, height: h }, font, TEXT, look, js);
    } else {
      const box = form.createTextField(f.id);
      if (f.kind === "long") box.enableMultiline();
      if (flag) box.enableRequired();
      tip(box, f.label);
      if (f.max) box.setMaxLength(f.max);
      if (typeof answer === "string" && answer) box.setText(safe(answer).slice(0, f.max));
      box.addToPage(page, { x, y, width: w, height: h, font, ...look });
      // A one-line box narrower than a full line of its text: an answer that doesn't fit is shrunk to fit, so a long
      // name or address still shows in full, on screen and printed. Here for answers already filled in; in Acrobat
      // by "auto" font size (set after the appearances are drawn, below).
      const text = f.kind === "text" && typeof answer === "string" ? safe(answer).replace(/\s+/g, " ") : "", room = w - 6;
      box.setFontSize(Math.min(TEXT, text ? TEXT * room / Math.max(room, font.widthOfTextAtSize(text, TEXT)) : TEXT));
      if (f.kind === "text" && room < font.widthOfTextAtSize("N".repeat(f.max ?? 35), TEXT)) shrink.push(box);
      if (js) box.acroField.dict.set(PDFName.of("AA"), f.format ? formatActions(doc, js, f) : swiftActions(doc, js)); // Acrobat: refuse wrong keys
    }
  }
  const optionWidth = (option: string) => 12 + font.widthOfTextAtSize(safe(option), TEXT) + 10;
  // The label as shown: the question's full wording, as on the bank's form.
  const maxLineW = (text: string, size: number, f = font) => Math.max(0, ...text.split("\n").map(l => f.widthOfTextAtSize(l, size)));
  const shown = (f: Field) => safe(f.label);
  // A label beside its box ("Name: [   ]"), and whether a question can be set that way at width w.
  const inlineLabelW = (f: Field) => (number.has(f.id) ? bold.widthOfTextAtSize(number.get(f.id)!, LABEL) + 4 : 0) + maxLineW(`${shown(f)}:`, LABEL) + (f.required || f.requiredIf ? 7 : 0) + 6;
  const canInline = (f: Field, w: number, lw = inlineLabelW(f)) =>
    !shown(f).includes("\n") &&
    (f.kind === "text" || f.kind === "date" || f.kind === "select") && (f.max ?? 35) <= 70 && // a very long line keeps its full width
    lw <= w * 0.65 && w - lw >= Math.min(boxNeed(f), 110);
  /** How wide a question's box(es) need to be. */
  const boxNeed = (f: Field) =>
    f.kind === "long" ? Infinity :
    f.kind === "check" ? 0 :
    f.kind === "date" ? 96 :
    f.kind === "select" ? Math.max(...(f.options ?? []).map(o => font.widthOfTextAtSize(safe(o), TEXT))) + 24 :
    hasOptions(f.kind) ? (f.options ?? []).reduce((sum, o) => sum + optionWidth(o), 0) :
    f.format === "number" || (f.max ?? 99) <= 3 ? 40 :
    (f.max ?? 35) <= 20 ? 100 : (f.max ?? 35) <= 35 ? 165 : (f.max ?? 0) <= 70 ? 330 : Infinity;

  // 3. The sections, on a grid of 12 narrow columns. Each question takes the width it needs: a little for a number,
  //    a date or a currency, a third of the page for a 35-character name or address line (room for the whole line),
  //    more for long text or many options. Questions fill a line left to
  //    right; a tick box, or a question that other questions depend on ("Drafts at", "Shipment from"), starts a new line,
  //    so it sits with the boxes it switches on, as on the bank's own form.
  const colW = (W - 2 * M - (COLS - 1) * CGAP) / COLS;
  const spanWidth = (n: number) => n * colW + (n - 1) * CGAP;
  const triggers = new Set(t.sections.flatMap(s => s.fields).flatMap(f => [...(f.requiredIf ?? []), ...(f.activeIf ?? [])]).map(r => r.field));
  const span = (f: Field, above = false) => {
    const label = maxLineW(safe(f.label), f.kind === "check" ? TEXT : LABEL) + (f.kind === "check" ? 16 : 10) + 18; // + its number
    const box = boxNeed(f);
    // A tick box that switches on other boxes takes at least a third of the line, so the boxes after it line up
    // from one row to the next (originals, copies, ...).
    const least = f.kind === "check" && triggers.has(f.id) ? COLS / 3 : 1;
    const need = f.kind === "radio" || f.kind === "checks" ? label + box + 12 : // options sit beside their label when they fit
      f.kind === "long" || above ? Math.max(label, box) : Math.max(label, Math.min(inlineLabelW(f) + box, label + box));
    for (let n = least; n < COLS; n++) if (spanWidth(n) >= need) return n;
    return COLS;
  };

  // Each section is a ruled box, like the panels on the bank's smart form: an outline, a grey heading band with a
  // rule under it, and a light line between its rows. `Area` is where a section's box goes: its left edge, its
  // width and how many grid columns its content has (12 = the full page, 6 = half).
  // `grid` (a section's `cols`): its questions sit in that many equal columns instead, with `lws` the label width
  // of each column, so the boxes of a column line up from row to row.
  type Area = { x: number; w: number; cols: number; grid?: number; lws?: number[] };
  const PAD = 6;           // inside the box, around the questions
  const BAND = 13;         // the heading band
  const SECTION_GAP = 5;   // between boxes
  const inner = (a: Area) => { const w = a.w - 2 * PAD, cw = (w - (a.cols - 1) * CGAP) / a.cols; return { x: a.x + PAD, w, sw: (n: number) => n * cw + (n - 1) * CGAP }; };
  // A tick box sits on a line of its own, and the questions it switches on (and theirs, in turn) are indented under
  // it, like the smart form: "[ ] Confirmation required" then, indented, "Confirmation charges: ( ) Applicant ...".
  const byId = new Map(t.sections.flatMap(s => s.fields).map(f => [f.id, f]));
  const under = (f: Field, seen = new Set<string>()): boolean => [...(f.requiredIf ?? []), ...(f.activeIf ?? [])].some(r => {
    const p = byId.get(r.field);
    if (!p || seen.has(p.id)) return false;
    seen.add(p.id);
    return p.kind === "check" || under(p, seen);
  });
  const INDENT = 14;
  const lines = (fields: Field[], a: Area) => {
    const rows: Field[][] = [], cols = a.cols;
    if (a.grid) { // an even grid: `grid` questions a line, a paragraph box on a line of its own
      for (const f of fields) {
        const row = rows[rows.length - 1];
        if (!row || row.length >= a.grid || f.kind === "long" || row[0].kind === "long") rows.push([]);
        rows[rows.length - 1].push(f);
      }
      return rows;
    }
    let used = cols, last: Field | undefined;
    for (const f of fields) {
      const n = Math.min(cols, span(f));
      if (used + n > cols || triggers.has(f.id) || f.kind === "check" || last?.kind === "check" || (last && under(last) !== under(f))) { rows.push([]); used = 0; }
      rows[rows.length - 1].push(f);
      used += n;
      last = f;
    }
    return rows;
  };
  // Columns left over at the end of a line go to its text boxes and lists (not dates or numbers, which keep their
  // own short width), shared out evenly, so most lines end on the box's right edge.
  const layout = (row: Field[], area: Area): { f: Field; x: number; w: number; lw?: number }[] => {
    if (area.grid) {
      const { x: x0, w } = inner(area), cw = (w - (area.grid - 1) * CGAP) / area.grid;
      return row.map((f, i) => f.kind === "long" ? { f, x: x0, w } : { f, x: x0 + i * (cw + CGAP), w: cw, lw: area.lws?.[i] });
    }
    const a = under(row[0]) ? { ...area, x: area.x + INDENT, w: area.w - INDENT } : area; // indented under its tick box
    const { x: x0, sw } = inner(a);
    const n = row.map(f => Math.min(a.cols, span(f)));
    const grow = row.map(f => f.kind === "long" || f.kind === "select" || (f.kind === "text" && f.format !== "number" && (f.max ?? 99) > 3));
    let k = grow.filter(Boolean).length, spare = a.cols - n.reduce((p, q) => p + q, 0), x = x0;
    if (k) row.forEach((_, i) => { if (grow[i]) { const add = Math.ceil(spare / k--); n[i] += add; spare -= add; } });
    return row.map((f, i) => { const w = sw(n[i]), at = x; x += w + CGAP; return { f, x: at, w }; });
  };
  // A line's labels go beside their boxes when every question on it can be set that way.
  const inlineRow = (row: Field[], a: Area) => layout(row, a).every(c => c.f.kind === "radio" || c.f.kind === "checks" || canInline(c.f, c.w, c.lw));
  const rowHeight = (row: Field[], a: Area) => { const inl = inlineRow(row, a); return Math.max(...layout(row, a).map(c => place(c.f, c.x, c.w, false, inl, c.lw))); };
  /** A section's area with its grid: the widest label of each column (labels go above when they'd take too much room). */
  const areaFor = (s: Section, a: Area): Area => {
    if (!s.cols || a.grid) return a;
    const grid = Math.max(1, Math.min(4, Math.round(s.cols))), cw = (inner(a).w - (grid - 1) * CGAP) / grid;
    const lws = Array.from({ length: grid }, () => 0);
    for (const row of lines(s.fields.filter(f => !f.at), { ...a, grid }))
      row.forEach((f, i) => { if (f.kind !== "long") lws[i] = Math.max(lws[i], inlineLabelW(f)); });
    return { ...a, grid, lws: lws.map(n => (n <= cw * 0.5 ? n : Infinity)) }; // Infinity: that column's labels go above
  };
  // Questions placed by hand (Field.at): each at its own spot; the box grows to hold them.
  const spotHeight = (f: Field, a: Area) => place(f, a.x + f.at!.x, f.at!.w, false, canInline(f, f.at!.w));
  const placedLow = (s: Section, a: Area, head: number) =>
    s.fields.reduce((low, f) => (f.at ? Math.max(low, f.at.y + spotHeight(f, a) + 4) : low), head);
  const SIGN = 46; // the signature, date and stamp lines
  const noteOf = (s: Section, a: Area) => (s.note ? wrap(s.note, font, 7.5, inner(a).w) : []);
  const sectionHeight = (s: Section, area: Area) => {
    const a = areaFor(s, area), note = noteOf(s, a), head = BAND + 4 + note.length * 9 + (note.length ? 4 : 0);
    return placedLow(s, a, head) + lines(s.fields.filter(f => !f.at), a).reduce((sum, r) => sum + rowHeight(r, a) + 4, 0) + (s.signoff ? SIGN : 0) + 1;
  };

  /** Draws one section's box at (a.x, top). `breaks`: may continue on a new page between rows. */
  function drawSection(s: Section, si: number, area: Area, breaks: boolean, bottom?: number) {
    const a = areaFor(s, area);
    const rows = lines(s.fields.filter(f => !f.at), a), note = noteOf(s, a), whole = sectionHeight(s, a), { x: cx, w: cw } = inner(a);
    // On a new page if not even its first row fits. The sign-off and the bank's panel are kept whole on one page.
    const keep = s.signoff || s.bankOnly || (keepWhole && whole <= H - 34 - FORM_BOTTOM);
    if (breaks && top - (keep ? whole : BAND + 12 + (rows[0] ? rowHeight(rows[0], a) : 0)) < FORM_BOTTOM) newPage();
    let boxTop = top;
    const start = top, startPage = page;
    const outline = () => page.drawRectangle({ x: a.x, y: top, width: a.w, height: boxTop - top, borderColor: INK, borderWidth: 0.6 });
    const fill = bottom !== undefined ? Math.max(whole, top - bottom) : whole;
    if (s.bankOnly) page.drawRectangle({ x: a.x, y: top - fill, width: a.w, height: fill, color: rgb(0.95, 0.95, 0.95) }); // the bank's panel is shaded
    // The heading band: "3   APPLICANT" in black on grey, shrunk a little if it's too long for the box.
    page.drawRectangle({ x: a.x, y: top - BAND, width: a.w, height: BAND, color: TINT });
    page.drawLine({ start: { x: a.x, y: top - BAND }, end: { x: a.x + a.w, y: top - BAND }, thickness: 0.6, color: INK });
    const heading = safe(`${si + 1}   ${s.title.toUpperCase()}${s.bankOnly ? "  (to be completed by the Bank)" : ""}`);
    page.drawText(heading, { x: a.x + PAD, y: top - 9.3, size: Math.min(7.5, 7.5 * (a.w - 2 * PAD) / bold.widthOfTextAtSize(heading, 7.5)), font: bold, color: INK });
    top -= BAND + 4;
    for (const line of note) { page.drawText(line, { x: cx, y: top - 7.5, size: 7.5, font, color: INK }); top -= 9; }
    if (note.length) top -= 4;
    const placed = s.fields.filter(f => f.at);
    if (placed.length) {
      const low = placedLow(s, a, start - top);
      for (const f of placed) {
        top = start - f.at!.y;
        const x = a.x + f.at!.x, h = place(f, x, f.at!.w, true, canInline(f, f.at!.w));
        geo.fields.push({ id: f.id, si, page: pageNo(), x, y: top, w: f.at!.w, h });
      }
      top = start - low;
    }
    rows.forEach((row, i) => {
      const h = rowHeight(row, a);
      if (breaks && top - h < FORM_BOTTOM) { top -= 1; outline(); newPage(); boxTop = top; top -= 5; } // the box carries on over the page
      if (i > 0 || placed.length) page.drawLine({ start: { x: cx, y: top + 3 }, end: { x: cx + cw, y: top + 3 }, thickness: 0.4, color: RULE }); // between rows
      const inl = inlineRow(row, a);
      for (const c of layout(row, a)) {
        const fh = place(c.f, c.x, c.w, true, inl, c.lw);
        geo.fields.push({ id: c.f.id, si, page: pageNo(), x: c.x, y: top, w: c.w, h: fh });
      }
      top -= h + 4;
    });
    // Signature, date and company stamp: lines to sign on paper after printing.
    if (s.signoff) {
      const line = (x: number, w: number, label: string) => {
        page.drawLine({ start: { x, y: top - 28 }, end: { x: x + w, y: top - 28 }, thickness: 0.75, color: INK });
        page.drawText(label, { x, y: top - 36, size: 7, font, color: GREY });
      };
      line(cx, 190, "Authorised signature(s)");
      line(cx + 210, 110, "Date");
      page.drawRectangle({ x: cx + cw - 150, y: top - 43, width: 150, height: 41, borderColor: INK, borderWidth: 0.75, borderDashArray: [2, 2] });
      page.drawText("Company stamp", { x: cx + cw - 146, y: top - 39, size: 7, font, color: GREY });
      top -= SIGN;
    }
    top -= 1;
    if (bottom !== undefined) top = Math.min(top, bottom); // as tall as the panel beside it
    outline();
    geo.sections.push(page === startPage
      ? { si, page: pageNo(), x: a.x, y: start, w: a.w, h: start - top }
      : { si, page: doc.getPages().indexOf(startPage), x: a.x, y: start, w: a.w, h: start - FORM_BOTTOM, split: true });
    top -= SECTION_GAP;
  }

  // Two columns where it fits, without changing the order: two sections that follow each other and both work at
  // half width (no paragraph boxes; every box, option and heading fits half the page) sit side by side, the first
  // on the left, like the panels on the bank's smart form. Everything else takes the full width, in order.
  const FULL: Area = { x: M, w: W - 2 * M, cols: COLS };
  const halfW = (W - 2 * M - SECTION_GAP) / 2;
  const LEFT: Area = { x: M, w: halfW, cols: COLS / 2 }, RIGHT: Area = { ...LEFT, x: M + halfW + SECTION_GAP };
  const halfOK = (s: Section) => !s.note && !s.signoff &&
    bold.widthOfTextAtSize(`${s.title.toUpperCase()}`, 6) + 30 < halfW &&
    s.fields.every(f => f.kind !== "long" && (hasOptions(f.kind) ? (f.options ?? []).every(o => optionWidth(o) < inner(LEFT).w) : f.kind === "check" || span(f, true) <= COLS / 2)) &&
    sectionHeight(s, LEFT) < 300;
  // Sections placed by hand (the layout editor) go exactly where they were put; the rest flow on after them.
  const placedSections = t.sections.some(s => s.frame);
  if (placedSections) {
    const pages = [page];
    const n = Math.max(t.pages ?? 1, ...t.sections.map(s => (s.frame ? s.frame.page + 1 : 1)));
    while (pages.length < n) { newPage(); pages.push(page); }
    // Top to bottom on each page. A section that grew (more questions) pushes the ones under it down, so they never overlap.
    const order = t.sections.map((s, si) => ({ s, si, f: s.frame! })).filter(x => x.f).sort((a, b) => a.f.page - b.f.page || b.f.y - a.f.y);
    for (const { s, si, f } of order) {
      const cols = Math.max(2, Math.min(COLS, Math.round(COLS * (f.w + CGAP) / (W - 2 * M + CGAP))));
      const above = geo.sections.filter(g => g.page === f.page && g.x < f.x + f.w - 1 && f.x < g.x + g.w - 1 && g.y >= f.y);
      const y = Math.min(f.y, ...above.map(g => g.y - g.h - SECTION_GAP));
      page = pages[f.page];
      top = y;
      drawSection(s, si, { x: f.x, w: f.w, cols }, false, f.h ? y - f.h : undefined);
    }
    page = pages[n - 1];
    top = Math.min(n > 1 ? H - 34 : firstTop, ...geo.sections.filter(g => g.page === n - 1).map(g => g.y - g.h - SECTION_GAP));
  }
  const flow = t.sections.map((_, si) => si).filter(si => !t.sections[si].frame);
  for (let k = 0; k < flow.length; k++) {
    const si = flow[k], a = t.sections[si], b = flow[k + 1] === si + 1 ? t.sections[si + 1] : undefined;
    // Side by side only when they're of similar height, so the shorter doesn't leave a big hole under it.
    const ha = b ? sectionHeight(a, LEFT) : 0, hb = b ? sectionHeight(b, RIGHT) : 0;
    if (!(b && halfOK(a) && halfOK(b) && Math.min(ha, hb) >= 0.45 * Math.max(ha, hb))) { drawSection(a, si, FULL, true); continue; }
    const h = Math.max(ha, hb) + SECTION_GAP;
    // The pair doesn't fit the rest of the page, but the first fits full width: it goes there (order unchanged),
    // and the next section carries on from it.
    if (top - h < FORM_BOTTOM && top - sectionHeight(a, FULL) - SECTION_GAP >= FORM_BOTTOM) { drawSection(a, si, FULL, true); continue; }
    if (top - h < FORM_BOTTOM) newPage();
    // Both panels drawn to the same height, so a row of panels ends on one line.
    const start = top, bottom = start - Math.max(ha, hb);
    drawSection(a, si, LEFT, false, bottom);
    top = start;
    drawSection(b, si + 1, RIGHT, false, bottom);
    k++;
  }

  // 5. JavaScript version: a last page for the QR code of the answers ("Confirm & Print Form" prints it with the form).
  const formLast = page;
  geo.pages = doc.getPageCount();
  geo.tops = doc.getPages().map((_, i) => (i ? H - 34 : firstTop));
  let qr: { page: PDFPage; x: number; y: number; size: number; button: { x: number; y: number } } | undefined;
  if (mode === "javascript" && js) {
    page = doc.addPage([W, H]); strip(false);
    page.drawText("APPLICATION QR CODE (FOR BANK USE)", { x: M, y: H - 56, size: 11, font: bold, color: INK });
    let y = H - 70;
    for (const line of wrap("When the form is filled in, press Generate QR Code (under the code), then Print Form. The Bank scans the code to read the application (all the answers, as JSON). Do not write on or fold the code.", font, 8, W - 2 * M)) {
      page.drawText(line, { x: M, y, size: 8, font, color: GREY }); y -= 10;
    }
    const size = 450; // the code fills this square; Generate QR Code and Print Form go under it, at the end of the form
    qr = { page, x: (W - size) / 2, y: y - 14 - size, size, button: { x: (W - 312) / 2, y: y - 14 - size - 52 } };
    page.drawRectangle({ x: qr.x, y: qr.y, width: size, height: size, borderColor: RULE, borderWidth: 0.5 });
    const code = safe(t.formCode ?? t.title);
    page.drawText(code, { x: (W - font.widthOfTextAtSize(code, 7)) / 2, y: qr.y - 14, size: 7, font, color: GREY });
  }

  // 6. Footers: the title, and "Page x of y".
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: 36 }, end: { x: W - M, y: 36 }, thickness: 0.5, color: RULE });
    p.drawText(safe(t.formCode ?? t.title), { x: M, y: 24, size: 7, font, color: GREY });
    const n = `Page ${i + 1} of ${pages.length}`;
    p.drawText(n, { x: W - M - font.widthOfTextAtSize(n, 7.5), y: 24, size: 7.5, font, color: GREY });
    // "< Previous page" / "Next page >": plain PDF links, so they work in every viewer, JavaScript on or off.
    const link = (text: string, to: PDFPage, x: number) => {
      const w = bold.widthOfTextAtSize(text, 7.5);
      p.drawText(text, { x, y: 23.5, size: 7.5, font: bold, color: ACCENT });
      const annot = doc.context.register(doc.context.obj({
        Type: "Annot", Subtype: "Link", Rect: [x - 4, 18, x + w + 4, 34], Border: [0, 0, 0],
        A: { S: "GoTo", D: [to.ref, PDFName.of("XYZ"), null, null, null] },
      }));
      p.node.addAnnot(annot);
    };
    if (i > 0) link("< Previous page", pages[i - 1], W / 2 - 90);
    if (i < pages.length - 1) link("Next page >", pages[i + 1], W / 2 + 20);
  });

  // 7. Conditional highlighting without JavaScript, then the checks for when Acrobat runs JavaScript.
  if (mode !== "javascript") addRedFrames(doc, form, t, values, { blocks, font });
  // "Check form" and "Reset form" at the top right of every page.
  if (js && t.sections.some(s => s.fields.some(f => f.required || f.requiredIf)))
    addChecks(doc, form, pages[0], font, t, js, undefined, pages, qr);
  // JavaScript version: "Reset form" goes back to the answers the form started with (e.g. Full Swift), not blank.
  if (mode === "javascript") for (const f of form.getFields()) {
    const v = f.acroField.dict.get(PDFName.of("V"));
    if (v) f.acroField.dict.set(PDFName.of("DV"), v);
  }
  form.updateFieldAppearances(font);
  // Font size 0 = Acrobat sizes the text to fit as it is typed. Set in the dictionaries directly, after the
  // appearances are drawn, so pdf-lib keeps the 8 pt look for the box as it is now.
  for (const box of shrink)
    for (const d of [box.acroField.dict, ...box.acroField.getWidgets().map(w => w.dict)]) {
      const da = d.lookup(PDFName.of("DA"));
      if (da instanceof PDFString) d.set(PDFName.of("DA"), PDFString.of(da.asString().replace(/[\d.]+ Tf/, "0 Tf")));
    }
  // The QR rows draw with ZapfDingbats (/ZaDb, set on the field): drop the widget's own font setting, which the
  // appearance update above rewrote to Helvetica.
  for (const f of form.getFields()) if (/^__qr_\d+$/.test(f.getName())) for (const w of f.acroField.getWidgets()) w.dict.delete(PDFName.of("DA"));
  finishForm(doc, font);
  const last = formLast; // the form's own last page (not the QR code page), for sharing out its spare room
  return { geo, bytes: await doc.save(), pages: doc.getPageCount(), spare: top - FORM_BOTTOM, lastLongs: [...longsOn].filter(([, p]) => p === last).map(([id]) => id) };
}


// ===== from src/form/read.ts ====================================================================================

// READING A FILLED PDF BACK
// Opens the PDF, reads every field's value by its name, and reads the form description stored inside the PDF
// (stored-template.ts). Together that gives every answer with its question, section and mandatory flag.
// Exact: it reads what was typed into the fields, not an image of the page.

/** Reads every answer from a filled PDF form, with the question it belongs to. */
export async function extractPdf(bytes: Uint8Array | ArrayBuffer): Promise<Extracted> {
  return extractFields(await PDFDocument.load(bytes, { ignoreEncryption: true }));
}

export async function extractFields(doc: PDFDocument): Promise<Extracted> {
  // 1. Every field's value, by field name.
  const raw = new Map<string, Value>();      // field name -> value
  const tips = new Map<string, string>();    // field name -> tooltip (used as the label for PDFs made elsewhere)
  const shown = new Set<string>();           // fields that aren't hidden
  for (const f of doc.getForm().getFields()) {
    const name = f.getName();
    if (f instanceof PDFButton || name.startsWith("__") || name.endsWith("__ring")) continue; // the built-in checks, not answers
    const value: Value =
      f instanceof PDFTextField ? f.getText() ?? "" :
      f instanceof PDFRadioGroup ? f.getSelected() ?? "" :
      f instanceof PDFCheckBox ? f.isChecked() :
      f instanceof PDFDropdown || f instanceof PDFOptionList ? f.getSelected().join(", ").trim() :
      "";
    raw.set(name, value);
    const flags = (f.acroField.getWidgets()[0]?.dict.lookup(PDFName.of("F")) as PDFNumber | undefined)?.asNumber() ?? 0;
    if (!(flags & 2)) shown.add(name); // 2 = hidden
    tips.set(name, text(f.acroField.dict.lookup(PDFName.of("TU"))) ?? name);
  }

  // 2. The form description stored inside the PDF, if it is one of ours.
  let template: Template | undefined;
  try { const json = stamped(doc); if (json) template = JSON.parse(json); } catch { /* not one of ours */ }

  // 3. One row per question.
  const rows: Row[] = [], data: Values = {};
  // Our form, but with no fields left: it was printed or "Saved as PDF". Nothing to read (the caller says why).
  if (template && !raw.size) return { template, rows, data };
  if (template) {
    const fields: Field[] = []; // (a repeating group: only the rows that were shown are read, and its count; src/repeat.ts)
    for (const s of expandRepeat(template).sections) for (const f of s.fields) {
      const g = s.repeatOf;
      if (f.auto && g) { data[f.id] = String(Math.min(g.max, Math.max(g.min, Math.floor(Number(raw.get(f.id) ?? g.min)) || g.min))); continue; }
      if (f.row && g && f.row > Number(data[rowsId(g)])) continue;
      fields.push(f);
      rows.push({ section: s.title, id: f.id, label: f.row ? f.ask ?? f.label : f.label, value: answerOf(f, raw, shown) });
      data[f.id] = rows[rows.length - 1].value;
    }
    // Mandatory or not depends on other answers, so judge once all are read.
    rows.forEach((r, i) => { if (isRequired(fields[i], data)) r.required = true; });
  } else {
    // A form made elsewhere: each field's tooltip is its label.
    for (const [id, value] of raw) { rows.push({ section: "", id, label: tips.get(id)!, value }); data[id] = value; }
  }
  return { template, rows, data };
}

/** One question's answer from the raw field values. */
function answerOf(f: Field, raw: Map<string, Value>, shown: Set<string>): Value {
  // "Tick any": the options whose tick box is ticked.
  if (f.kind === "checks") return (f.options ?? []).filter((_, i) => raw.get(subId(f.id, i)) === true);
  // A date: from the drop-down list (or the older three lists), unless Acrobat showed the calendar box instead.
  const calendarShown = raw.has(f.id) && shown.has(f.id);
  if (f.kind === "date" && !calendarShown && (raw.has(dateIds(f.id)[0]) || raw.has(`${f.id}__dd`))) {
    const names = raw.has(dateIds(f.id)[0]) ? dateIds(f.id) : ["dd", "mm", "yyyy"].map(p => `${f.id}__${p}`);
    return joinDate(names.map(n => String(raw.get(n) ?? "")));
  }
  // Anything else: the field's own value.
  return raw.get(f.id) ?? (f.kind === "check" ? false : "");
}


// ===== from src/form/upload.ts ==================================================================================

// USING A PDF MADE ELSEWHERE (the studio's "Upload your PDF template")
//   importPdf: turns an existing PDF into a form description. A fillable PDF keeps its own fields; a printed-style
//              PDF gets a field added over each blank (____ or ☐).
//   fillBase:  fills such an uploaded PDF's own fields, keeping its own layout.

/** Bytes to base64 text and back (the uploaded PDF is kept inside the form description as text). */
export const toB64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** A field name as words: "txtApplicantName" becomes "Applicant Name". */
const words = (name: string) => {
  const s = name.split(".").pop()!.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Fills the fields of an uploaded PDF, keeping its own layout. */
export async function fillBase(t: Template, values: Values): Promise<Uint8Array> {
  const doc = await PDFDocument.load(fromB64(t.base!), { ignoreEncryption: true });
  const form = doc.getForm();
  for (const f of t.sections.flatMap(s => s.fields)) {
    const field = form.getFieldMaybe(f.id), v = values[f.id];
    if (!field) continue;
    tip(field, f.label);
    if (field instanceof PDFTextField) field.setText(typeof v === "string" && v ? safe(v) : undefined);
    else if (field instanceof PDFCheckBox) { if (v === true) field.check(); else field.uncheck(); }
    else if (field instanceof PDFRadioGroup) { if (typeof v === "string" && field.getOptions().includes(v)) field.select(v); else field.clear(); }
    else if (field instanceof PDFDropdown || field instanceof PDFOptionList) { if (typeof v === "string" && v) field.select(v); else field.clear(); }
  }
  stamp(doc, t);
  form.updateFieldAppearances(await doc.embedFont(StandardFonts.Helvetica));
  return doc.save();
}

export interface Imported { template: Template; values: Values; found: "fields" | "blanks" | "none" }
type Blank = { page: number; label: string; kind: "text" | "check"; x: number; y: number; w: number; h: number };

/**
 * Turns an existing PDF into a form description. A fillable PDF keeps its fields; a printed-style PDF gets a
 * field added over each blank found by `findBlanks`. Answers already in it come back as `values`.
 */
export async function importPdf(bytes: Uint8Array, name: string, findBlanks: () => Promise<Blank[]>): Promise<Imported> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const title = doc.getTitle()?.trim() || words(name.replace(/\.pdf$/i, ""));
  const embedded = stamped(doc);
  const form = doc.getForm();

  // No fields at all: add one over each blank (____ or ☐) found in the page text.
  let found: Imported["found"] = "fields";
  if (!form.getFields().length) {
    const blanks = await findBlanks();
    found = blanks.length ? "blanks" : "none";
    const font = await doc.embedFont(StandardFonts.Helvetica), pages = doc.getPages(), used = new Set<string>();
    for (const b of blanks) {
      let id = slug(b.label), n = 2;
      while (used.has(id)) id = `${slug(b.label)}_${n++}`;
      used.add(id);
      const box = { x: b.x, y: b.y, width: b.w, height: b.h, backgroundColor: undefined, borderWidth: 0 };
      const f = b.kind === "check" ? form.createCheckBox(id) : form.createTextField(id);
      if (f instanceof PDFTextField) { f.addToPage(pages[b.page - 1], { ...box, font }); f.setFontSize(0); }
      else f.addToPage(pages[b.page - 1], box);
      tip(f, b.label);
    }
  }
  const data = (await extractFields(doc)).data as Values;

  // One section per page, questions in reading order (top to bottom, left to right).
  const pageOf = new Map(doc.getPages().map((p, i) => [p.ref.toString(), i + 1]));
  const sections = new Map<number, Field[]>();
  const placed = form.getFields().map(f => {
    const w = f.acroField.getWidgets()[0], r = w?.getRectangle() ?? { x: 0, y: 0 };
    return { f, page: pageOf.get(w?.P()?.toString() ?? "") ?? 1, x: r.x, y: r.y };
  }).sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  for (const { f, page } of placed) {
    const id = f.getName();
    const field: Field =
      f instanceof PDFCheckBox ? { id, label: "", kind: "check" } :
      f instanceof PDFRadioGroup ? { id, label: "", kind: "radio", options: f.getOptions() } :
      f instanceof PDFDropdown || f instanceof PDFOptionList ? { id, label: "", kind: "select", options: f.getOptions() } :
      { id, label: "", kind: f instanceof PDFTextField && f.isMultiline() ? "long" : "text" };
    field.label = text(f.acroField.dict.lookup(PDFName.of("TU"))) ?? words(id);
    if (f.isRequired()) field.required = true;
    sections.set(page, [...sections.get(page) ?? [], field]);
    // Clear the answers so the form starts blank; they come back as `values`.
    if (f instanceof PDFTextField) f.setText(undefined);
    else if (f instanceof PDFCheckBox) f.uncheck();
    else if (f instanceof PDFRadioGroup || f instanceof PDFDropdown || f instanceof PDFOptionList) f.clear();
  }
  let template: Template = { title, note: "", sections: [...sections].map(([p, fields]) => ({ title: `Page ${p}`, fields })) };

  // Made by this app: reopen the drawn layout. Uploaded before: keep its edited questions and sections.
  try {
    const e = embedded ? JSON.parse(embedded) as Template & { uploaded?: boolean } : undefined;
    if (e && !e.uploaded) return { template: { title: e.title, note: e.note, sections: e.sections }, values: data, found };
    if (e) template = { title: e.title, note: e.note, sections: e.sections };
  } catch { /* use what was found */ }
  template.base = toB64(await doc.save());
  return { template, values: data, found };
}


// ===== from src/smartform/text.ts ===============================================================================

// Small helpers the PDF builders share: numbers and text the way lc-form's layout.py writes them into a PDF.

/** A number in a drawing command: at most 4 decimals, no trailing zeros (12.5, not 12.5000). layout.py fmt. */
export const fmt = (n: number) => n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
/** A number stored in a PDF object: whole numbers as integers, others rounded to 4 decimals. layout.py num. */
export const num = (n: number) => (Number.isInteger(n) ? n : Math.round(n * 1e4) / 1e4);
/** A colour as drawing-command text, e.g. "0.8 0 0". */
export const rgbText = (c: RGB) => c.map(fmt).join(" ");
/** Text inside a drawing command, with ( ) and backslash escaped. */
export const pdfString = (s: string) => s.replace(/[\\()]/g, "\\$&");
/** JSON as JavaScript writes it (what lc-form's js_json gives): no spaces, non-ASCII kept. */
export const jsJson = (v: unknown) => JSON.stringify(v).replace(new RegExp(`[${lay.CJK_CLASS}]`, "g"), c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")); // (Acrobat scripts stay ASCII: Chinese goes in as \u escapes; Latin-1 is kept as before)
/** Replaces every occurrence of a piece of text (Python's str.replace; JS replace would read "$" in the new text). */
/** Fills __KEY__ placeholders in ONE pass: inserted text is never scanned again (a label that says "__FORM__" stays a label). */
export const fill = (s: string, values: Record<string, string>) => s.replace(/__([A-Z]+)__/g, (m, k: string) => (Object.hasOwn(values, k) ? values[k] : m));
export const replaceAll = (s: string, from: string, to: string) => s.split(from).join(to);

/** Text as bytes for a page's drawing (Python's cp1252 with "replace"): the Euro sign is 0x80, what it can't draw is "?". */
export function cp1252(s: string): Uint8Array {
  return Uint8Array.from(s, ch => {
    const c = ch.charCodeAt(0);
    return c < 0x80 || (c >= 0xa0 && c <= 0xff) ? c : c === 0x20ac ? 0x80 : 0x3f;
  });
}
/** Text as bytes for a box's look (Python's latin-1 with "replace"). */
export const latin1 = (s: string): Uint8Array => Uint8Array.from(s, ch => (ch.charCodeAt(0) <= 0xff ? ch.charCodeAt(0) : 0x3f));


// ===== from src/smartform/rules.ts ==============================================================================

// STEP 2's TEXT: the rules table and the document script, filled in for one form (lc-form pdf_writer.py: rules_table,
// dependency_index, document_script, script). The script texts themselves are src/smartform/js/*.js (acrobat-js.ts imports them as text).

// Acrobat stops reading the whole form script at the first character it does not expect, so scripts must be plain ASCII (pdf_writer.py).
for (const [name, text] of [["DOCUMENT_JS", DOCUMENT_JS], ["PIPE_JS", PIPE_JS], ...Object.entries(BUTTON_JS)])
  if (/[^\n\t\x20-\x7e]/.test(text)) throw new Error(`The script ${name} has characters that break Acrobat: fix it in src/smartform/js`);

/** A script ("document", or a button's name such as "check-form") with its __PLACEHOLDERS__ filled in. */
export function script(name: string, values: Record<string, string> = {}): string {
  let text = name === "document" ? DOCUMENT_JS : BUTTON_JS[name];
  if (text === undefined) throw new Error(`no script called ${name}`);
  return fill(text, values);
}

type Item = Record<string, unknown> & { kind: string; label: string; options?: string[] };
export type RulesTable = Record<string, Item>;

/** What the rules engine needs to know about each question, in form order (so Check form lists problems top to bottom). */
export function rulesTable(form: Template): RulesTable {
  form = expandRepeat(form);
  const questions = form.sections.flatMap(s => s.fields), byId = new Map(questions.map(q => [q.id, q]));
  const asList = (rules: Rule[]) => rules.map(r => [r.field, r.values.map(lay.safe), r.not ? 1 : 0]);
  const table: RulesTable = {}, order: string[] = [];
  const entry = (q: Field) => {
    if (!table[q.id]) {
      table[q.id] = { kind: q.kind, label: lay.safe(q.ask ?? q.label) };
      if (q.kind === "checks") table[q.id].options = (q.options ?? []).map(lay.safe);
    }
    return table[q.id];
  };
  const look = (rules: Rule[]) => { for (const r of rules) { const other = byId.get(r.field); if (other) entry(other); } };

  for (const q of questions.filter(q => q.required || q.requiredIf?.length)) { // mandatory questions
    const item = entry(q);
    item.hasRule = 1;
    if (q.required) item.always = 1;
    if (q.requiredIf?.length) item.requiredIf = asList(q.requiredIf);
    look(q.requiredIf ?? []); // ... and the questions their rules look at
  }
  for (const q of questions.filter(q => activeRules(q).length)) { // questions that are locked until switched on
    entry(q).activeIf = asList(activeRules(q));
    look(activeRules(q));
  }
  for (const q of questions.filter(q => q.showIf?.length)) { // questions hidden until shown (their label is a read-only box "<id>__lab")
    const item = entry(q);
    item.showIf = asList(q.showIf!);
    if (q.kind === "radio" || q.kind === "checks") item.lab = (q.options ?? []).length + 1; // the label, then each choice's words
    else if (q.label) item.lab = 1;
    look(q.showIf!);
  }
  for (const q of questions.filter(q => q.line)) entry(q).underlined = 1; // drawn as a line to write on
  if (isFixed(form)) for (const q of questions.filter(q => !q.line && ["text", "long", "date", "select"].includes(q.kind))) entry(q).tint = 1; // a copied form's pale-blue boxes
  for (const q of questions.filter(q => q.move?.when.length)) { entry(q).move = [asList(q.move!.when), q.move!.dy]; look(q.move!.when); }
  for (const q of questions.filter(q => q.set?.length)) { // "Fill in with ..."
    const item = entry(q);
    // [conditions, words, only-if-blank, source question?]: the source key goes into the script as JSON data like every other key (never as code)
    item.set = q.set!.map(r => { const src = typeof r.from === "string" && r.from !== q.id ? byId.get(r.from) : undefined; return [asList(r.when), typeof r.value === "boolean" ? String(r.value) : lay.safe(r.value), r.blank ? 1 : 0, ...(src ? [src.id] : [])]; });
    for (const r of q.set!) { look(r.when); if (typeof r.from === "string" && byId.has(r.from)) entry(byId.get(r.from)!); }
  }
  for (const q of questions.filter(q => q.oneOf?.length)) { entry(q).oneOf = q.oneOf!.filter(id => id !== q.id); for (const id of q.oneOf!) { const o = byId.get(id); if (o) entry(o); } }
  // a hidden-able section's (or text item's) words: a pseudo question "s<n>__note" the script shows and hides (it is never answered or in the QR code); text items are numbered after the sections
  const words = [...form.sections.map(s => ({ note: s.note, frame: s.frame, showIf: s.showIf, move: s.move })), ...(form.texts ?? []).map(x => ({ note: x.text, frame: x.frame, showIf: x.showIf, move: x.move }))];
  words.forEach((s, si) => {
    if (!s.note || !s.showIf?.length) return;
    table[`s${si}__note`] = { kind: "text", label: "", lab: noteLines(s.frame as FixedFrame, s.note).length, showIf: asList(s.showIf), underlined: 1, ...(s.move?.when.length ? { move: [asList(s.move.when), s.move.dy] } : {}) };
    if (s.move?.when.length) look(s.move.when);
    look(s.showIf);
    order.push(`s${si}__note`);
  });
  for (const q of questions.filter(q => q.words?.length)) { // amounts in words, and the answers they are made from
    entry(q).words = q.words;
    for (const other of q.words!) { const o = byId.get(other); if (o) entry(o); }
  }
  for (const c of form.checks ?? []) // questions the checks across answers read
    for (const key of ["a", "b"] as const) { const o = byId.get((c as { a: string; b?: string })[key] ?? ""); if (o) entry(o); }
  for (const q of questions.filter(q => ["text", "long", "date"].includes(q.kind))) { // typed answers are checked
    const item = entry(q);
    item.check = q.format ? [acrobatJs.FORMATS[q.format][1], acrobatJs.FORMATS[q.format][2]] : 1;
    if (q.min) item.min = q.min; // the fewest characters
    if (q.swiftSet) item.swift = 1; // only the SWIFT characters
    if (q.currency && byId.has(q.currency)) { // an amount in that currency: its ISO 4217 decimals (the script counts them); the pattern lets any count through
      item.cur = q.currency; entry(byId.get(q.currency)!);
      item.check = ["^\\d{1,3}(,?\\d{3})*(\\.\\d+)?$", acrobatJs.FORMATS.amount[2]];
    }
  }
  for (const q of questions.filter(q => q.kind === "select" && q.optionsBy && byId.has(q.optionsBy.field))) { // a drop-down whose choices follow another answer
    const item = entry(q);
    item.by = [q.optionsBy!.field, Object.fromEntries(Object.entries(q.optionsBy!.lists).map(([k, v]) => [lay.safe(k), v.map(lay.safe)]))];
    item.opts = (q.options ?? []).map(lay.safe);
    entry(byId.get(q.optionsBy!.field)!);
  }
  for (const q of questions) { // `ring` (a hand-placed form) or a rounded box (any form): the boxes have no border of their own (tint 2: no border, no fill, no underline); a mandatory one has its rounded outline box (script: smartform/ring.ts)
    const item = table[q.id];
    if (item && ((form.ring && isFixed(form) && q.line) || lay.boxLook(form, q))) { delete item.underlined; item.tint = 2; }
    if (item && lay.ringed(form, q)) item.ring = 1;
    const own = item && lay.boxOwn(form, q); if (own) item.own = [[...own[0]], own[1], [...own[2]]];
  }
  // a fixed copy: Check form lists the problems top to bottom as the boxes sit on the pages (a section's own list order is not the page order)
  const spot = new Map<string, number[]>(form.sections.flatMap(sec => sec.fields.map(q => [q.id, [sec.frame?.page ?? 0, -((sec.frame?.y ?? 0) - (q.at?.y ?? 0)), (sec.frame?.x ?? 0) + (q.at?.x ?? 0)]] as [string, number[]])));
  const ids = questions.map(q => q.id).filter(id => id in table);
  if (isFixed(form)) ids.sort((a, b) => { const x = spot.get(a)!, y = spot.get(b)!; return x[0] - y[0] || Math.round(x[1] - y[1]) || x[2] - y[2]; });
  return Object.fromEntries([...ids, ...order].map(id => [id, table[id]]));
}

// What the checks across answers (rules 1-9 in DOCUMENT_JS, function across) read: question -> the questions it reads.
// Keep in step with pdf_writer.py's ACROSS_READS.
const ACROSS_READS: Record<string, string[]> = { expiry_date: ["latest_shipment_date", "application_date"], latest_shipment_date: ["application_date"], insurance_arrangement: ["price_basis"] };

/** For each box: the questions to re-check when it changes (itself, everything that reads it, and everything that reads those).
 *  null when a check kind of the form file is unknown here (then the rules engine checks everything every time).
 *  The order of the keys is not lc-form's (Python's follows its hash seed); a script reads it by key, so it does not matter. */
export function dependencyIndex(table: RulesTable, checks: Check[]): Record<string, string[]> | null {
  const reads = new Map<string, Set<string | null>>(Object.keys(table).map(q => [q, new Set([q])]));
  for (const [q, item] of Object.entries(table)) {
    for (const rule of [...((item.requiredIf as unknown[][]) ?? []), ...((item.activeIf as unknown[][]) ?? []), ...((item.showIf as unknown[][]) ?? []), ...((((item.move as unknown[][]) ?? [[]])[0] ?? []) as unknown[][]), ...(((item.set as unknown[][][]) ?? []).flatMap(r => r[0]))] as unknown[][]) reads.get(q)!.add(rule[0] as string);
    for (const r of (item.set as unknown[][]) ?? []) if (typeof r[3] === "string") reads.get(q)!.add(r[3]); // a rule that copies another answer reads it
    for (const o of (item.oneOf as string[]) ?? []) reads.get(q)!.add(o);
    if (item.by) reads.get(q)!.add((item.by as [string])[0]); // a cascading drop-down reads its parent
    if (item.cur) reads.get(q)!.add(item.cur as string); // an amount reads its currency
    for (const w of (item.words as string[]) ?? []) reads.get(q)!.add(w);
    for (const w of ACROSS_READS[q] ?? []) reads.get(q)!.add(w);
  }
  for (const c of checks) {
    if (!["order", "cmp", "range", "lengths"].includes(c.t)) return null;
    const own = reads.get(c.a);
    // a check with no b (or a null one) indexes by a; lc-form's c.get("b", c["a"]) would add None, the key "null" (lc-form#13).
    if (own) { own.add(c.a); own.add(c.t !== "range" && (c as { b?: string }).b !== TODAY ? (((c as { b?: string | null }).b) ?? c.a) : c.a); }
  }
  const affects = new Map<string | null, Set<string>>();
  for (const [q, sources] of reads) for (const x of sources) { if (!affects.has(x)) affects.set(x, new Set()); affects.get(x)!.add(q); }
  const index: Record<string, string[]> = {};
  for (const x of affects.keys()) {
    const todo = [x], seen = new Set<string>();
    while (todo.length) for (const q of affects.get(todo.pop()!) ?? []) if (!seen.has(q)) { seen.add(q); todo.push(q); }
    index[String(x)] = Object.keys(table).filter(q => seen.has(q));
  }
  return index;
}

/** What the document script is filled in with, as values (documentScript writes them as text; the studio's own copy, fill/edited.ts, takes them as they are). */
export function scriptData(form: Template, table: RulesTable) {
  form = expandRepeat(form);
  const questions = form.sections.flatMap(s => s.fields);
  const code = /[A-Z]+-\d+/.exec(form.formCode ?? ""), version = /v([\d.]+(?:-[A-Z]{2})?)/.exec(form.formCode ?? "");
  return {
    model: table, deps: dependencyIndex(table, form.checks ?? []), dates: questions.filter(q => q.kind === "date").map(q => q.id),
    groups: questions.filter(q => q.kind === "checks").map(q => [q.id, q.options ?? []] as [string, string[]]), long: questions.filter(q => q.kind === "long").map(q => q.id),
    form: code ? code[0] : lay.safe(form.title), version: version ? version[1] : "1",
    checks: (form.checks ?? []).map(c => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, k === "m" ? lay.safe(v as string) : v]))),
  };
}

/** The one document-level script (DOCUMENT_JS), filled in for this form. A form with a `payloadKeys` table names its answers in the QR code by it (smartform/payload-keys.ts); every QR code is a complete JSON object (smartform/qr-objects.ts). */
export function documentScript(form: Template, table: RulesTable, rewrite: (s: string) => string = s => s, answers: Values = {}): string {
  const d = scriptData(form, table), tickAny = d.groups.map(([id, options]) => `${JSON.stringify(id)}: ${jsJson(options)}`).join(", ");
  // `rewrite` (scoped, for the joined menu PDF) is applied to the script templates BEFORE the form's own text is filled in, so a label or option is never rewritten
  // every QR code a complete JSON object (smartform/qr-objects.ts); a pipe-format form's codes hold pipe records, so its script is left as lc-form has it
  const groups = groupsOf(expandRepeat(form));
  const base0 = form.qrFormat === "pipe" ? DOCUMENT_JS : withQrObjects(DOCUMENT_JS), base = groups.length && form.qrFormat !== "pipe" ? withRowCounts(base0, groups) : base0; // (a form with a repeating group: its row counts are numbers in the payload)
  const ringed = Object.values(table).some(q => q.ring) ? withRing(base) : base;
  let text = fill(rewrite(Object.values(table).some(q => q.own) ? withOwnLook(ringed) : ringed), {
    MODEL: jsJson(d.model), DEPS: jsJson(d.deps), DATES: jsJson(d.dates), GROUPS: tickAny, LONG: jsJson(d.long), CURDEC: jsJson(CURRENCY_DECIMALS),
    FORM: jsJson(d.form), VERSION: jsJson(d.version), CHECKS: jsJson(d.checks),
  });
  if (needsCjk(form, answers)) text = text.replace("%\\\\r\\\\n]\"", `%\\\\r\\\\n${CHINESE_RANGES}]"`); // a form with Chinese: its plain boxes take Chinese (the Fill engine does the same: scripts/fill-engine-plugin.ts)
  const pipe = form.qrFormat === "pipe"; // a JSON-QR form always carries "sf_code" (empty when the form has no code); a pipe form's codes are pipe records
  if (!pipe || form.payloadKeys?.length || form.checkValue) text = withPayloadKeys(text, form.payloadKeys ?? [], tickSpec(form), pipe ? undefined : form.sfCode ?? "");
  if (form.qrFormat === "pipe") text += "\n" + fill(rewrite(PIPE_JS), { PIPE: jsJson(form.pipe), GROUPS: tickAny });
  if (groups.length) text += "\n" + repeatLibrary(groups, rewrite); // the "+" / "-" buttons of the repeating groups, and the "-" buttons for the rows shown at open
  return text;
}


// ===== from src/smartform/form-pdf.ts ===========================================================================

// ONE SMART FORM AS A FILLABLE PDF WITH ITS ACROBAT SCRIPTS, built in the browser
// A port of lc-form's pdf_writer.py: step 2 (add the events, helper fields, QR code rows and buttons to the layout) and step 3 (write
// the pages, fields, scripts and appearances). Step 1 is src/canvas/layout.ts. The script texts are src/smartform/js (via acrobat-js.ts); this file only fills them in.
// The main-menu PDF (menu-pdf.ts) builds each form with addForm() too, with its scripts renamed to sit beside the others.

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
type BField = Omit<PdfField, "widgets"> & { widgets: BWidget[]; events?: Record<string, string>; scoped?: boolean; comb?: boolean; appearance?: string };

export interface FormParts {
  pages: FormPage[];       // the form's pages, in order
  template?: FormPage;     // the extra QR code page ("qrx"): a hidden template, not one of the pages (absent when embedded)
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
  /** The form carries an attached form (Template.attach): its Add / Remove buttons and checks are built. Only buildFormPdf says so; the main-menu PDF does not carry attachments. */
  attach?: boolean | "added"; // "added": the attached form's pages are real pages now (the Fill step), so Remove shows and Add hides, as the script does when the PDF opens
  /** Embedded inside another form (Template.attach): no QR page, no extra-QR template, and no Check/Reset/QR/Print buttons of its own. */
  embedded?: boolean;
  /** The embedded Chinese fonts (src/cjk.ts), when the form has Chinese text or answers. */
  cjk?: Cjk;
}

/** The date list's choices: every date from the 1st of this month a year ago to the end of this month two years ahead ("15 Mar 2026"). */
const dateLabel = (d: Date) => `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
export function formDateOptions(today = new Date()): string[] {
  const out: string[] = [], m = today.getMonth() + 1;
  const end = new Date(today.getFullYear() + 2 + (m === 12 ? 1 : 0), m % 12, 1);
  for (const d = new Date(today.getFullYear() - 1, today.getMonth(), 1); d < end; d.setDate(d.getDate() + 1)) out.push(dateLabel(d));
  return out;
}

// The Format script of a date box shown as DD Mon, YYYY: it changes only what is shown, never the answer (event.value is the answer; it is read back as DD/MM/YYYY).
const DATE_WORDS = 'var p = /^(\\d\\d)\\/(\\d\\d)\\/(\\d{4})$/.exec(event.value); var m = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]; if (p && m[p[2] - 1]) event.value = p[1] + " " + m[p[2] - 1] + ", " + p[3];';
/** Step 2: the layout's fields with their typing rules, and the helper fields, QR code rows and buttons added. */
function addScripts(form: Template, answers: Values, laid: ReturnType<typeof layout>, js: (s: string) => string, attach?: Attach, embedded = false, added = false) {
  const questions = form.sections.flatMap(s => s.fields), byId = new Map(questions.map(q => [q.id, q]));
  const fields: BField[] = laid.fields.map(f => ({ ...f, widgets: f.widgets.map(w => ({ ...w })) }));
  const byName = new Map<string, BField>();
  const nPages = laid.pages.length;

  // The date lists and the typing rules (layout.py place_box): K on every key press (refuse wrong keys), V when leaving the box (refuse a wrong whole answer).
  const dates = formDateOptions();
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
      // the form's own text (ids, the label) goes in as @@n@@ marks and is put back AFTER js(), so scoped() never rewrites it
      let k = "", v = "";
      const data: string[] = [], slot = (text: string) => `@@${data.push(text) - 1}@@`, put = (code: string) => js(code).replace(/@@(\d+)@@/g, (_, i: string) => data[+i]);
      const box = (id: string) => `this.getField(${slot(jsJson(id))})`;
      if (q.needs) { // nothing can be typed until that question is answered; an answer left behind is cleared
        k += ` var n = ${box(q.needs)}; if (n && n.valueAsString === "") { event.rc = false; app.beep(0); }`;
        v += ` var n = ${box(q.needs)}; if (n && n.valueAsString === "") event.value = "";`;
      }
      if (q.with && q.total) // this answer and the other one together: at most `total` characters
        k += ` if (event.rc !== false) { var o = ${box(q.with)}; if (event.value.length - (event.selEnd - event.selStart) + event.change.length + (o ? o.valueAsString.length : 0) > ${q.total}) { event.rc = false; app.beep(0); } }`;
      if (q.min) // the fewest characters: when the box is left (blank is for "required")
        v += ` if (event.value !== "" && event.value.length < ${q.min}) { app.alert(${slot(jsJson(`${lay.safe(q.label)} must have at least ${q.min} characters.`))}); event.rc = false; }`;
      const cur = q.currency && byId.has(q.currency) ? box(q.currency) : "";
      if (cur) // an amount in that currency: its decimals (ISO 4217; no currency yet: 2); too many is refused, otherwise it is shown with them and thousands separators
        v += ` var cc = ${cur} ? ${cur}.valueAsString : ""; var dd = lcDecimalsOf(cc); if (event.value !== "") { var dt = String(event.value).replace(/,/g, ""), dp = dt.indexOf("."); if (dp >= 0 && dt.length - dp - 1 > dd) { app.alert(${slot(jsJson(`${lay.safe(q.label)} has too many decimals: `))} + (dd ? cc + " has " + dd : cc + " amounts are whole numbers")); event.rc = false; } else event.value = lcAmountText(event.value, dd); }`;
      if (q.decimals !== undefined && !cur) // always this many decimals, with thousands separators
        v += ` var num = Number(String(event.value).replace(/,/g, "")); if (event.value !== "" && !isNaN(num)) { var parts = num.toFixed(${q.decimals}).split("."); parts[0] = parts[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g, ","); event.value = parts.join("."); }`;
      if (q.format) {
        const [bad, ok, message] = acrobatJs.FORMATS[q.format], said = slot(jsJson(`${lay.safe(q.label)} ${message}.`));
        const up = acrobatJs.FORMATS[q.format] && FORMATS[q.format].upper ? " event.change = event.change.toUpperCase();" : ""; // SWIFT BIC, letters, letters and numbers: capitals as typed
        f.events = { K: `if (!event.willCommit) {${up} if (/${bad}/.test(event.change)) { event.rc = false; app.beep(0); }${k} }`,
                     V: `if (event.value !== "" && !/${ok}/.test(event.value)) { app.alert(${said}); event.rc = false; }${v}` };
        if (!k && !up) f.events.K = `if (!event.willCommit && /${bad}/.test(event.change)) { event.rc = false; app.beep(0); }`; // (the same text as before for a box with no extra rule)
        if (!v) f.events.V = `if (event.value !== "" && !/${ok}/.test(event.value)) { app.alert(${said}); event.rc = false; }`;
        f.scoped = true;
      } else {
        // "Enforce SWIFT character set": no # & @ %, and the refused character is named; without it the box is as it always was
        const refuse = q.swiftSet
          ? `var bad = event.change.match(/${q.kind === "long" ? SWIFT_BAD : SWIFT_BAD_ONE_LINE}/g); if (bad) { var one = ""; for (var i = 0; i < bad.length; i++) if (one.indexOf(bad[i]) < 0) one += bad[i]; app.alert('"' + one + '"' + ${slot(jsJson(" is not allowed here: SWIFT messages carry only letters, digits, space and / - ? : ( ) . , ' +"))}); event.rc = false; }`
          : `if (/${needsCjk(form, answers) ? BAD_CHARS_ZH : acrobatJs.BAD_CHARS}/.test(event.change)) { event.rc = false; app.beep(0); }`;
        f.events = { K: `if (!event.willCommit) { event.change = event.change.toUpperCase(); ${refuse}${k} }` };
        if (v) f.events.V = v.trim();
        f.scoped = true;
      }
      if (f.scoped) f.events = Object.fromEntries(Object.entries(f.events!).map(([ev, code]) => [ev, put(code)]));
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
  const docScript = documentScript(form, table, js, answers);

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
  // An attached form (Add / Remove Bill of Exchange): the boxes its table reads refresh its pages when they change (only while they are in the PDF).
  if (attach) for (const key of new Set(attach.map.flatMap(r => [r.from, ...(r.need ?? []), ...(r.decimals ? [r.decimals.of] : []), ...Object.values(r.cases ?? {}).flatMap(t => [...t.matchAll(/\{([^}]*)\}/g)].map(m => m[1]))])))
    for (const name of table[key]?.kind === "date" && byName.has(`${key}__list`) ? [`${key}__list`, key] : [key])
      for (const w of byName.get(name)?.widgets ?? []) {
        const ev = ["check", "checks", "radio"].includes(table[key]?.kind) || name !== key ? "U" : "Bl";
        w.events = { ...w.events, [ev]: `${w.events?.[ev] ?? ""} try { lcAttachRefresh(this); } catch (e) {}` };
      }
  // ... and after any value changes (Acrobat's "calculate" event), as a safety net: a hidden field off the page.
  const hidden = { hidden: true, border: lay.INK, bg: lay.WHITE };
  addWidget(addField("__checks", "text", { size: 3, events: { C: RULES_ON_CALC } }), 0, -20, -20, 1, 1, hidden);

  // The QR codes: a hidden field "__qr" holds the answers as JSON; the document script draws each code into 177 read-only "comb" text
  // boxes, one per row of the code. Each dark square is the letter "n" in ZapfDingbats. Codes 1 and 2 sit on the QR code page; codes 3 and
  // up go on the hidden page template "qrx" (two codes), which Generate QR Code copies after the QR code page.
  const qr = laid.qr;
  if (!embedded) {
    addWidget(addField("__qr", "text", { size: 3 }), qr.page, -20, -20, 1, 1, hidden);
    const qrSlot = (tag: string, page: number, [x, y0, size]: [number, number, number], frame: boolean) => {
      addWidget(addField(`__${tag}_label`, "text", { readOnly: true, size: 8 }), page, x, y0 + size + 1, size, 10);
      if (frame) addWidget(addField(`__${tag}_frame`, "text", { readOnly: true }), page, x, y0, size, size, { hidden: true, border: lay.RULE, bw: 0.5 });
      const module = size / 185; // 177 squares + 4 squares of white margin on each side
      const appearance = `/ZaDb ${fmt(Math.round((module / 0.685) * 1000) / 1000)} Tf 0 g`; // slight overlap prevents subpixel hairlines
      for (let y = 0; y < 177; y++)
        addWidget(addField(`__${tag}_${y}`, "text", { max: 177, comb: true, appearance }), page, x + 4 * module, y0 + size - (5 + y) * module, 177 * module, module);
    };
    qr.slots.forEach((slot, k) => qrSlot(`qr${k + 1}`, qr.page, slot, k > 0));
    (qr.extra ?? qr.slots).forEach((slot, k) => qrSlot(`qrx_${k + 1}`, nPages, slot, true)); // page nPages = the template, "the page after the last"
  }

  // Buttons a section adds (buttons=[...] in the form file): what each does.
  for (const f of fields) if (f.script) for (const w of f.widgets) w.action = js(script(f.script));

  // "Check form" and "Reset form" at the top right of every page (on screen only, never printed).
  // (where they sit, their captions and whether they show come from the form's edits, as the canvas draws them; a hidden one has no field)
  if (!embedded) {
    const edited = headerButtons(nPages, form.buttons, laid.headerShift) as (ReturnType<typeof headerButtons>[number] & { bg?: string; border?: string; color?: string; r?: number })[];
    ([["check", "__check_form", "check-form"], ["reset", "__reset_form", "reset-form"]] as const).forEach(([which, name, file]) => {
      const boxes = edited.filter(b => b.which === which && !b.hidden);
      if (!boxes.length) return;
      const button = addField(name, "button", { size: boxes[0].size ?? 8 });
      for (const b of boxes) {
        const hasSoft = !!b.size || (b.r !== undefined && b.r > 0);
        const bg = b.bg ? lay.hexRGB(b.bg) : undefined, border = b.border ? lay.hexRGB(b.border) : undefined, ink = b.color ? lay.hexRGB(b.color) : undefined;
        const look: Look = hasSoft
          ? { ink: ink ?? (b.size ? lay.SOFT_INK : lay.WHITE), bw: 0 }
          : { border: border ?? bg ?? lay.ACCENT, bg: bg ?? lay.ACCENT, bw: border ? 0.75 : 0, ...(ink && { ink }) };
        addWidget(button, b.page, b.x, b.y, b.w, b.h, { caption: b.caption, ...look, action: js(forAttach(file, script(file) + (file === "reset-form" && groupsOf(form).length ? AFTER_RESET : ""), attach)), flags: 0 }); // (a small/rounded one: no fill or border, the rounded soft background is drawn on the page behind it)
      }
    });
  }
  // "Generate QR Code" and "Print Form", under the QR code.
  const pipe = form.qrFormat === "pipe" ? "-pipe" : "";
  if (qr.slots.length && form.qrButtons) {
    for (const rb of resolveQrButtons(qr, form.qrButtons)) {
      const [name, file] = rb.which === "save" ? ["__save_print", "save-and-print"] : rb.which === "generate" ? ["__generate_qr", "generate-qr" + pipe] : ["__print_form", "print-form" + pipe];
      addWidget(addField(name, "button", { size: rb.size }), rb.page, rb.x, rb.y, rb.w, rb.h, { caption: rb.caption, border: rb.border ?? rb.bg, bg: rb.bg, bw: rb.bw, ...(rb.ink && { ink: rb.ink }), ...(rb.r !== undefined && { r: rb.r }), action: js(forAttach(rb.which === "save" ? "save-and-print" : rb.which === "generate" ? "generate-qr" : "print-form", script(file), attach)), flags: rb.hidden ? 2 : 0 });
    }
  } else if (qr.slots.length && qr.single) { // a copied form: one button, 300 pt wide (checks, makes the QR code, opens printing)
    const [bx, by] = qr.button;
    addWidget(addField("__save_print", "button", { size: 10 }), qr.page, bx, by, 300, 22, { caption: "Save and Print", border: lay.ACCENT, bg: lay.ACCENT, bw: 0, action: js(forAttach("save-and-print", script("save-and-print"), attach)), flags: 0 });
  } else if (qr.slots.length) [["__generate_qr", "Generate QR Code", "generate-qr"], ["__print_form", "Print Form", "print-form"]].forEach(([name, caption, file], i) => {
    const [bx, by] = qr.button;
    addWidget(addField(name, "button", { size: 10 }), qr.page, bx + i * 162, by, 150, 22, { caption, border: lay.ACCENT, bg: lay.ACCENT, bw: 0, action: js(forAttach(file + pipe, script(file + pipe), attach)), flags: 0 });
  });
  // The Add / Remove buttons of an attached form, in the same place (one shows at a time), under the form's last page of questions.
  if (attach && qr.slots.length) {
    const page = Math.max(0, qr.page - 1), low = Math.min(...laid.pages[page].map(s => (s.t === "text" ? s.y : s.t === "line" ? Math.min(s.y1, s.y2) : s.y)).filter(y => y > 20));
    const y = Math.max(24, (Number.isFinite(low) ? low : 120) - 40); // ponytail: 40 pt under the lowest drawing on the page; a page with no room keeps the 24 pt floor (may overlap the footer)
    ([["__attach_add", attach.button ?? `Add ${attach.label}`, "lcAttachAdd(this);", false], ["__attach_remove", attach.removeButton ?? `Remove ${attach.label}`, "lcAttachRemove(this);", true]] as const).forEach(([name, caption, action, hidden]) =>
      addWidget(addField(name, "button", { size: 10 }), page, qr.button[0], y, 312, 24, { caption, border: lay.ACCENT, bg: lay.ACCENT, bw: 0, action: js(action), flags: hidden !== added ? 2 : 0 }));
  }
  return { fields, docScript };
}

/** The path of a rounded rectangle (corner radius r) or, `oval`, of the ellipse that fills the box: four Bezier curves each. */
function bezier(x: number, y: number, w: number, h: number, r: number, oval: boolean) {
  const k = 0.5523, rx = oval ? w / 2 : r, ry = oval ? h / 2 : r, c = (...v: number[]) => v.map(fmt).join(" ");
  const x2 = x + w, y2 = y + h;
  return [`${c(x + rx, y)} m`, `${c(x2 - rx, y)} l`, `${c(x2 - rx + k * rx, y, x2, y + ry - k * ry, x2, y + ry)} c`, `${c(x2, y2 - ry)} l`, `${c(x2, y2 - ry + k * ry, x2 - rx + k * rx, y2, x2 - rx, y2)} c`,
    `${c(x + rx, y2)} l`, `${c(x + rx - k * rx, y2, x, y2 - ry + k * ry, x, y2 - ry)} c`, `${c(x, y + ry)} l`, `${c(x, y + ry - k * ry, x + rx - k * rx, y, x + rx, y)} c h`].join(" ");
}

/** A page's drawing as PDF drawing commands (layout.py's Page.ops). */
export function opsOf(shapes: Shape[], image?: AddOptions["image"], cjk?: Cjk): string[] {
  return shapes.map(s => {
    if (s.t === "image") return image?.(s) ?? ""; // (lc-form's forms have no pictures; the studio's own pass `image`)
    if (s.t === "text" && !s.hint && lay.CJK.test(s.s)) return `BT ${s.ls ? `${fmt(s.ls)} Tc ` : ""}${rgbText(s.color)} rg ${fmt(s.x)} ${fmt(s.y)} Td ${show(s.s, s.bold ? "F2" : "F1", s.size, cjk, s.bold ? rgbText(s.color) : undefined)} ${s.ls ? "0 Tc " : ""}ET`; // Chinese: runs in the embedded Noto font
    if (s.t === "text") return s.hint ? "" : `BT /${s.bold ? "F2" : "F1"} ${fmt(s.size)} Tf ${s.ls ? `${fmt(s.ls)} Tc ` : ""}${rgbText(s.color)} rg ${fmt(s.x)} ${fmt(s.y)} Td (${pdfString(s.s)}) Tj ${s.ls ? "0 Tc " : ""}ET`;
    if (s.t === "line") return `q ${rgbText(s.color)} RG ${fmt(s.w)} w ${fmt(s.x1)} ${fmt(s.y1)} m ${fmt(s.x2)} ${fmt(s.y2)} l S Q`;
    let op = "q ";
    if (s.fill) op += `${rgbText(s.fill)} rg `;
    if (s.border) op += `${rgbText(s.border)} RG ${fmt(s.bw ?? 1)} w `;
    if (s.t === "rect" && s.dash) op += "[2 2] 0 d ";
    const paint = s.fill && s.border ? "B" : s.fill ? "f" : "S";
    if (s.t === "ellipse") return `${op}${bezier(s.x, s.y, s.w, s.h, Math.min(s.w, s.h) / 2, true)} ${paint} Q`; // a page item: an ellipse
    if (s.r) return `${op}${bezier(s.x, s.y, s.w, s.h, s.r, false)} ${paint} Q`; // a page item: rounded corners
    return `${op}${fmt(s.x)} ${fmt(s.y)} ${fmt(s.w)} ${fmt(s.h)} re ${paint} Q`;
  });
}

/** The fonts of the page text: Arial and Arial Bold, not embedded (Arial cannot be; its widths are Helvetica's, so nothing moves), plus the embedded Chinese fonts when the form has some. */
export function pageFonts(doc: PDFDocument, cjk?: Cjk) {
  const ctx = doc.context;
  const widths = (bold: boolean) => Array.from({ length: 224 }, (_, i) => { const c = i + 32, m = (METRICS as { helv: { widths: Record<string, number> }; bold: { widths: Record<string, number> } })[bold ? "bold" : "helv"]; return m.widths[c === 0x80 ? "€" : String.fromCharCode(c)] ?? 0; });
  const arial = (bold: boolean) => ctx.register(ctx.obj({
    Type: "Font", Subtype: "TrueType", BaseFont: bold ? "Arial-BoldMT" : "ArialMT", Encoding: "WinAnsiEncoding", FirstChar: 32, LastChar: 255, Widths: widths(bold),
    FontDescriptor: ctx.obj({ Type: "FontDescriptor", FontName: bold ? "Arial-BoldMT" : "ArialMT", Flags: 32, FontBBox: [-665, -325, 2000, 1006], ItalicAngle: 0, Ascent: 905, Descent: -212, CapHeight: 716, StemV: bold ? 140 : 80 }),
  }));
  return { helvetica: arial(false), bold: arial(true), cjk: cjk?.pageRefs ?? {} };
}
/** The built-in Helvetica the answer boxes name in their /DA (Acrobat draws it with its own Helvetica / Arial). */
const fieldFont = (doc: PDFDocument) => doc.context.register(doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
const fieldBold = (doc: PDFDocument) => doc.context.register(doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica-Bold", Encoding: "WinAnsiEncoding" }));

/** Writes a finished page's drawing and its clickable things into its dictionary. */
export function sealPage(doc: PDFDocument, page: FormPage, f: { helvetica: PDFRef; bold: PDFRef; cjk?: Record<string, PDFRef> }, pictures: Record<string, PDFRef> = {}) {
  const ctx = doc.context;
  page.dict.set(PDFName.of("Resources"), ctx.obj({ Font: { F1: f.helvetica, F2: f.bold, ...f.cjk }, XObject: pictures }));
  page.dict.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(cp1252(page.ops.join(" ")))));
  if (page.annots.length) page.dict.set(PDFName.of("Annots"), ctx.obj(page.annots));
}

/** Step 3 for one form: the pages, fields, links and appearances, added to `doc`. The caller adds the scripts to the catalog (see buildFormPdf). */
export function addForm(doc: PDFDocument, form: Template, answers: Values, opt: AddOptions): FormParts {
  form = expandRepeat(form); // a repeating group is ordinary questions from here on (src/repeat.ts)
  const ctx = doc.context;
  const laid = layout(form, answers, { noQr: opt.embedded });
  const js = opt.js ? opt.js(laid.pages.length) : (s: string) => s;
  const { fields, docScript } = addScripts(form, answers, laid, js, opt.attach ? form.attach : undefined, opt.embedded, opt.attach === "added");
  const helv = fieldFont(doc); fieldBold(doc); // (the second object is unused; kept so object numbers stay as they were)
  const zapf = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "ZapfDingbats" }));
  // Every answer box has a Helvetica /DA (Arial), except a box that takes Chinese on a form with Chinese: its /DA is the packed Arimo + Noto font (src/cjk.ts), which Acrobat uses for typed text too
  const fontDict = ctx.obj({ Helvetica: helv, Helv: helv, ZaDb: zapf, ...opt.cjk?.refs });
  const apFonts = ctx.obj({ Helvetica: helv, Helv: helv, ZaDb: zapf, ...opt.cjk?.pageRefs });
  const askable = new Map(form.sections.flatMap(x => x.fields).map(q => [q.id, q] as const));
  const takesChinese = (name: string) => { const q = askable.get(name); return !!opt.cjk && !!q && (q.kind === "text" || q.kind === "long") && !q.swiftSet && !q.format; }; // (a SWIFT or formatted box keeps refusing it)
  const chineseFont = (f: BField) => pick(opt.cjk!, JSON.stringify([askable.get(f.name), f.value])); // Traditional only when the box's own question or answer holds a character only it has

  // 1. The pages (the extra QR code page last: widgets refer to it as the page after the last)
  const page = (kind: "page" | "template", shapes: Shape[]): FormPage => ({ ...opt.makePage(kind), ops: opsOf(shapes, opt.image, opt.cjk), annots: [] });
  const pages = laid.pages.map(shapes => page("page", shapes));
  const template = opt.embedded ? undefined : page("template", laid.qrExtra);
  const all = template ? [...pages, template] : pages;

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
    if (!looks.has(key)) looks.set(key, ctx.register(ctx.flateStream(latin1(drawing), { Type: "XObject", Subtype: "Form", BBox: [0, 0, num(w), num(h)], Resources: { Font: apFonts } })));
    return looks.get(key)!;
  };
  const frame = (w: BWidget, wd: number, ht: number) => {
    let out = "";
    if (w.r && !w.under) { // rounded corners (the style profile's answer boxes)
      const r = Math.min(w.r, wd / 2, ht / 2), b = w.border ? w.bw ?? 0 : 0;
      if (w.bg) out += `${rgbText(w.bg)} rg ${bezier(0, 0, wd, ht, r, false)} f `;
      if (b) out += `${rgbText(w.border!)} RG ${fmt(b)} w ${bezier(b / 2, b / 2, wd - b, ht - b, Math.max(0, r - b / 2), false)} S `;
      return out;
    }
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
  const textAt = (text: string, size: number, x: number, y: number, ink?: RGB) => lay.CJK.test(text)
    ? `BT ${ink ? `${rgbText(ink)} rg` : "0 g"} ${fmt(x)} ${fmt(y)} Td ${show(text, "Helv", size, opt.cjk, ink ? rgbText(ink) : undefined)} ET `
    : `BT /Helv ${fmt(size)} Tf ${ink ? `${rgbText(ink)} rg` : "0 g"} ${fmt(x)} ${fmt(y)} Td (${pdfString(text)}) Tj ET `;
  const widgetLook = (f: BField, w: BWidget, wd: number, ht: number) => {
    const base = frame(w, wd, ht), size = f.size ?? lay.TEXT;
    if (f.type === "text" || f.type === "choice") {
      const value = f.shown ?? (typeof f.value === "string" ? f.value : ""); // (a date shown as words: the words)
      const shownValue = f.name.endsWith("__list") && w.under && value === "Pick a date" ? "" : value; // a copied form's empty date line draws nothing (the old form's blank line), the list's own words only in a viewer that draws the field itself
      let body = "";
      const draw = (t: string, s: number, x: number, y: number) => textAt(t, s, x, y, f.readOnly ? w.ink : undefined); // (Latin in Helv, Chinese runs in the packed Noto)
      if (shownValue && !f.comb && f.type === "text" && takesChinese(f.name)) { // the packed font draws the whole answer, centred as Arial's line (the /DA font, so Acrobat redraws it the same)
        const anc = chineseFont(f), fn = anc === "ANC" ? "FSC" : "FTC", at = Math.min(12, (ht - 2) / LINE), put = (t: string, y: number) => `BT /${fn} ${fmt(at)} Tf 0 g 2 ${fmt(y)} Td ${gidHex(opt.cjk!, anc, t)} Tj ET `;
        if (f.multiline) lay.wrap(shownValue, at, wd - 4).forEach((line, i) => (body += put(line, ht - 2 - ASC * at - i * LINE * at)));
        else body = put(shownValue, (ht - LINE * at) / 2 + DESC * at);
      } else if (shownValue && !f.comb) {
        if (f.multiline) {
          let y = ht - 2 - size;
          for (const line of lay.wrap(shownValue, size, wd - 4)) { body += draw(line, size, 2, y); y -= size * 1.2; }
        } else body = draw(shownValue, size, 2, (ht - size * 0.72) / 2);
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
      ring += `${rgbText(w.border ?? lay.INK)} RG ${fmt(bw)} w ${circle(c, ringR)} S `;
      const dot = appearance(wd, ht, `${ring}0 g ${circle(c, wd * 0.21)} f`), off = appearance(wd, ht, ring);
      return { N: { [w.state!]: dot, Off: off }, D: { [w.state!]: dot, Off: off } };
    }
    if (f.type === "button") { // white caption, centred
      const caption = w.caption ?? "", look = appearance(wd, ht,
        `${base}/Tx BMC q BT /Helv ${fmt(size)} Tf ${w.ink ? `${rgbText(w.ink)} rg` : "1 g"} ${fmt((wd - lay.width(caption, size)) / 2)} ${fmt((ht - size * 0.72) / 2)} Td (${pdfString(caption)}) Tj ET Q EMC`);
      return { N: look, D: look };
    }
    return { N: appearance(wd, ht, "") };
  };

  const fieldRefs: PDFRef[] = [], byName = new Map<string, PDFRef>();
  for (const f of fields) {
    const flags0 = (f.required ? REQUIRED : 0), d: Record<string, PDFObject | string | number | PDFObject[]> = { T: lit(f.name) };
    let flags = flags0;
    if (f.tooltip) d.TU = lit(lay.safe(f.tooltip));
    if (f.type === "text") {
      d.FT = "Tx";
      if (f.multiline) flags |= MULTILINE;
      if (f.comb) flags |= COMB | READ_ONLY;
      if (f.readOnly) flags |= READ_ONLY;
      if (f.max) d.MaxLen = f.max;
      if (typeof f.value === "string" && f.value) d.V = lit(f.value);
      d.DA = lit(f.appearance || (takesChinese(f.name) ? `/${chineseFont(f)} 0 Tf 0 g` : `0 0 0 rg\n/Helvetica ${f.shrink ? "0" : fmt(f.size ?? lay.TEXT)} Tf`)); // (a box that takes Chinese: the packed font, auto size)
    } else if (f.type === "choice") { // a drop-down list
      d.FT = "Ch";
      flags |= DROP_DOWN;
      d.Opt = (f.options ?? []).map(o => ctx.obj([lit(o), lit(o)]));
      if (typeof f.value === "string") d.V = lit(f.value);
      d.DA = lit(`0 0 0 rg\n/Helvetica ${fmt(f.size ?? lay.TEXT)} Tf`);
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
      d.DA = lit(`${f.widgets[0]?.ink ? rgbText(f.widgets[0].ink) : "1 1 1"} rg\n/Helvetica ${fmt(f.size ?? lay.TEXT)} Tf`);
    }
    if (f.events) d.AA = ctx.obj(Object.fromEntries(Object.entries(f.events).map(([k, code]) => [k, javascript(doc, f.scoped ? code : js(code))])));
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
  return { pages, template, fonts: fontDict, fields: fieldRefs, checks: byName.get("__checks")!, docScript, beforeSave: js(forAttach("before-save", script("before-save"), opt.attach ? form.attach : undefined)), laid };
}

/** A real page after the ones there are (the attached form added). */
const realPage = (doc: PDFDocument) => { const p = doc.addPage([lay.W, lay.H]); return { dict: p.node, ref: p.ref }; };

/** A hidden page template: a page that is not in the page tree (spawned by a script when needed). */
export function hiddenPage(doc: PDFDocument) {
  const dict = doc.context.obj({ Type: "Template", MediaBox: [0, 0, lay.W, lay.H] }) as PDFDict;
  return { dict, ref: doc.context.register(dict) };
}

/** A form's pictures (a logo, an image block), each distinct one embedded once, contained in its box and centred: `image` draws one, `pictures` is what the pages' resources need. */
async function embedPictures(doc: PDFDocument, form: Template, answers: Values) {
  const pictures: Record<string, PDFRef> = {}, embedded = new Map<string, Awaited<ReturnType<typeof doc.embedPng>> | undefined>();
  for (const s of layout(form, answers).pages.flat()) {
    if (s.t !== "image" || embedded.has(s.ref)) continue;
    const img = await imageBytes(s.ref), claim = img && claimedSize(img.bytes, img.mime);
    if (img && !(claim && claim[0] > 0 && claim[1] > 0 && claim[0] * claim[1] <= MAX_PIXELS)) { embedded.set(s.ref, undefined); continue; } // no readable size, or a size past the cap: the grey box
    try { embedded.set(s.ref, img && (img.mime === "image/png" ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes))); }
    catch { embedded.set(s.ref, undefined); } // bytes that are not the image they say: the grey box, not a failed export
  }
  const image = (s: Extract<Shape, { t: "image" }>) => {
    const img = embedded.get(s.ref);
    if (!img) return `q 0.85 g ${fmt(s.x)} ${fmt(s.y)} ${fmt(s.w)} ${fmt(s.h)} re f Q`; // not found: the same grey box as the canvas
    const k = Math.min(s.w / img.width, s.h / img.height), w = img.width * k, h = img.height * k, name = `Im${Object.keys(pictures).length}`;
    pictures[name] = img.ref;
    return `q ${fmt(w)} 0 0 ${fmt(h)} ${fmt(s.x + (s.w - w) / 2)} ${fmt(s.y + (s.h - h) / 2)} cm /${name} Do Q`;
  };
  return { image, pictures };
}

// ---- An attached form (Template.attach): its pages ride in this form's PDF as hidden templates (see pdfbuild/attach.js)
/** A button script of a form with an attached form: Check form and the save / print warning also check the attached pages (while they are in the PDF); Reset form removes them. */
export function forAttach(name: string, code: string, attach?: Attach): string {
  if (!attach) return code;
  const swap = ({
    "check-form": ["var missing = lcRules(this);", "var missing = lcAttachCheck(this, lcRules(this));"],
    "before-save": ["var missing = lcRules(this);", "var missing = lcAttachCheck(this, lcRules(this));"],
    "generate-qr": ["var missing = lcRules(this);", "var missing = lcAttachCheck(this, lcRules(this));"],
    "save-and-print": ["var missing = lcRules(this);", "var missing = lcAttachCheck(this, lcRules(this));"],
    "reset-form": ["this.resetForm();", "this.resetForm();\n  try { lcAttachDrop(this); } catch (e) {}"],
    "print-form": [
      "try { sameAnswers = JSON.stringify(JSON.parse(qrBox.value).data) == JSON.stringify(JSON.parse(textNow).data); } catch (e) {}",
      `try { var _a = JSON.parse(qrBox.value), _b = JSON.parse(textNow); sameAnswers = JSON.stringify(_a.data) == JSON.stringify(_b.data) && JSON.stringify(_a["${attach.code}"] || null) == JSON.stringify(_b["${attach.code}"] || null); } catch (e) {}`,
    ],
  } as Record<string, [string, string]>)[name];
  if (!swap) return code;
  if (!code.includes(swap[0])) throw new Error(`forAttach(): the ${name} script changed`);
  return replaceAll(code, swap[0], swap[1]);
}

/** The main form's scripts when the attached form's boxes ("BE.currency") share the PDF:
 *  - When the attached pages exist (lcAttachFirst >= 1), lcPayload puts their non-empty answers under "<code >" (e.g. "BE"),
 *    and complete reflects lcAttachCheck. When absent, the payload is byte-identical to an unattached form.
 *  - Extra QR pages go right after the main form's QR code page (before the attached pages).
 *  - lcLastPage returns d.numPages - 1 when attached pages exist so Print Form prints both together in one job. */
const apartFrom = (code: string) => (js: string) => {
  const call = 'lcSpawnExtra(d, "qrx", d.numPages)';
  if (!js.includes(call) && js.includes("lcSpawnExtra")) throw new Error("apartFrom(): the extra QR page call changed");
  const dataDecl = "var data = {};";
  const fieldLine = "n = d.getNthFieldName(i);";
  const rulesCall = "check = lcRules(d);";
  const outDecl = 'var out = {"form": __FORM__, "version": __VERSION__, "saved": saved, "complete": complete, "data": data};';
  const lastPageRet = 'return d.getField("__qr").page + lcPagesFor(lcCodes(text), lcFirst(d));';
  if (js.includes("function lcPayload(d)")) for (const anchor of [dataDecl, fieldLine, rulesCall, outDecl, lastPageRet]) { // (only the document script holds the payload and the print range)
    if (!js.includes(anchor)) throw new Error(`apartFrom(): expected anchor not found: ${anchor}`);
  }
  js = replaceAll(js, dataDecl, "var data = {}, beData = {}, beHere = typeof lcAttachFirst == \"function\" && lcAttachFirst(d) >= 1;");
  js = replaceAll(js, fieldLine,
    `n = d.getNthFieldName(i);\n` +
    `    if (n.indexOf("${code}.") == 0) {\n` +
    `      if (!beHere) continue;\n` +
    `      var _bk = n.slice(${code.length + 1});\n` +
    `      if (/^__/.test(_bk) || /__list$/.test(_bk) || /__qrx_/.test(_bk) || /__lab\\d*$/.test(_bk) || /^s\\d+__note$/.test(_bk)) continue;\n` +
    `      field = d.getField(n);\n` +
    `      if (!field || field.type == "button" || field.type == "signature") continue;\n` +
    `      if (field.type == "checkbox") { if (field.value != "Off") beData[_bk] = true; continue; }\n` +
    `      answer = field.type == "radiobutton" ? (field.value == "Off" ? "" : String(field.value)) : String(field.valueAsString).replace(/^\\s+|\\s+$/g, "");\n` +
    `      if (answer !== "") beData[_bk] = answer;\n` +
    `      continue;\n` +
    `    }`
  );
  js = replaceAll(js, rulesCall, "check = typeof lcAttachCheck == \"function\" ? lcAttachCheck(d, lcRules(d)) : lcRules(d);");
  js = replaceAll(js, outDecl, `${outDecl} if (beHere) out["${code}"] = beData;`);
  js = replaceAll(js, lastPageRet, 'return typeof lcAttachFirst == "function" && lcAttachFirst(d) >= 1 ? d.numPages - 1 : d.getField("__qr").page + lcPagesFor(lcCodes(text), lcFirst(d));');
  return replaceAll(js, call, 'lcSpawnExtra(d, "qrx", lcPageOf(d.getField("__qr")) + pages.length + 1)');
};

/** JSON for a script with every character outside plain ASCII written as a \uXXXX escape (Acrobat stops reading a script at the first character it does not expect). */
const asciiJson = (v: unknown) => JSON.stringify(v).replace(/[^\x20-\x7e]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

/** The finished PDF of one form: what `python build.py <form file>` makes. A form with an attached form also carries that form's pages as hidden templates. */
export async function buildFormPdf(form: Template, answers: Values = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const attached = form.attach ? readAttach(form) : undefined, added = !!attached && answers[ADDED] === true; // added: the Fill step has the attached form's pages in (they are real pages; the answers "BE.<key>" fill them)
  const { image, pictures } = await embedPictures(doc, form, answers);
  const cjk = needsCjk(form, answers, attached?.other.form) ? await embedCjk(doc) : undefined;
  const parts = addForm(doc, form, answers, {
    cjk,
    makePage: kind => {
      if (kind === "page") { const p = doc.addPage([lay.W, lay.H]); return { dict: p.node, ref: p.ref }; }
      return hiddenPage(doc);
    },
    image,
    ...(attached && { attach: added ? "added" as const : true, js: () => apartFrom(attached.attach.code) }),
  });
  const fonts = pageFonts(doc, cjk);
  for (const p of [...parts.pages, parts.template!]) sealPage(doc, p, fonts, pictures);
  doc.setTitle(lay.safe(form.title));
  doc.setCreator("PDF Template Studio");
  stamp(doc, form); // the form's own description, for the bank's workbench
  const script = (code: string) => /[^\x00-\xff€]/.test(code) ? (() => { throw new Error("An Acrobat script holds a character outside Latin-1: scripts must be ASCII (use u-escapes)"); })() : ctx.register(ctx.obj({ S: "JavaScript", JS: ctx.register(ctx.flateStream(cp1252(code))) }));
  const scripts: [string, PDFRef][] = [["lcRules", script(parts.docScript)]];
  const templates: [string, PDFRef][] = [["qrx", parts.template!.ref]], fieldRefs = [...parts.fields], recalcs = [parts.checks];
  if (attached) { // the attached form is built as hidden pages inside the same PDF: its boxes "BE.x", its scripts renamed, no separate QR page or buttons
    const { attach: a, other } = attached, own = added ? { ...other.defaults, ...beValues(answers, a.code) } : other.defaults, pics = await embedPictures(doc, other.form, own);
    const firstField = other.form.sections.flatMap(s => s.fields)[0]?.id ?? "";
    const be = addForm(doc, other.form, own, { cjk, makePage: () => (added ? realPage(doc) : hiddenPage(doc)), scriptLinks: true, embedded: true, image: pics.image, js: pages => text => scoped(text, a.code, pages - 1, firstField) });
    const parent = ctx.register(ctx.obj({ T: lit(a.code), Kids: be.fields }));
    for (const f of be.fields) ctx.lookup(f, PDFDict).set(PDFName.of("Parent"), parent);
    for (const p of be.pages) sealPage(doc, p, fonts, pics.pictures);
    if (!added) be.pages.forEach((p, k) => templates.push([`${a.code}_${k}`, p.ref])); // (added: they are real pages, so there is no hidden copy: Add pressed again after Remove needs the PDF built without the attached form)
    fieldRefs.push(parent);
    recalcs.push(be.checks);
    const table = { code: a.code, label: a.label, pages: be.pages.length, first: firstField, map: a.map };
    scripts.push([a.code, script(be.docScript)], ["lcAttach", script(fill(ATTACH_JS, { TABLE: asciiJson(table), CODE: a.code }))]);
  }
  const byName = (x: [string, PDFRef], y: [string, PDFRef]) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0);
  doc.catalog.set(PDFName.of("AcroForm"), ctx.register(ctx.obj({ Fields: fieldRefs, DR: { Font: parts.fonts }, DA: lit("/Helv 0 Tf 0 g"), CO: recalcs })));
  doc.catalog.set(PDFName.of("Names"), ctx.obj({
    JavaScript: { Names: scripts.sort(byName).flatMap(([n, r]) => [lit(n), r]) },
    Templates: { Names: templates.sort(byName).flatMap(([n, r]) => [lit(n), r]) },
  }));
  doc.catalog.set(PDFName.of("AA"), ctx.obj({ WS: javascript(doc, parts.beforeSave), WP: javascript(doc, parts.beforeSave) }));
  return doc.save({ useObjectStreams: false });
}


// ===== from src/smartform/menu-pdf.ts ===========================================================================

// THE MAIN-MENU PDF: one PDF with a menu page and every form, built in the browser
// A port of lc-form's build_all.py. The PDF opens with ONLY the menu page. Every form's pages are hidden page templates ("LC_0",
// "LC_1" ..., and "LC_qrx" for the extra QR code page): ticking the terms box and clicking a form runs openForm (the document script
// "00 menu", MENU_JS in acrobat-js.ts), which copies that form's templates in after the menu. Each form keeps its own fields
// ("LC.applicant_name") and its own scripts, renamed to match (scoped()). The caller says WHICH forms and how the menu is grouped
// (MenuConfig), so a version of the menu with other forms uses the same builder.

export interface MenuEntry { code: string; form: Template; answers: Values; title?: string }  // title: the menu's own wording for the form (else the form's title)   // code: the form's name in field names ("LC" -> "LC.applicant_name")
export interface MenuConfig { title: string; terms: string; groups: { group: string; forms: MenuEntry[] }[] }

/** One line of a menu: the group it is under, the form's name in field names (code), the form's file (a smart form's, or a Local form's .json) and its own wording (else the form's title). */
export interface MenuItem { group: string; code: string; file: string; title?: string }
/** A country's menu: its own title, and either `entries` (the whole menu, in order) or which of lc-form's forms (by file name) in what order; a group left empty is dropped. */
export interface MenuOptions { title?: string; files?: string[]; entries?: MenuItem[] }

/** The lines of the menu as lc-form's build_all.py has them (its groups and codes, narrowed and ordered by `files`), or the country's own `entries`. */
export function menuItems(options: MenuOptions = {}): MenuItem[] {
  if (options.entries) return options.entries;
  const { files } = options, rank = (file: string) => files?.indexOf(file) ?? 0;
  return MENU.flatMap(([group, list]) => list.filter(([file]) => !files || files.includes(file)).sort((a, b) => rank(a[0]) - rank(b[0])).map(([file, code]) => ({ group, code, file })));
}

/** The menu from the forms the Studio has (by file name). Lines whose form is missing: an error for lc-form's menu, skipped for a country's own entries (the stale note says so). */
export function mainMenu(forms: { file: string; form: Template; defaults: Values }[], options: MenuOptions = {}): MenuConfig {
  const groups: MenuConfig["groups"] = [];
  for (const { group, code, file, title } of menuItems(options)) {
    const f = forms.find(x => x.file === file);
    if (!f) { if (options.entries) continue; throw new Error(`The main menu needs ${file}, which is not among the smart forms`); }
    (groups.find(g => g.group === group) ?? groups[groups.push({ group, forms: [] }) - 1]).forms.push({ code, form: f.form, answers: f.defaults, title });
  }
  return { title: options.title ?? "Trade Application Forms", terms: TERMS_TEXT, groups };
}

// ---- One form's scripts, made to work beside the others (build_all.py scoped)
/** A form's JavaScript, rewritten for the joined PDF: its fields are "CODE.name", its functions "lcRules_CODE" ..., Reset form clears only
 *  this form, and Print Form prints only this form's pages (its first page is found when the button is pressed, as the form's QR code page
 *  minus beforeQr, the number of pages in front of it in the form). */
export function scoped(js: string, code: string, beforeQr: number, firstField?: string): string {
  // a box with widgets on a template and on a spawned page may give an array (or -1) for .page: lcPageOf gives the spawned page number
  js = js.replace(/\b((?:d|this)\.getField\("__qr"\))\.page\b/g, (_, g: string) => `lcPageOf(${g})`);
  js = js.replace(/\b(qrBox|field)\.page\b/g, (_, g: string) => `lcPageOf(${g})`);
  js = replaceAll(js, "getField(", `getField("${code}." + `);
  js = replaceAll(js, "n = d.getNthFieldName(i);", `n = d.getNthFieldName(i); if (n.indexOf("${code}.") != 0) continue; n = n.slice(${code.length + 1});`);
  js = js.replace(new RegExp(`\\b(${FUNCTIONS.join("|")})\\b`, "g"), m => `${m}_${code}`);
  js = replaceAll(js, "this.print(true, 0, ", `this.print(true, lcPageOf(this.getField("${code}.__qr")) - ${beforeQr}, `);
  // an extra QR code page: this form's template, put right after the QR code page and the extra pages already there
  const call = 'lcSpawnExtra(d, "qrx", d.numPages)';
  if (!js.includes(call) && js.includes("lcSpawnExtra")) throw new Error("scoped(): the extra QR page call changed");
  js = replaceAll(js, call, `lcSpawnExtra(d, "${code}_qrx", lcPageOf(d.getField("${code}.__qr")) + pages.length + 1)`);
  js = replaceAll(js, "this.resetForm();", `this.resetForm(["${code}"]);`);
  // the hidden __checks calculation runs only for this form: its own box changed, or, with no box named, only while one of its pages is on screen
  const here = firstField
    ? `(function (d) { var f = lcPageOf(d.getField("${code}.${firstField}")), p = d.pageNum; return f >= 1 && p >= f && p < f + ${beforeQr + 1}; })(this)`
    : `(function (d) { var q = lcPageOf(d.getField("${code}.__qr")), p = d.pageNum; return q >= 1 && p >= q - ${beforeQr} && ` +
      `(p <= q || (p <= q + 7 && p <= q + lcExtra_${code}(d).length)); })(this)`;
  return replaceAll(js, "/*calc*/", `if (event.source ? String(event.source.name).indexOf("${code}.") == 0 : ${here}) `);
}

/** Python's json.dumps of a flat object ("key": value, separated by ", "), which MENU_JS's placeholders are filled with. */
function pyJson(o: Record<string, string | number>): string {
  const str = (s: string) => `"${s.replace(/[\\"\u0000-\u001f\u007f-￿]/g, c =>
    ({ "\\": "\\\\", '"': '\\"', "\n": "\\n", "\r": "\\r", "\t": "\\t", "\b": "\\b", "\f": "\\f" } as Record<string, string>)[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)}"`;
  return `{${Object.entries(o).map(([k, v]) => `${str(k)}: ${typeof v === "number" ? v : str(v)}`).join(", ")}}`;
}

// ---- The menu page
const MENU_GREY: [number, number, number] = [0.35, 0.35, 0.35];
const textOp = (s: string, x: number, y: number, size: number, bold = false, colour: readonly number[] = [0, 0, 0]) =>
  `BT /${bold ? "F2" : "F1"} ${fmt(size)} Tf ${colour.map(fmt).join(" ")} rg ${fmt(x)} ${fmt(y)} Td (${pdfString(lay.safe(s))}) Tj ET`;

export async function buildMenuPdf(config: MenuConfig): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const cjk = needsCjk(config) ? await embedCjk(doc) : undefined;
  const ctx = doc.context, fonts = pageFonts(doc, cjk);
  const menu = doc.addPage([lay.W, lay.H]);
  const menuPage: FormPage = { dict: menu.node, ref: menu.ref, ops: [], annots: [] };
  const zapf = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "ZapfDingbats" }));

  const parents: PDFRef[] = [], recalcs: PDFRef[] = [], scripts: [string, PDFRef][] = [], templates: [string, PDFRef][] = [];
  const entries: { group: string; title: string; formCode: string; code: string }[] = [], pagesOf: Record<string, number> = {};
  const action = (code: string) => javascript(doc, code);

  for (const { group, forms } of config.groups)
    for (const { code, form, answers, title } of forms) {
      if (!MENU_CODE.test(code) || code === "ACCEPT" || entries.some(e => e.code === code)) throw new Error(`The menu code "${code}" is not allowed or is used twice`);
      let before = 0;
      const { image, pictures } = await embedPictures(doc, form, answers);
      const parts = addForm(doc, form, answers, {
        cjk,
        makePage: () => hiddenPage(doc), scriptLinks: true, image,
        js: pages => { before = pages - 1; return text => scoped(text, code, before); },
      });
      if (parts.laid.qr.page !== parts.pages.length - 1) throw new Error(`${code}: the QR code page is not the last page`);
      // the form's fields go under one parent field named after the form ("BG" -> "BG.applicant_name")
      const parent = ctx.obj({ T: lit(code), Kids: parts.fields });
      const parentRef = ctx.register(parent);
      for (const f of parts.fields) ctx.lookup(f, PDFDict).set(PDFName.of("Parent"), parentRef);
      parents.push(parentRef);
      recalcs.push(parts.checks);
      scripts.push([`${String(scripts.length).padStart(2, "0")} ${code}`, ctx.register(ctx.obj({ S: "JavaScript", JS: ctx.register(ctx.flateStream(cp1252(parts.docScript))) }))]);
      parts.pages.forEach((p, pi) => { // a "Main menu" button beside Check form / Reset form
        const x = lay.W - lay.M - 3 * 68 + 4 - (pi === 0 ? parts.laid.headerShift : 0);
        p.ops.push(`q ${lay.ACCENT.map(fmt).join(" ")} rg ${fmt(x)} ${fmt(lay.H - 25)} 64 13 re f Q ` + textOp("Main menu", x + (64 - lay.width("Main menu", 8)) / 2, lay.H - 21.5, 8, false, [1, 1, 1]));
        p.annots.push(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: [x, lay.H - 25, x + 64, lay.H - 12].map(num), Border: [0, 0, 0], A: action(`menuBack(this, "${code}");`) })));
      });
      for (const p of [...parts.pages, parts.template!]) sealPage(doc, p, fonts, pictures);
      parts.pages.forEach((p, k) => templates.push([`${code}_${k}`, p.ref]));
      templates.push([`${code}_qrx`, parts.template!.ref]);
      entries.push({ group, title: title ?? form.title, formCode: /[A-Z]+-\d+/.exec(form.formCode ?? "")?.[0] ?? "", code });
      pagesOf[code] = before + 1;
    }

  // the menu page
  const ops = [textOp("DEMO BANK · TRADE SERVICES", lay.M, lay.H - 28, 9, true), `0 G 0.8 w ${fmt(lay.M)} ${fmt(lay.H - 34)} m ${fmt(lay.W - lay.M)} ${fmt(lay.H - 34)} l S`, textOp(config.title, lay.M, lay.H - 58, 15, true),
    textOp("Please select the form that you require. Every form is kept in this PDF after this page, with its own answers; Main menu brings you back here.", lay.M, lay.H - 76, 9)];
  const terms = lay.wrap(config.terms, 9, lay.W - 2 * lay.M - 24);
  terms.forEach((ln, k) => ops.push(textOp(ln, lay.M + 24, lay.H - 98 - k * 11, 9)));
  const boxRect = [lay.M, lay.H - 100, lay.M + 12, lay.H - 88];
  let y = lay.H - 128 - 11 * (terms.length - 1);
  const links: [number[], string][] = [];
  for (const { group } of config.groups) {
    ops.push(textOp(group, lay.M, y, 12, true));
    y -= 18;
    for (const e of entries.filter(e => e.group === group)) {
      const lines = lay.wrap(e.title, 9.5, lay.W - 2 * lay.M - 18 - 130);
      lines.forEach((ln, k) => ops.push(textOp(ln, lay.M + 18, y - k * 11.5, 9.5)));
      ops.push(textOp(`Form ${e.formCode}`, lay.W - lay.M - lay.width(`Form ${e.formCode}`, 8), y, 8, false, MENU_GREY));
      links.push([[lay.M + 14, y - 4 - 11.5 * (lines.length - 1), lay.W - lay.M, y + 11], e.code]);
      y -= 17 + 11.5 * (lines.length - 1);
    }
    y -= 10;
  }
  ops.push(textOp("Open this PDF in Adobe Acrobat or Reader with JavaScript on: the forms are checked, and a click here goes to a form, only with JavaScript.", lay.M, 50, 8, false, MENU_GREY));
  if (y <= 70) throw new Error("menu text runs into the footer");
  menuPage.ops = ops;
  for (const [rect, code] of links)
    menuPage.annots.push(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: rect.map(num), Border: [0, 0, 0], A: action(`openForm(this, "${code}");`) })));

  // the terms tick box (field "ACCEPT"): black outline, white, a tick when on; off = /Off, on = /Yes
  const [bw, bh] = [boxRect[2] - boxRect[0], boxRect[3] - boxRect[1]];
  const box = `1 g 0 0 ${fmt(bw)} ${fmt(bh)} re f 0 G 0.75 w 0.375 0.375 ${fmt(bw - 0.75)} ${fmt(bh - 0.75)} re S `;
  const ap = (body: string) => ctx.register(ctx.flateStream(latin1(body), { Type: "XObject", Subtype: "Form", BBox: [0, 0, bw, bh], Resources: { Font: { ZaDb: zapf } } }));
  const on = ap(box + `q 0 g BT /ZaDb ${fmt(bh * 0.8)} Tf ${fmt(bw * 0.15)} ${fmt(bh * 0.22)} Td (4) Tj ET Q`), off = ap(box);
  const accept = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Widget", FT: "Btn", T: lit("ACCEPT"), TU: lit(config.terms), V: "Off", AS: "Off", Rect: boxRect.map(num), F: 4, P: menu.ref,
    DA: lit("/ZaDb 0 Tf 0 g"), MK: { CA: lit("4") }, AP: { N: { Yes: on, Off: off }, D: { Yes: on, Off: off } } }));
  menuPage.annots.push(accept);
  sealPage(doc, menuPage, fonts);
  menu.node.set(PDFName.of("AA"), ctx.obj({ O: action("try { menuPageOpen(this); } catch (e) {}") }));

  // one AcroForm for all, every form's document script, the menu's own script, bookmarks
  const helv = fonts.helvetica;
  const dr = { Font: { Helv: helv, Helvetica: helv, ZaDb: zapf, ...(cjk?.refs ?? {}) } };
  doc.catalog.set(PDFName.of("AcroForm"), ctx.register(ctx.obj({ Fields: [...parents, accept], DR: dr, DA: lit("/Helv 0 Tf 0 g"), CO: recalcs })));
  const menuJs = fill(MENU_JS, { PAGES: pyJson(pagesOf), TITLES: pyJson(Object.fromEntries(entries.map(e => [e.code, e.title]))) });
  if (/[^\n\t\x20-\x7e]/.test(menuJs)) throw new Error("the menu script has characters that break Acrobat");
  scripts.push(["00 menu", ctx.register(action(menuJs))]);
  const byName = (a: [string, PDFRef], b: [string, PDFRef]) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  doc.catalog.set(PDFName.of("Names"), ctx.obj({
    JavaScript: { Names: scripts.sort(byName).flatMap(([n, r]) => [lit(n), r]) },
    Templates: { Names: templates.sort(byName).flatMap(([n, r]) => [lit(n), r]) },
  }));

  // bookmarks: Main menu, then every form
  const marks = [{ title: "Main menu", js: "menuBookmark(this);" }, ...entries.map(e => ({ title: e.title, js: `openForm(this, "${e.code}");` }))];
  const outlines = ctx.nextRef(), refs = marks.map(() => ctx.nextRef());
  marks.forEach((m, i) => ctx.assign(refs[i], ctx.obj({ Title: lit(m.title), Parent: outlines, ...(i ? { Prev: refs[i - 1] } : {}), ...(i < marks.length - 1 ? { Next: refs[i + 1] } : {}), A: action(m.js) })));
  ctx.assign(outlines, ctx.obj({ Type: "Outlines", First: refs[0], Last: refs[refs.length - 1], Count: marks.length }));
  doc.catalog.set(PDFName.of("Outlines"), outlines);
  doc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
  doc.setTitle(config.title);
  doc.setCreator("PDF Template Studio");
  return doc.save({ useObjectStreams: false });
}
