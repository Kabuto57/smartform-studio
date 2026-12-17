// THE SMART FORMS' LAYOUT, in the browser: the compact design (lc-form-extras/redesign-mockup/compact-design-spec.md)
// Where every section, question and box goes. The studio's canvas draws it and writes PDFs from it (form-pdf.ts adds
// the Acrobat scripts). This is the studio's own layout engine now (it no longer copies lc-form's layout.py): the
// questions, their ids, rules and scripts are exactly as before; only where they sit and how they look changed.
// Shapes are kept as objects (not PDF drawing commands), and it also records where each section and question was
// drawn (`sections`, `questions`), for the canvas to select and drag.
import METRICS from "./metrics.json";
import { ANOTHER_W, ANOTHER_H, expandRepeat, rowCount, rowsId, rowId, addName, removeName, repeatCols, ADD_TIP, REMOVE_TIP, HEAD_H, ROW_H, ROW_STEP, REM_W, ADD_W, ADD_H } from "./repeat";
import { BUTTONS, LINES_MAX, choicesOf, allChoicesOf, validLines, activeRules, isActive, isRequired, type Block, type Field, type Frame, type HeaderButtons, type HeaderSizes, type Logo, type MoveRule, type PageShape, type QrButtons, type Rule, type RuleEdit, type Section, type Style, type Template, type Values, type PresetName, type Profile, type RepeatOf, type ThemeName } from "./model";

// ---- 1. Settings (layout.py section 1)
export const W = 595.28, H = 841.89, M = 42;
export const BOTTOM = 30;
export const PAGE_ROOM = H - 34 - BOTTOM; // room for content on a page after its header (lc-form's PAGE_ROOM)
export type RGB = readonly [number, number, number];
export const RED: RGB = [0.8, 0, 0], INK: RGB = [0, 0, 0], GREY: RGB = [0.35, 0.35, 0.35], RULE: RGB = [0.75, 0.75, 0.75];
export const SHADOW: RGB = [0.9, 0.91, 0.93], WHITE: RGB = [1, 1, 1], ACCENT: RGB = [0, 0, 0], TINT: RGB = [0.88, 0.88, 0.88], BANK_SHADE: RGB = [0.95, 0.95, 0.95];
export const LABEL = 6.5, TEXT = 8.5, OPT = 7.5, BOX = 13, COLUMNS = 12, COLUMN_GAP = 4, PAD = 6, BAND = 18, SECTION_GAP = 5, INDENT = 13, SIGN_OFF = 46;
export const BUTTON_W = 110, BUTTON_H = 18, BUTTON_ROW = BUTTON_H + 6;

// ---- 2. Text helpers
const PLAIN: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "..." };
/** Chinese characters, CJK punctuation and full-width forms: drawn with the embedded Noto Sans font, one em wide each (src/cjk.ts). */
export const CJK_CLASS = "\\u3000-\\u303f\\u3400-\\u4dbf\\u4e00-\\u9fff\\uff00-\\uffef";
export const CJK = new RegExp(`[${CJK_CLASS}]`);
/** Text the PDF can draw: Latin-1 and the Euro sign in Arial/Helvetica, Chinese in Noto Sans. Curly quotes and dashes become plain ones; anything else unknown becomes "?". */
export const safe = (s?: string) => (s ?? "").replace(new RegExp(`[^\\n\\x20-\\x7e\\xa0-\\xff€${CJK_CLASS}]`, "g"), c => PLAIN[c] ?? "?");

type Metrics = { widths: Record<string, number>; kern: Record<string, number> };
const FONTS = METRICS as { helv: Metrics; bold: Metrics };
/** How wide text is, in points (Adobe's Helvetica widths and kerning, as Acrobat draws it). */
export function width(text: string, size: number, bold = false) {
  const m = bold ? FONTS.bold : FONTS.helv;
  let units = 0;
  for (let i = 0; i < text.length; i++) units += CJK.test(text[i]) ? 1000 : (m.widths[text[i]] ?? 0) + (i + 1 < text.length ? m.kern[text.slice(i, i + 2)] ?? 0 : 0); // (a Chinese character is one em wide in Noto Sans: no font file is needed to lay out)
  return (units * size) / 1000;
}
/** Splits text into lines no wider than max (breaking between words). */
export function wrap(text: string, size: number, max: number, bold = false) {
  const lines: string[] = [];
  for (const paragraph of safe(text).split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      // Chinese has no spaces: any character may end a line, so a word is cut into pieces (joined without a space)
      const pieces = word.match(new RegExp(`[${CJK_CLASS}]|[^${CJK_CLASS}]+`, "g")) ?? [""];
      pieces.forEach((piece, i) => {
        const longer = line ? (i ? line + piece : `${line} ${piece}`) : piece;
        if (line && width(longer, size, bold) > max) { lines.push(line); line = piece; }
        else line = longer;
      });
    }
    lines.push(line);
  }
  return lines;
}

// ---- What a layout is made of
export type Shape =
  | { t: "text"; s: string; x: number; y: number; size: number; bold: boolean; color: RGB; ls?: number; hint?: boolean; d?: true } // d: a page item's words (PageShape), not the form's own;  ls: letter spacing; hint: pale words inside an empty box, drawn on the canvas only (the PDF keeps them as the box's hover text)
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; w: number; color: RGB }
  | { t: "rect"; x: number; y: number; w: number; h: number; fill?: RGB; border?: RGB; bw?: number; dash?: boolean; r?: number } // r: rounded corners (a page item)
  | { t: "ellipse"; x: number; y: number; w: number; h: number; fill?: RGB; border?: RGB; bw?: number } // (a page item)
  | { t: "image"; ref: string; x: number; y: number; w: number; h: number; alt?: string }; // y is the bottom edge; ref is the image's hash
export interface Look { /* r: rounded corners (the style profile's answer boxes); ink: a button caption in this colour (default white) */ ink?: RGB; border?: RGB; bw?: number; bg?: RGB | null; hidden?: boolean; state?: string; caption?: string; flags?: number; under?: boolean; arrow?: boolean; r?: number } // under: only the bottom edge of the border is drawn (a line to write on)
/** One clickable box of a field: rect = [x1, y1, x2, y2] (PDF points, y up from the page bottom). */
export interface Widget extends Look { page: number; rect: [number, number, number, number] }
export interface PdfField {
  name: string;
  type: "text" | "choice" | "check" | "radio" | "button";
  widgets: Widget[];
  tooltip?: string; required?: boolean; value?: string | number | boolean | null; options?: string[];
  multiline?: boolean; max?: number; size?: number; readOnly?: boolean; format?: string;
  shown?: string;     // a date box that displays differently from its value (DD Mon, YYYY): the words drawn in it
  shrink?: boolean;   // the longest allowed answer would not fit the box: the PDF lets Acrobat shrink the text
  script?: string;    // a section button: which of lc-form's button scripts it runs (src/smartform)
}
/** A drawn area: y is its BOTTOM edge. */
export interface Box { page: number; x: number; y: number; w: number; h: number }
export interface Laid {
  pages: Shape[][];
  fields: PdfField[];
  links: { page: number; rect: [number, number, number, number]; target: number }[];
  sections: (Box & { si: number })[];         // one per section per page it is on
  texts: (Box & { ti: number })[];            // a fixed copy's printed words (Template.texts), for hit-testing
  questions: (Box & { id: string; si: number })[];
  blocks: (Box & { id: string; si: number })[];  // static design blocks, for hit-testing (never in `questions`)
  deco: (Box & { id: string; hidden?: boolean; locked?: boolean })[]; // the page items (Template.shapes) in their stacking order, hidden ones too (they are not drawn), for hit-testing
  logo?: Box;                                    // the header logo on the first page
  buttons?: HeaderButtons;                       // the Check form / Reset form edits, only when the form has some (so an unedited form lays out as before)
  qrButtons?: QrButtons;                         // QR button edits, only when set (so an unedited form lays out as before)
  leaders: Record<string, string>; // a later line of a combined box -> the question whose width and box it shares
  rows: { si: number; ids: string[]; cols: number[]; max?: number[]; of: number; starts?: number[] }[]; // the grid: each row's questions and their columns (starts: 0-based start columns when offset/aligned)
  qrExtra: Shape[];                            // the hidden page template for codes 3 and up (not one of `pages`)
  headerShift: number;                         // how far the Check form / Reset form buttons moved left to make room for the application date in the header
  lastQuestionPage: number;
  spare: number;                               // room left at the end of the last page of questions
  qrBox?: Box;                                 // a fixed copy's QR code section (Template.qrBlock), for hit-testing
  qr: { page: number; slots: [number, number, number][]; button: [number, number]; extra?: [number, number, number][]; single?: boolean }; // extra: where the two codes of an extra page sit, when they are not where the QR page's are; single: one button, Save and Print
}

/** `v` as a finite number from lo to hi; `d` when it is not a number at all. */
const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
/** A page number or count from a form file: not a number -> 0, never more than MAX_PAGES. */
const MAX_PAGES = 49, pageNo = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.min(MAX_PAGES, Math.max(0, Math.floor(n))) : 0);
/** The minimum / default size of a QR code section: the code is QR_SIDE points square (big, so it scans from paper); the block holds its heading, note, button and a margin. */
export const QR_SIDE = 340, QR_BLOCK = { w: 400, h: 445 };
/** A form's qrBlock (respecting custom w/h clamped to [QR_BLOCK.w, W] x [QR_BLOCK.h, H], defaulting to QR_BLOCK), kept on the page, or undefined when its page, x or y is not a finite number. */
export const qrFrame = (b?: Frame): Frame | undefined => {
  if (!b || ![b.page, b.x, b.y].every(n => typeof n === "number" && Number.isFinite(n))) return undefined;
  const w = clamp(b.w, QR_BLOCK.w, W, QR_BLOCK.w), h = clamp(b.h, QR_BLOCK.h, H, QR_BLOCK.h);
  return { page: pageNo(b.page), x: Math.max(0, Math.min(W - w, b.x)), y: Math.max(h, Math.min(H, b.y)), w, h };
};
const sizeOk = (pw: unknown, ph: unknown) => typeof pw === "number" && typeof ph === "number" && pw > 0 && ph > 0 && Number.isFinite(pw) && Number.isFinite(ph);

// ---- 3. The compact design (compact-design-spec.md, rules 1-16). Everything below is measured with Helvetica metrics.
const LINE_RE = /\s*\((line )?\d+\)\s*$/i;
const GAP_X = 9, GAP_Y = 2;                       // inside a row of choices
const SEP_GAP = 7;                                // a divider and the room around it
const LIGHT: RGB = [0.89, 0.89, 0.89], DARK: RGB = [0.5, 0.5, 0.5], HINT: RGB = [0.6, 0.6, 0.6];
const TINT_BLUE: RGB = [0.8, 0.84, 1], OLD_GREY: RGB = [0.831, 0.816, 0.784]; // a fixed copy's field tint, and the old form's grey for a locked box
const OFF_FILL: RGB = [0.86, 0.86, 0.86], OFF_LINE: RGB = [0.6, 0.6, 0.6], RECESSED_FILL: RGB = [229 / 255, 231 / 255, 235 / 255]; // a box that does not apply yet (the same greys the form's script paints) and #E5E7EB recessed fill for Soft-Card locked/read-only boxes
const words = (t: string) => (t.toLowerCase().match(/[a-z0-9]+/g) ?? []);
const STOP = new Set(["to", "the", "of", "a", "an", "and", "or", "for", "in", "on", "by", "with", "as", "is"]);

/** One thing in a section: it is `h` tall and drawn with its top-left corner at (x, top), `w` wide. */
interface Part { h: number; sep: "light" | "dark" | "none"; paint: (x: number, top: number, w: number) => void; ids?: string[]; cols?: number[]; max?: number[]; starts?: number[] }
/** A question in the list a section is made of: `items` is set for a box with lines (the first question holds the rest); `label` overrides the wording shown ("" = no label). */
interface It { q: Field; items?: Field[]; label?: string }
/** Something small on a row of choices: `flex` = it takes the room left on its line (at least that wide). */
interface Atom { w: number; min?: number; flex?: number; grow?: boolean; shrink?: boolean; h?: number; paint: (x: number, top: number, w?: number) => void }
const rules = (q: Field) => [...(q.requiredIf ?? []), ...(q.activeIf ?? [])];

