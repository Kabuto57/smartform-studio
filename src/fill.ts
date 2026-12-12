// THE FILL STEP'S ENGINE: runs lc-form's own Acrobat scripts in the browser, so the fill page and Generate QR Code behave as in Acrobat. (src/fill/gen/*.ts are this repository's own: the stock forms' scripts; an edited form runs src/smartform/js, as the PDF does.)
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/fill/doc.ts                    A STAND-IN FOR ACROBAT'S DOCUMENT, with no page in it: the fields lc-form's PDF has, and t
//   src/fill/engine.ts                 ONE FORM, RUNNING LC-FORM'S OWN SCRIPTS. The document script (rules, payload, QR encoder),
//   src/fill/edited.ts                 AN EDITED SMART FORM IN THE FILL ENGINE. The same scripts as the stock forms (lc-form's do

import { layout, safe, type Laid } from "./layout";
import { SMART_FORMS, type SmartForm } from "./storage";
import { buttons, libNames, onCalc, onEvent } from "./fill/gen/buttons";
import { choicesOf, type Template, type Values } from "./model";
import { expandRepeat } from "./repeat";
import { rulesTable, scriptData } from "./pdf";
import { needsCjk } from "./cjk";
import { document } from "virtual:fill-engine";
import { CURRENCY_DECIMALS } from "./lists";

// ===== from src/fill/doc.ts =====================================================================================

// A STAND-IN FOR ACROBAT'S DOCUMENT, with no page in it: the fields lc-form's PDF has, and the little of Acrobat's JavaScript
// API that lc-form's scripts use (getField, value, required, readonly, display, fillColor ..., calculate, numFields,
// resetForm, print, pageNum, and the page templates: getTemplate().spawn, deletePages, numPages, each field's page). The scripts run on this; view.ts shows what changes in it (`dirty`) on the page.

export type Kind = "text" | "combobox" | "checkbox" | "radiobutton" | "button";
/** Acrobat's colour arrays: ["RGB", r, g, b], ["G", grey], ["T"]. */
export type Colour = readonly (string | number)[];
export const color = { red: ["RGB", 1, 0, 0], black: ["G", 0], white: ["G", 1], transparent: ["T"] } as const;
export const display = { visible: 0, hidden: 1, noPrint: 2, noView: 3 } as const;

const KINDS = { text: "text", choice: "combobox", check: "checkbox", radio: "radiobutton", button: "button" } as const;
const QR_ROWS = 177;

export class Field {
  options: string[] = [];
  initial: string;
  /** The page the box is on (0 = first); -1 for a page template's own boxes, which are on no page. */
  page = -1;
  // what the scripts change: any write marks the field for the page to redraw
  private s = { value: "", required: false, readonly: false, display: 0 as number, lineWidth: 1, strokeColor: ["G", 0] as Colour, fillColor: ["G", 1] as Colour, borderStyle: "solid", rect: [0, 0, 0, 0] as number[] };
  constructor(readonly doc: Doc, readonly name: string, readonly type: Kind, value: string) {
    this.s.value = this.initial = value;
  }
  private put<K extends keyof Field["s"]>(k: K, v: Field["s"][K]) { this.s[k] = v; this.doc.dirty.add(this); }
  get value() { return this.s.value; }
  set value(v: string) { this.put("value", v == null ? "" : String(v)); }
  get valueAsString() { return this.s.value; }
  get required() { return this.s.required; }
  set required(v: boolean) { this.put("required", !!v); }
  get readonly() { return this.s.readonly; }
  set readonly(v: boolean) { this.put("readonly", !!v); }
  get display() { return this.s.display; }
  set display(v: number) { this.put("display", v); }
  get lineWidth() { return this.s.lineWidth; }
  set lineWidth(v: number) { this.put("lineWidth", v); }
  get strokeColor() { return this.s.strokeColor; }
  set strokeColor(v: Colour) { this.put("strokeColor", v); }
  get fillColor() { return this.s.fillColor; }
  set fillColor(v: Colour) { this.put("fillColor", v); }
  get borderStyle() { return this.s.borderStyle; }
  set borderStyle(v: string) { this.put("borderStyle", v); }
  /** Where the box is on its page, [x1, y1, x2, y2] in points (a script may move it). */
  get rect() { return this.s.rect; }
  set rect(v: number[]) { this.put("rect", v); }
  /** A drop-down's selected line (a date list going back to "Pick a date"). */
  get currentValueIndices() { return this.options.indexOf(this.s.value); }
  set currentValueIndices(i: number) { this.put("value", this.options[i] ?? ""); }
  /** A drop-down's choices (Acrobat's setItems / clearItems / numItems / getItemAt): a cascading drop-down's list follows its parent's answer. */
  setItems(items: string[]) { this.options = items.map(String); this.doc.dirty.add(this); }
  clearItems() { this.options = []; this.doc.dirty.add(this); }
  get numItems() { return this.options.length; }
  getItemAt(i: number) { return this.options[i]; }
  setFocus() { this.doc.onFocus?.(this.name); }
  reset() { this.s = { ...this.s, value: this.initial }; this.doc.dirty.add(this); }
}

export class Doc {
  fields = new Map<string, Field>();
  list: Field[] = [];
  dirty = new Set<Field>();
  calculate = true;
  numPages = 1;
  private page = 0;
  /** Hidden page templates (Acrobat's Template objects): name -> the boxes a copy of the page has. */
  templates = new Map<string, Field[]>();
  private spawned = 0;
  onFocus?: (name: string) => void;
  /** What this.print(...) was given (Print Form prints the pages up to the last QR code in use: its 3rd argument). */
  onPrint?: (...args: unknown[]) => void;
  onPage?: (n: number) => void;

  add(name: string, type: Kind, value = "", options: string[] = []) {
    const f = new Field(this, name, type, value);
    f.options = options;
    this.fields.set(name, f);
    this.list.push(f);
    return f;
  }
  /** Acrobat's doc.getTemplate(name).spawn({nPage, bRename: true}): a copy of the template page becomes page nPage; its boxes are
   *  new fields, renamed with a prefix the way the viewer does (the template's name stays at the end). */
  getTemplate(name: string) {
    const tpl = this.templates.get(name);
    if (!tpl) throw new Error(`no page template ${name}`);
    return { spawn: ({ nPage, bRename }: { nPage: number; bRename?: boolean }) => {
      const prefix = bRename ? `P${++this.spawned}_0.` : "";
      for (const f of this.list) if (f.page >= nPage) f.page++;
      for (const t of tpl) { const f = this.add(prefix + t.name, t.type); f.page = nPage; f.display = t.display; }
      this.numPages++;
    } };
  }
  /** Acrobat's doc.deletePages(n): the page and its boxes are gone, later pages move up. */
  deletePages(n: number | { nStart: number }) {
    const at = typeof n === "number" ? n : n.nStart;
    if (!(at >= 0 && at < this.numPages)) throw new Error(`no page ${at}`);
    this.list = this.list.filter(f => f.page !== at || (this.fields.delete(f.name), false));
    for (const f of this.list) if (f.page > at) f.page--;
    this.numPages--;
  }
  getField(name: string) { return this.fields.get(name) ?? null; }
  get numFields() { return this.list.length; }
  getNthFieldName(i: number) { return this.list[i].name; }
  get pageNum() { return this.page; }
  set pageNum(n: number) { this.page = n; this.onPage?.(n); }
  resetForm() { for (const f of this.list) f.reset(); }
  print(...args: unknown[]) { this.onPrint?.(...args); }
}

/** The fields of lc-form's PDF for a laid-out form: its questions' boxes, then what pdf_writer.add_scripts adds (the hidden
 *  re-check field, the QR code's text and its 2 x 177 rows, labels and frame, the buttons), in the same order. */
export function buildDoc(laid: Laid): Doc {
  const doc = new Doc();
  doc.numPages = laid.pages.length;
  const on = (page: number, f: Field) => ((f.page = page), f);
  for (const f of laid.fields) {
    const type = KINDS[f.type];
    if (f.name.endsWith("__list") && f.type === "choice") { // a date's drop-down of dates: only its box is used, so the list is a stub
      on(f.widgets[0]?.page ?? 0, doc.add(f.name, type, "Pick a date", ["Pick a date"]));
      continue;
    }
    const field = doc.add(f.name, type,
      f.type === "check" ? (f.value === true ? "Yes" : "Off") :
      f.type === "radio" ? (typeof f.value === "number" ? f.options![f.value] : "Off") :
      typeof f.value === "string" ? f.value : "", f.options ?? []);
    field.page = f.widgets[0]?.page ?? 0;
    if (f.widgets[0]?.hidden || ((f.widgets[0]?.flags ?? 0) & 2)) field.display = display.hidden;
    if (f.widgets[0]) field.rect = [...f.widgets[0].rect];
  }
  doc.dirty.clear();
  const hidden = (name: string, page: number) => (on(page, doc.add(name, "text")).display = display.hidden);
  hidden("__checks", 0);
  hidden("__qr", laid.qr.page);
  const row = (name: string, page = laid.qr.page) => on(page, doc.add(name, "text"));
  for (const k of laid.qr.slots.length === 1 ? [1] : [1, 2]) { // (a copied form with its code in a block of its last page has one slot there)
    row(`__qr${k}_label`);
    if (k > 1) hidden(`__qr${k}_frame`, laid.qr.page);
    for (let y = 0; y < QR_ROWS; y++) row(`__qr${k}_${y}`);
  }
  // the hidden page template "qrx" (codes 3 and up): label, frame (hidden) and rows of two codes, on no page
  const qrx: Field[] = [];
  for (const k of [1, 2]) {
    qrx.push(row(`__qrx_${k}_label`, -1));
    hidden(`__qrx_${k}_frame`, -1);
    qrx.push(doc.list[doc.list.length - 1]);
    for (let y = 0; y < QR_ROWS; y++) qrx.push(row(`__qrx_${k}_${y}`, -1));
  }
  doc.templates.set("qrx", qrx);
  for (const name of ["__check_form", "__reset_form", "__generate_qr", "__print_form"]) on(0, doc.add(name, "button"));
  doc.dirty.clear();
  return doc;
}