/** Lays the form out. */
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "07/12/2026" as "07 Dec, 2026" (anything else as it is). */
export const dateWords = (d: string) => { const p = d.split("/"); return p.length === 3 && MON[+p[1] - 1] ? `${p[0]} ${MON[+p[1] - 1]}, ${p[2]}` : d; };
const todayText = () => { const t = new Date(); return `${String(t.getDate()).padStart(2, "0")}/${String(t.getMonth() + 1).padStart(2, "0")}/${t.getFullYear()}`; };
function layOnce(form: Template, given: Values, opt: { noQr?: boolean } = {}): Laid {
  // a fixed copy's starting answers: `default` (the word "today" on a date is the day the form is made), unless the answers already say
  const answers: Values = { ...Object.fromEntries(form.sections.flatMap(s => s.fields).filter(q => q.default !== undefined && !(q.id in given)).map(q => [q.id, q.default === "today" ? todayText() : q.default!])), ...given };
  const ST = styleOf(form), SECTION_GAP = ST.gap, LABEL = ST.label, TEXT = ST.text, BOX = Math.max(13, TEXT + 4.5, styleProfile(form).boxHeight, CJK.test(JSON.stringify([form, answers])) ? 18 : 0), LH = Math.round(LABEL * 12) / 10, LB = LABEL === 6.5 ? 6.2 : LABEL * 0.95; // the form's look (the module's constants when nothing is set); a taller answer text makes the boxes taller; a form with Chinese has 18 pt boxes (Acrobat redraws a box holding Chinese with its own Chinese font, auto size: in 13 pt it shrinks and sits low)
  const out: Laid = { pages: [], fields: [], links: [], sections: [], texts: [], questions: [], blocks: [], deco: [], rows: [], leaders: {}, qrExtra: [], lastQuestionPage: 0, spare: 0, headerShift: 0, qr: { page: 0, slots: [], button: [0, 0] } };
  const questions = form.sections.flatMap(s => s.fields);
  // the form's style profile (design tokens), resolved for a section / a question; a placed-by-hand copy keeps the bank's own look (the classic one)
  const secOfQ = new Map(form.sections.flatMap(s => s.fields.map(q => [q, s] as const)));
  const PF = (s?: Section, q?: Field) => (isFixed(form) ? PROFILE_CLASSIC : styleProfile(form, s ?? (q && secOfQ.get(q)), q)), P0 = PF(), HB = P0.headBold;
  const TK = P0.tickSize, TD = (TK - 8) / 2; // a tick box or round is drawn this big, centred on its 8 pt slot
  const byId = new Map(questions.map(q => [q.id, q]));
  // questions combined into one box with lines: the first holds the rest (each stays its own field); a "(line 2)" question after a text question joins it too
  const groups = new Map<string, Field[]>(), followers = new Set<string>();
  for (const s of form.sections) s.fields.forEach((q, i) => {
    if (followers.has(q.id)) return;
    const declared = validLines(s.fields, i);
    if (declared.length) { groups.set(q.id, [q, ...declared.map(id => byId.get(id)!)]); declared.forEach(id => followers.add(id)); return; }
    if (q.kind !== "text" || q.lines?.length) return;
    const more: Field[] = [];
    for (let k = i + 1; k < s.fields.length && more.length < LINES_MAX - 1; k++) { const g = s.fields[k]; if (g.kind === "text" && !g.lines?.length && LINE_RE.test(g.label)) more.push(g); else break; }
    if (more.length) { groups.set(q.id, [q, ...more]); more.forEach(g => followers.add(g.id)); }
  });
  for (const [lead, g] of groups) g.slice(1).forEach(x => { out.leaders[x.id] = lead; }); // (a later line follows its first line's width)
  const dateQ = byId.get("application_date")?.kind === "date" ? byId.get("application_date") : undefined; // drawn in the page header
  out.headerShift = dateQ && !isFixed(form) ? 80 + 3 + width("Application date", LABEL) + 8 + 12 : 0; // the buttons move left by this much
  let page = -1, top = 0, curSi = 0;

  // drawing primitives
  const txt = (s: string, x: number, y: number, size: number, bold = false, color: RGB = ST.color ?? INK, p = page) => { out.pages[p].push({ t: "text", s, x, y, size, bold, color }); };
  const ln = (x1: number, y1: number, x2: number, y2: number, w: number, color: RGB, p = page) => { out.pages[p].push({ t: "line", x1, y1, x2, y2, w, color }); };
  const rc = (x: number, y: number, w: number, h: number, o: { fill?: RGB; border?: RGB; bw?: number; dash?: boolean; r?: number }) => { out.pages[page].push({ t: "rect", x, y, w, h, ...o }); };
  const reg = (id: string, x: number, y: number, w: number, h: number) => { out.questions.push({ id, si: curSi, page, x, y, w, h }); };

  // the logo's numbers made safe: a height the header band holds (12..24 pt), and a pixel size that is real or the image counts as missing
  const logo = form.logo, logoOk = !!logo && sizeOk(logo.pw, logo.ph), logoH = clamp(logo?.h, 12, 24, 24);
  const logoW = logo ? (logoOk ? (logoH * logo.pw) / logo.ph : logoH) : 0;
  const logoLeft = !!logo && logo.align !== "right", logoGap = logoLeft ? logoW + 8 : 0; // header text moves right of a left logo
  /** A small or rounded header button's background shape (the PDF widget on top has no fill so Acrobat does not draw square corners over it). */
  const softBacks = (p = 0) => {
    for (const b of headerButtons(out.pages.length, form.buttons, out.headerShift)) {
      if (b.page !== p || b.hidden) continue;
      if (b.size || (b.r !== undefined && b.r > 0)) {
        const fill = hexRGB(b.bg) ?? (b.size ? SOFT_FILL : ACCENT);
        const border = hexRGB(b.border) ?? (b.size ? SOFT_LINE : undefined);
        const r = b.r ?? 3;
        out.pages[p].push({ t: "rect", x: b.x, y: b.y, w: b.w, h: b.h, fill, ...(border && { border }), bw: border ? 0.5 : 0, ...(r > 0 && { r }) });
      }
    }
  };
  function newPage(first = false) {
    page = out.pages.push([]) - 1;
    const issuer = safe(form.issuer).toUpperCase();
    if (logo) { // right: beside the Check form / Reset form buttons, not under them
      const box = { page, x: logoLeft ? M : W - M - 136 - 4 - (first ? out.headerShift : 0) - logoW, y: H - 27.5, w: logoW, h: logoH }; // 2 pt over the rule, 3 pt under the page top at most
      out.pages[page].push({ t: "image", ref: logoOk ? logo.img : "", x: box.x, y: box.y, w: box.w, h: box.h, alt: logo.alt });
      out.logo ??= box;
    }
    if (issuer) txt(issuer, M + logoGap, H - 22, first ? headerSizes(form.sizes).issuer : 7, true, ACCENT);
    if (!first) { // the running title shrinks to stop short of the Check form button instead of running under it
      const tx = M + logoGap + (issuer ? width(issuer, 7, true) + 8 : 0), t = safe(form.title), room = W - M - 136 + 4 - 8 - tx;
      txt(t, tx, H - 22, Math.min(7, (7 * Math.max(room, 20)) / Math.max(width(t, 7), 1)), false, GREY);
    }
    const rule = form.rule; // an edited rule: its own thickness, a move up or down, or hidden (the content below does not move)
    if (!rule?.hide) ln(M, ruleY(rule), W - M, ruleY(rule), rule ? clamp(rule.w, 0.25, 6, first ? 1.5 : 0.5) : first ? 1.5 : 0.5, ACCENT);
    top = H - 34;
    softBacks(page);
  }

  const addField = (name: string, type: PdfField["type"], more: Partial<PdfField> = {}) => {
    const f: PdfField = { name, type, widgets: [], ...more };
    out.fields.push(f);
    return f;
  };
  const addWidget = (f: PdfField, x: number, y: number, w: number, h: number, look: Look = {}) => {
    const b = look.border ? look.bw ?? 0 : 0; // the box grows by half its border on each side
    f.widgets.push({ page, rect: [x - b / 2, y - b / 2, x + w + b / 2, y + h + b / 2], ...look });
  };

  // ---- how a question looks
  const isBlank = (a: Values[string] | undefined) => a === undefined || a === "" || a === false || (Array.isArray(a) && !a.length);
  const need = (q: Field) => isRequired(q, answers);
  const always = (q: Field) => need(q) && !!q.required;
  const starred = (q: Field) => !!q.required || !!q.requiredIf?.length; // room is kept for the * of a question that may be mandatory
  const lookOf = (q: Field, tick = false): Look => {
    const pf = PF(undefined, q), edge = tick ? pf.tickBorder : pf.boxBorder, rr = !tick && pf.boxRadius ? { r: pf.boxRadius } : {}; // (a tick box stays square, a pick-one round)
    const l: Look = need(q) && isBlank(answers[q.id]) ? { border: RED, bw: 1.25, bg: pf.boxFill, ...rr } : { border: edge, bw: pf.boxBorderW, bg: pf.boxFill, ...rr }; // a blank mandatory box is red (a copied form too: no wait for Check form)
    return activeRules(q).length ? (isActive(q, answers) || !(["text", "long", "date", "select"].includes(q.kind)) ? { ...l, bg: null } : need(q) && isBlank(answers[q.id]) ? { ...l, bg: OFF_FILL } : { border: OFF_LINE, bw: 0.75, bg: OFF_FILL, ...rr }) : l;
  };
  /** The answer text size of a question: its own `look.textSize`, else the form's. */
  const txtOf = (q: Field) => styleProfile(form, secOfQ.get(q), q).textSize ?? TEXT;
  const tickW = (f: PdfField, x: number, y: number, look: Look) => addWidget(f, x - TD, y - TD, TK, TK, look);

  /** A rounded answer box is ONE thing made from the question's look: a static rounded page shape (fill, border) with its inner rules, under a transparent field, and the red outline `<id>__ring` over it
   *  while a mandatory answer is wrong (Acrobat cannot round a field's own border, and redraws a field's own fill and border square). (x, y, w, h): the box; `rules`: the y of each inner rule. */
  function softBox(q: Field, pf: NonNullable<ReturnType<typeof boxLook>>, x: number, y: number, w: number, h: number, rules: number[] = []) {
    const r = Math.min(pf.boxRadius, w / 2, h / 2);
    const locked = (activeRules(q).length > 0 && !isActive(q, answers)) || !!q.words?.length;
    rc(x, y, w, h, { fill: locked ? RECESSED_FILL : pf.boxFill, border: pf.boxBorder, bw: pf.boxBorderW, r });
    for (const ry of rules) ln(x, ry, x + w, ry, 0.5, pf.boxRule);
    if (!ringed(form, q)) return;
    addWidget(addField(`${q.id}__ring`, "text", { readOnly: true, value: "" }), x, y, w, h, { border: RED, bw: 0.75, bg: null, r, ...(need(q) && isBlank(answers[q.id]) && !(q.row && hideFlags(q).flags) ? {} : { flags: 34 }) }); // (a row of a repeating group that is not shown has no outline)
  }
  /** The field in a flowed form's rounded box sits this far inside it, so Acrobat's own highlight of the field stays inside the rounded shape. (A hand-placed form's box grows out of the field instead: BOX_PAD.) */
  const INSET_X = 2, INSET_Y = 1;
  function placeBox(q: Field, x: number, y: number, w: number, h: number, look: Look = lookOf(q), inGroup = false) {
    const answer = answers[q.id], str = typeof answer === "string" ? answer : "";
    const rounded = boxLook(form, q);
    if (rounded) {
      look = { ...look, border: undefined, bw: 0, bg: null, r: undefined };
      if (!isFixed(form)) { if (!inGroup) softBox(q, rounded, x, y, w, h); x += INSET_X; w -= 2 * INSET_X; y += INSET_Y; h -= 2 * INSET_Y; }
    }
    if (q.kind === "select") {
      const choices = choicesOf(q, answers); // a cascading drop-down: the list for the parent's answer (its own options when there is none)
      const value = str && choices.includes(str) ? safe(str) : null;
      addWidget(addField(q.id, "choice", { tooltip: q.label, required: always(q) && !ringed(form, q), options: choices.map(safe), value, size: txtOf(q) }), x, y, w, h, isFixed(form) ? { ...look, arrow: true } : look); // (a copied form's drop-down draws its arrow itself: a viewer that only draws appearances shows a drop-down)
    } else if (q.kind === "date") {
      // a drop-down of real dates ("id__list"), and a calendar box under it shown by Acrobat's JavaScript
      addWidget(addField(`${q.id}__list`, "choice", { tooltip: safe(q.label), value: str || null, size: txtOf(q) }), x, y, w, h, look);
      addWidget(addField(q.id, "text", { tooltip: `${safe(q.label)} (DD/MM/YYYY)`, value: str, size: txtOf(q), format: "date", ...(q.dateShow ? { shown: dateWords(str) } : {}) }), x, y, w, h, { hidden: true, ...(isFixed(form) ? { flags: 34 } : {}), ...look }); // (a copied form: the calendar box is Hidden + NoView until the script shows it)
    } else {
      const value = str ? safe(str).slice(0, q.max || undefined) : "";
      const room = w - 6, oneLine = q.kind === "text" ? safe(str).replace(/\n/g, " ") : "";
      addWidget(addField(q.id, "text", {
        tooltip: q.label, required: always(q) && !ringed(form, q), multiline: q.kind === "long", max: q.max, value, format: q.format, readOnly: !!q.words?.length,
        size: Math.min(txtOf(q), oneLine ? (txtOf(q) * room) / Math.max(room, width(oneLine, txtOf(q))) : txtOf(q)),
        shrink: q.kind === "text" && room < width("N".repeat(q.max || 35), TEXT),
      }), x, y, w, h, look);
    }
  }

  // ---- labels (6.5 pt, above the box, the * glued to the last word)
  function labelLines(text: string, star: boolean, w: number): string[] {
    const s = safe(text).trim();
    if (!s) return [];
    const lines = wrap(s, LABEL, w);
    const last = lines.length - 1, parts = lines[last].split(" ");
    if (star && parts.length > 1 && width(lines[last], LABEL) + 7 > w) { lines[last] = parts.slice(0, -1).join(" "); lines.push(parts[parts.length - 1]); }
    return lines;
  }
  const labH = (lines: string[]) => (lines.length ? lines.length * LH + 1.2 : 0);
  function drawLabel(lines: string[], x: number, y: number, star: boolean, color?: RGB) {
    lines.forEach((l, i) => txt(l, x, y - LB - i * LH, LABEL, false, color));
    if (star && lines.length) txt("*", x + width(lines[lines.length - 1], LABEL) + 1.5, y - LB - (lines.length - 1) * LH, 7.5, true, RED);
  }

  // ---- a question as a cell: label above, then its box
  const itLabel = (it: It) => it.label ?? (it.items ? it.q.label.replace(LINE_RE, "") : it.q.label);
  /** A repeating group's hidden counter, read by the rules (`top`: the section's or the table's top). */
  const repeatCounter = (g: RepeatOf, x: number, top: number) => addWidget(addField(rowsId(g), "text", { value: String(rowCount(g, answers)), size: 8, tooltip: g.label }), x, top - 1, 1, 1, { bg: null, flags: 34 });
  const repeatBtn = (g: RepeatOf, r: number, x: number, y: number, w: number, h: number, look?: { bg?: RGB; border?: RGB; bw?: number; ink?: RGB; size?: number; r?: number }) => { // "+" is row 1's (r = 0), "-" row r's: shown while the row is (the script shows and hides them)
    const on = look
      ? { border: look.border ?? look.bg ?? ACCENT, bg: look.bg ?? ACCENT, bw: look.bw ?? 0, ...(look.ink && { ink: look.ink }), ...(look.r !== undefined && { r: look.r }), flags: (r === 0 ? rowCount(g, answers) < g.max : r <= rowCount(g, answers)) ? 0 : 2 }
      : { border: ACCENT, bg: ACCENT, bw: 0, flags: (r === 0 ? rowCount(g, answers) < g.max : r <= rowCount(g, answers)) ? 0 : 2 };
    if (r === 0) addWidget(addField(addName(g), "button", { size: look?.size ?? 9, tooltip: ADD_TIP, script: "add-row" }), x, y, w, h, { caption: g.add ?? "+ Add row", ...on });
    else addWidget(addField(removeName(g, r), "button", { size: look?.size ?? 9, tooltip: REMOVE_TIP, script: "remove-row" }), x, y, w, h, { caption: g.remove ?? "-", ...on });
  };
  /** A repeating group drawn as a table: the counter, the "+ Add row" under the table and the "-" of each row (at its left; `bh` is a box's height there). */
  function repeatBits(g: RepeatOf, x: number, top: number, w: number, bh: number) {
    const { bx } = repeatCols(g, w);
    repeatCounter(g, x, top);
    if (g.max <= g.min) return;
    if (g.another) { // "Add another": "+" at the right of row 1, each copy's "-" at the right of its row, all the same size
      for (let r = 0; r <= g.max; r++) if (r !== 1 && (r === 0 || r > g.min)) repeatBtn(g, r, x + bx, top - HEAD_H - Math.max(0, r - 1) * ROW_H - bh, ANOTHER_W, Math.min(ANOTHER_H, bh));
      return;
    }
    repeatBtn(g, 0, x + bx, top - HEAD_H - g.max * ROW_H - ADD_H + 2, ADD_W, ADD_H - 2);
    for (let r = g.min + 1; r <= g.max; r++) repeatBtn(g, r, x + bx, top - HEAD_H - (r - 1) * ROW_H - bh, REM_W, bh);
  }
  /** A repeating group drawn as a compact table: one header row of column labels, then `max` rows (the ones past `min` blank and hidden until "+"; AcroForm cannot reflow, so their room stays). */
  function repeatPart(s: Section, w: number): Part {
    const g = s.repeatOf!, cells = s.fields.filter(q => q.row), nc = g.cols.length, { xs, cw } = repeatCols(g, w);
    return { h: HEAD_H + g.max * ROW_H + (g.another ? 0 : ADD_H), sep: "light", paint: (x, y) => {
      g.cols.forEach((c, i) => drawLabel(labelLines(c.label, !!(c.required || c.requiredIf?.length), cw).slice(0, 1), x + xs[i], y - 1, !!(c.required || c.requiredIf?.length), PF(s, c).labelColor));
      cells.forEach((q, k) => { const r = Math.floor(k / nc), by = y - HEAD_H - r * ROW_H - BOX; placeBox(q, x + xs[k % nc], by, cw, BOX, { ...lookOf(q), ...hideFlags(q) }); });
      g.cols.forEach((c, i) => reg(c.id, x + xs[i], y - HEAD_H - BOX - 2, cw, HEAD_H + BOX + 2)); // the editor's hit box: the column's header and its row 1 (id = the column's id); rows 2.. are generated copies and stay unregistered
      repeatBits(g, x, y, w, BOX);
    } };
  }
  const itStar = (it: It) => (it.items ?? [it.q]).some(starred);
  const itNeed = (it: It) => (it.items ?? [it.q]).some(need);
  const boxH = (it: It) => (it.items ? it.items.length * BOX : it.q.kind === "long" ? it.q.height || (it.q.required ? 40 : 32) : Math.max(BOX, txtOf(it.q) + 4.5));
  const fullCol = (W - 2 * M - 2 * PAD - 11 * COLUMN_GAP) / 12;
  const capBox = (q: Field, w: number) => (q.box && q.box < 12 && ["text", "long", "date", "select"].includes(q.kind) ? Math.min(w, q.box * fullCol + (q.box - 1) * COLUMN_GAP) : w);
  const cellLines = (it: It, w: number) => labelLines(itLabel(it), itStar(it), w);
  /** The room a cell's one-line label takes when the profile puts labels beside their boxes (0 = above, as always: a long label, a paragraph, a group). */
  const sideOf = (it: It, w: number) => { const ls = PF(undefined, it.q).labelBeside && !it.items && ["text", "date", "select"].includes(it.q.kind) ? cellLines(it, w) : []; const lw = ls.length === 1 ? width(ls[0], LABEL) + (itStar(it) ? 7 : 0) + 4 : 0; return lw <= 0.45 * w ? lw : 0; };
  function drawCell(it: It, x: number, y: number, w: number, lines: string[], lh: number, side = 0) {
    const h = boxH(it), by = y - lh - h, lc = PF(undefined, it.q).labelColor;
    if (side) { // the label beside its box (the profile's label placement): one line, level with the box, the box after it
      const l = lines[0] ?? "", base = by + h / 2 - LABEL * 0.35, bw = capBox(it.q, w - side);
      const ax = bw < w - side && it.q.align === "right" ? x + w - side - bw : bw < w - side && it.q.align === "center" ? x + (w - side - bw) / 2 : x;
      txt(l, ax, base, LABEL, false, lc);
      if (itStar(it) && l) txt("*", ax + width(l, LABEL) + 1.5, base, 7.5, true, RED);
      placeBox(it.q, ax + side, by, bw, h); reg(it.q.id, ax, by, side + bw, h);
      return;
    }
    const bw = capBox(it.q, w);
    const ax = bw < w && it.q.align === "right" ? x + w - bw : bw < w && it.q.align === "center" ? x + (w - bw) / 2 : x;
    drawLabel(lines, ax, y, itNeed(it), lc);
    if (it.items) {
      const grp = it.items, open = grp.some(g => need(g) && isBlank(answers[g.id])), off = !open && !!activeRules(grp[0]).length && !isActive(grp[0], answers);
      const one = boxLook(form, it.q);
      if (one) softBox(it.q, one, ax, by, bw, h, grp.slice(1).map((_, k) => by + h - (k + 1) * BOX)); // (one rounded box, light rules between the lines)
      else { const pf = PF(undefined, it.q), rr = pf.boxRadius ? { r: pf.boxRadius } : {}; rc(ax, by, bw, h, open ? { border: RED, bw: 1.25, ...rr } : off ? { border: OFF_LINE, bw: 0.75, ...rr } : { border: pf.boxBorder, bw: pf.boxBorderW, ...rr });
        for (let k = 1; k < grp.length; k++) ln(ax, by + h - k * BOX, ax + bw, by + h - k * BOX, 0.4, off ? OFF_LINE : RULE); }
      grp.forEach((g, k) => { placeBox(g, ax, by + h - (k + 1) * BOX, bw, BOX, { bg: off ? OFF_FILL : null }, true); if (k) reg(g.id, ax, by + h - (k + 1) * BOX, bw, BOX); });
      reg(it.q.id, ax, by + h - BOX, bw, BOX + lh);
    } else { placeBox(it.q, ax, by, bw, h); reg(it.q.id, ax, by, bw, h + lh); }
  }

  // ---- widths come from content (rule 6)
  const boxPt = (q: Field) => q.kind === "select" ? Math.min(250, 4.6 * Math.max(0, ...allChoicesOf(q).map(o => o.length)) + 22) : q.kind === "date" ? 80 : Math.max(26, Math.min(260, (q.max || (q.format === "number" || q.format === "amount" ? 5 : 26)) * 4.6 + 8));
  const needW = (it: It, frac: number) => it.items ? (511 * frac / 12) * 0.42 : it.q.kind === "long" ? (511 * frac / 12) * 0.85 : Math.max(3.6 * itLabel(it).length + (it.q.required ? 10 : 4), boxPt(it.q), 40); // (the mockups' own guess of a label's width)
  const isShort = (it: It | undefined) => !!it && !it.items && ["text", "date", "select"].includes(it.q.kind);

  /** The columns an auto-width cell takes at least: it is never narrower than 40 pt. */
  const autoCols = (w: number, gap = COLUMN_GAP) => Math.max(1, Math.ceil((40 + gap) / ((w - 11 * gap) / 12 + gap)));
  /** Cells side by side, widths in proportion to what each needs; labels in a row get the same height. */
  function rowOf(cells: { it: It; w: number }[], w: number, gap = COLUMN_GAP, minLab = 0, each = 0): Part {
    const hasShift = !each && cells.some(c => c.it.q.colsOffset || (c.it.q.align && c.it.q.align !== "left"));
    if (!hasShift) {
      const room = w - gap * (cells.length - 1), cw = (w - 11 * gap) / 12; // (a column of the 12-column grid)
      const set = cells.map(c => (!each && c.it.q.cols ? Math.min(12, c.it.q.cols) : 0)); // cells whose columns were set by hand take exactly those; the others share what is left by need
      const autoC = autoCols(w, gap), nAuto = set.filter(k => !k).length, used = () => set.reduce((a, k) => a + k, 0) + nAuto * autoC;
      while (used() > 12 && Math.max(...set) > 1) set[set.indexOf(Math.max(...set))]--; // a row never has more than 12 columns (a cell without any takes at least its minimum): trim the widest hand-set cell
      const left = room - set.reduce((a, k) => a + (k ? k * cw + (k - 1) * gap : 0), 0), total = cells.reduce((a, c, i) => a + (set[i] ? 0 : c.w), 0);
      const ws = cells.map((c, i) => each || (set[i] ? set[i] * cw + (set[i] - 1) * gap : (Math.max(left, 40 * set.filter(k => !k).length) * c.w) / total));
      const nCols = ws.map((x, i) => set[i] || Math.max(1, Math.round((x + gap) / (cw + gap))));
      const lines = cells.map((c, i) => cellLines(c.it, ws[i])), sides = cells.map((c, i) => sideOf(c.it, ws[i])), lh = Math.max(minLab, ...lines.map((l, i) => (sides[i] ? 0 : labH(l))));
      const h = lh + Math.max(...cells.map(c => boxH(c.it)));
      return { h, sep: "light", ids: cells.map(c => c.it.q.id), cols: nCols, max: nCols.map((_, i) => 12 - nCols.reduce((a, c, j) => a + (j === i ? 0 : c), 0)), paint: (x, y) => { let cx = x; cells.forEach((c, i) => { drawCell(c.it, cx, y, ws[i], lines[i], lh, sides[i]); cx += ws[i] + gap; }); } };
    }
    const cw = (w - 11 * gap) / 12, autoC = autoCols(w, gap);
    const set = cells.map(c => (c.it.q.cols ? Math.min(12, c.it.q.cols) : 0));
    const offs = cells.map(c => Math.max(0, Math.min(11, Math.round(c.it.q.colsOffset ?? 0))));
    const nAuto = set.filter(k => !k).length;
    const used = () => set.reduce((a, k) => a + k, 0) + offs.reduce((a, k) => a + k, 0) + nAuto * autoC;
    while (used() > 12 && Math.max(...offs) > 0) offs[offs.indexOf(Math.max(...offs))]--;
    while (used() > 12 && Math.max(...set) > 1) set[set.indexOf(Math.max(...set))]--;
    const offPts = offs.reduce((a, o) => a + o * (cw + gap), 0);
    const room = w - gap * (cells.length - 1) - offPts;
    const left = room - set.reduce((a, k) => a + (k ? k * cw + (k - 1) * gap : 0), 0), total = cells.reduce((a, c, i) => a + (set[i] ? 0 : c.w), 0);
    const ws = cells.map((c, i) => (set[i] ? set[i] * cw + (set[i] - 1) * gap : (Math.max(left, 40 * set.filter(k => !k).length) * c.w) / total));
    const nCols = ws.map((x, i) => set[i] || Math.max(1, Math.round((x + gap) / (cw + gap))));
    const spareCols = Math.max(0, 12 - nCols.reduce((a, k) => a + k, 0) - offs.reduce((a, k) => a + k, 0));
    const starts: number[] = [];
    let colCursor = 0;
    cells.forEach((c, i) => {
      colCursor += offs[i];
      if (cells.length === 1 && !offs[0]) {
        if (c.it.q.align === "right") colCursor = Math.max(0, 12 - nCols[0]);
        else if (c.it.q.align === "center") colCursor = Math.max(0, Math.floor((12 - nCols[0]) / 2));
      } else if (i === cells.length - 1 && !offs[i] && c.it.q.align === "right") colCursor += spareCols;
      starts.push(colCursor);
      colCursor += nCols[i];
    });
    const lines = cells.map((c, i) => cellLines(c.it, ws[i])), sides = cells.map((c, i) => sideOf(c.it, ws[i])), lh = Math.max(minLab, ...lines.map((l, i) => (sides[i] ? 0 : labH(l))));
    const h = lh + Math.max(...cells.map(c => boxH(c.it)));
    return {
      h, sep: "light", ids: cells.map(c => c.it.q.id), cols: nCols,
      max: nCols.map((_n, i) => 12 - nCols.reduce((a, c, j) => a + (j === i ? 0 : c), 0) - offs.reduce((a, k, j) => a + (j === i ? 0 : k), 0) - offs[i]),
      starts,
      paint: (x, y) => {
        if (cells.length === 1 && !offs[0] && (cells[0].it.q.align === "right" || cells[0].it.q.align === "center")) {
          const cx = cells[0].it.q.align === "right" ? x + w - ws[0] : x + (w - ws[0]) / 2;
          drawCell(cells[0].it, cx, y, ws[0], lines[0], lh, sides[0]);
          return;
        }
        let cx = x;
        cells.forEach((c, i) => {
          cx += offs[i] * (cw + gap);
          if (i === cells.length - 1 && !offs[i] && c.it.q.align === "right") cx = Math.max(cx, x + w - ws[i]);
          drawCell(c.it, cx, y, ws[i], lines[i], lh, sides[i]);
          cx += ws[i] + gap;
        });
      },
    };
  }
  /** Questions one under another in a column (the name / address blocks). */
  function stackOf(its: It[], w: number | number[], gap = 3) {
    const wi = (i: number) => (typeof w === "number" ? w : w[i]);
    const lines = its.map((it, i) => cellLines(it, wi(i))), sides = its.map((it, i) => sideOf(it, wi(i))), hs = its.map((it, i) => (sides[i] ? 0 : labH(lines[i])) + boxH(it));
    return { h: hs.reduce((a, b) => a + b, 0) + gap * (its.length - 1), paint: (x: number, y: number) => { its.forEach((it, i) => { drawCell(it, x, y, wi(i), lines[i], sides[i] ? 0 : labH(lines[i]), sides[i]); y -= hs[i] + gap; }); } };
  }
  // ---- rows of small things: choices, ticks, a label and its box (the mockups' `.row`: 9 pt between items, a label sits 2 pt before its box)
  const radioField = new Map<string, PdfField>();
  const SPACE = (w: number): Atom => ({ w, paint: () => {} });
  const label = (q: Field | undefined, text: string, bold = false): Atom => {
    const s = safe(text);
    return { w: width(s, LABEL, bold) + (q && s && need(q) ? 7 : 0) + 2, paint: (x, y) => { txt(s, x, y - 8.8, LABEL, bold, q && PF(undefined, q).labelColor); if (q && s && need(q)) txt("*", x + width(s, LABEL, bold) + 1.5, y - 8.8, 7.5, true, RED); } };
  };
  /** Atoms one after another as one atom (a question's label and choices that must stay on one line); `id` registers the whole as that question's hit box. */
  const seq = (atoms: Atom[], gap = GAP_X, id?: string): Atom => {
    const w = atoms.reduce((a, b) => a + b.w, 0) + gap * Math.max(0, atoms.length - 1);
    return { w, paint: (x, y) => { let cx = x; atoms.forEach(a => { a.paint(cx, y); cx += a.w + gap; }); if (id) reg(id, x, y - BOX, w, BOX); } };
  };
  /** Static words that must hide with their question (showIf): a read-only text box "<id>__lab" (k = 0, the label) or "<id>__lab<k>" (option k), no border, no fill. */
  const hideFlags = (q: Field) => (!q.showIf?.length || isActive({ ...q, activeIf: q.showIf }, answers) ? {} : { flags: 34 }); // hidden at open (F = 34: Hidden and NoView, so a viewer that ignores scripts or the Hidden bit still shows nothing) while its rule does not hold
  function labBox(q: Field, k: number, text: string, x: number, base: number, size: number, bold = false, wd?: number, ink?: RGB) {
    const w = wd ?? width(text, size, bold) + 5;
    addWidget(addField(k ? `${q.id}__lab${k}` : `${q.id}__lab`, "text", { value: text, readOnly: true, size, tooltip: text }), x - 2, base - size * 0.3 - 1.5, w, size + 3, { bg: null, ...(ink && { ink }), ...hideFlags(q) });
  }
  /** One choice: its round (or square) box at (x, y) and its words (`lines`, one or more) beside it. */
  function drawOpt(q: Field, i: number, x: number, y: number, lines: string[]) {
    const o = (q.options ?? [])[i], look = lookOf(q, true), cy = y - 10.5 - (Math.max(1, lines.length) - 1) * 4.5; // the box sits level with the middle of its words
    if (q.kind === "radio") {
      if (!radioField.has(q.id)) radioField.set(q.id, addField(q.id, "radio", { tooltip: q.label, required: always(q), options: (q.options ?? []).map(safe), value: typeof answers[q.id] === "string" && (q.options ?? []).includes(answers[q.id] as string) ? (q.options ?? []).indexOf(answers[q.id] as string) : null }));
      tickW(radioField.get(q.id)!, x, cy, { state: String(i), ...look, bg: look.bg ?? WHITE, ...hideFlags(q) }); // (hidden at open while its showIf does not hold, even where no script runs)
    } else {
      const a = answers[q.id];
      tickW(addField(`${q.id}__${i}`, "check", { tooltip: `${q.label}: ${o}`, value: Array.isArray(a) && a.includes(o) }), x, cy, { ...look, ...hideFlags(q) });
    }
    if (q.showIf?.length) lines.forEach((l, k) => labBox(q, i + 1, l, x + 11, y - 9.1 - k * 9, OPT)); // hides with the question
    else lines.forEach((l, k) => txt(l, x + 11, y - 9.1 - k * 9, OPT));
  }
  const optionAtoms = (q: Field): Atom[] => (q.options ?? []).map((o, i) => ({ w: 11 + width(safe(o), OPT), paint: (x, y) => drawOpt(q, i, x, y, [safe(o)]) }));
  const tickWidth = (q: Field, bold: boolean) => 11 + width(safe(q.label), OPT, bold) + (need(q) ? 7 : 0);
  const tickAtom = (q: Field, bold = false): Atom => ({ w: tickWidth(q, bold), paint: (x, y) => {
    tickW(addField(q.id, "check", { tooltip: q.label, required: always(q), value: answers[q.id] === true }), x, y - 10.5, lookOf(q, true));
    txt(safe(q.label), x + 11, y - 9.1, OPT, bold);
    if (need(q)) txt("*", x + 11 + width(safe(q.label), OPT, bold) + 1.5, y - 9.1, 8, true, RED);
    reg(q.id, x, y - BOX, tickWidth(q, bold), BOX);
  } });
  /** A label and its box on one line; `flex`: the box takes the room left on its line (at least that wide). */
  const pair = (q: Field, text: string | null, w: number, flex?: number, g = GAP_X): Atom => {
    const l = text === null ? undefined : label(q, text), lw = l ? l.w + g : 0;
    return { w: lw + w, min: lw + 30, flex: flex === undefined ? undefined : lw + flex, paint: (x, y, aw = lw + w) => {
      l?.paint(x, y);
      placeBox(q, x + lw, y - BOX, aw - lw, BOX); reg(q.id, x, y - BOX, aw, BOX);
    } };
  };
  /** The same as two atoms (they may wrap onto separate lines, as the mockups' rows do): the label, then the box. The hit box covers both when they share a line. */
  const split = (q: Field, text: string | null, w: number, o: { grow?: boolean; shrink?: boolean; min?: number; flex?: number; h?: number } = {}): Atom[] => {
    const l = text === null ? undefined : label(q, text), st = { x: 0, y: 0 };
    const lab: Atom[] = l ? [{ w: l.w, paint: (x, y) => { l.paint(x, y); st.x = x; st.y = y; } }] : [];
    return [...lab, { w, min: o.min ?? 30, flex: o.flex, grow: o.grow, shrink: o.shrink, h: o.h, paint: (x, y, aw = w) => { placeBox(q, x, y - (o.h ?? BOX), aw, o.h ?? BOX); const same = l && st.y === y && st.x < x; reg(q.id, same ? st.x : x, y - (o.h ?? BOX), same ? x + aw - st.x : aw, o.h ?? BOX); } }];
  };
  /** One line that never wraps (the mockups' `flex-wrap: nowrap` rows): boxes that grow share the room left, boxes that shrink give way down to their minimum. */
  function nowrap(atoms: Atom[], w: number, gap = GAP_X) {
    const free = w - atoms.reduce((a, b) => a + b.w, 0) - gap * Math.max(0, atoms.length - 1);
    const grow = atoms.filter(a => a.grow), shr = atoms.filter(a => a.shrink), basis = shr.reduce((a, b) => a + b.w, 0);
    const ws = atoms.map(a => free >= 0 ? (a.grow ? a.w + free / grow.length : a.w) : a.shrink ? Math.max(a.min ?? 30, a.w + (free * a.w) / basis) : a.grow ? Math.max(a.min ?? 30, a.w + free / grow.length) : a.w);
    return { h: Math.max(BOX, ...atoms.map(a => a.h ?? 0)), paint: (x0: number, y: number) => { let x = x0; atoms.forEach((a, i) => { a.paint(x, y, ws[i]); x += ws[i] + gap; }); } };
  }
  /** A "please specify" box: no label of its own, its label is a pale hint on the page (the canvas shows it; the PDF has it as the box's hover text). */
  const hintBox = (q: Field, hint: string, grow: boolean): Atom => {
    const h = safe(hint), need60 = Math.max(60, h ? width(h, OPT) + 8 : 0);
    return { w: need60, flex: grow ? 60 : undefined, paint: (x, y, aw = need60) => {
      placeBox(q, x, y - BOX, aw, BOX); reg(q.id, x, y - BOX, aw, BOX);
      if (h && !isActive(q, answers) && isBlank(answers[q.id])) out.pages[page].push({ t: "text", s: h, x: x + 3, y: y - BOX + 3.7, size: OPT, bold: false, color: HINT, hint: true });
    } };
  };
  function flow(atoms: Atom[], w: number, gap = GAP_X) {
    const at: { a: Atom; x: number; row: number; w: number }[] = [];
    let x = 0, row = 0;
    for (const a of atoms) {
      let aw = a.w;
      if (a.flex !== undefined) { if (x > 0 && w - x < a.flex) { row++; x = 0; } aw = Math.max(a.flex, w - x); }
      else {
        if (x > 0 && x + aw > w) { row++; x = 0; }
        if (a.min !== undefined) aw = Math.min(aw, Math.max(a.min, w - x)); // a box shrinks before it runs off the row
      }
      at.push({ a, x, row, w: aw });
      x += aw + gap;
    }
    const rows = atoms.length ? row + 1 : 0;
    return { h: rows * BOX + Math.max(0, rows - 1) * GAP_Y, paint: (x0: number, y: number) => at.forEach(p => p.a.paint(x0 + p.x, y - p.row * (BOX + GAP_Y), p.w)) };
  }
  const flowPart = (atoms: Atom[], ids: string[], w: number, sep: Part["sep"] = "light"): Part => { const f = flow(atoms, w); return { h: f.h, sep, ids, paint: (x, y) => f.paint(x, y) }; };
  type Sub = { h: number; paint: (x: number, y: number) => void };
  const stackSubs = (subs: Sub[], gap = 2): Sub => ({ h: subs.reduce((a, s) => a + s.h, 0) + gap * Math.max(0, subs.length - 1), paint: (x, y) => { subs.forEach(s => { s.paint(x, y); y -= s.h + gap; }); } });
  // the mockups' own width guesses decide which things share a row (a measured width would arrange some rows differently)
  const inlineW = (q: Field) => q.kind === "date" ? 80 : q.kind === "select" ? Math.max(45, Math.min(200, 4.6 * Math.max(0, ...allChoicesOf(q).map(o => o.length)) + 18)) : Math.max(26, Math.min(260, (q.max || (q.format === "number" || q.format === "amount" ? 5 : 26)) * 4.6 + 8));
  const guessRadio = (f: Field) => (f.options ?? []).reduce((a, o) => a + 4.2 * o.length + 16, 0);

  // ---- radio questions, inline (rule 9)
  const specifyFor = (radio: Field, q: Field) => ["text", "select", "date", "long"].includes(q.kind) && rules(q).some(r => r.field === radio.id);
  const longChoice = (q: Field) => (q.options ?? []).some(o => o.length > 70);
  const isSpecify = (x: Field) => /specify|other/i.test(x.label);
  /** A radio question and the boxes its answers open (`extras`, each with the label to show): label and choices on one row, a "please specify" box at the row's end. */
  function radioRow(q: Field, extras: { x: Field; text: string }[], w: number, qText = q.label, optIndent = 13): Sub {
    const tail = (grow: boolean) => extras.flatMap((e): Atom[] => isSpecify(e.x) ? [hintBox(e.x, e.text, grow)] : [SPACE(6), ...split(e.x, e.text, inlineW(e.x))]);
    const guess = 3.4 * qText.length + guessRadio(q) + extras.reduce((a, e) => a + 3.4 * e.text.length + 70, 0);
    const done = (h: number, paint: (x: number, y: number) => void): Sub => ({ h, paint: (x, y) => { paint(x, y); reg(q.id, x, y - h, w, h); } });
    if (longChoice(q)) { // one choice per line, each wrapped in the full width
      const lines = (q.options ?? []).map(o => wrap(o, OPT, w - optIndent - 12)), parts: Sub[] = [flow([label(q, qText)], w)];
      lines.forEach((l, i) => parts.push({ h: Math.max(BOX, l.length * 8.6 + 2), paint: (x, y) => drawOpt(q, i, x + optIndent, y - (Math.max(BOX, l.length * 8.6 + 2) - l.length * 9) / 2 + 2, l) }));
      if (extras.length) parts.push(flow(tail(true), w));
      const h = parts.reduce((a, p) => a + p.h, 0);
      return done(h, (x, y) => { parts.forEach(p => { p.paint(x, y); y -= p.h; }); });
    }
    if (guess > 430) { // the label on its own line, the choices (and the boxes) under it
      const f = flow([...optionAtoms(q), ...tail(false)], w, 12), h = LH + 2 + f.h;
      return done(h, (x, y) => { drawLabel([safe(qText)], x, y, need(q)); f.paint(x, y - LH - 2); });
    }
    const f = flow([label(q, qText), ...optionAtoms(q), ...tail(true)], w);
    return done(f.h, (x, y) => f.paint(x, y));
  }
  const owner = (q: Field, x: Field) => (q.options ?? []).find(o => rules(x).some(r => r.field === q.id && r.values.includes(o)));
  /** A radio question whose choices each open their own boxes: each choice on its own line with its first box after it, the choice's other boxes in a row under it. */
  function ownedRadio(q: Field, extras: Field[], w: number): Part {
    const asked = (o: string) => new Set(words(`${q.label} ${o}`));
    const rows: Sub[] = [];
    (q.options ?? []).forEach((o, n) => {
      const mine = extras.filter(x => owner(q, x) === o), first = mine[0];
      const atoms: Atom[] = [...(n === 0 ? [label(q, q.label), SPACE(6)] : []), optionAtoms(q)[n], ...(first ? split(first, words(first.label).every(t => asked(o).has(t)) ? null : first.label, inlineW(first), { grow: true, min: 40, h: first.kind === "long" ? 26 : undefined }) : [])];
      rows.push(nowrap(atoms, w));
      const rest = mine.slice(1), cols = Math.min(3, rest.length);
      for (let k = 0; k < rest.length; k += cols) { const r = rowOf(rest.slice(k, k + cols).map(f => ({ it: { q: f } as It, w: 1 })), w, 10, 0, (w - 10 * (cols - 1)) / cols); rows.push({ h: r.h + 2, paint: (x, y) => r.paint(x, y, w) }); }
    });
    const all = stackSubs(rows, 3);
    return { h: all.h, sep: "light", ids: [q.id, ...extras.map(x => x.id)], paint: (x, y) => { all.paint(x, y); reg(q.id, x, y - all.h, w, all.h); } };
  }

  // ---- tick boxes and the questions they open (rules 10, 11)
  const parentCheck = (q: Field, seen = new Set<string>()): string | undefined => {
    for (const r of rules(q)) {
      const p = byId.get(r.field);
      if (!p || seen.has(p.id)) continue;
      seen.add(p.id);
      if (p.kind === "check") return p.id;
      const up = parentCheck(p, seen);
      if (up) return up;
    }
    return undefined;
  };
  const itemOf = (f: Field): It => (groups.has(f.id) ? { q: f, items: groups.get(f.id) } : { q: f });
  const repeats = (k: It, tick: Field) => {
    const mine = words(itLabel(k)).filter(w => !STOP.has(w)), theirs = words(tick.label).filter(w => !STOP.has(w));
    return !!mine.length && mine.every(m => theirs.some(t => t.startsWith(m) || m.startsWith(t)));
  };
  const simple = (f: Field) => ["text", "date", "select"].includes(f.kind) && !groups.has(f.id);

  /** The rows under a tick box (or in its details column): each follow-up question is a row of its own (the mockups' follow_rows). */
  function followParts(kids: Field[], w: number, text: (f: Field) => string = f => f.label, optIndent = 13): Sub[] {
    const subs: Sub[] = [];
    for (let i = 0; i < kids.length; i++) {
      const q = kids[i];
      if (q.kind === "radio") {
        const extras: Field[] = [];
        while (i + 1 < kids.length && kids[i + 1].kind !== "radio" && !groups.has(kids[i + 1].id) && specifyFor(q, kids[i + 1])) extras.push(kids[++i]);
        subs.push(radioRow(q, extras.map(x => ({ x, text: text(x) })), w, text(q), optIndent));
      } else if (q.kind === "checks") {
        const atoms = [label(q, text(q)), ...optionAtoms(q)], nx = kids[i + 1];
        if (nx && ["text", "date"].includes(nx.kind) && !groups.has(nx.id) && (nx.max || 99) <= 4) { atoms.push(...split(nx, text(nx), inlineW(nx))); i++; }
        const f = flow(atoms, w);
        subs.push({ h: f.h, paint: (x, y) => { f.paint(x, y); reg(q.id, x, y - f.h, w, f.h); } });
      } else if (groups.has(q.id) || q.kind === "long") {
        const it = { ...itemOf(q), label: text(q) === q.label ? undefined : text(q) } as It, lines = cellLines(it, w), lh = labH(lines);
        subs.push({ h: lh + boxH(it), paint: (x, y) => drawCell(it, x, y, w, lines, lh) });
      } else {
        const run: Field[] = [];
        let room = 470;
        while (i < kids.length && simple(kids[i])) { const wk = inlineW(kids[i]) + 6 + 3.6 * kids[i].label.length; if (run.length && wk > room) break; run.push(kids[i]); room -= wk + 12; i++; }
        if (!run.length) { run.push(kids[i]); i++; } // a kind none of the cases above draws (a tick box under a tick box): one plain row, so the loop always moves on (it used to repeat for ever and fill the memory)
        i--;
        const f = flow(run.flatMap((x, n): Atom[] => [...(n ? [SPACE(12)] : []), ...split(x, text(x), inlineW(x))]), w);
        subs.push({ h: f.h, paint: (x, y) => f.paint(x, y) });
      }
    }
    return subs;
  }

  /** A tick box and its follow-ups as one block (a darker line above it). Follows the mockups' tick-box rules case by case. */
  function tickPart(q: Field, rawKids: Field[], w: number, docList: boolean, nameCol: number): Part {
    let kids = rawKids.map(itemOf);
    if (kids.length === 1 && repeats(kids[0], q)) kids = [{ ...kids[0], label: "" }]; // a lone follow-up that only repeats the tick box shows no label
    const shown = (f: Field) => kids[rawKids.indexOf(f)].label ?? f.label;
    const ids = [q.id, ...rawKids.map(k => k.id)], bold = docList;
    const nameLen = 4.4 * q.label.length + 30;
    let room = docList && nameLen <= nameCol ? (511 - nameCol - 20) * 0.85 : 400 - 4.4 * q.label.length - 20;
    const inline: Field[] = [];
    let rest = [...rawKids];
    while (rest.length && ["text", "date", "select", "radio"].includes(rest[0].kind) && !groups.has(rest[0].id) && !(rest[0].kind === "radio" && (rest[0].options ?? []).some(o => o.length > 30))) {
      const k = rest[0], wk = 3.4 * shown(k).length + (k.kind === "radio" ? guessRadio(k) : inlineW(k) + 8) + 12;
      if (wk > room) break;
      inline.push(k); rest = rest.slice(1); room -= wk;
    }
    const inlineAtoms = (lead: boolean): Atom[] => inline.flatMap((k, n): Atom[] => [...(lead || n ? [SPACE(12)] : []), ...(k.kind === "radio" ? [seq([label(k, shown(k)), ...optionAtoms(k)], GAP_X, k.id)] : split(k, shown(k), inlineW(k)))]);
    const mk = (h: number, paint: Part["paint"]): Part => ({ h, sep: "dark", ids, paint });
    const nameLines = wrap(q.label, OPT, w - 11 - 7, bold), oneLine = nameLines.length === 1;
    // the tick box and its name over several lines
    const tall = (x: number, y: number, bw: number, nw = bw) => {
      tickW(addField(q.id, "check", { tooltip: q.label, required: always(q), value: answers[q.id] === true }), x, y - 10.5, lookOf(q, true));
      nameLines.forEach((l, k) => txt(l, x + 11, y - 9.1 - k * 9, OPT, bold));
      if (need(q)) txt("*", x + 11 + width(nameLines[nameLines.length - 1], OPT, bold) + 1.5, y - 9.1 - (nameLines.length - 1) * 9, 8, true, RED);
      reg(q.id, x, y - nameLines.length * 9 - 4, nw, nameLines.length * 9 + 4);
    };
    const nh = nameLines.length * 9 + 4;
    const boxes = [...inline, ...rest];
    if (oneLine && boxes.length > 2 && boxes.every(simple)) {
      // many boxes: the tick box's own row, then rows of three under it (label above, boxes in line)
      const head = flow([tickAtom(q)], w), gw = w - INDENT, rows3: Part[] = [];
      for (let n = 0; n < boxes.length; n += 3) rows3.push(rowOf(boxes.slice(n, n + 3).map(f => ({ it: { q: f } as It, w: 1 })), gw, 10, 0, (gw - 20) / 3));
      const hh = rows3.reduce((a, r) => a + r.h + 3, 0);
      return mk(head.h + 2 + 1 + hh, (x, y) => { head.paint(x, y); let yy = y - head.h - 3; rows3.forEach(r => { r.paint(x + INDENT, yy, gw); yy -= r.h + 3; }); });
    }
    if (!docList) { // the tick box's own row (with the follow-ups that fit on it), then each follow-up under it, indented
      const sub = stackSubs(followParts(rest, w - INDENT, shown));
      if (oneLine) { const head = flow([tickAtom(q, bold), ...inlineAtoms(true)], w); return mk(head.h + (sub.h ? 2 + sub.h : 0), (x, y) => { head.paint(x, y); sub.paint(x + INDENT, y - head.h - 2); }); }
      const inl = flow(inlineAtoms(false), w - INDENT);
      return mk(nh + (inl.h ? inl.h + 2 : 0) + (sub.h ? 2 + sub.h : 0), (x, y) => { tall(x, y, w); inl.paint(x + INDENT, y - nh - 2); sub.paint(x + INDENT, y - nh - (inl.h ? inl.h + 2 : 0) - 2); });
    }
    // a documents list
    if (!rest.length && !inline.length) { const f = flow([tickAtom(q, bold)], w); return mk(f.h, (x, y) => f.paint(x, y)); }
    const wide = nameLen > nameCol || rest.some(k => groups.has(k.id) || k.kind === "long");
    if (wide && inline.length && oneLine) { // a long name: its first follow-ups on the name's own row (a 9 pt gap after the tick box), the rest under it
      const tick: Atom = { w: 8, paint: (x, y) => { tickW(addField(q.id, "check", { tooltip: q.label, required: always(q), value: answers[q.id] === true }), x, y - 10.5, lookOf(q, true)); } };
      const name: Atom = { w: width(safe(q.label), OPT, true) + (starred(q) ? 7 : 0), paint: (x, y) => { txt(safe(q.label), x, y - 9.1, OPT, true); if (need(q)) txt("*", x + width(safe(q.label), OPT, true) + 1.5, y - 9.1, 8, true, RED); reg(q.id, x - 17, y - BOX, width(safe(q.label), OPT, true) + 17, BOX); } };
      const head = flow([tick, name, ...inlineAtoms(true)], w), sub = stackSubs(followParts(rest, w - INDENT, shown, 26), 3);
      return mk(head.h + (sub.h ? 2 + sub.h : 0), (x, y) => { head.paint(x, y); sub.paint(x + INDENT, y - head.h - 2); });
    }
    if (!wide && rest.length && [...inline, ...rest].every(simple)) { // boxes only: one row, the tick box's name first, then each label with its box
      const f = flow([tickAtom(q, true), ...[...inline, ...rest].map(k => pair(k, shown(k), inlineW(k), undefined, 3))], w, 12);
      return mk(f.h, (x, y) => f.paint(x, y));
    }
    // the name, and its details beside it (a short name) or under it (a long one)
    const dw = wide ? w - INDENT : w - nameCol - 4, nw = wide ? w - 13 : nameCol - 13;
    const nl = wrap(q.label, OPT, nw, true), nH = nl.length * 9 + 4;
    const inl = inline.length ? flow(inlineAtoms(false), dw) : undefined, subs = followParts(rest, dw, shown, 26);
    const det = stackSubs([...(inl ? [inl] : []), ...subs], 3);
    const name = (x: number, y: number) => {
      tickW(addField(q.id, "check", { tooltip: q.label, required: always(q), value: answers[q.id] === true }), x, y - 10.5, lookOf(q, true));
      nl.forEach((l, k) => txt(l, x + 13, y - 9.1 - k * 9, OPT, true));
      if (need(q)) txt("*", x + 13 + width(nl[nl.length - 1], OPT, true) + 1.5, y - 9.1 - (nl.length - 1) * 9, 8, true, RED);
      reg(q.id, x, y - nH, wide ? w : nameCol, nH);
    };
    if (wide) return mk(nH + 2 + det.h, (x, y) => { name(x, y); det.paint(x + INDENT, y - nH - 2); });
    return mk(Math.max(nH, det.h), (x, y) => { name(x, y); det.paint(x + nameCol + 4, y); });
  }

  // ---- originals / copies lists (rule 12)
  function docTable(rows: { name: string; box?: Field; o: Field; c: Field }[], w: number): Part {
    const half = Math.ceil(rows.length / 2), cols = [rows.slice(0, half), rows.slice(half)].filter(r => r.length);
    const colW = (w - (cols.length - 1) * 12) / cols.length, nw = 62, rowH = BOX + 3;
    const ids = rows.flatMap(r => [...(r.box ? [r.box.id] : []), r.o.id, r.c.id]);
    return { h: 9.5 + half * rowH, sep: "light", ids, paint: (x, y) => {
      cols.forEach((rs, ci) => {
        const x0 = x + ci * (colW + 12), nameW = colW - 2 * nw - 8;
        txt("Document", x0, y - 7, LABEL, true); txt("no. of original(s)", x0 + nameW + 4 + (nw - width("no. of original(s)", LABEL, true)) / 2, y - 7, LABEL, true); txt("no. of copy(ies)", x0 + nameW + 8 + nw + (nw - width("no. of copy(ies)", LABEL, true)) / 2, y - 7, LABEL, true);
        rs.forEach((r, k) => {
          const ry = y - 9.5 - k * rowH;
          ln(x0, ry - rowH + 0.25, x0 + colW, ry - rowH + 0.25, 0.5, LIGHT);
          const lw = width(safe(r.name), LABEL);
          txt(safe(r.name), x0, ry - 9.3, LABEL);
          if (r.box) { placeBox(r.box, x0 + lw + 4, ry - 1.5 - BOX, Math.max(30, nameW - lw - 4), BOX); reg(r.box.id, x0, ry - rowH, nameW, rowH); }
          placeBox(r.o, x0 + nameW + 4, ry - 1.5 - BOX, nw, BOX); reg(r.o.id, x0 + nameW + 4, ry - 1.5 - BOX, nw, BOX);
          placeBox(r.c, x0 + nameW + 8 + nw, ry - 1.5 - BOX, nw, BOX); reg(r.c.id, x0 + nameW + 8 + nw, ry - 1.5 - BOX, nw, BOX);
        });
      });
    } };
  }

  // ---- a section's parts, in order
  /** `frac`: how many of the page's 12 columns the section is wide. `minLab`: label lines of the paragraph boxes in a side-by-side pair. */
  function partsOf(fields: Field[], w: number, frac: number, minLab = 0): Part[] {
    const parts: Part[] = [];
    const span = (k: number) => (k * (w - 11 * COLUMN_GAP)) / 12 + (k - 1) * COLUMN_GAP, fw = (q: Field) => (q.cols && q.cols < 12 ? span(q.cols) : w); // choices and tick boxes are not in the grid's rows: the width they were given is the room they wrap in
    const cw = (w - 11 * COLUMN_GAP) / 12;
    const sized = (q: Field, p: Part): Part => {
      const cols = (p.ids ?? []).map(() => q.cols ?? 12);
      if (!q.colsOffset && (!q.align || q.align === "left")) return { ...p, cols, max: (p.ids ?? []).map(() => 12) };
      const qw = fw(q), ox = q.colsOffset ? Math.min(w - qw, q.colsOffset * (cw + COLUMN_GAP)) : q.align === "right" ? Math.max(0, w - qw) : Math.max(0, (w - qw) / 2);
      const startCol = q.colsOffset ? Math.min(11, q.colsOffset) : q.align === "right" ? Math.max(0, 12 - (q.cols ?? 12)) : Math.max(0, Math.floor((12 - (q.cols ?? 12)) / 2));
      return { ...p, cols, max: (p.ids ?? []).map(() => 12 - (q.colsOffset ?? 0)), starts: (p.ids ?? []).map(() => startCol), paint: (x, y, pw) => p.paint(x + ox, y, pw) };
    };
    let its: It[] = fields.filter(q => !followers.has(q.id)).map(itemOf);
    const checks = its.filter(it => it.q.kind === "check").length, docList = checks >= 4;
    const nameCol = Math.max(148, ...its.filter(it => it.q.kind === "check" && 4.4 * it.q.label.length + 30 <= 210).map(it => 4.4 * it.q.label.length + 30)); // (the mockups' guess of a tick box's name)
    let grid: It[] = [];
    const flush = () => {
      const room = (511 * frac / 12) * 0.85, rows: { it: It; w: number }[][] = []; // (measured on the section's full width, as the mockups are)
      const ac = autoCols(w);
      let row: { it: It; w: number }[] = [], used = 0, fc = 0, au = 0; // fc: columns set by hand, au: cells without (each gets at least one column)
      for (const it of grid) {
        const nw = needW(it, frac);
        const c = it.q.cols ?? 0, off = it.q.colsOffset ?? 0; // columns set by hand: the row is full at 12 of them, whatever the words need
        if (row.length && (it.q.newRow || (used + nw + 6 > room && !(c && fc)) || fc + au * ac + off + (c || ac) > 12)) { rows.push(row); row = []; used = 0; fc = 0; au = 0; }
        row.push({ it, w: nw }); used += nw + 6;
        if (c || off) fc += c + off; else au++;
      }
      if (row.length) rows.push(row);
      for (const r of rows) {
        const sum = r.reduce((a, c) => a + c.w + 6, 0);
        if (r.every(c => isShort(c.it)) && sum <= room * 0.55 && grid.length <= 3 && !r.some(c => c.it.q.cols || c.it.q.colsOffset || (c.it.q.align && c.it.q.align !== "left"))) { // a short section: each label beside its box
          const f = nowrap(r.flatMap((c, i): Atom[] => [...(i ? [SPACE(10)] : []), ...split(c.it.q, itLabel(c.it), Math.max(inlineW(c.it.q) * 1.6, 90), { shrink: true })]), w);
          parts.push({ h: f.h, sep: "light", ids: r.map(c => c.it.q.id), paint: (x, y) => f.paint(x, y) });
        } else parts.push(rowOf(r, w, COLUMN_GAP, minLab));
      }
      grid = [];
    };
    for (let i = 0; i < its.length; i++) {
      const it = its[i], q = it.q;
      if (q.kind === "check") {
        flush();
        let j = i + 1;
        while (j < its.length && parentCheck(its[j].q) === q.id) j++;
        const kids = its.slice(i + 1, j).map(k => k.q);
        const guess = (f: Field) => 4 * f.label.length + 30; // (the mockups' estimate of how wide a tick box's name is)
        if (docList && !kids.length && guess(q) <= 250) { // a tick box with nothing under it: two to a row when both are short
          const one = [q];
          if (j < its.length && its[j].q.kind === "check" && guess(its[j].q) <= 250 && !(its[j + 1] && parentCheck(its[j + 1].q) === its[j].q.id)) { one.push(its[j].q); j += 1; }
          if (one.length === 2) {
            const [a0, a1] = one.map(x => tickAtom(x, true));
            parts.push({ h: BOX, sep: "dark", ids: one.map(x => x.id), paint: (x, y) => { a0.paint(x, y); a1.paint(x + w / 2, y); } });
          } else parts.push(sized(q, tickPart(q, [], fw(q), true, nameCol)));
        } else parts.push(sized(q, tickPart(q, kids, fw(q), docList, nameCol)));
        i = j - 1;
        continue;
      }
      if (q.kind === "radio") {
        flush();
        const extras: Field[] = [];
        while (i + 1 < its.length && its[i + 1].q.kind !== "radio" && !its[i + 1].items && specifyFor(q, its[i + 1].q)) extras.push(its[++i].q);
        if (extras.length > 2 && !longChoice(q) && extras.every(x => owner(q, x))) { parts.push(sized(q, ownedRadio(q, extras, fw(q)))); continue; }
        // a box whose label only repeats the question and its choices shows no label
        const asked = new Set(words(`${q.label} ${(q.options ?? []).join(" ")}`));
        const shownText = (x: Field) => (words(x.label).every(t => asked.has(t)) ? "" : x.label);
        const spec = extras.filter(isSpecify).slice(0, 1), rest = extras.filter(x => !spec.includes(x));
        const rowW = 3.4 * q.label.length + guessRadio(q) + rest.reduce((a, x) => a + 3.4 * shownText(x).length + inlineW(x) + 14, 0) + (spec.length ? 120 : 0);
        const inRow = rest.length > 0 && rest.length <= 2 && rowW <= (430 * frac) / 12;
        const row = radioRow(q, (inRow ? [...spec, ...rest] : spec).map(x => ({ x, text: shownText(x) })), fw(q));
        parts.push(sized(q, { h: row.h, sep: "light", ids: [q.id, ...extras.map(x => x.id)], paint: (x, y) => row.paint(x, y) }));
        grid.push(...(inRow ? [] : rest).map(x => ({ q: x, label: shownText(x) === "" ? "" : undefined } as It)));
        continue;
      }
      if (q.kind === "checks") { flush(); parts.push(sized(q, flowPart([label(q, q.label), ...optionAtoms(q)], [q.id], fw(q)))); continue; }
      // originals / copies
      const dr: { name: string; box?: Field; o: Field; c: Field }[] = [];
      let k = i;
      while (k < its.length) {
        const f0 = its[k].q, f1 = its[k + 1]?.q, f2 = its[k + 2]?.q, m = f0.kind === "text" && !its[k].items ? /^(.*?): no\. of original\(s\)$/.exec(f0.label) : null;
        if (m && f1 && f1.label === `${m[1]}: no. of copy(ies)`) { dr.push({ name: m[1], o: f0, c: f1 }); k += 2; continue; }
        if (f0.kind === "text" && !its[k].items && f1?.label === "Originals" && f2?.label === "Copies") { dr.push({ name: f0.label, box: f0, o: f1, c: f2 }); k += 3; continue; }
        break;
      }
      if (dr.length) { flush(); parts.push(docTable(dr, w)); i = k - 1; continue; }
      // a name beside an address (rule 8)
      const next = its[i + 1];
      if (i === 0 && frac >= 8 && isShort(it) && next?.items) {
        flush();
        const left = [it]; let k2 = i + 2;
        while (left.length < 3 && isShort(its[k2])) left.push(its[k2++]);
        const right = [next]; let k3 = k2;
        while (right.length < 3 && isShort(its[k3])) right.push(its[k3++]);
        const lw = Math.max(...left.map(l => width(safe(itLabel(l)), LABEL) + 12)) * 1.2, lcw = Math.min(0.65, Math.max(0.5, lw / w)) * w - 3;
        const L = stackOf(left, lcw), R = stackOf(right, w - lcw - 6);
        parts.push({ h: Math.max(L.h, R.h), sep: "light", ids: [...left, ...right].map(x => x.q.id), paint: (x, y) => { L.paint(x, y); R.paint(x + lcw + 6, y); } });
        i = k3 - 1;
        continue;
      }
      // an address followed by short questions: they stack beside it
      if (it.items && frac >= 8 && isShort(next)) {
        flush();
        const most = it.items.length >= 4 ? 3 : it.items.length === 3 ? 2 : 1, side: It[] = [];
        let k2 = i + 1;
        while (side.length < most && isShort(its[k2])) side.push(its[k2++]);
        const cw = (w - 11 * COLUMN_GAP) / 12, span = (k: number) => k * cw + (k - 1) * COLUMN_GAP; // the 12-column grid: the address takes the columns it was given (else 60%), the questions beside it the rest, each as wide as it was given at most
        const aCols = it.q.cols && it.q.cols < 12 ? Math.max(3, Math.min(9, it.q.cols)) : 0, aw = aCols ? span(aCols) : w * 0.6 - 3, sw = w - aw - 6;
        const aN = aCols || Math.round((aw + COLUMN_GAP) / (cw + COLUMN_GAP)), sN = 12 - aN, sideN = side.map(x => Math.min(sN, x.q.cols || sN));
        const A = stackOf([it], aw), S = stackOf(side, side.map((_, i) => Math.min(sw, span(sideN[i]))));
        parts.push({ h: Math.max(A.h, S.h), sep: "light", ids: [it, ...side].map(x => x.q.id), cols: [aN, ...sideN], max: [9, ...side.map(() => sN)], paint: (x, y) => { A.paint(x, y); S.paint(x + aw + 6, y); } });
        i = k2 - 1;
        continue;
      }
      grid.push(it);
    }
    flush();
    return parts;
  }

  // ---- static design blocks
  const BLOCK_MAX = PAGE_ROOM - 40; // no block is taller than a page's room
  const blockSize = (b: Block, w: number) => {
    const bw = (w * (b.type === "spacer" ? COLUMNS : Math.round(clamp(b.cols, 1, COLUMNS, COLUMNS)))) / COLUMNS;
    if (b.type === "spacer") return { w: bw, h: clamp(b.h, 0, 200, 0), ok: true };
    if (b.type === "divider") return { w: bw, h: 6, ok: true };
    if (b.type === "heading") return { w: bw, h: ([10, 12, 14, 18].includes(b.size as number) ? b.size! : 12) * 1.25 + 4, ok: true };
    const ok = sizeOk(b.pw, b.ph), own = clamp(b.h, 1, BLOCK_MAX, 0);
    return { w: bw, h: own || Math.min(BLOCK_MAX, ok ? (bw * b.ph) / b.pw : bw / 2), ok };
  };
  function blockPart(b: Block, w: number): Part {
    const { w: bw, h, ok } = blockSize(b, w);
    return { h, sep: "light", paint: (x0, y, pw) => {
      const align = "align" in b && b.align ? b.align : b.type === "image" ? "center" : "left";
      const x = align === "left" ? x0 : align === "right" ? x0 + pw - bw : x0 + (pw - bw) / 2;
      if (b.type === "image") out.pages[page].push({ t: "image", ref: ok ? b.img : "", x, y: y - h, w: bw, h, alt: b.alt });
      else if (b.type === "divider") ln(x, y - 3, x + bw, y - 3, [0.5, 1, 2].includes(b.weight as number) ? b.weight! : 0.5, RULE);
      else if (b.type === "heading") {
        const size = [10, 12, 14, 18].includes(b.size as number) ? b.size! : 12, label = safe(b.text), tw = width(label, size, true);
        txt(label, align === "left" ? x0 : align === "right" ? x0 + pw - tw : x0 + (pw - tw) / 2, y - size, size, true);
      }
      out.blocks.push({ id: b.id, si: curSi, page, x, y: y - h, w: bw, h });
    } };
  }
  /** The section's parts, with each static block between them where its `before` anchor puts it. */
  function sectionParts(s: Section, w: number, frac: number, minLab = 0): Part[] {
    const fields = s.fields.filter(q => q !== dateQ && !q.row && !q.auto);
    if (s.repeatOf) { // the section's own questions before the group's first column, the group's table, the rest
      const pre = new Set(s.fields.slice(0, s.repeatOf.before)), mine = { ...s, repeatOf: undefined };
      return [...sectionParts({ ...mine, fields: fields.filter(q => pre.has(q)) }, w, frac, minLab), repeatPart(s, w), ...sectionParts({ ...mine, blocks: undefined, fields: fields.filter(q => !pre.has(q)) }, w, frac, minLab)];
    }
    if (!s.blocks?.length) return partsOf(fields, w, frac, minLab);
    const items: Part[] = [];
    let run: Field[] = [], held: Block[] = []; // blocks anchored to a later line of a combined box wait until the box is done
    const flush = () => { items.push(...partsOf(run, w, frac, minLab)); run = []; };
    const at = (id?: string) => s.blocks!.filter(b => b.before === id || (id === undefined && !(b.before && s.fields.some(q => q.id === b.before))));
    for (const q of fields) {
      const bs = at(q.id);
      if (followers.has(q.id)) { held.push(...bs); continue; }
      if (bs.length || held.length) { flush(); items.push(...[...held, ...bs].map(b => blockPart(b, w))); held = []; }
      run.push(q);
    }
    flush();
    items.push(...[...held, ...at(undefined)].map(b => blockPart(b, w)));
    return items;
  }

  // ---- one section
  const TOP_PAD = 4, BOT_PAD = 5;
  // a section's look: its heading size (the band grows with it), letter spacing and line height, and the form's / its own spacing and colours
  const SS = ST.section, HEAD = Math.max(BAND, SS + 10.5), SLEAD = SS === 7.5 ? 8.6 : Math.round(SS * 11.5) / 10, SLS = SS === 7.5 ? 0.45 : 0.06 * SS, SBASE = SS === 7.5 ? 7.2 : SS * 0.96;
  const look = (s: Section) => styleOf(form, s);
  const titleOf = (s: Section) => safe(s.title.toUpperCase() + (s.bankOnly && !/bank/i.test(s.title) ? "  (to be completed by the Bank)" : ""));
  /** A heading's words, letter-spaced, wrapped to the room beside the number chip (a narrow section's title takes two lines, as in the mockups). */
  const headWords = (t: string, w: number, pad: number) => {
    const lines: string[] = [];
    let line = "";
    for (const word of t.split(" ")) { const next = line ? `${line} ${word}` : word; if (line && width(next, SS, HB) + SLS * next.length > w - 16 - 2 * pad) { lines.push(line); line = word; } else line = next; }
    return [...lines, line];
  };
  const headH = (t: string, w: number, pad: number) => { const n = headWords(t, w, pad).length; return n > 1 ? 7 + n * SLEAD : HEAD; };
  const noteOf = (s: Section, w: number) => (s.note ? wrap(s.note, 7, w) : []);
  const extrasH = (s: Section) => (s.buttons?.length ? BUTTON_ROW : 0) + (s.signoff ? SIGN_OFF : 0);
  const gapOf = (p: Part, first: boolean, sg = SEP_GAP) => (first ? 0 : p.sep === "none" ? 0 : sg);
  const bodyH = (parts: Part[], sg: number) => parts.reduce((a, p, i) => a + p.h + gapOf(p, i === 0, sg), 0);
  const sectionHeight = (s: Section, w: number, frac: number, minLab = 0) => {
    const { pad, question } = look(s), note = noteOf(s, w - 2 * pad), parts = sectionParts(s, w - 2 * pad, frac, minLab);
    return Math.max(headH(titleOf(s), w, pad) + TOP_PAD + (note.length ? note.length * 9 + 4 : 0) + bodyH(parts, question) + extrasH(s) + BOT_PAD, s.min_height ?? 0);
  };

  function drawSection(s: Section, index: number, no: number, area: { x: number; w: number }, frac: number, mayBreak: boolean, bottom?: number, minLab = 0) {
    curSi = index;
    const L = look(s), PAD = L.pad, inner = { x: area.x + PAD, w: area.w - 2 * PAD }, parts = sectionParts(s, inner.w, frac, minLab), note = noteOf(s, inner.w);
    const noteH = note.length ? note.length * 9 + 4 : 0, keep = !mayBreak || !!s.signoff || !!s.bankOnly || !!s.min_height;
    const whole = sectionHeight(s, area.w, frac, minLab), startH = headH(titleOf(s), area.w, PAD) + TOP_PAD + noteH + (parts[0]?.h ?? 0) + (parts[1] ? parts[1].h + L.question : 0) + BOT_PAD;
    if (mayBreak && top - (keep ? whole : Math.min(whole, startH)) < BOTTOM) newPage();
    let boxTop = top;
    const firstPage = page;
    const title = titleOf(s);
    const sp = PF(s), BORDER = sp.secBorder ?? L.border ?? INK, chip = L.bandText ?? INK; // the heading's band (a filled strip when set), its words and number chip, the section's border
    const drawHead = (cont: boolean) => {
      const t = cont ? `${title} (CONTINUED)` : title, tx = area.x + PAD + 16, lines = headWords(t, area.w, PAD), hh = lines.length > 1 ? 7 + lines.length * SLEAD : HEAD;
      if (L.band) rc(area.x, top - hh, area.w, hh, { fill: L.band });
      rc(area.x + PAD, top - (hh - 11) / 2 - 11, 11, 11, { fill: chip });
      const ns = String(no);
      txt(ns, area.x + PAD + (11 - width(ns, 7, true)) / 2, top - (hh - 11) / 2 - 8.4, 7, true, L.band ?? (lum(chip) < 0.55 ? WHITE : INK));
      const hs = Math.min(SS, (SS * (area.w - 2 * PAD - 16)) / Math.max(...lines.map(l => width(l, SS, HB) + SLS * l.length))); // letter-spaced, as in the mockups
      lines.forEach((l, k) => out.pages[page].push({ t: "text", s: l, x: tx, y: top - (hh - lines.length * SLEAD) / 2 - SBASE - k * SLEAD, size: hs, bold: HB, color: chip, ls: 0.06 * hs }));
      ln(area.x, top - hh, area.x + area.w, top - hh, 0.5, BORDER);
      top -= hh + TOP_PAD;
    };
    let mark = out.pages[page].length; // where this page's piece of the section starts in the drawing: its shadow and fill go in here, under everything else of it
    const outline = () => {
      const rr = sp.secRadius ? { r: sp.secRadius } : {}, under: Shape[] = [];
      if (sp.secShadow) under.push({ t: "rect", x: area.x + 0.6, y: top - 1, w: area.w, h: boxTop - top, fill: SHADOW, ...rr });
      if (sp.secFill) under.push({ t: "rect", x: area.x, y: top, w: area.w, h: boxTop - top, fill: sp.secFill, ...rr });
      out.pages[page].splice(mark, 0, ...under);
      rc(area.x, top, area.w, boxTop - top, { border: BORDER, bw: sp.secBorderW, ...rr });
      out.sections.push({ si: index, page, x: area.x, y: top, w: area.w, h: boxTop - top });
    };
    if (s.bankOnly) rc(area.x, boxTop - (bottom !== undefined ? Math.max(whole, boxTop - bottom) : whole), area.w, bottom !== undefined ? Math.max(whole, boxTop - bottom) : whole, { fill: BANK_SHADE });
    drawHead(false);
    for (const l of note) { txt(l, inner.x, top - 7, 7); top -= 9; }
    if (note.length) top -= 4;

    let first = true;
    for (const p of parts) {
      const gap = gapOf(p, first, L.question);
      if (mayBreak && !keep && top - gap - p.h - BOT_PAD < BOTTOM) {
        outline();
        newPage();
        mark = out.pages[page].length;
        boxTop = top;
        drawHead(true);
        first = true;
      }
      const g = gapOf(p, first, L.question);
      if (g >= 6) ln(inner.x, top - 3, inner.x + inner.w, top - 3, p.sep === "dark" ? 0.75 : 0.5, p.sep === "dark" ? DARK : LIGHT);
      top -= g;
      p.paint(inner.x, top, inner.w);
      out.rows.push({ si: index, ids: p.ids ?? [], cols: p.cols ?? (p.ids ?? []).map(() => Math.max(1, Math.round(12 / Math.max(1, (p.ids ?? []).length)))), max: p.max, of: 12, ...(p.starts && { starts: p.starts }) });
      top -= p.h;
      first = false;
    }

    if (s.buttons?.length) {
      if (mayBreak && top - BUTTON_ROW - BOT_PAD < BOTTOM) { outline(); newPage(); mark = out.pages[page].length; boxTop = top; drawHead(true); }
      const x0 = inner.x + inner.w - s.buttons.length * (BUTTON_W + 6) + 6;
      s.buttons.forEach((name, k) => {
        const ed = s.buttonEdits?.[name];
        if (!ed) {
          const f = addField(`__s${index + 1}_${name.replace(/-/g, "_")}`, "button", { size: 8, script: name });
          addWidget(f, x0 + k * (BUTTON_W + 6), top - 2 - BUTTON_H, BUTTON_W, BUTTON_H, { caption: BUTTONS[name], border: ACCENT, bg: ACCENT, bw: 0, flags: 0 });
          return;
        }
        const bw = ed.w ?? BUTTON_W, bh = ed.h ?? BUTTON_H;
        const bx = Math.max(0, Math.min(W - bw, x0 + k * (BUTTON_W + 6) + (ed.dx ?? 0)));
        const by = Math.max(0, Math.min(H - bh, top - 2 - bh + (ed.dy ?? 0)));
        const bg = hexRGB(ed.bg) ?? ACCENT, border = hexRGB(ed.border), ink = hexRGB(ed.color);
        const f = addField(`__s${index + 1}_${name.replace(/-/g, "_")}`, "button", { size: ed.size ?? 8, script: name });
        addWidget(f, bx, by, bw, bh, { caption: ed.caption ?? BUTTONS[name], border: border ?? bg, bg, bw: border ? 0.75 : 0, ...(ink && { ink }), ...(ed.r !== undefined && { r: ed.r }), flags: ed.hide ? 2 : 0 });
      });
      top -= BUTTON_ROW;
    }
    if (s.signoff) {
      const cw = (inner.w - 24) / 3;
      ["Authorised signature(s)", "Date", "Company stamp"].forEach((label, k) => {
        const x = inner.x + k * (cw + 12);
        ln(x, top - 34, x + cw, top - 34, 0.75, INK);
        txt(label, x, top - 42, LABEL, false, GREY);
      });
      top -= SIGN_OFF;
    }
    top -= BOT_PAD;
    if (s.min_height && page === firstPage) top = Math.min(top, boxTop - s.min_height); // blank space at the bottom of the box
    if (bottom !== undefined) top = Math.min(top, bottom);
    outline();
    top -= SECTION_GAP;
  }

  // ---- the whole form
  function drawTitle() {
    newPage(true);
    const z = headerSizes(form.sizes);
    if (dateQ) { // the application date, on the line of the buttons (the buttons move left to make room)
      const lab = "Application date", lw = width(lab, LABEL) + 8, bw = 80, x = W - M - bw;
      txt(lab, x - 3 - lw, H - 22.6, LABEL);
      txt("*", x - 3 - lw + width(lab, LABEL) + 1.5, H - 22.6, 7.5, true, RED);
      curSi = form.sections.findIndex(s => s.fields.includes(dateQ));
      placeBox(dateQ, x, H - 25, bw, BOX);
      reg(dateQ.id, x - 3 - lw, H - 25, bw + 3 + lw, BOX);
    }
    const titleLines = wrap(form.title, z.title, titleWidth("", z.code), true); // a long title wraps, never under the buttons
    titleLines.forEach((l, i) => txt(l, M, H - 48 - titleDrop(z.title) - i * titleLead(z.title), z.title, true));
    top = H - 54 - titleDrop(z.title) - (titleLines.length - 1) * titleLead(z.title);
    const note = `${safe(form.note ?? "")}  * Mandatory. Boxes outlined in red must be completed; a red note under a question says when it becomes mandatory.`;
    for (const l of wrap(note, z.note, W - 2 * M)) { txt(l, M, top - (z.note + 0.5), z.note, false, GREY); top -= noteLead(z.note); }
    top -= 5;
  }

  const onlyLong = (s?: Section) => !!s && !s.span && s.width !== "full" && s.fields.filter(q => q !== dateQ && !followers.has(q.id)).every(q => q.kind === "long") && s.fields.some(q => q !== dateQ);
  const small = (s: Section) => {
    const f = s.fields.filter(q => q !== dateQ);
    return !s.span && s.width !== "full" && !s.signoff && f.length > 0 && f.length <= 4 && !f.some(q => q.kind === "check" || q.kind === "long" || q.kind === "checks" || (q.kind === "radio" && (q.options ?? []).join("").length > 40));
  };
  const weight = (s: Section) => s.fields.filter(q => q !== dateQ && !followers.has(q.id)).reduce((a, q) => a + (groups.get(q.id)?.length ?? ({ long: 4, radio: 1, check: 2 } as Record<string, number>)[q.kind] ?? 1), 0);

  function drawSections() {
    const full = { x: M, w: W - 2 * M };
    // a section whose only question is the application date (drawn in the header) is left out; the others are numbered in the order drawn
    const shown = form.sections.map((s, i) => ({ s, i })).filter(({ s }) => !(dateQ && s.fields.includes(dateQ) && s.fields.length === 1 && !s.signoff && !s.blocks?.length && !s.buttons?.length && !s.note));
    for (let k = 0; k < shown.length; ) {
      const a = shown[k], b = shown[k + 1];
      // a set span (3..11 of the 12 columns): the sections after it with a set width go in the same row while the spans add up to 12 or less
      if ((a.s.span && !a.s.signoff) || (b?.s.span && a.s.width === "half" && !a.s.signoff)) {
        const spanOf = (s: Section) => s.signoff ? 12 : Number.isFinite(Number(s.span)) && s.span ? Math.max(3, Math.min(12, Math.round(Number(s.span)))) : s.width === "half" ? 6 : s.width === "full" ? 12 : 0;
        const row = [a]; let sum = spanOf(a.s);
        while (shown[k + row.length] && spanOf(shown[k + row.length].s) && sum + spanOf(shown[k + row.length].s) <= 12) { const n = shown[k + row.length]; row.push(n); sum += spanOf(n.s); }
        const unit = (W - 2 * M + SECTION_GAP) / 12, ws = row.map(r => spanOf(r.s) * unit - SECTION_GAP);
        const both = Math.max(...row.map((r, j) => sectionHeight(r.s, ws[j], spanOf(r.s))));
        if (top - both < BOTTOM) newPage();
        const start = top, bottom = start - both;
        let at = M;
        row.forEach((r, j) => { top = start; drawSection(r.s, r.i, k + j + 1, { x: at, w: ws[j] }, spanOf(r.s), false, bottom); at += spanOf(r.s) * unit; });
        k += row.length;
        continue;
      }
      const pairLong = !!b && onlyLong(a.s) && onlyLong(b.s);
      const pairSmall = !!b && !pairLong && ((small(a.s) && small(b.s)) || (a.s.width === "half" && b.s.width === "half"));
      if (pairLong || pairSmall) {
        const wa = weight(a.s), wb = weight(b.s), fa = pairLong ? 6 : wa * 2 <= wb ? 4 : wb * 2 <= wa ? 8 : 6;
        const avail = W - 2 * M - SECTION_GAP, wL = (avail * fa) / 12, wR = avail - wL;
        const ml = pairLong ? Math.max(...[a, b].map(x => Math.max(0, ...x.s.fields.filter(q => q !== dateQ).map(q => labelLines(q.label, starred(q), (x === a ? wL : wR) - 2 * look(x.s).pad).length)))) * LH + 1.2 : 0;
        const ha = sectionHeight(a.s, wL, fa, ml), hb = sectionHeight(b.s, wR, 12 - fa, ml), both = Math.max(ha, hb);
        if (top - both < BOTTOM) newPage();
        const start = top, bottom = start - both;
        drawSection(a.s, a.i, k + 1, { x: M, w: wL }, fa, false, bottom, ml);
        top = start;
        drawSection(b.s, b.i, k + 2, { x: M + wL + SECTION_GAP, w: wR }, 12 - fa, false, bottom, ml);
        k += 2;
        continue;
      }
      if (a.s.width === "half") {
        const hw = (W - 2 * M - SECTION_GAP) / 2;
        if (top - sectionHeight(a.s, hw, 6) < BOTTOM) newPage();
        drawSection(a.s, a.i, k + 1, { x: M, w: hw }, 6, false);
      } else drawSection(a.s, a.i, k + 1, full, 12, true);
      k += 1;
    }
  }

  const QR = 320;
  function drawQrPage() {
    newPage();
    curSi = 0;
    const x0 = M, w = W - 2 * M, y0 = H - 40;
    txt("APPLICATION QR CODE (FOR BANK USE)", x0 + PAD, y0 - 11.9, 7.5, true);
    ln(x0, y0 - HEAD, x0 + w, y0 - HEAD, 0.5, INK);
    let y = y0 - HEAD - 4;
    for (const l of wrap("When the form is filled in, press Generate QR Code (under the code), then Print Form. The Bank scans the code to read the application (all the answers, as JSON). If the answers are too long for one code, more codes appear: a second one under the buttons and, for very long answers, more on extra pages after this one (up to 16 in all). The Bank scans all of them. Do not write on or fold the codes.", 7, w - 2 * PAD)) {
      txt(l, x0 + PAD, y - 7, 7, false, GREY);
      y -= 9;
    }
    const label = 12, gap = 10, buttonH = 22, x = (W - QR) / 2, firstY = y - 6 - label - QR, buttonsY = firstY - gap - buttonH, secondY = buttonsY - gap - label - QR;
    out.qr = { page, slots: [[x, firstY, QR], [x, secondY, QR]], button: [(W - 312) / 2, buttonsY] };
    rc(x, firstY, QR, QR, { border: RULE, bw: 0.5 });
    rc(x0, secondY - 8, w, y0 - (secondY - 8), { border: INK, bw: 0.75 });
  }

  /** A fixed copy's QR codes in a block of its own page (where the old form has its paper barcodes): the two codes side by side, the two buttons above them. The extra codes still go on pages after the last page. */
  function drawQrBlock(b: Frame) {
    page = pageNo(b.page); curSi = 0;
    const label = 12, SZ = QR_SIDE, sx = b.x + (b.w - SZ) / 2; // one code, QR_SIDE pt (version 40: smaller does not scan from paper); a second code is made on a new page
    const words = "Please do not write on or cover this section", note = wrap("When you have finished, press Save and Print. The QR code takes a few seconds to appear, then printing opens. A long application gets a second code on an extra page. Do not write on or fold the codes.", 7, b.w - 2 * PAD);
    rc(b.x, b.y - b.h, b.w, b.h, { border: INK, bw: 0.75 });
    txt(words, b.x + b.w - 10 - width(words, 8, true), b.y - 15, 8, true); // the words on their own line at the right
    let y = b.y - 20;
    for (const l of note) { txt(l, b.x + PAD, y - 7, 7, false, GREY); y -= 9; }
    const buttonTop = y - 6, y0 = buttonTop - 22 - 8 - label - SZ;
    rc(sx, y0, SZ, SZ, { border: RULE, bw: 0.5 });
    const ex = (W - QR) / 2, y1 = H - 100 - label - QR; // the extra page (a hidden template, copied after the last page when more codes are needed): two codes one under the other
    out.qr = { page, slots: [[sx, y0, SZ]], button: [b.x + (b.w - 300) / 2, buttonTop - 22], extra: [[ex, y1, QR], [ex, y1 - 24 - QR, QR]], single: true };
    out.qrBox = { page, x: b.x, y: b.y - b.h, w: b.w, h: b.h };
  }

  /** The extra QR code page: a hidden page template (not one of the pages), copied after the QR code page when more than 2 codes are needed. */
  function drawQrExtra() {
    newPage();
    txt("APPLICATION QR CODE (CONTINUED)", M, H - 56, 11, true);
    let y = H - 70;
    for (const l of wrap("More codes of the same application, continuing from the QR code page. The Bank scans every code, in order. Do not write on or fold the codes.", 8, W - 2 * M)) {
      txt(l, M, y, 8, false, GREY);
      y -= 10;
    }
    drawFoot(out.pages.length - 1, 0, false);
    out.qrExtra = out.pages.pop()!;
  }

  /** The footer (rule 16): the form code left, "Page X of Y" right, no rule, 12 pt from the page bottom. */
  function drawFoot(i: number, count: number, numbered = true) {
    txt(safe(form.formCode || form.title), M, 12, 6.5, false, GREY, i);
    if (!numbered) return;
    const label = `Page ${i + 1} of ${count}`;
    txt(label, W - M - width(label, 6.5), 12, 6.5, false, GREY, i);
  }
  function drawFooters() {
    const count = out.pages.length;
    out.pages.forEach((_, i) => drawFoot(i, count));
  }

  // ---- the fixed layout (a copy of a form that was drawn by hand): every section has a `frame`, every question an `at`; nothing flows
  const cardUnder: Shape[][] = []; // a hand-placed form's section cards, by page
  /** A hand-placed section whose own colours name a heading band or heading words: the strip across the top of its frame, and the ink the words that sit in it take (printed text, page-item words, the section's own title). */
  const STRIP = 12, strips: { s: Section; page: number; x: number; y: number; w: number; band?: RGB; ink?: RGB }[] = [];
  const headInk = (page: number, x: number, top: number) => strips.find(t => t.page === page && x >= t.x - 1 && x <= t.x + t.w && top <= t.y + 1 && top > t.y - STRIP)?.ink;
  function drawFixed() {
    const starFor = (q: Field) => (form.quiet ? !!q.required && need(q) : need(q)); // a quiet copy draws the * only where the old form's words have it: always-mandatory questions
    const capLines = (q: Field, i: number) => { const c = q.captions?.[i] ?? (q.options ?? [])[i]; return c ? [safe(c)] : []; }; // the words beside a choice (a copy may draw none: its words are drawn elsewhere)
    const FS = 7, BOXH = 10, texts = (f: FixedFrame | undefined) => ({ size: f?.size ?? FS, bold: !!f?.bold });
    const pages = Math.max(pageNo(form.pages ?? 1), ...form.sections.map(s => pageNo(s.frame?.page) + 1), ...(form.texts ?? []).map(x => pageNo(x.frame.page) + 1), qrFrame(form.qrBlock) ? pageNo(form.qrBlock!.page) + 1 : 0); // (the QR code section's page too)
    for (let i = 0; i < pages; i++) out.pages.push([]);
    for (let i = 0; i < pages; i++) softBacks(i);
    for (const s of form.sections) {
      const f = s.frame as FixedFrame | undefined;
      if (!f || !(s.style?.bandColor || s.style?.bandText)) continue;
      const st = styleOf({ ...form, style: undefined }, s); // (the section's own colours: the form's are not drawn on a hand-placed form)
      if (st.band || st.bandText) strips.push({ s, page: pageNo(f.page), x: f.x, y: f.y, w: f.w, band: st.band, ink: st.bandText });
    }
    const lg = form.logo as FixedLogo | undefined;
    if (lg && sizeOk(lg.pw, lg.ph) && lg.w > 0) { // the logo is on every page of a copy (the old form repeats its header)
      const box = { page: 0, x: lg.x, y: lg.y, w: lg.w, h: lg.h ?? 40 };
      for (let p = 0; p < pages; p++) out.pages[p].push({ t: "image", ref: lg.img, x: box.x, y: box.y, w: box.w, h: box.h, alt: lg.alt });
      out.logo = box;
    }
    const fieldLook = (q: Field): Look => { // the old forms' boxes: no outline, the reader's own field tint; greyed when locked; a thin red outline while a mandatory one is blank
      const l = lookOf(q);
      if (boxLook(form, q)) return { bw: 0, bg: null }; // a rounded box: the page draws it (softBox below), the field is transparent
      if (boxLook(form, q, true)) return lookOf(q); // (a row that can be hidden: the field's own rounded box)
      const own = tidyProfile(q.look); // a question's own fill / border colour / thickness (never over the red of a blank mandatory box or the grey of a locked one)
      if ((own.boxFill || own.boxBorder || own.boxBorderW !== undefined) && l.border !== RED && l.border !== OFF_LINE && l.bg !== OFF_FILL) return { border: hexRGB(own.boxBorder) ?? INK, bw: own.boxBorderW ?? 0.75, bg: hexRGB(own.boxFill) ?? WHITE };
      if ((form.ring?.r ?? 0) > 0 && q.line) return { bw: 0, bg: null }; // `ring`: the answer boxes are drawn by the page (a rounded white box), so a box has no border of its own, not even an underline, and the red outline is the ring below
      if (ringed(form, q)) return { bw: 0, bg: l.bg === OFF_FILL ? OLD_GREY : TINT_BLUE };
      if (q.line) return l.border === RED ? { ...l, bw: 0.75, bg: null } : { border: INK, bw: 0.5, bg: null, under: true }; // an underlined box: a line to write on (the box's own border, so it hides and moves with it), no tint, locked or not
      return { ...l, border: l.border === RED ? RED : undefined, bw: l.border === RED ? 0.75 : 0, bg: l.bg === OFF_FILL ? OLD_GREY : TINT_BLUE };
    };
    const moved = (m?: MoveRule) => (m?.when.length && isActive({ id: "", label: "", kind: "text", activeIf: m.when } as Field, answers) ? m.dy : 0); // up is +
    // printed words at `f`: with a showIf, one read-only box per line ("s<n>__note__lab", "s<n>__note__lab1" ...: the script shows and hides them with the block; a multi-line box would be drawn in a font of the viewer's choice), else plain text
    const drawWords = (note: string, f: FixedFrame, showIf: Rule[] | undefined, move: MoveRule | undefined, n: number, x: number, ty: number, ink?: RGB, align?: "left" | "center" | "right", ownInk = false) => {
      const { size, bold } = texts(f), lines = noteLines(f, note);
      const lineX = (l: string) => {
        if (!align || align === "left") return x + 2;
        const lw = width(l, size, bold);
        return align === "center" ? x + (f.w - lw) / 2 : x + f.w - 2 - lw;
      };
      if (!showIf?.length) { for (const l of lines) { txt(l, lineX(l), ty - size, size, bold, ink); ty -= size * 1.25; } return; }
      const shown = isActive({ id: "", label: "", kind: "text", activeIf: showIf } as Field, answers);
      lines.forEach((line, k) => {
        const base = ty - size * (1 + 1.25 * k) + moved(move);
        const lx = align && align !== "left" ? lineX(line) - 2 : x;
        addWidget(addField(k ? `s${n}__note__lab${k}` : `s${n}__note__lab`, "text", { value: line, readOnly: true, size, tooltip: line }), lx, base - size * 0.3 - 1.5, width(line, size, bold) + 6, size + 3, { bg: null, ...(ownInk && ink ? { ink } : {}), ...(shown ? {} : { flags: 34 }) });
      });
    };
    const drawText = (ti: number) => { // the printed words: placed as a section's note was (their boxes are named s<n>__note after the sections: the script reads that name)
      const it = form.texts![ti], f = it.frame as FixedFrame;
      page = pageNo(f.page); curSi = 0;
      const h = f.h > 0 ? f.h : 24;
      out.texts.push({ ti, page, x: f.x, y: f.y - h, w: f.w, h });
      const ownColor = it.color ? hexRGB(it.color) : undefined;
      drawWords(it.text, f, it.showIf, it.move, form.sections.length + ti, f.x, f.y - 1, ownColor ?? headInk(page, f.x, f.y), it.align, !!ownColor);
    };
    const placed = (form.texts ?? []).map((it, ti) => ({ ti, at: Math.min(it.layer ?? Infinity, form.sections.length) }));
    form.sections.forEach((s, si) => {
      placed.filter(x => x.at === si).forEach(x => drawText(x.ti)); // (words that lay under this section)
      const f = s.frame as FixedFrame, { size } = texts(f);
      page = pageNo(f.page); curSi = si;
      const top = f.y, x = f.x;
      let h = f.h;
      if (!(h > 0)) h = Math.max(20, ...s.fields.map(q => (q.at?.y ?? 0) + (q.at?.h ?? BOXH))) + 4;
      out.sections.push({ si, page, x, y: top - h, w: f.w, h });
      if (s.bankOnly) rc(x, top - h, f.w, h, { fill: BANK_SHADE });
      if (softOpted(form)) { // a card section (a hand-placed form with a profile): a rounded light container drawn from the section's own frame, so it moves and resizes with it
        const sp = styleProfile(form, s), r = Math.min(sp.secRadius, f.w / 2, h / 2);
        if (sp.secCard && !s.bankOnly && !s.ellipse && (sp.secFill || (sp.secBorderW > 0 && sp.secBorder))) {
          const under = (cardUnder[page] ??= []); // (under everything else on the page, the page items behind the form included)
          if (sp.secShadow) under.push({ t: "rect", x: x + 0.6, y: top - h - 1, w: f.w, h, fill: SHADOW, r });
          under.push({ t: "rect", x, y: top - h, w: f.w, h, ...(sp.secFill && { fill: sp.secFill }), ...(sp.secBorder && sp.secBorderW > 0 && { border: sp.secBorder, bw: sp.secBorderW }), r });
        }
      }
      const strip = strips.find(t => t.s === s);
      if (strip?.band) { // the heading band: across the top of the frame, its top corners as round as the card's, behind the heading words
        const sp = softOpted(form) ? styleProfile(form, s) : undefined, under = (cardUnder[page] ??= []), bh = Math.min(STRIP, h), r = sp?.secCard && !s.bankOnly && !s.ellipse ? Math.min(sp.secRadius, f.w / 2, bh / 2) : 0;
        under.push({ t: "rect", x, y: top - bh, w: f.w, h: bh, fill: strip.band!, ...(r > 0 && { r }) }); if (r > 0) under.push({ t: "rect", x, y: top - bh, w: f.w, h: bh / 2, fill: strip.band! }); // (the square lower half: only the top corners round)
      }
      if (s.ellipse) for (let k = 0; k < 40; k++) { // the frame is an ellipse (as many short lines)
        const a1 = (2 * Math.PI * k) / 40, a2 = (2 * Math.PI * (k + 1)) / 40, cx = x + f.w / 2, cy = top - h / 2;
        ln(cx + (f.w / 2) * Math.cos(a1), cy + (h / 2) * Math.sin(a1), cx + (f.w / 2) * Math.cos(a2), cy + (h / 2) * Math.sin(a2), 0.6, ST.border ?? INK);
      }
      for (const [side, [x1, y1, x2, y2]] of Object.entries({ t: [x, top, x + f.w, top], r: [x + f.w, top, x + f.w, top - h], b: [x, top - h, x + f.w, top - h], l: [x, top, x, top - h] }))
        if (f.edges?.includes(side)) ln(x1, y1, x2, y2, 0.6, ST.border ?? INK);
      let ty = top - 1;
      if (s.headed) ty = top - s.headed; // (the heading is printed as page items: the note starts under it)
      else if (s.title) { txt(safe(s.title), x + 2, ty - size, size, true, headInk(page, x, top)); ty -= size * 1.25; }
      if (s.note) drawWords(s.note, f, s.showIf, s.move, si, x, ty);
      if (s.repeatOf) repeatCounter(s.repeatOf, x + 2, top - 2); // (its boxes are in `s.fields`, each with its `at`; row r sits r - 1 steps under row 1)
      const column = new Map<number, number>(); // labels beside their boxes line up: the widest label of the questions that start at the same left edge
      for (const q of s.fields) if (q.at && q.label && ["text", "date", "select"].includes(q.kind)) {
        const w = width(safe(q.label), FS) + 3 + (starred(q) ? 7 : 0);
        if (w + 24 <= q.at.w) column.set(Math.round(q.at.x), Math.max(column.get(Math.round(q.at.x)) ?? 0, w));
      }
      for (const q of s.fields) {
        const at = q.at;
        if (!at) continue;
        const ax = x + at.x, ay = top - at.y + moved(q.move) - ((q.row ?? 1) - 1) * (s.repeatOf?.step ?? ROW_STEP), aw = at.w;
        const lab0 = safe(q.label), lab = q.row && q.row > 1 ? "" : lab0, own = lab0 ? width(lab0, FS) + 3 + (starFor(q) ? 7 : 0) : 0, /* (a row past the first draws no words but keeps their room, so its boxes line up with row 1's) */ lw = at.lab ? at.lab : own && own + 24 <= aw ? Math.min(aw - 24, Math.max(own, column.get(Math.round(at.x)) ?? 0)) : own;
        const drawLab = (lx: number, base: number) => { if (lab) { if (q.showIf?.length) labBox(q, 0, lab, lx, base, FS); else txt(lab, lx, base, FS); } if (lab && starFor(q)) txt("*", lx + width(lab, FS) + 1.5, base, 7.5, true, RED); };
        let bottom = ay - BOXH;
        if (q.kind === "check") {
          const lines = wrap(lab, FS, Math.max(20, aw - 11));
          addWidget(addField(q.id, "check", { tooltip: q.label, required: always(q), value: answers[q.id] === true }), ax, ay - 8.5, 8, 8, { ...lookOf(q), ...hideFlags(q) });
          if (q.showIf?.length) labBox(q, 0, lines.join(" "), ax + 11, ay - 7, FS); // hides with the question
          else lines.forEach((l, k) => txt(l, ax + 11, ay - 7 - k * 8.4, FS));
          if (starFor(q) && lines.length) txt("*", ax + 11 + width(lines[lines.length - 1], FS) + 1.5, ay - 7 - (lines.length - 1) * 8.4, 7.5, true, RED);
          bottom = ay - Math.max(10, lines.length * 8.4 + 2);
        } else if (q.kind === "radio" || q.kind === "checks") {
          let cx = ax, cy = ay;
          if (lab) { drawLab(ax, cy - 7); cx += lw + 4; }
          if (q.spots?.length === (q.options ?? []).length) { // each choice where the old form has it
            let low = 0;
            (q.options ?? []).forEach((_o, i) => { const [dx, dy] = q.spots![i]; drawOpt(q, i, ax + dx, ay - dy, capLines(q, i)); low = Math.max(low, dy); });
            cy = ay - low;
          } else (q.options ?? []).forEach((o, i) => {
            const ow = 11 + width(safe(o), OPT);
            if (cx > ax && cx + ow > ax + aw) { cx = ax; cy -= 11; }
            drawOpt(q, i, cx, cy, capLines(q, i));
            cx += ow + 8;
          });
          bottom = cy - 11;
        } else {
          const tall = q.kind === "long", full = at.h ?? (tall ? 50 : BOXH), bh = tall || q.line ? full : full - 1.5, beside = (!!lab0 || !!at.lab) && (!!at.lab || (!at.above && lw + 24 <= aw)); // (a pale box is a little lower than its line so it does not cover the words above it; a line with no words of its own may still keep the label room of the first line)
          let bx = ax, bw = aw, by = ay - full;
          if (at.below) { // the words under the box, at its right (the old caption is at the bottom)
            bx = ax; bw = aw; by = ay - full;
            if (lab) txt(lab, ax + aw - width(lab, FS), by - 7.5, FS);
          } else if (beside && at.after) { bw = aw - lw; if (lab) { const wx = ax + bw + 1; if (q.showIf?.length) labBox(q, 0, lab, wx, ay - 7.2, FS); else txt(lab, wx, ay - 7.2, FS); } } // the words after the box (the old caption sits at the right)
          else if (beside) { if (lab) drawLab(ax, ay - 7.2); bx = ax + lw; bw = aw - lw; }
          else if (lab0) {
            const lines = lab ? (lab.includes("\n") ? lab.split("\n") : at.above && width(lab, FS) > aw ? wrap(lab, FS, Math.max(20, aw)) : [lab]) : [];
            const lh = 8.4;
            if (lines.length > 1) {
              lines.forEach((l, k) => {
                const base = ay - 6.2 - k * lh;
                if (q.showIf?.length) labBox(q, k, l, ax, base, FS);
                else txt(l, ax, base, FS);
              });
              if (starFor(q)) txt("*", ax + width(lines[lines.length - 1], FS) + 1.5, ay - 6.2 - (lines.length - 1) * lh, 7.5, true, RED);
              by = ay - (lines.length * lh + 1) - full;
            } else {
              if (lab) drawLab(ax, ay - 6.2);
              by = ay - 8 - full;
            }
          }
          placeBox(q, bx, by, bw, bh, { ...fieldLook(q), ...hideFlags(q) });
          const g = s.repeatOf;
          if (g && !g.item && q.row && q.id === rowId(g.cols[0].id, q.row) && g.max > g.min) { if (q.row === g.max) repeatBtn(g, 0, x + g.bx, by - ADD_H, ADD_W, ADD_H - 2); if (q.row > g.min) repeatBtn(g, q.row, x + g.bx, by, REM_W, bh); } // ("+ Add row" under the last row, "-" at the start of each row past the least)
          if (q.kind === "select") { // the chosen words must fit the box (less the arrow): a smaller font for a long list
            const widest = Math.max(1, ...(q.options ?? []).map(o => width(safe(o), 7)));
            out.fields[out.fields.length - 1].size = Math.max(5, Math.min(txtOf(q), (7 * (bw - 14)) / widest));
          }
          bottom = by;
        }
        if (!(q.row && q.row > 1)) reg(q.id, ax, bottom, aw, ay - bottom); // (a copy of a repeating question is generated: row 1 is the one to click; a hit box for the others would be an invisible item in the reserved room)
      }
      for (const [lead, g] of groups) if (boxLook(form, g[0]) && out.questions.some(r => r.id === lead)) { // a rounded box with lines is ONE thing on the canvas: its first question's area is the whole box, the later lines are not areas of their own
        const mine = out.questions.filter(r => g.some(x => x.id === r.id) && r.si === si);
        if (mine.length < 2) continue;
        const y1 = Math.min(...mine.map(r => r.y)), y2 = Math.max(...mine.map(r => r.y + r.h)), lr = mine.find(r => r.id === lead)!;
        Object.assign(lr, { y: y1, h: y2 - y1 });
        out.questions = out.questions.filter(r => r === lr || !mine.includes(r));
      }
      s.fields.forEach((q, i) => { // a rounded box (or the whole group of lines in one), and the rounded red outline of a mandatory box: read-only boxes under the answer boxes (first in the page's order, so they never take a click), the outline shown while the answer is blank
        const rounded = boxLook(form, q), ringOnly = !rounded && ringed(form, q);
        if ((!rounded && !ringOnly) || (rounded && followers.has(q.id))) return; // (a later line of a group is inside its first line's box)
        const lines = rounded ? (groups.get(q.id) ?? []).slice(1).map(g => g.id) : validLines(s.fields, i), names = new Set([q.id, `${q.id}__list`, ...lines]), own = out.fields.filter(f => names.has(f.name) && f.widgets.length);
        if (!own.length) return;
        const rs = own.flatMap(f => f.widgets.map(w => w.rect)), x1 = Math.min(...rs.map(r => r[0])), y1 = Math.min(...rs.map(r => r[1])), x2 = Math.max(...rs.map(r => r[2])), y2 = Math.max(...rs.map(r => r[3]));
        const first = out.fields.length;
        if (rounded) { // the box grows out of the field: BOX_PAD points each side, and the lines' rules lie where one line's box ends
          const bx = x1 - BOX_PAD_X, by = y1 - BOX_PAD_Y, bw = x2 - x1 + 2 * BOX_PAD_X, bh = y2 - y1 + 2 * BOX_PAD_Y;
          const rules = lines.map(id => out.fields.find(f => f.name === id)?.widgets[0]?.rect[3]).filter((v): v is number => v !== undefined).sort((a, b) => b - a);
          softBox(q, rounded, bx, by, bw, bh, rules);
        } else {
          const { r, x: ox = 0, y: oy = 0 } = form.ring!;
          addWidget(addField(`${q.id}__ring`, "text", { readOnly: true, value: "" }), x1 - ox, y1 - oy, x2 - x1 + 2 * ox, y2 - y1 + 2 * oy, { border: RED, bw: 0.75, bg: null, r: Math.min(r, (x2 - x1) / 2 + ox, (y2 - y1) / 2 + oy), ...(need(q) && isBlank(answers[q.id]) ? {} : { flags: 34 }) });
        }
        const made = out.fields.splice(first); // (the new read-only box moves before the answer boxes)
        out.fields.splice(out.fields.indexOf(own[0]), 0, ...made);
      });
    });
    placed.filter(x => x.at === form.sections.length).forEach(x => drawText(x.ti)); // (words on top of all)
    out.lastQuestionPage = pages - 1;
  }

  /** The page items (Template.shapes): the ones behind the form go first on their page, the ones in front last; a form with none is laid out as before. */
  function putShapes() {
    const items = readShapes(form.shapes).shapes;
    if (!items.length) return;
    const n = out.pages.length, under: Shape[][] = out.pages.map(() => []), over: Shape[][] = out.pages.map(() => []);
    for (const it of items) {
      const p = Math.min(it.frame.page, n - 1), f = it.frame, b = { x: f.x, y: f.y - f.h, w: f.w, h: f.h };
      out.deco.push({ id: it.id, page: p, ...b, ...(it.hidden && { hidden: true }), ...(it.locked && { locked: true }) });
      const g = it.kind === "addbtn" ? form.sections.flatMap(s => (s.repeatOf?.item && s.repeatOf.addBtn === it.id ? [s.repeatOf] : []))[0] : undefined;
      if (g && !it.hidden) { // "Add another": "+" on row 1 where the item is, the "-" of each added copy the same place and size, one row step lower each
        const bg = hexRGB(it.fill), border = hexRGB(it.stroke), ink = hexRGB(it.color);
        const look = (bg || border || ink || it.sw !== undefined || it.size !== undefined || it.r !== undefined)
          ? { bg: bg ?? ACCENT, border: border ?? bg ?? ACCENT, bw: it.sw ?? (border ? 0.75 : 0), ...(ink && { ink }), ...(it.size !== undefined && { size: it.size }), ...(it.r !== undefined && { r: it.r }) }
          : undefined;
        const was = page; page = p;
        repeatBtn(g, 0, f.x, f.y - f.h, f.w, f.h, look);
        for (let r = g.min + 1; r <= g.max; r++) repeatBtn(g, r, f.x, f.y - f.h - (r - 1) * (g.step ?? ROW_STEP), f.w, f.h, look);
        page = was;
      }
      const ink = it.kind === "text" ? headInk(p, f.x, f.y) : undefined; // (words of a page item in a section's heading band take the heading ink)
      if (!it.hidden) (it.behind ? under : over)[p].push(...shapeDraw(it).map(d => (ink && d.t === "text" ? { ...d, color: ink } : d)));
    }
    out.pages = out.pages.map((pg, p) => [...under[p], ...pg, ...over[p]]);
  }

  if (form.buttons) out.buttons = form.buttons;
  if (form.qrButtons) out.qrButtons = form.qrButtons;
  if (isFixed(form)) { drawFixed(); putShapes(); out.pages = out.pages.map((pg, p) => [...(cardUnder[p] ?? []), ...pg]); if (!opt.noQr) { const qb = qrFrame(form.qrBlock); if (qb) drawQrBlock(qb); else drawQrPage(); drawQrExtra(); } return out; } // the copied pages, then the QR code page (the answers as JSON: Generate QR Code, Print Form) and its extra-codes template
  drawTitle();
  drawSections();
  out.lastQuestionPage = page;
  out.spare = top - BOTTOM;
  putShapes();
  if (!opt.noQr) { drawQrPage(); drawQrExtra(); }
  drawFooters();
  return out;
}