// ===== from src/fill/engine.ts ==================================================================================

// ONE FORM, RUNNING LC-FORM'S OWN SCRIPTS. The document script (rules, payload, QR encoder), the button scripts and the
// boxes' keystroke / validate scripts are Acrobat JavaScript owned by this repository (src/fill/gen/).
// They run here against doc.ts, the stand-in for Acrobat's document. This file only does what Acrobat does around them:
// when to call which script, and what `app.alert` and `this.print` do.

export interface FormScripts {
  document: (app: App, color: unknown, display: unknown, console: unknown) => Library;
  keys: Record<string, { K?: (event: KeyEvent, app: App) => void; V?: (event: KeyEvent, app: App) => void }>;
  ruleEvents: Record<string, "U" | "Bl">;
  sectionButtons: Record<string, keyof typeof buttons>;
}
interface Library {
  lcRules: (d: Doc, src?: string | null) => string[] & { bad: string[]; first: string };
  lcPayload: (d: Doc) => string;
  lcDrawQr: (d: Doc, text: string) => number;
  lcDates: (d: Doc) => void;
  lcQrMatrix: (bytes: string, part: number[] | null) => boolean[][];
  [more: string]: unknown; // the others the button scripts call by name (libNames)
}
export interface App { viewerType: string; alert: (message: string, icon?: number, buttons?: number) => number; beep: (n?: number) => void; thermometer?: { text: string; duration: number; begin(): void; end(): void } }
/** Acrobat's `event` while a box's script runs. */
export interface KeyEvent { change: string; willCommit: boolean; value: string; rc: boolean; name?: string; target?: { name: string }; source?: { name: string } | null }

const FILES = import.meta.glob<FormScripts>("./fill/gen/*_form.ts");
/** The scripts of one form file ("lc_form.py"), loaded when the form is opened. */
export const scriptsOf = (file: string) => FILES[`./fill/gen/${file.replace(/\.py$/, "")}.ts`]();

export class Engine {
  readonly doc: Doc;
  readonly laid: Laid;
  private lib: Library;
  /** Messages the scripts show (app.alert), in order: the page shows them as message boxes. */
  alerts: string[] = [];
  /** The messages the progress bar showed while a script worked ("Making the QR code ..."), and how many times it was closed. */
  working: string[] = []; ended = 0;
  onAlert?: (message: string) => void;
  /** What app.alert answers when a script asks yes / no (Acrobat: 4 = Yes). */
  answer = 1;
  private app: App;
  /** The scripts run for the person's changes, in order ("calc:name", "event:name"): for tests. */
  ran: string[] = [];

  constructor(readonly form: SmartForm, private scripts: FormScripts) {
    this.laid = layout(form.form, form.defaults);
    this.doc = buildDoc(this.laid);
    this.app = {
      viewerType: "Reader", // lc-form's script starts its rules only in Acrobat or Reader
      alert: (message, _icon, type) => { this.alerts.push(message); this.onAlert?.(message); return type === 2 ? this.answer : 1; },
      beep: () => {},
      thermometer: { text: "", duration: 0, begin: () => { this.working.push(this.app.thermometer!.text); }, end: () => { this.ended++; } }, // Acrobat's progress bar: the message it shows while a script works
    };
    // The script's last line runs lcDates and lcRules on opening, as Acrobat does.
    this.lib = scripts.document.call(this.doc, this.app, color, display, { println: () => {} });
  }

  private event(more: Partial<KeyEvent> = {}): KeyEvent { return { change: "", willCommit: false, value: "", rc: true, ...more }; }

  /** A box was changed by the person: Acrobat's calculation runs first (any value changed), then the box's own click / blur event. */
  fire(name: string) {
    this.ran.push(`calc:${name}`);
    onCalc.call(this.doc, this.event({ source: { name } }), this.lib.lcRules);
    if (this.scripts.ruleEvents[name]) {
      this.ran.push(`event:${name}`);
      onEvent.call(this.doc, this.event({ target: { name } }), this.lib.lcRules);
    }
  }
  /** The box's keystroke script for `change` typed into it: the text to put in, or null to refuse it. */
  keystroke(name: string, change: string): string | null {
    const k = this.scripts.keys[name]?.K;
    if (!k) return change;
    const e = this.event({ change });
    k.call(this.doc, e, this.app);
    return e.rc ? e.change : null;
  }
  /** The box's validate script for the whole answer: false (and the message shown) when it is refused. */
  validate(name: string, value: string): boolean {
    const v = this.scripts.keys[name]?.V;
    if (!v) return true;
    const e = this.event({ value, willCommit: true });
    v.call(this.doc, e, this.app);
    return e.rc;
  }
  /** What Check form would list: the mandatory questions left blank, and the answers to correct. */
  check() { const m = this.lib.lcRules(this.doc); return { missing: [...m], bad: m.bad }; }
  /** The text lcPayload makes for the QR code (the answers as JSON, padded with spaces). */
  payload() { return this.lib.lcPayload(this.doc); }
  /** A button's script ("check-form", "generate-qr" ...). */
  press(script: keyof typeof buttons) { this.run(script, this.event()); }
  /** A pipe-format form (FORM["qrFormat"]) has its own Generate QR Code and Print Form scripts, as its PDF's buttons have. */
  private run(script: keyof typeof buttons, event: KeyEvent) {
    const pipe = (this.form.form as { qrFormat?: string }).qrFormat === "pipe" && (script === "generate-qr" || script === "print-form");
    (buttons[pipe ? `${script}-pipe` as keyof typeof buttons : script] as (...a: unknown[]) => void)
      .call(this.doc, this.app, event, ...libNames.map(n => this.lib[n]));
  }
  /** Runs a script whose own messages are not shown (the page asks, or says, in its own way); returns the messages. */
  private quietly(f: () => void) {
    const show = this.onAlert, before = this.alerts.length;
    this.onAlert = undefined;
    try { f(); } finally { this.onAlert = show; this.answer = 1; }
    return this.alerts.splice(before);
  }
  /** What the Reset form button asks (the script's own question, answered "no" so nothing changes). */
  resetQuestion() { return this.quietly(() => { this.answer = 0; this.press("reset-form"); })[0]; }
  /** Reset form, once the question is answered yes. */
  reset() { this.quietly(() => { this.answer = 4; this.press("reset-form"); }); }
  /** What the browser's own Print does first: the PDF's "Before printing" warning (shown when something is missing or wrong). */
  warnBeforePrint() { this.run("before-save", this.event({ name: "WillPrint" })); }
  /** Would Print Form print now? The Print Form script decides (a QR code made from these very answers): null when it would, else its message. */
  qrProblem(): string | null {
    let printed = false;
    const was = this.doc.onPrint;
    this.doc.onPrint = () => { printed = true; };
    try { return this.quietly(() => this.press("print-form"))[0] ?? (printed ? null : "No QR code: press Generate QR Code before printing."); } finally { this.doc.onPrint = was; }
  }
  /** The script of a button inside the form (a section's buttons=[...]). */
  sectionButton(name: string): keyof typeof buttons | undefined { return this.scripts.sectionButtons[name]; }
  /** One QR code's picture for this text, as lcDrawQr writes it (no structured-append header): 177 rows of "n" (dark) and " ". */
  qrRows(text: string): string[] { return this.lib.lcQrMatrix(String.fromCharCode(...new TextEncoder().encode(text)), null).map(r => r.map(dark => dark ? "n" : " ").join("")); }
  /** The QR codes now in the form, in order: each a 177 x 177 grid (rows of "n" and " "), as lcDrawQr wrote them. Codes 1 and 2 are
   *  on the QR code page, then two to a spawned page (found as lcExtra finds them: by the field name's ending). */
  codes(): { rows: string[]; label: string }[] {
    const pages = this.doc.list.flatMap(f => { const m = /^(.*)__qrx_1_0$/.exec(f.name); return m && !/^([A-Z]+\.)?$/.test(m[1]) ? [{ p: m[1], page: f.page }] : []; })
      .sort((a, b) => a.page - b.page);
    let first = 0; // how many codes the QR code page itself holds (2; a copied form with its code in a block of its last page: 1)
    while (this.doc.getField(`__qr${first + 1}_0`)) first++;
    first ||= 2;
    const out = [];
    for (let j = 0; j < first + 2 * pages.length; j++) {
      const tag = j < first ? `__qr${j + 1}` : `${pages[(j - first) >> 1].p}__qrx_${(j - first) % 2 + 1}`;
      const rows = Array.from({ length: 177 }, (_, y) => this.doc.getField(`${tag}_${y}`)!.value);
      if (rows.some(r => r.includes("n"))) out.push({ rows, label: this.doc.getField(`${tag}_label`)!.value });
    }
    return out;
  }
}