/** A form copied from one that was drawn by hand: every section has a `frame` (so nothing flows). The frame may also say which edges of its box are drawn (t r b l), and the size and weight of the section's text. */
export interface FixedFrame extends Frame { edges?: string; size?: number; bold?: boolean }
/** A fixed-layout copy's logo: where it sits on page 1 (x from the left, y the bottom edge, in points) and how wide it is. */
export interface FixedLogo extends Logo { x: number; y: number; w: number }
/** The lines of a fixed copy's wording (a text item, or a section's note): a single line of wording (its frame one line tall) is never wrapped. */
export function noteLines(f: FixedFrame, note: string): string[] {
  const size = f.size ?? 7;
  return !note.includes("\n") && (f.h ?? 99) <= size * 1.8 ? [note] : wrap(note, size, f.w - 3, !!f.bold);
}
export const isFixed = (form: Template) => form.sections.length > 0 && form.sections.every(s => !!s.frame);
/** A mandatory text, long, date or drop-down question of a fixed copy that has `ring`: its red outline is the rounded read-only box "<id>__ring" (drawFixed; the script shows and hides it), not the box's own red border. */
export const ringed = (form: Template, q: Field) => !q.row && (!!boxLook(form, q) || ((form.ring?.r ?? 0) > 0 && isFixed(form))) && !!(q.required || q.requiredIf?.length) && ["text", "long", "date", "select"].includes(q.kind);