/** What Acrobat's date format says to a date that is not a real DD/MM/YYYY ("" when it is, or blank). */
export function dateProblem(label: string, value: string): string {
  const m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(value), d = m && new Date(+m[3], +m[2] - 1, +m[1]);
  return !value || (d && d.getDate() === +m![1] && d.getMonth() === +m![2] - 1) ? "" : `Invalid date/time: please ensure that the date/time exists. Field [ ${label} ] should match format dd/mm/yyyy`;
}

/** Opens a form of the smart forms by its form file name. */
export async function openForm(file: string): Promise<Engine> {
  const form = SMART_FORMS.find(f => f.file === file);
  if (!form) throw new Error(`no form ${file}`);
  return new Engine(form, await scriptsOf(file));
}


// ===== from src/fill/edited.ts ==================================================================================

// AN EDITED SMART FORM IN THE FILL ENGINE. The same scripts as the stock forms (lc-form's document script and button scripts), but
// filled in from the form as edited (country version, changes-file edits, new questions and sections, rules), the way the exported
// PDF's own script is (smartform/rules.ts scriptData): so its Generate QR Code checks, text and codes are the PDF's. Loaded only when
// a form has been edited (studio-qr.ts), since it carries the rules builder.

const run = document as unknown as (this: unknown, ...args: unknown[]) => ReturnType<FormScripts["document"]>; // (JavaScript: its types are guesses)

export function openEdited(t: Template, values: Values): Engine {
  const d = scriptData(t, rulesTable(t));
  const scripts: FormScripts = {
    document(this: unknown, app, color, display, console) {
      return run.call(this, app, color, display, console, d.model, d.deps, d.checks, d.dates, Object.fromEntries(d.groups), d.long, d.form, d.version, t.pipe, CURRENCY_DECIMALS, needsCjk(t));
    },
    keys: {}, ruleEvents: {}, sectionButtons: {}, // keystroke / blur scripts are the Fill page's own; the QR path needs only the document script
  };
  return new Engine({ file: t.file ?? "", form: t, defaults: values, pdfName: null }, scripts);
}


// ===== from src/app.ts (moved here: the attached form's Check form needs it too) ==========================================

/** The studio's answers into the engine's boxes (a question left out is blank). The form's own Generate QR Code script runs lcRules itself,
 *  which is all Acrobat's calculation does (onCalc), so nothing else needs firing. */
export function fillIn(eng: Engine, t: Template, values: Values) {
  const qs = expandRepeat(t).sections.flatMap(s => s.fields), doc = eng.doc;
  for (const q of qs) {
    const v = q.auto ? values[q.id] ?? q.default : values[q.id], set = (name: string, x: string) => { const f = doc.getField(name); if (f) f.value = x; };
    if (q.kind === "check") set(q.id, v === true ? "Yes" : "Off");
    else if (q.kind === "checks") (q.options ?? []).forEach((o, i) => set(`${q.id}__${i}`, Array.isArray(v) && v.includes(o) ? "Yes" : "Off"));
    else if (q.kind === "radio") set(q.id, (q.options ?? []).map(safe).find(o => v !== undefined && o === safe(String(v))) ?? "Off");
    else if (q.kind === "select") { const o = safe(String(v ?? "")); set(q.id, (q.optionsBy ? choicesOf(q, values).map(safe) : doc.getField(q.id)?.options ?? []).includes(o) ? o : ""); } // (a cascading drop-down: the list for the parent's answer)
    else set(q.id, typeof v === "string" ? safe(v).slice(0, q.max || undefined) : "");
  }
}