/** The points a hand-placed form's rounded box grows out of its field on each side (so the field sits inside the box and Acrobat's own highlight of it stays inside the rounded shape). */
export const BOX_PAD_X = 3, BOX_PAD_Y = 0.75;
/** A question drawn as ONE rounded box (the style profile's box tokens, resolved for it) or undefined. Needs a radius above 0 from the form's profile, its section's `look` or its own `look`; a hand-placed form only has it
 *  when it has a `profile` (it opts in; every other form draws as before). Only text, paragraph, date and drop-down boxes. */
export function boxLook(form: Template, q: Field, rows = false) {
  if (!["text", "long", "date", "select"].includes(q.kind) || (isFixed(form) && !softOpted(form))) return undefined;
  if (!rows && q.row) return undefined; // a row of a repeating line has no static page shape (that would stay when a row past the first is hidden): its field draws the rounded box itself, and row 1 does the same so the rows are identical
  const pf = styleProfile(form, form.sections.find(s => s.fields.includes(q)), q);
  return pf.boxRadius > 0 ? pf : undefined;
}

/** A square (not rounded) answer box with colours of its own, as [border, thickness, fill]: the profile's or the question's `look`. The document script puts them back when it repaints the box (smartform/own-look.ts). Undefined: black on white, as ever. */
export function boxOwn(form: Template, q: Field): [RGB, number, RGB] | undefined {
  if (!["text", "long", "date", "select"].includes(q.kind) || boxLook(form, q, true)) return undefined; // (a row of a repeating line draws its own rounded box)
  const sec = form.sections.find(s => s.fields.includes(q)), own = tidyProfile(q.look);
  const o: [RGB, number, RGB] | undefined = isFixed(form)
    ? (own.boxFill || own.boxBorder || own.boxBorderW !== undefined ? [hexRGB(own.boxBorder) ?? INK, own.boxBorderW ?? 0.75, hexRGB(own.boxFill) ?? WHITE] : undefined)
    : (pf => [pf.boxBorder, pf.boxBorderW, pf.boxFill] as [RGB, number, RGB])(styleProfile(form, sec, q));
  return o && JSON.stringify(o) !== JSON.stringify([INK, 0.75, WHITE]) ? o : undefined;
}

/** The form laid out in the compact design (every smart form; see compact-design-spec.md). */
export function layout(form: Template, answers: Values = {}, opt: { noQr?: boolean } = {}): Laid { return layOnce(expandRepeat(form), answers, opt); } // (a repeating group becomes ordinary questions first: src/repeat.ts)

/** Where the rule under the header row is (PDF points, y up): H - 29 unless the form moved it, and never off the page. */
/** The page-1 header texts' sizes (pt): the default each is drawn at, and the range an edit is kept in. */
export const HEADER_SIZE = { title: { dflt: 14, min: 10, max: 28 }, issuer: { dflt: 9, min: 7, max: 14 }, note: { dflt: 7, min: 7, max: 14 }, code: { dflt: 7, min: 7, max: 14 } } as const;
/** The four sizes with the defaults filled in (an out-of-range or missing one is the default or the nearest end). */
export const headerSizes = (s?: HeaderSizes) => Object.fromEntries((Object.keys(HEADER_SIZE) as (keyof HeaderSizes)[]).map(k => [k, clamp(s?.[k], HEADER_SIZE[k].min, HEADER_SIZE[k].max, HEADER_SIZE[k].dflt)])) as Record<keyof HeaderSizes, number>;
/** The look settings: the compact design's own value, and the range a number is kept in (sizes 6..36 pt, spacing 0..60 pt). */
export const STYLE_DEFAULT = { sectionSize: 7.5, labelSize: 6.5, textSize: 8.5, sectionGap: SECTION_GAP, questionGap: SEP_GAP, sectionPad: PAD } as const;
export const STYLE_RANGE = { sectionSize: [6, 36], labelSize: [6, 36], textSize: [6, 36], sectionGap: [0, 60], questionGap: [0, 60], sectionPad: [0, 60] } as const;
/** "#RRGGBB" (any case) as 0..1 numbers; anything else (a name, rgb(), #fff, too long) is undefined: colours from files are never passed on as written. */
export const hexRGB = (v: unknown): RGB | undefined => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16) / 255) as unknown as RGB : undefined);
/** Too close to the mandatory red (it must keep its meaning): within 110 of it on the 0..255 scale. */
export const tooRed = (v: unknown) => { const c = hexRGB(v); return !!c && Math.hypot(c[0] * 255 - RED[0] * 255, c[1] * 255 - RED[1] * 255, c[2] * 255 - RED[2] * 255) < 110; };

// ---- Page items (Template.shapes): read from anywhere (the panel, a form file, a changes file), and drawn from ONE place for the canvas, the Fill preview and the PDF.
/** The most items on one page, the most pages, and the longest words and id. */
export const SHAPE_MAX = { perPage: 200, pages: MAX_PAGES + 1, text: 500, id: 60, notes: 50 } as const;
const SHAPE_KINDS = ["rect", "round", "ellipse", "line", "text", "logo", "addbtn"] as const;
export const SHAPE_SIZE = { min: 6, max: 36, dflt: 10 } as const, SHAPE_SW = { min: 0, max: 6 } as const;
const isRec = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const round2 = (v: number) => Math.round(v * 100) / 100;
/** One page item from anywhere: a kind it knows, a place with real numbers (kept on the page, in range), colours only "#RRGGBB" and not the mandatory red (a bad one is left out, the default stays),
 *  a line width 0..6, words up to 500 characters in a size of 6..36, unknown keys dropped. `notes` says what was ignored. An item with no kind or place is refused (no `shape`). */
export function readShape(x: unknown, id = ""): { shape?: PageShape; notes: string[] } {
  const notes: string[] = [];
  if (!isRec(x)) return { notes: ["an item is not an object, so it was ignored"] };
  const kind = SHAPE_KINDS.find(k => k === x.kind), fr = isRec(x.frame) ? x.frame : undefined;
  if (!kind) return { notes: ["an item has no known kind (rect, round, ellipse, line, text or logo), so it was ignored"] };
  const [px, py, pw, ph] = fr ? [num(fr.x), num(fr.y), num(fr.w), num(fr.h)] : [];
  if (px === undefined || py === undefined || pw === undefined || ph === undefined) return { notes: [`a ${kind} item has no usable place (x, y, w, h must be numbers), so it was ignored`] };
  const line = kind === "line", min = line ? 0 : 1, page = pageNo(fr!.page);
  const w = round2(Math.min(W, Math.max(min, pw))), hh = round2(Math.min(H, Math.max(min, ph))), fx = round2(Math.min(W, Math.max(0, px))), fy = round2(Math.min(H, Math.max(0, py)));
  if (fx !== px || fy !== py || w !== pw || hh !== ph) notes.push(`a ${kind} item was kept on the page`);
  const o: PageShape = { id: typeof x.id === "string" && x.id ? x.id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, SHAPE_MAX.id) || id : id, kind, frame: { page, x: fx, y: fy, w, h: hh } };
  const colour = (k: "stroke" | "fill" | "color") => {
    const v = x[k];
    if (v === undefined) return;
    if (!hexRGB(v)) notes.push(`a ${kind} item's ${k} must be a colour like #1a2b3c, so it was ignored`);
    else if (tooRed(v)) notes.push(`a ${kind} item's ${k} ${v} is too close to the red that means mandatory, so it was ignored`);
    else o[k] = (v as string).toLowerCase();
  };
  if (kind === "logo") { // a picture: its hash, kind and pixel size must be real, else the item is refused; no outline, fill or words
    const mime = x.mime === "image/png" || x.mime === "image/jpeg" ? x.mime : undefined, ipw = num(x.pw), iph = num(x.ph);
    if (typeof x.img !== "string" || !/^[0-9a-f]{64}$/.test(x.img) || !mime || !ipw || !iph || ipw <= 0 || iph <= 0) return { notes: ["a logo item has no usable picture (img, mime, pw, ph), so it was ignored"] };
    Object.assign(o, { img: x.img, mime, pw: ipw, ph: iph, alt: typeof x.alt === "string" ? x.alt.slice(0, SHAPE_MAX.text) : "" });
    for (const k of ["behind", "locked", "hidden"] as const) if (x[k] === true) o[k] = true;
    return { shape: o, notes };
  }
  colour("stroke"); if (kind !== "text" || x.fill !== undefined) colour("fill"); if (kind === "text" || kind === "addbtn") colour("color");
  if ((kind === "round" || kind === "addbtn") && x.r !== undefined) { const v = num(x.r); if (v !== undefined) o.r = round2(Math.min(8, Math.max(0, v))); }
  if (x.sw !== undefined) { const v = num(x.sw); if (v === undefined) notes.push(`a ${kind} item's line width must be a number, so it was ignored`); else o.sw = round2(Math.min(SHAPE_SW.max, Math.max(SHAPE_SW.min, v))); }
  if (kind === "addbtn" && x.size !== undefined) { const v = num(x.size); if (v !== undefined) o.size = round2(Math.min(SHAPE_SIZE.max, Math.max(SHAPE_SIZE.min, v))); }
  if (kind === "text") {
    if (typeof x.text === "string") o.text = x.text.slice(0, SHAPE_MAX.text); else if (x.text !== undefined) notes.push("a text item's words must be text, so they were ignored");
    if (x.size !== undefined) { const v = num(x.size); if (v === undefined) notes.push("a text item's size must be a number, so it was ignored"); else o.size = round2(Math.min(SHAPE_SIZE.max, Math.max(SHAPE_SIZE.min, v))); }
    if (x.bold === true) o.bold = true;
    if (x.align === "center" || x.align === "right") o.align = x.align;
  }
  if (line && x.flip === true) o.flip = true;
  for (const k of ["behind", "locked", "hidden"] as const) if (x[k] === true) o[k] = true;
  return { shape: o, notes };
}
/** A list of page items from anywhere: each read by readShape, at most 200 on a page (the rest ignored), ids made unique, at most 50 notes. Not a list: no items. */
export function readShapes(raw: unknown): { shapes: PageShape[]; notes: string[] } {
  const shapes: PageShape[] = [], notes: string[] = [];
  if (raw === undefined || raw === null) return { shapes, notes };
  if (!Array.isArray(raw)) return { shapes, notes: ["the page items are not a list, so they were ignored"] };
  const per = new Map<number, number>(), ids = new Set<string>(), full = new Set<number>();
  for (const x of raw.slice(0, SHAPE_MAX.perPage * SHAPE_MAX.pages)) {
    const r = readShape(x, `shape_${shapes.length + 1}`);
    notes.push(...r.notes);
    const s = r.shape;
    if (!s) continue;
    const p = s.frame.page, n = per.get(p) ?? 0;
    if (n >= SHAPE_MAX.perPage) { if (!full.has(p)) { full.add(p); notes.push(`page ${p + 1} has more than ${SHAPE_MAX.perPage} items, so the rest were ignored`); } continue; }
    per.set(p, n + 1);
    let id = s.id, k = 2;
    while (ids.has(id)) id = `${s.id.slice(0, SHAPE_MAX.id - 6)}_${k++}`;
    ids.add(id);
    shapes.push(id === s.id ? s : { ...s, id });
  }
  if (raw.length > SHAPE_MAX.perPage * SHAPE_MAX.pages) notes.push(`more than ${SHAPE_MAX.perPage * SHAPE_MAX.pages} items, so the rest were ignored`);
  if (notes.length > SHAPE_MAX.notes) notes.splice(SHAPE_MAX.notes, notes.length, `... and ${notes.length - SHAPE_MAX.notes} more`);
  return { shapes, notes };
}
/** What one (read) page item is drawn as: the drawing shapes the canvas, the Fill preview and the PDF all draw. */
export function shapeDraw(s: PageShape): Shape[] {
  const { x, y, w, h } = s.frame, bottom = y - h, text = s.kind === "text";
  if (s.kind === "addbtn") return []; // (the real button is a form field, laid out by putShapes)
  if (s.kind === "logo") return [{ t: "image", ref: s.img ?? "", x, y: bottom, w, h, alt: s.alt }];
  const sw = s.sw ?? (text ? 0 : 1), stroke = hexRGB(s.stroke) ?? INK, border = sw > 0 ? stroke : undefined, fill = hexRGB(s.fill);
  if (s.kind === "line") {
    if (!border) return [];
    return [s.flip ? { t: "line", x1: x, y1: bottom, x2: x + w, y2: y, w: sw, color: border } : { t: "line", x1: x, y1: y, x2: x + w, y2: bottom, w: sw, color: border }];
  }
  if (s.kind === "ellipse") return fill || border ? [{ t: "ellipse", x, y: bottom, w, h, fill, border, bw: sw }] : [];
  const out: Shape[] = [];
  if (fill || border) out.push({ t: "rect", x, y: bottom, w, h, fill, border, bw: sw, ...(s.kind === "round" && { r: Math.min(s.r ?? 8, w / 2, h / 2) }) });
  if (text && s.text) {
    const size = s.size ?? SHAPE_SIZE.dflt, bold = !!s.bold, color = hexRGB(s.color) ?? INK, lead = size * 1.2;
    wrap(s.text, size, Math.max(1, w - 4), bold).slice(0, 200).forEach((line, k) => {
      const lw = width(line, size, bold), lx = s.align === "center" ? x + (w - lw) / 2 : s.align === "right" ? x + w - 2 - lw : x + 2;
      if (line) out.push({ t: "text", s: line, x: lx, y: y - 2 - size * 0.85 - k * lead, size, bold, color, d: true });
    });
  }
  return out;
}
const CARD_FILL = [0.957, 0.961, 0.969] as unknown as RGB, BOX_RULE = [0.89, 0.898, 0.91] as unknown as RGB; // #f4f5f7, #e3e5e8
const lum = (c: RGB) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
/** The form's look with defaults filled in; `s`: a section, whose own band colours and spacing replace the form's. Bad numbers are clamped, bad colours ignored. */
export function styleOf(form: Template, s?: Section) {
  const f: Style = form.style ?? {}, o: Style = s?.style ?? {}, n = (k: keyof typeof STYLE_RANGE, v: unknown) => clamp(v, STYLE_RANGE[k][0], STYLE_RANGE[k][1], STYLE_DEFAULT[k]);
  const col = (v: unknown, red = false) => (red && tooRed(v) ? undefined : hexRGB(v));
  const band = col(o.bandColor ?? f.bandColor, true), bandText = col(o.bandText ?? f.bandText, true);
  return { section: n("sectionSize", f.sectionSize), label: n("labelSize", f.labelSize ?? (isFixed(form) ? undefined : styleProfile(form).labelSize)), text: n("textSize", f.textSize), gap: n("sectionGap", f.sectionGap),
    question: n("questionGap", o.questionGap ?? f.questionGap), pad: n("sectionPad", o.sectionPad ?? f.sectionPad),
    color: col(f.textColor, true), border: col(f.borderColor, true), band, bandText: bandText ?? (band ? (lum(band) < 0.55 ? WHITE : INK) : undefined) };
}
/** THE STYLE PROFILE (design tokens). PRESETS: the starting looks; Classic is the look before profiles (every token at its old value, so a form with no profile draws exactly as it did).
 *  A form's `profile` (its preset and the keys beside it), a section's `look` and a question's `look` are layered in that order, later wins; a bad key is ignored here (storage.ts says so). */
export const PRESETS: Record<PresetName, Profile> = {
  classic: {},
  soft: { secRadius: 6, secFill: "#f4f5f7", secBorder: "#d6d9df", secBorderW: 0.5, secShadow: true, boxRadius: 3, boxBorder: "#aeb5c2", boxBorderW: 0.75, boxFill: "#ffffff", boxHeight: 15, tickBorder: "#8791a3", boxRule: "#e3e5e8", secCard: true },
};
/** THEMES: a form's `theme` names one (it replaces the form's preset; the form's own profile keys, a section's and a question's `look` still layer over it). The px of the design spec are x 0.75 in points:
 *  Soft Compact = cards #f4f5f7 radius 8 px (6 pt) with no border; inputs #ffffff, 1 px (0.75 pt) solid #d1d5db, pill-soft (8 pt on a 19 pt box), box height 25 px (19 pt), label 11 px (8.25 pt) beside its box. */
export const THEMES: Record<ThemeName, Profile> = {
  classic: PRESETS.classic,
  "soft-compact": { secCard: true, secRadius: 6, secFill: "#f4f5f7", secBorderW: 0, secShadow: false, boxRadius: 8, boxBorder: "#d1d5db", boxBorderW: 0.75, boxFill: "#ffffff", boxHeight: 19, boxRule: "#e3e5e8", tickBorder: "#9ca3af", labelBeside: true, labelSize: 8.25 },
};
/** The form's theme, when it names a known one. */
export const themeOf = (form: Template): ThemeName | undefined => (form.theme && Object.hasOwn(THEMES, form.theme) ? form.theme : undefined);
/** A hand-placed form draws rounded cards and boxes from the profile only when it opted in: it has a `profile`, or the soft-compact theme. */
export const softOpted = (form: Template) => !!form.profile || themeOf(form) === "soft-compact";
export const PRESET_NAMES: Record<PresetName, string> = { classic: "Classic grid", soft: "Soft cards" };
export const PROFILE_RANGE = { secRadius: [0, 16], secBorderW: [0, 3], boxRadius: [0, 8], boxBorderW: [0.25, 3], boxHeight: [0, 40], labelSize: [6, 36], tickSize: [6, 10], textSize: [6, 36] } as const;
export const PROFILE_COLORS = ["secFill", "secBorder", "boxBorder", "boxFill", "boxRule", "labelColor", "tickBorder"] as const;
export const PROFILE_FLAGS = ["secShadow", "secCard", "headBold", "labelBeside"] as const;
/** The keys a section's `look` and a question's `look` may set (the rest change the layout, so only the form's profile has them; a question's own labelBeside moves only its own label). */
export const PROFILE_SCOPE = {
  section: ["secRadius", "secFill", "secBorder", "secBorderW", "secShadow", "secCard", "boxRadius", "boxBorder", "boxBorderW", "boxFill", "boxRule", "labelColor", "tickBorder"],
  question: ["boxRadius", "boxBorder", "boxBorderW", "boxFill", "boxRule", "labelColor", "tickBorder", "textSize", "labelBeside"],
} as const;
export const PROFILE_CLASSIC = resolveProfile([]);
const PROFILE_KEYS = [...Object.keys(PROFILE_RANGE), ...PROFILE_COLORS, ...PROFILE_FLAGS];
/** The valid keys of one layer: numbers clamped into range, colours "#RRGGBB" and not near the mandatory red, flags true / false. */
function tidyProfile(x: unknown): Profile {
  const o: Record<string, unknown> = {};
  if (!x || typeof x !== "object") return o;
  for (const k of PROFILE_KEYS) {
    const v = (x as Record<string, unknown>)[k];
    if (Object.hasOwn(PROFILE_RANGE, k)) { const [lo, hi] = PROFILE_RANGE[k as keyof typeof PROFILE_RANGE]; if (typeof v === "number" && Number.isFinite(v)) o[k] = clamp(v, lo, hi, lo); }
    else if ((PROFILE_COLORS as readonly string[]).includes(k)) { if (hexRGB(v) && !tooRed(v)) o[k] = (v as string).toLowerCase(); }
    else if (typeof v === "boolean") o[k] = v;
  }
  return o;
}
function resolveProfile(layers: unknown[]) {
  const p: Profile = Object.assign({}, ...layers.map(tidyProfile));
  const boxBorder = hexRGB(p.boxBorder) ?? INK;
  // a card: a rounded light container (on: the profile's radius and fill, else 8 pt and #f4f5f7; off: a plain section); unset follows the radius
  const card = p.secCard, secRadius = card === false ? 0 : p.secRadius ?? (card ? 8 : 0), secFill = card === false ? undefined : hexRGB(p.secFill) ?? (card ? CARD_FILL : undefined);
  return { secRadius, secFill, secBorder: hexRGB(p.secBorder), secBorderW: p.secBorderW ?? 0.75, secShadow: card === false ? false : p.secShadow ?? false, secCard: secRadius > 0 || !!secFill,
    boxRadius: p.boxRadius ?? 0, boxBorder, boxBorderW: p.boxBorderW ?? 0.75, boxFill: hexRGB(p.boxFill) ?? WHITE, boxHeight: p.boxHeight ?? 0, boxRule: hexRGB(p.boxRule) ?? BOX_RULE,
    headBold: p.headBold ?? true, labelColor: hexRGB(p.labelColor), labelBeside: p.labelBeside ?? false, labelSize: p.labelSize, textSize: p.textSize, tickSize: p.tickSize ?? 8, tickBorder: hexRGB(p.tickBorder) ?? boxBorder };
}
/** The look of a form's sections and questions with the tokens filled in: the preset, the form's own keys, then the section's and the question's overrides. */
export function styleProfile(form: Template, s?: Section, q?: Field) {
  const f = form.profile, preset = f?.preset && Object.hasOwn(PRESETS, f.preset) ? f.preset : "classic", th = themeOf(form);
  return resolveProfile([th ? THEMES[th] : PRESETS[preset], f, pick(s?.look, PROFILE_SCOPE.section), pick(q?.look, PROFILE_SCOPE.question)]);
}
const pick = (x: unknown, keys: readonly string[]) => (x && typeof x === "object" ? Object.fromEntries(keys.filter(k => k in x).map(k => [k, (x as Record<string, unknown>)[k]])) : undefined);
/** Line height of a wrapped title (17 at 14pt), and how far a title bigger than 14pt moves down to clear the rule. */
export const titleLead = (size: number) => Math.round((size * 1.2 + 0.2) * 100) / 100;
export const titleDrop = (size: number) => Math.max(0, size - 14) * 0.75;
/** Line height of the instructions (9 at 7pt). */
export const noteLead = (size: number) => Math.round((size * 1.2 + 0.6) * 100) / 100;
/** How wide the title may run: up to the form code (12pt gap), or the right margin when there is no code. */
export const titleWidth = (code: string, codeSize = 7) => W - 2 * M - (code ? width(code, codeSize) + 12 : 0);
export const ruleY = (rule?: RuleEdit) => (rule ? Math.min(H - 4, Math.max(4, H - 29 + clamp(rule.dy, -H, H, 0))) : H - 29);
/** "Check form" and "Reset form" at the top right of every page, as lc-form's step 2 adds them (on screen only), with the form's edits
 *  (caption, a move kept on the page, hidden: such a button is still listed, with `hidden`, so the canvas can offer it back). */
/** A small soft button (edit `size`): as wide as its words need, twice the font size tall; it shows on page 1 only. */
const smallW = (caption: string, size: number) => Math.ceil(width(caption, size) + 10);
export const SOFT_FILL: RGB = [0.957, 0.961, 0.969], SOFT_LINE: RGB = [0.788, 0.804, 0.824], SOFT_INK: RGB = [0.2, 0.2, 0.2];
export const headerButtons = (pages: number, edit?: HeaderButtons, shift = 0) =>
  ([["check", "Check form", W - M - 136 + 4], ["reset", "Reset form", W - M - 68 + 4]] as const).flatMap(([which, caption, x0]) => {
    const e = edit?.[which], hasStyle = e && (e.w !== undefined || e.h !== undefined || e.bg !== undefined || e.border !== undefined || e.color !== undefined || e.r !== undefined);
    const styleFields = hasStyle ? { ...(e.bg !== undefined && { bg: e.bg }), ...(e.border !== undefined && { border: e.border }), ...(e.color !== undefined && { color: e.color }), ...(e.r !== undefined && { r: e.r }) } : {};
    const bh = e?.h ?? (e?.size ? e.size * 2 : 13);
    const y = Math.min(H - (e?.h ?? 13), Math.max(0, H - 25 + clamp(e?.dy, -H, H, 0)));
    if (e?.size) { // small: the Check form button at the left margin, Reset form after it; dx / dy move them
      const cap = e.caption || caption as string, w = e.w ?? smallW(cap, e.size), h = e.h ?? e.size * 2, c = edit?.check;
      const home = which === "check" ? M : M + (c?.w ?? smallW(c?.caption || "Check form", c?.size ?? e.size)) + 4; // ponytail: Reset follows a small Check; a regular-size Check leaves it at the same spot
      return [{ page: 0, which, caption: cap, x: Math.min(W - w, Math.max(0, home + clamp(e.dx, -W, W, 0))), y, w, h, size: e.size, ...(e.hide && { hidden: true }), ...styleFields }];
    }
    const w = e?.w ?? 64;
    // on page 1 the buttons sit left of the application date (`shift`); on the other pages they keep the right-hand edge
    return Array.from({ length: pages }, (_, page) => ({ page, which, caption: e?.caption || caption as string, x: Math.min(W - w, Math.max(0, x0 - (page === 0 ? shift : 0) + clamp(e?.dx, -W, W, 0))), y, w, h: bh, size: undefined as number | undefined, ...(e?.hide && { hidden: true }), ...styleFields }));
  });
