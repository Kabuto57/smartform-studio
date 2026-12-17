// THE STUDIO: the page's one script (index.html loads it). Two steps, Design and Fill; the form menu; the country scope; save and export. It also holds the panes and the Generate QR Code step of Fill.
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/panes.ts                       THE STUDIO'S COLUMNS: Form builder | Code | PDF, like Overleaf. Each pane has a title bar:
//   src/studio-qr.ts                   GENERATE QR CODE IN THE STUDIO'S FILL STEP. The smart forms' answers are put into the fill
//   src/main.ts                        PDF TEMPLATE STUDIO (index.html)
//   src/canvas/open-form.ts            Opening a form that came from outside (a saved copy, an imported PDF, another version): cl

import { blankSoftForm } from "./blocks";
import { PDFDocument, PDFHexString, StandardFonts, rgb } from "pdf-lib";
import { resizer, applyForm, mountCanvas, render as renderCanvas, resetCanvas, setFormCode, showVersions, pagesSvg } from "./editor";
import { review } from "./rules-ui";
import {
  SMART_FORMS, defaultOf, nextNumber, LOCAL_FILES, LOCAL_FORMS, LOCAL_WARNING, DESIGNS, withLogo, groupSmartForms, smartFormLabel,
  preload, storeStatus, hashesOf, cleanForm, withDesignCode, latest, canonical, stockForm, type SmartForm,
} from "./storage";
import { H, W, isFixed, safe, layout } from "./layout";
import { ADDED, applyMap, attachOf, attachReport, attachedQuestions, dropAttached, isAdded, lockedIds, withAttached } from "./attach";
import { BAD_CHARS, FORMATS, KINDS, SWIFT_BAD, SWIFT_BAD_ONE_LINE, amountText, answerProblem, choicesOf, isActive, isRequired, slug, subId, swiftRefused, swiftSay, type Template, type Values, type Field, type Value } from "./model";
import { download as saveFile, h, NS } from "./dom";
import { decimalsOf } from "./lists";
import { GUARANTEE, sampleFor } from "./samples";
import { addName, addRow, expandRepeat, groupsOf, removeName, removeRow, rowCount, rowsId } from "./repeat";
import { initPack } from "./pack";
import { embedPictures, flushDraft, keepStorage, loadDraft, readTemplate, saveDraft, templateFileName, templateText } from "./persist";
import { formFile, formFileName } from "./form-file";
import {
  compareForms, makeDefaultLabel, resetToDefault, saveNow, type VersionsDeps,
  allCountries, COUNTRY_MATRIX, COUNTRY_NAMES, inButtonOrder, saveCountry, editedHere, problems, baseChanges, baseEditedHere, baseText, saveBase,
  baseCode, canon, changedIds, matchSections, designOf, designPart, differingCountries, differingIn, forCountry, mergeCountry, readCountry, tidy,
  MENU_MAX, mergeVersion, nameFor, overrides, recordIn, revertDesign, revertQuestion, revertSection, sectionKeys, updateIn, type CountryFile,
} from "./countries";
import { MENU } from "./smartform/acrobat-js";
import { lcPackQr } from "./smartform/qr-pack.js";
import { lcPayloadCode, lcPayloadKeys } from "./smartform/payload-rename.js";
import { lcPayloadChecks } from "./smartform/payload-checks.js";
import { tickSpec } from "./smartform/payload-keys";
import type { Painted, Xfa } from "./pdf-read";
import type { MenuItem } from "./pdf";
import "./styles.css";
import "./editor.css";

// ===== from src/panes.ts ========================================================================================

// THE STUDIO'S COLUMNS: Form builder | Code | PDF, like Overleaf. Each pane has a title bar: its button collapses the
// pane to a thin strip (click the strip to open it again). Drag the line between two panes (or use the arrow keys on it) to change their widths.
// One pane always stays open.

/** Sets up every `.pane` in `main`. */
export function panes(main: HTMLElement) {
  const all = () => [...main.querySelectorAll<HTMLElement>(":scope > .pane:not([hidden])")];

  for (const pane of main.querySelectorAll<HTMLElement>(":scope > .pane")) {
    const toggle = pane.querySelector<HTMLButtonElement>(".pane-toggle")!;
    const flip = () => {
      const closing = !pane.classList.contains("collapsed");
      if (closing && all().filter(p => !p.classList.contains("collapsed")).length < 2) return; // keep one open
      pane.classList.toggle("collapsed", closing);
      toggle.setAttribute("aria-expanded", String(!closing));
      toggle.title = closing ? `Open ${pane.dataset.name}` : `Close ${pane.dataset.name}`;
      toggle.textContent = closing ? "›" : "‹";
      window.dispatchEvent(new Event("resize")); // the PDF redraws to its new width
    };
    toggle.onclick = flip;
    pane.querySelector(".pane-bar")!.addEventListener("click", e => { if (pane.classList.contains("collapsed") && e.target !== toggle) flip(); });
  }

  // A divider: the panes on either side share their combined width differently, each keeping at least 200 px.
  for (const split of main.querySelectorAll<HTMLElement>(":scope > .split")) {
    const sides = () => [prevPane(split), nextPane(split)] as const;
    const total = () => { const [l, r] = sides(); return (l?.getBoundingClientRect().width ?? 0) + (r?.getBoundingClientRect().width ?? 0); };
    resizer({
      bar: split, label: "Resize the panes", min: 200, def: 440, grow: 1, refit: false, lazy: true, // (the browser keeps the panes inside the window by itself)
      max: () => total() - 200,
      get: () => sides()[0]?.getBoundingClientRect().width ?? 0,
      set: w => { const [l, r] = sides(); if (l && r) { const rest = total() - w; l.style.flex = `0 0 ${w}px`; r.style.flex = `1 1 ${rest}px`; } },
      active: () => { const [l, r] = sides(); return !!l && !!r && !l.classList.contains("collapsed") && !r.classList.contains("collapsed"); },
      onChange: () => window.dispatchEvent(new Event("resize")),
    });
  }

  function prevPane(el: Element) { let p = el.previousElementSibling; while (p && !(p.classList.contains("pane") && !(p as HTMLElement).hidden)) p = p.previousElementSibling; return p as HTMLElement | null; }
  function nextPane(el: Element) { let p = el.nextElementSibling; while (p && !(p.classList.contains("pane") && !(p as HTMLElement).hidden)) p = p.nextElementSibling; return p as HTMLElement | null; }
}


// ===== from src/studio-qr.ts ====================================================================================

// GENERATE QR CODE IN THE STUDIO'S FILL STEP. The smart forms' answers are put into the fill page's engine (src/fill/engine.ts),
// which runs lc-form's own Generate QR Code script: same checks, same text, same codes as Acrobat. The codes are then drawn on the
// QR page of the written PDF (squares as filled rectangles; codes 3 and up on extra pages) and the text is kept in the hidden
// field "__qr", as lc-form's PDF does, so Extract reads the saved form back exactly.

export interface Qr { key: string; text: string; codes: { rows: string[]; label: string }[]; slots: [number, number, number][]; extra?: [number, number, number][]; page: number; heading: string }
export type Result = { qr: Qr } | { message: string };

const NONE = "Generate QR Code works for the smart forms, edited or not. For an uploaded form, export the form file (the </> button) and build it with lc-form: `python build.py <form file>`.";

export { canonical };
/** What a set of codes was made from: the form and its answers. Codes are used only while this still matches. */
export const qrKey = (t: Template, values: Values) => canonical([t, values]);

/** Check form on the answers, by the same engine and script the PDF runs: the mandatory questions left blank, the wrong answers ("<question>: <what is wrong>") and the amounts in words it writes. */
export async function checkForm(t: Template, values: Values) {
  const { openForm, openEdited, fillIn } = await import("./fill"), stock = stockForm(t), eng = stock ? await openForm(stock.file) : openEdited(t, values);
  fillIn(eng, t, values);
  const { missing, bad } = eng.check(), words: Record<string, string> = {}, red = new Set<string>(); // red: the questions whose box the script painted as a problem (two questions may share a label)
  for (const q of expandRepeat(t).sections.flatMap(s => s.fields)) {
    if (q.words) words[q.id] = eng.doc.getField(q.id)?.value ?? "";
    const c = eng.doc.getField(q.id)?.strokeColor;
    if (c?.[0] === "RGB" && c[1] === 1) red.add(q.id);
  }
  const be = await attachReport(t, values); // the attached form (Add pressed): its blanks and wrong answers too, as the PDF's Check form lists them
  if (be) { missing.push(...be.missing); bad.push(...be.bad); Object.assign(words, be.words); be.red.forEach(id => red.add(id)); }
  return { missing, bad, words, red };
}

/** Generate QR Code: the form's own checks first (the message lists what is missing or wrong), then the codes. A smart form that was edited
 *  (country version, changes-file edits, new questions or sections, rules) runs its own rules and writes its own payload, which also
 *  carries the questions' wording (smartform/labels-patch.js); an unedited one runs lc-form's script copy, byte for byte as before. */
export async function generateQr(t: Template, values: Values): Promise<Result> {
  const stock = stockForm(t);
  if (!stock && !SMART_FORMS.some(s => s.file === t.file) && !isFixed(t) && !t.attach) return { message: NONE }; // (a copied form runs its own rules like an edited smart form)
  const { openForm, openEdited, fillIn } = await import("./fill"), eng = stock ? await openForm(stock.file) : openEdited(t, values);
  fillIn(eng, t, values);
  const be = await attachReport(t, values);
  if (be?.missing.length || be?.bad.length) { // the attached form has something to fix: the same refusal as the PDF's button (its own message when only the main form has)
    const m = eng.check(), list = (items: string[]) => "- " + items.slice(0, 15).join("\n- ") + (items.length > 15 ? `\n- ... and ${items.length - 15} more` : "");
    const missing = [...m.missing, ...be.missing], wrong = [...m.bad, ...be.bad];
    return { message: ["The QR code cannot be generated yet. The boxes concerned are outlined in red.",
      ...(missing.length ? [`${missing.length} mandatory question${missing.length > 1 ? "s are" : " is"} still blank:\n${list(missing)}`] : []),
      ...(wrong.length ? [`${wrong.length} answer${wrong.length > 1 ? "s need" : " needs"} correcting:\n${list(wrong)}`] : []),
      "Please correct them, then press Generate QR Code again."].join("\n\n") };
  }
  eng.press("generate-qr");
  let codes = eng.codes(), text = eng.doc.getField("__qr")!.value;
  if (!codes.length) return { message: eng.alerts.at(-1) ?? "The QR code could not be generated." };
  if ((stock?.form ?? t).qrFormat !== "pipe") { // the PDF's own script does this too (smartform/qr-objects.ts, payload-keys.ts): the form's key names, then one complete JSON object per code
    const payload = JSON.parse(text) as { data: Record<string, unknown> };
    withAttached(payload, t, values, be?.data); // "BE": {...} after "data", only while the attached form is added
    for (const g of groupsOf(t)) if (rowsId(g) in payload.data) payload.data[rowsId(g)] = Number(payload.data[rowsId(g)]); // a group's row count is a number in the payload
    const ticks = tickSpec(t);
    if (ticks) lcPayloadChecks(payload.data, ticks.ids, ticks.cv);
    if (t.payloadKeys?.length) lcPayloadKeys(payload.data, t.payloadKeys);
    payload.data = lcPayloadCode(payload.data, t.sfCode ?? ""); // the form's own code first (the PDF script does the same)
    text = JSON.stringify(payload);
    const parts = lcPackQr(text, 2300);
    if (parts.length > 16) return { message: `The answers are too long for 16 QR codes (${parts.length} needed).` };
    codes = parts.map((part, i) => ({ rows: eng.qrRows(part), label: parts.length < 2 ? "" : `QR code ${i + 1} of ${parts.length}` + (i ? "" : parts.length === 2 ? " (scan both codes)" : ` (scan all ${parts.length} codes)`) }));
  }
  return { qr: { key: qrKey(t, values), text, codes, slots: eng.laid.qr.slots, extra: eng.laid.qr.extra, page: eng.laid.qr.page, heading: t.formCode ?? t.title } };
}

/** One filled rectangle per run of dark squares of a code, in the slot's PDF units (origin bottom left; 4 squares quiet zone). */
/** Text Helvetica can draw (the QR page's own words use it: Chinese would stop pdf-lib). */
const latin = (s: string) => safe(s).replace(/[^\n\x20-\x7e\xa0-\xff€]/g, "?");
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
        page.drawText(latin(qr.heading), { x: 40, y: 24, size: 7, font, color: grey });
      } else page = doc.getPage(qr.page + 1 + (e >> 1));
    }
    page.drawRectangle({ x: slot[0], y: slot[1], width: slot[2], height: slot[2], borderColor: grey, borderWidth: 0.5 });
    for (const [x, y, w, h] of squares(code.rows, slot)) page.drawRectangle({ x, y, width: w, height: h, color: rgb(0, 0, 0) });
    if (code.label) page.drawText(latin(code.label), { x: slot[0], y: slot[1] + slot[2] + 2, size: 8, font });
  });
  if (keepText) {
    const form = doc.getForm(), have = form.getFieldMaybe("__qr"); // (a form written by the smart forms' writer already has it)
    if (have) { // (Chinese answers: setText would redraw the hidden box in Helvetica and refuse them, so the Unicode text is stored as it is)
      const f = have as import("pdf-lib").PDFTextField;
      if (/[^\u0000-ÿ]/.test(qr.text)) f.acroField.setValue(PDFHexString.fromText(qr.text)); else f.setText(qr.text);
    }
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


// ===== from src/canvas/open-form.ts (moved here: it draws a form, so it needs the canvas and the review) =============


// Opening a form that came from outside (a saved copy, an imported PDF, another version): cleanForm makes it safe, its pictures are loaded,
// a dry run draws it and reviews it, and only then is it swapped in together with whatever `apply` sets with it. Any failure leaves the previous form; the newest of
// overlapping opens wins, so a slow older one that finishes later changes nothing.

export interface OpenerDeps {
  load: (t: Template) => Promise<void>; // reads the form's pictures
  set: (t: Template) => void;           // makes it the open form
  fail: (message: string) => void;      // tells the person; the caller puts the selectors back
  check?: (t: Template) => void;        // proves the form can be drawn; throws if not (default: dryRun)
  newest?: ReturnType<typeof latest>;   // the ordering to share with other changes that must not be overtaken by (or overtake) an open
}
/** Draws the form the way the canvas will (layout, review, the page drawings) without showing it; throws if any step cannot.
 *  (The PDF writer is left out: it takes about 100 ms on the largest form and only refuses things the review already names, like repeated keys.) */
export function dryRun(t: Template) {
  const laid = layout(t, {});
  review(t, laid);
  pagesSvg(laid);
}
/** Returns open(form, apply?): true when this call opened its form, false when it failed or a newer open took over. */
export function opener({ load, set, fail, check = dryRun, newest = latest() }: OpenerDeps) {
  return async (next: Template, apply: () => void = () => {}): Promise<boolean> => {
    try {
      const clean = cleanForm(next);
      return await newest(async () => { await load(clean); check(clean); }, () => { set(clean); apply(); });
    } catch (err) {
      fail((err as Error).message);
      return false;
    }
  };
}



// ===== from src/main.ts =========================================================================================

// PDF TEMPLATE STUDIO (index.html)
// Two steps: 1. Design a form on the canvas (src/canvas/), 2. Fill it in on screen. Forms are drawn in the smart forms' layout (lc-form's layout.py, copied in src/canvas/layout.ts), so
// the canvas, the PDFs and the exported form file all match. An uploaded PDF keeps its own layout instead.

/** The form as a PDF: an uploaded PDF filled in its own layout, anything else written by the smart forms' writer (smartform/form-pdf.ts): the canvas layout with Check form, Reset form, Generate QR Code, Print Form, the QR code page and the scripts that colour the answers. */
const pdfOf = async (t: Template, v: Values = {}) => (t.base ? (await import("./pdf")).buildPdf(t, v) : (await import("./pdf")).buildFormPdf(t, v));
/** The codes Generate QR Code made for the answers now in the form: any change of an answer drops them (like Print Form's "answers have changed"). */
let qr: Qr | undefined;
/** The codes, only while the form and answers are the ones they were made from (replacing the form or editing it on the canvas drops them). */
const live = () => (qr = usable(qr, t, values));
const withQr = async (pdf: Promise<Uint8Array>, q = live()) => (q ? addQr(await pdf, q) : pdf);

const text = () => import("./pdf-read"); // pdf.js is big: load it only when a PDF without fields needs reading

type View = "design" | "fill";
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
/** The Blank form option's form (also what New blank form writes into local/). */
const BLANK_FORM: Template = { title: "Untitled form", theme: "soft-compact", note: "", issuer: "Demo Bank · Trade Services", sections: [{ title: "Details", fields: [{ id: "name", label: "Name", kind: "text", half: true, max: 35, required: true }] }] };
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;

/** True while a form copied into local/ is open (set where the form picker opens one): every download then says it holds bank content. */
let localOpen = false;
let localFile: string | undefined, localSrcs = new Map<string, string>(); // the Local form's file (for example my-form.json) and its pictures (hash -> base64) as the file held them (Save as default writes it back)
const LINK = `${NS}studio-local-file`; // localStorage: which local/ file the stored form came from, so a reload keeps Save as default pointed at it
function linkLocal() { try { if (localFile) localStorage.setItem(LINK, localFile); else localStorage.removeItem(LINK); } catch { /* not remembered */ } }
const download: typeof saveFile = (...a) => { if (localOpen) infoBox(LOCAL_WARNING); saveFile(...a); };
const smartForm = (file: string) => SMART_FORMS.find(f => f.file === file)!;
const defaultForm = () => withLogo(clone(DESIGNS.find(d => d.file === "design:lc-compact-a")!.form));
// ---- Base and country versions (src/countries/): the smart forms are lc-form's forms, plus the Base file's changes ("BASE" in countries.json), plus,
// with countries selected (none: all countries, which is Base), theirs. Every edit on the canvas is recorded in each selected file (browser storage).
/** The selected countries, in the list's order (by code); none means all countries: Base. With several, the canvas shows the first one's form. */
let scope: string[] = [];
try {
  const s = localStorage.getItem(`${NS}studio-scope`), old = localStorage.getItem(`${NS}studio-country`); // (the old key held one country)
  scope = s ? JSON.parse(s) : old ? [old] : [];
} catch { /* not remembered */ }
scope = (Array.isArray(scope) ? scope : []).filter(cc => typeof cc === "string" && (COUNTRY_MATRIX as readonly string[]).includes(cc) && allCountries()[cc]);
scope = inButtonOrder(scope);
let wanted = scope; // the latest requested selection (scope is what is applied; they differ while an open is in flight)
let country = scope[0] ?? ""; // the first selected country ("" is Base)
const countryFile = () => allCountries()[country];
/** The files edits are recorded in: each selected country's, or Base's. */
const files = (): CountryFile[] => (scope.length ? scope.map(cc => allCountries()[cc]) : [baseChanges()]);
/** The file the form on screen comes from: the first selected country's, or Base's. */
const currentFile = (): CountryFile => files()[0];
let merged: ReturnType<typeof mergeVersion> | undefined, baseMerged: ReturnType<typeof mergeCountry> | undefined; // until a file changes
/** lc-form's forms with the Base file's changes: what a country starts from. */
const baseVersions = () => (baseMerged ??= mergeCountry(SMART_FORMS, baseChanges(), "BASE.json"));
/** The smart forms as the selected version has them (Base: lc-form + Base file; a country: + its own changes). */
const versions = () => (merged ??= country ? mergeVersion(SMART_FORMS, baseChanges(), countryFile()) : baseVersions());
/** A smart form as the studio holds it: the form, plus its file names for the export. */
const opened = (f: SmartForm): Template => ({ ...clone(f.form), file: f.file, pdfName: f.pdfName ?? undefined });
const inCountry = (file: string) => versions().forms.find(f => f.file === file)!;
/** The form the recorded changes are on top of: lc-form's own form in Base, Base's in a country. */
const below = (file: string): Template => opened(country ? baseVersions().forms.find(f => f.file === file)! : smartForm(file));
let t: Template;
let values: Values = {};
let view: View = "design";
let pristine = ""; // the form as opened, to tell whether switching forms would lose edits
// The copy saved in this browser. One that cannot be opened is never thrown away: nothing is saved over it until the person edits the sample
// that is shown instead (`held`), and a copy is put under its own key (see keepUnreadable) and offered for download.
let saved: string | null = null, held = false, unreadableForm: { why: string } | undefined;
saved = await loadDraft(); // IndexedDB (a copy left in localStorage by an older version is moved there first); null: nothing saved, or storage blocked: start from the sample
if (saved) {
  try {
    const c = withDesignCode(cleanForm(JSON.parse(saved))); dryRun(c); t = c; // (a draft of a built-in design saved before it had a code gets the code)
    try { const f = localStorage.getItem(LINK); if (f && LOCAL_FILES.includes(f)) { localFile = f; localOpen = true; } } catch { /* no link */ } // (dev server only: LOCAL_FILES is empty in the built site)
  } catch (err) { unreadableForm = { why: (err as Error).message }; held = true; t = await defaultForm(); }
} else {
  t = await defaultForm();
}
pristine = saved ? "" : JSON.stringify(t); // a restored draft is the person's own work: it counts as edited, so opening another form asks first (else the first pick after a reload silently replaced it)
const KEEP = `${NS}pdf-template-studio-unreadable`;
/** Puts a copy of a saved form that could not be opened under its own key (-2, -3 ... if that key holds something else). Returns the key, or undefined if it could not be written. */
function keepUnreadable(raw: string): string | undefined {
  try {
    let key = KEEP;
    for (let n = 2; localStorage.getItem(key) !== null; n++) { if (localStorage.getItem(key) === raw) return key; key = `${KEEP}-${n}`; }
    localStorage.setItem(key, raw);
    return key;
  } catch { return undefined; }
}
/** Says why the saved form is not shown, where its copy is, and offers it for download. */
function reportUnreadable(raw: string, why: string) {
  const key = keepUnreadable(raw);
  alertBox(`The form saved in this browser could not be opened (${why}), so the sample form is shown. ${key
    ? `The saved form is left as it is until you change the sample, and a copy is kept as "${key}".`
    : "A copy of it could not be kept aside, so do not change the sample until you have downloaded it."}`);
  let b = document.getElementById("noticeDownload");
  if (!b) { b = h("button", { type: "button", id: "noticeDownload", className: "link" }, "Download it"); $("#noticeClose").before(b); }
  b.onclick = () => download(raw, "unreadable-form.json", "application/json");
  b.hidden = false;
}

/** Opens another form (src/canvas/open-form.ts): made safe, its pictures read from this browser's storage, then swapped in with what `apply` sets.
 *  The newest call wins; on any failure the previous form stays, a message says why, and the selectors are put back. */
const newest = latest(); // one ordering for opening forms and for scope changes: the last request wins
const openForm = opener({
  load: f => preload(hashesOf(f)),
  set: f => { t = f; },
  newest,
  fail: why => { alertBox(`This form could not be opened: ${why}`); paintCountries(); }, // (setScope puts `wanted` back itself)
});

// ---- Preview ----
let timer = 0,
  drawn = 0;
// The top bar's "Last saved" label (see .saved in styles.css): the time is set only by a save that worked.
const SVG = (d: string) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const SV_ICON = { ok: SVG('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), busy: SVG('<path d="M12 4v4M12 16v4M4 12h4M16 12h4"/>'), fail: SVG('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>'), held: SVG('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>') };
const SV_TIP = "Saved automatically in this browser after every change. To keep a copy or share it, use Save & Export.";
const SV_TEXT = { busy: "Saving…", fail: "Not saved: browser storage is full or blocked", held: "Not saved yet: make a change to save" };
let svTime = "--:--", svTimer = 0;
function paintSave(st: "ok" | "busy" | "fail" | "held") {
  const el = $("#lastSaved");
  el.className = `saved ${st}`;
  el.innerHTML = st === "ok"
    ? `${SV_ICON.ok}<span class="svtx"><span class="svl">Saved </span><span id="lastSavedAt" class="svt">${svTime}</span></span>`
    : `${SV_ICON[st]}<span class="svx">${SV_TEXT[st]}</span>`;
  el.title = (st === "ok" ? "" : `${SV_TEXT[st]}. `) + SV_TIP;
  el.setAttribute("aria-label", st === "ok" ? `Draft saved locally at ${svTime}. Saved automatically in this browser after every change.` : SV_TEXT[st as "busy"]);
}
/** Remembers the form for next time: written to IndexedDB 500 ms after the last change (a page that closes sooner leaves it in localStorage, which the next load moves). `edit`: the person just changed something (shows "Saving…"). */
function save(edit = true) {
  if (held) return; // a saved form that could not be opened stays as it is until the first edit
  clearTimeout(svTimer);
  if (edit) paintSave("busy");
  dirty = true;
  svTimer = window.setTimeout(async () => {
    dirty = false;
    const ok = await saveDraft(JSON.stringify(t)), now = new Date();
    if (ok) svTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    paintSave(ok ? "ok" : "fail");
  }, 500);
}
let dirty = false;
addEventListener("pagehide", () => { if (dirty && !held) flushDraft(JSON.stringify(t)); });
keepStorage();
function refresh(now = false, soon = now) { // soon: redraw at once (an answer that hides or shows a question: the page itself must lose or gain it, there is nothing laid over the old drawing)
  if (!now) held = false; // (refresh(true) is a redraw; the others follow an edit)
  save(!now);
  clearTimeout(timer);
  if (onCanvas()) return renderCanvas();
  timer = window.setTimeout(async () => showPdf(await (view === "fill" ? withQr(pdfOf(t, values)) : pdfOf(t))), soon ? 0 : 450);
}

// ---- 1. Design ----
/** Forms are designed on the canvas. An uploaded PDF keeps its own layout: its questions can only be renamed here. */
const onCanvas = () => view === "design" && !t.base;

function renderDesign() {
  const rename = (target: { label?: string; title?: string }, key: "label" | "title", aria: string, className = "") =>
    h("input", { className, value: target[key] ?? "", "aria-label": aria, oninput: (e: Event) => { target[key] = (e.target as HTMLInputElement).value; refresh(); } });
  $("#panel").replaceChildren(
    h("p", { className: "lead" }, "Fields come from your PDF. Rename the questions so the answers are easy to read; the keys come from the PDF."),
    h("label", { className: "lbl" }, "Form title", rename(t, "title", "Form title")),
    ...t.sections.map(s =>
      h("section", { className: "sec" },
        h("div", { className: "sec-head" }, rename(s, "title", "Section title")),
        ...s.fields.map(f =>
          h("div", { className: "card" },
            rename(f, "label", "Question", "label wide"),
            h("div", { className: "row small" }, h("span", {}, KINDS[f.kind], f.options ? `: ${f.options.join(", ")}` : ""), h("code", { className: "key-ro" }, f.id)),
          ),
        ),
      ),
    ),
  );
}

// ---- 2. Fill ----
const toIso = (d: string) => {
  const m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(d);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};
const fromIso = (d: string) => (d ? d.split("-").reverse().join("/") : "");

function input(f: Field): HTMLElement {
  const v = values[f.id];
  const set = (x: Value) => {
    const was = hiddenKeys();
    values[f.id] = x;
    cascade(f.id); // drop-downs whose choices depend on this answer: new list, a pick that no longer fits is cleared
    if (ruled() && applyCopy()) syncInputs(); // a copied form: fill in with, hidden / locked answers cleared, an answer that needs another one
    dropQr();
    paint();
    refresh(false, hiddenKeys() !== was);
  };
  const val = (e: Event) => (e.target as HTMLInputElement).value;
  switch (f.kind) {
    case "long":
      return h("textarea", {
        id: f.id,
        rows: 3,
        value: (v as string) ?? "",
        ...(f.max ? { maxLength: f.max } : {}),
        ...(f.words?.length ? { readOnly: true } : {}),
        oninput: (e: Event) => {
          const el = e.target as HTMLTextAreaElement;
          if (f.swiftSet) { // "Enforce SWIFT character set": line breaks are fine in a paragraph box; the refused characters are named
            const bad = swiftRefused(el.value, true);
            if (bad.length) { el.value = el.value.replace(new RegExp(SWIFT_BAD, "g"), ""); flag(f, swiftSay(bad)); }
          }
          set(el.value);
        },
      });
    case "date":
      return h("input", {
        id: f.id,
        type: "date",
        value: toIso((v as string) ?? ""),
        oninput: (e: Event) => set(fromIso(val(e))),
      });
    case "check":
      return h("input", {
        id: f.id,
        type: "checkbox",
        checked: v === true,
        onchange: (e: Event) => set((e.target as HTMLInputElement).checked),
      });
    case "select":
      return h(
        "select",
        { id: f.id, onchange: (e: Event) => set((e.target as HTMLSelectElement).value) },
        h("option", { value: "" }, "Choose…"),
        ...choicesOf(f, values).map(o => h("option", { value: o, selected: v === o }, o)),
      );
    case "radio":
    case "checks":
      return h(
        "div",
        { className: "choices", role: f.kind === "radio" ? "radiogroup" : "group", "aria-label": f.label },
        ...(f.options ?? []).map(o =>
          h(
            "label",
            {},
            h("input", {
              type: f.kind === "radio" ? "radio" : "checkbox",
              name: f.id,
              value: o,
              checked: Array.isArray(v) ? v.includes(o) : v === o,
              onchange: () =>
                set(
                  f.kind === "radio"
                    ? o
                    : (f.options ?? []).filter(
                        (_, i) => document.querySelectorAll<HTMLInputElement>(`input[name="${f.id}"]`)[i].checked,
                      ),
                ),
            }),
            " ",
            o,
          ),
        ),
      );
    default:
      return h("input", {
        id: f.id,
        type: f.id.includes("email") ? "email" : "text",
        value: (v as string) ?? "",
        ...(f.max ? { maxLength: f.max } : {}),
        ...(f.words?.length ? { readOnly: true } : {}),
        ...(f.format
          ? { inputMode: f.format === "amount" ? "decimal" : f.format === "phone" ? "tel" : ["swift", "letters", "alnum"].includes(f.format) ? "text" : "numeric" }
          : {}),
        oninput: (e: Event) => {
          const el = e.target as HTMLInputElement;
          if (f.format) { // same keys the bank's form accepts (SWIFT BIC, letters: capitals as typed); a key it refuses is said
            const typed = FORMATS[f.format].upper ? el.value.toUpperCase() : el.value;
            el.value = typed.replace(new RegExp(FORMATS[f.format].bad, "g"), "");
            if (el.value !== typed) flag(f, FORMATS[f.format].say);
          }
          else if (f.swiftSet) { // "Enforce SWIFT character set": the refused characters are named, and not taken
            const bad = swiftRefused(el.value, false);
            if (bad.length) { el.value = el.value.replace(new RegExp(SWIFT_BAD_ONE_LINE, "g"), ""); flag(f, swiftSay(bad)); }
          }
          if (ruled()) el.value = copyTyping(f, el.value); // a copied form: capitals, the SWIFT set, nothing before the answer it needs, the shared length limit
          if (f.format === "cif" && /^\d{7}$/.test(el.value)) {
            try { localStorage.setItem(`${NS}global-cif`, el.value); } catch { /* storage blocked */ }
          }
          set(el.value);
        },
        // and a whole answer in the right shape (no "1..5" amounts), said when leaving the box
        onblur: (e: Event) => {
          const el = e.target as HTMLInputElement;
          if (isFixed(t) && f.decimals !== undefined) { const shown = withDecimals(el.value, f.decimals); if (shown !== el.value) { el.value = shown; set(shown); } } // always this many decimals
          if (f.currency && el.value !== "") { const shown = amountText(el.value, decimalsOf(String(values[f.currency] ?? ""))); if (shown !== el.value && !answerProblem(f, el.value, values)) { el.value = shown; set(shown); } } // the currency's ISO 4217 decimals, thousands separators
        },
      });
  }
}

/** Generate QR Code: the form's own checks (the message lists what is missing or wrong), then the codes are shown and go into Save filled PDF. */
async function makeQr() {
  const r = await generateQr(t, values);
  qr = "qr" in r ? r.qr : undefined;
  showQr("message" in r ? r.message : undefined);
  if (qr) refresh(true);
}
function dropQr() {
  if (!qr) return;
  qr = undefined;
  showQr("The answers have changed: press Generate QR Code again.");
  refresh();
}
function showQr(message?: string) {
  const box = document.getElementById("qrBox");
  if (!box) return;
  live();
  box.replaceChildren(
    ...(message ? [h("p", { className: qr ? "note" : "error", role: "alert", style: "white-space: pre-wrap" }, message)] : []),
    ...(qr ? [h("p", { className: "note", role: "status" }, `${qr.codes.length === 1 ? "QR code" : `${qr.codes.length} QR codes`} made from these answers. Save filled PDF puts ${qr.codes.length === 1 ? "it" : "them"} on the QR page.`)] : []),
    ...(qr?.codes ?? []).map((c, k) => {
      const d = h("figure", { className: "qr-code" }, h("figcaption", {}, c.label || `QR code ${k + 1}`));
      d.insertAdjacentHTML("afterbegin", codeSvg(c.rows, k + 1));
      return d;
    }),
  );
}

/** Clear / Reset form: no answers, no QR code. */
function clearAnswers() { values = {}; qr = undefined; renderFill(); refresh(true); }
function renderFill() {
  if (ruled()) seedCopy(); // a copied form starts with its own answers (Full Swift, 21, today ...)
  try {
    const savedCif = localStorage.getItem(`${NS}global-cif`);
    if (savedCif && /^\d{7}$/.test(savedCif)) {
      for (const f of allFields()) if (f.format === "cif" && !values[f.id]) values[f.id] = savedCif;
    }
  } catch { /* storage blocked */ }
  buildCtl();
  $("#panel").replaceChildren(
    h("p", { className: "lead" }, "Click a box on the form and type your answer. Press Tab or Enter to go to the next box."),
    h(
      "div",
      { className: "btns" },
      h("button", { type: "button", onclick: () => { values = sampleFor(tf()); qr = undefined; renderFill(); refresh(true); } }, "Fill with sample"),
      h("button", { type: "button", onclick: clearAnswers }, "Clear"),
      h("button", { type: "button", id: "checkBtn", onclick: () => void recheck(true) }, "Check form"),
      h("button", { type: "button", id: "qrBtn", onclick: makeQr }, "Generate QR Code"),
    ),
    h("div", { id: "checkBox" }),
    h("div", { id: "qrBox" }),
  );
  $("#panel .btns").after(h("p", { id: "left", role: "status" }));
  paint();
  showQr();
}

// ---- Answers typed on the form itself. The preview is the form's PDF drawn on canvases; over every answer box of it sits a real input (the one input(f) makes, so every rule
// that works on an input works on the page). pdf.js tells where each box is (renderWithWidgets). The inputs are made once per renderFill and only moved or resized when the PDF is
// redrawn, so a redraw while typing keeps the focus and the caret.
let ctl = new Map<string, HTMLElement[]>(); // question id -> its inputs, one per box on the page (a pick-one or tick-any question has one per option)
let wraps = new Map<string, HTMLElement>(); // box key -> the element placed over it
/** The inputs of every question (not placed yet: see placeFill). Each has the question's wording as its accessible name. */
function buildCtl() {
  for (const w of wraps.values()) w.remove(); // (the inputs of the form before: a repeating group's rows changed, or the answers were cleared)
  ctl = new Map(); wraps = new Map();
  let lead = "", line = 0; // (a later line of a box has no wording of its own: "<the question above> (line 2)")
  for (const f of allFields()) {
    const name = f.ask || f.label || (line ? `${lead} (line ${++line})` : f.id);
    if (f.ask || f.label) { lead = f.ask || f.label; line = 1; }
    const el = input(f);
    if (f.kind === "radio" || f.kind === "checks") {
      const ins = [...el.querySelectorAll<HTMLInputElement>("input")];
      ins.forEach((i, k) => i.setAttribute("aria-label", `${name}: ${f.options?.[k] ?? ""}`));
      ctl.set(f.id, ins);
    } else { el.setAttribute("aria-label", name); ctl.set(f.id, [el]); }
  }
}
/** The PDF field name of each box -> its question, and which of the question's inputs it is. */
function boxNames() {
  const m = new Map<string, { f: Field; k: number }>();
  for (const f of allFields()) {
    if (f.kind === "checks") (f.options ?? []).forEach((_, i) => m.set(subId(f.id, i), { f, k: i })); // a tick box per option
    else m.set(f.kind === "date" ? `${f.id}__list` : f.id, { f, k: 0 }); // (a date's drop-down of days; its calendar box is hidden)
  }
  return m;
}
/** Puts the inputs over the form's boxes on the freshly drawn pages (`width` px wide) and shows the pages. What is already placed stays in the page (so keeps its focus). */
function placeFill(pages: Painted[], width: number) {
  const box = $("#preview"), names = boxNames(), order = new Map(allFields().map((f, i) => [f.id, i])), sc = width / 595.28; // px per point (a page is 595.28 points wide)
  box.removeAttribute("role"); box.setAttribute("aria-label", "The form: click a box and type your answer");
  let pgs = [...box.querySelectorAll<HTMLElement>(":scope > .pg")];
  if (pgs.length !== pages.length) { pgs = pages.map(() => h("div", { className: "pg" }, h("div", { className: "fl" }))); box.replaceChildren(...pgs); }
  const seen = new Set<string>(), radios = new Map<string, number>(); // (the n-th box of a pick-one question is its n-th option)
  pages.forEach((pg, pi) => {
    const page = pgs[pi], layer = page.querySelector<HTMLElement>(".fl")!, old = page.querySelector("canvas");
    page.style.width = `${width}px`;
    if (old) old.replaceWith(pg.canvas); else page.prepend(pg.canvas);
    layer.style.setProperty("--s", String(sc));
    const pageH = (pg.canvas.height / pg.canvas.width) * width;
    const boxes = pg.widgets.map((w, i) => ({ w, i, n: names.get(w.name) })).sort((a, b) => (order.get(a.n?.f.id ?? "") ?? 1e6) - (order.get(b.n?.f.id ?? "") ?? 1e6) || a.i - b.i); // Tab follows the question order
    for (const { w, n } of boxes) {
      let k = n?.k ?? 0;
      if (n?.f.kind === "radio") { k = radios.get(n.f.id) ?? 0; radios.set(n.f.id, k + 1); }
      const key = n ? `${n.f.id}#${k}` : `${w.name}@${pi}`;
      let wrap = wraps.get(key);
      if (!wrap) {
        const kid = n ? ctl.get(n.f.id)?.[k] : fillButton(w.name);
        if (!kid) continue;
        wrap = h("div", { className: n ? "w" : "w fb" }, kid, n && k === 0 ? badMsg() : null);
        if (n) wrap.dataset.q = n.f.id;
        wraps.set(key, wrap);
      }
      seen.add(key);
      if (wrap.parentElement !== layer) layer.append(wrap);
      wrap.classList.toggle("narrow", w.w < 80);
      const left = Math.max(0, w.x * sc), top = Math.max(0, w.y * sc); // (a box reaching past the page stops at its edge)
      Object.assign(wrap.style, { left: `${left}px`, top: `${top}px`, width: `${Math.max(0, Math.min(w.x * sc + w.w * sc, width) - left)}px`, height: `${Math.max(0, Math.min(w.y * sc + w.h * sc, pageH) - top)}px`, fontSize: `${Math.min(8.5, w.h * 0.72) * sc}px` }); // (the answer's size, or smaller in a short box)
    }
  });
  for (const [key, wrap] of wraps) if (!seen.has(key)) { wrap.remove(); wraps.delete(key); }
  paint();
  if (toAttached) { // Add was pressed: go to the first page of the attached form (its boxes are named "BE.<key>")
    toAttached = false;
    const code = attachOf(t)?.attach.code ?? "", k = pages.findIndex(pg => pg.widgets.some(w => w.name.startsWith(`${code}.`)));
    pgs[k]?.scrollIntoView({ block: "start" });
  }
}
/** A button the PDF draws (Check form, Reset form, Generate QR Code, "+" and "-" of a repeating group) as a real one that does the same here. */
function fillButton(name: string): HTMLElement | undefined {
  const mk = (text: string, label: string, go: () => void, extra: Record<string, string> = {}) => { const b = h("button", { type: "button", title: label, "aria-label": label, onclick: go }, text); Object.assign(b.dataset, extra); return b; };
  if (name === "__check_form") return mk("Check form", "Check form", () => void recheck(true));
  if (name === "__reset_form") return mk("Reset form", "Reset form: clear every answer", () => { if (confirm("Clear every answer on this form?")) clearAnswers(); });
  if (name === "__generate_qr") return mk("Generate QR Code", "Generate QR Code", () => void makeQr());
  const at = attachOf(t); // the supplementary form's two buttons (one is on the page at a time: the PDF hides the other)
  if (at && name === "__attach_add") return mk(at.attach.button ?? `Add ${at.attach.label}`, `Add the ${at.attach.label} below this form`, addAttached);
  if (at && name === "__attach_remove") return mk(at.attach.removeButton ?? `Remove ${at.attach.label}`, `Remove the ${at.attach.label}`, removeAttached);
  for (const r of tf().sections.flatMap(s => (s.repeatOf ? [s.repeatOf] : []))) {
    if (name === addName(r)) return mk(r.add ?? "+ Add row", `Add a row to ${r.label}`, () => repeatMove(() => addRow(r, values)), { rep: r.id, row: "0" });
    const row = /_(\d+)$/.exec(name)?.[1];
    if (row && name === removeName(r, Number(row))) return mk(r.remove ?? "-", `Remove row ${row}`, () => repeatMove(() => removeRow(r, values, Number(row))), { rep: r.id, row });
  }
}
/** The supplementary form's pages come in below the main form (the same Add the PDF's button does), filled from the map; its answers are "BE.<key>" in the answers. */
let attachLast: (string | null | undefined)[] = []; // what each map row wrote last time: a row is written again only when its answer changed, so a box the person typed over stays
let toAttached = false; // the page to scroll to once the form is drawn again
function addAttached() {
  if (!attachOf(t) || values[ADDED] === true) return;
  values[ADDED] = true; attachLast = []; applyMap(t, values, attachLast, true);
  toAttached = true; dropQr(); renderFill(); refresh(true); void recheck();
}
function removeAttached() {
  const at = attachOf(t);
  if (!at || !confirm(`Remove the ${at.attach.label}? Its pages and everything typed on them will be deleted.`)) return;
  dropAttached(t, values); attachLast = [];
  dropQr(); renderFill(); refresh(true); void recheck();
}
/** "+" / "-" on a repeating group: the rows change (the same moves as the PDF's buttons: src/repeat.ts), the form is drawn again. */
function repeatMove(move: () => boolean) { if (!move()) return; if (ruled()) applyCopy(); dropQr(); renderFill(); refresh(true); void recheck(); }
/** Moves to the box a Check form line is about: scrolled into view, and focused. */
function goToBox(id: string) {
  const el = document.querySelector<HTMLElement>(`#preview [data-q="${CSS.escape(id)}"] :is(input, select, textarea)`);
  el?.scrollIntoView({ block: "center", inline: "center" }); el?.focus();
}
// Enter in a one-line box moves on to the next box, like Tab.
$("#preview").addEventListener("keydown", e => {
  const el = e.target as HTMLElement;
  if (view !== "fill" || e.key !== "Enter" || !el.matches("input:not([type=button])")) return;
  e.preventDefault();
  const all = [...document.querySelectorAll<HTMLElement>("#preview .w:not(.gone) :is(input, select, textarea, button):not(:disabled)")];
  all[all.indexOf(el) + 1]?.focus();
});

// ---- A copied form (every section placed by hand) in the Fill step: the same rules its PDF's script runs in Acrobat, on the answers.
/** A copied form, or one whose questions say when to hide, fill in or wait (a design): the Fill step applies the form's own rules to the answers (hide, clear, fill in, "needs"), as its PDF's script does. */
const ruled = () => isFixed(t) || tf().sections.some(s => s.fields.some(f => f.showIf?.length || f.needs || f.set || f.default !== undefined));
const tf = () => expandRepeat(t); // the form with its repeating groups made into ordinary questions (src/repeat.ts): what the Fill step asks and checks
const allFields = () => [...tf().sections.flatMap(s => s.fields), ...(isAdded(t, values) ? attachedQuestions(t) : [])]; // (+ the attached form's questions, "BE.<key>", once it is added)
const todayText = () => { const d = new Date(); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`; };
/** The form's own starting answers (Field.default; "today" on a date), for the boxes the person has not touched. */
function seedCopy() {
  for (const f of allFields()) if (f.default !== undefined && !(f.id in values)) values[f.id] = f.default === "today" ? todayText() : f.default;
  applyCopy();
}
const copyLocked = new Set<string>(); // the questions that copy another answer right now (a "fill in with the answer to" rule that holds): locked, their box disabled
const fired = new Map<string, boolean>(); // "fill in with" rules: which held at the last look (each fires when its condition starts to hold)
/** Applies the copy's rules to the answers until nothing changes: a hidden or locked question loses its answer, an answer that needs another one goes
 *  when that is blank, and "fill in with" rules set their value once. True when an answer changed. */
function applyCopy(): boolean {
  let any = false;
  for (let pass = 0; pass < 5; pass++) {
    let changed = false;
    for (const f of allFields()) {
      const shown = !f.showIf?.length || isActive({ ...f, activeIf: f.showIf }, values), active = shown && isActive(f, values);
      if ((!active || (f.needs && blank(allFields().find(q => q.id === f.needs)!))) && f.id in values) { delete values[f.id]; changed = true; }
      let lock = false;
      (f.set ?? []).forEach((r, i) => {
        const held = active && isActive({ ...f, activeIf: r.when }, values), key = `${f.id}#${i}`;
        if (r.from) { // copies another answer: while the condition holds the box is locked (copyLocked) and always has the source's answer, blank included
          if (held) {
            lock = true;
            const src = values[r.from], next = typeof src === "boolean" || (typeof src === "string" && src !== "") ? src : undefined;
            if (values[f.id] !== next) { if (next === undefined) delete values[f.id]; else values[f.id] = next; changed = true; }
          }
          return;
        }
        if (held && !fired.get(key) && !(r.blank && !blank(f))) { values[f.id] = r.value; changed = true; }
        fired.set(key, held);
      });
      if (lock) copyLocked.add(f.id); else copyLocked.delete(f.id);
    }
    any ||= changed;
    if (!changed) break;
  }
  return any;
}
/** Puts the answers into the boxes of the panel (after a rule changed some). */
function syncInputs() {
  for (const f of allFields()) {
    const v = values[f.id];
    if (f.kind === "check") { const el = document.getElementById(f.id) as HTMLInputElement | null; if (el) el.checked = v === true; }
    else if (f.kind === "radio" || f.kind === "checks") document.querySelectorAll<HTMLInputElement>(`input[name="${CSS.escape(f.id)}"]`).forEach(i => { i.checked = Array.isArray(v) ? v.includes(i.value) : v === i.value; });
    else { const el = document.getElementById(f.id) as HTMLInputElement | null; if (el) el.value = f.kind === "date" ? toIso((v as string) ?? "") : ((v as string) ?? ""); }
  }
}
/** What may be typed in a copied form's text box: capitals, the SWIFT set (unless it has a format), nothing before the answer it needs, and its share of a limit two lines have together. */
function copyTyping(f: Field, text: string): string {
  let out = !isFixed(t) ? text : f.format ? text : text.toUpperCase().replace(new RegExp(f.swiftSet ? SWIFT_BAD_ONE_LINE : BAD_CHARS, "g"), "");
  const need = f.needs && allFields().find(q => q.id === f.needs);
  if (need && blank(need)) return "";
  if (f.with && f.total) out = out.slice(0, Math.max(0, f.total - String(values[f.with] ?? "").length));
  return out;
}
/** After `id` changed: every drop-down whose choices depend on it gets the list for the new answer, and a pick that is not in it is cleared (then the drop-downs that depend on that one, in turn). */
function cascade(id: string, seen = new Set<string>()) {
  if (seen.has(id)) return;
  seen.add(id);
  for (const c of allFields()) {
    if (c.optionsBy?.field !== id) continue;
    const list = choicesOf(c, values), el = document.getElementById(c.id) as HTMLSelectElement | null;
    if (typeof values[c.id] === "string" && values[c.id] !== "" && !list.includes(values[c.id] as string)) delete values[c.id];
    el?.replaceChildren(h("option", { value: "" }, "Choose…"), ...list.map(o => h("option", { value: o, selected: values[c.id] === o }, o)));
    cascade(c.id, seen);
  }
}
/** A number with a fixed count of decimals and thousands separators ("1234.5" is "1,234.50"); anything else is left as it is. */
function withDecimals(text: string, decimals: number): string {
  const n = Number(text.replace(/,/g, ""));
  if (text === "" || Number.isNaN(n)) return text;
  const [whole, frac] = n.toFixed(decimals).split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac ? `.${frac}` : "");
}

const blank = (f: Field) => (f.kind === "check" ? values[f.id] !== true : !show(values[f.id] ?? ""));
const hiddenKeys = () => allFields().filter(f => !shownQ(f)).map(f => f.id).join(); // (which questions the answers hide)
const shownQ = (f: Field) => !f.showIf?.length || isActive({ ...f, activeIf: f.showIf }, values); // (a question the answers hide is not mandatory)
const missing = () => allFields().filter(f => isRequired(f, values) && shownQ(f) && blank(f));
const rule = (f: Field) =>
  f.requiredIf
    ?.map(r => {
      const by = allFields().find(q => q.id === r.field);
      const vs = r.values.map(v => (v === "true" ? "ticked" : v === "false" ? "not ticked" : `"${v}"`)).join(" or ");
      return `${by?.label ?? r.field} is ${r.not ? "not " : ""}${vs}`;
    })
    .join("; ");

// ---- Wrong answers in the Fill step: the PDF engine's own Check form (checkForm), shown under the box like a blank mandatory one.
const wrongBy: Record<string, string> = {}; // question id -> what is wrong with its answer (the engine's words)
const badMsg = () => h("span", { className: "bad-msg", role: "alert", hidden: true });
/** A refusal said at once (a character the box does not take), until the next check. */
function flag(f: Field, say: string) { wrongBy[f.id] = `${f.label}: ${say}`; paint(); }
let checks = 0;
/** Runs Check form on the answers (when a box is left, a choice made, or the Check form button pressed): red + the engine's message for each wrong answer, cleared when fixed; the amounts in words the form writes are put in their boxes. */
async function recheck(report = false) {
  if (isAdded(t, values) && applyMap(t, values, attachLast, false)) { syncInputs(); dropQr(); refresh(); } // a box the map reads changed: the attached form's rows follow (a box typed over stays)
  const mine = ++checks, r = await checkForm(t, values);
  if (mine !== checks || view !== "fill") return; // a newer check is on its way
  const typing = document.activeElement?.closest("[data-q]")?.getAttribute("data-q"); // the box being typed in keeps what its own keys said
  for (const k of Object.keys(wrongBy)) if (k !== typing) delete wrongBy[k];
  for (const line of r.bad) { // "<question>: <what is wrong>", as the PDF's Check form words it
    const named = allFields().filter(q => line.startsWith(`${q.label}: `)).sort((a, b) => b.label.length - a.label.length), top = named[0]?.label.length;
    const f = named.filter(q => q.label.length === top).find(q => r.red.has(q.id) && !(q.id in wrongBy)) ?? named[0];
    if (f && f.id !== typing) wrongBy[f.id] = line;
  }
  let moved = false;
  for (const [id, words] of Object.entries(r.words)) if ((values[id] ?? "") !== words) {
    moved = true;
    if (words) values[id] = words; else delete values[id];
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = words;
  }
  if (report) for (const m of r.missing) { const f = allFields().filter(q => (q.ask || q.label) === m && blank(q) && shownQ(q)); const w = f.find(q => r.red.has(q.id)) ?? f[0]; if (w && !wrongBy[w.id]) wrongBy[w.id] = "required"; } // (Check form pressed: a blank mandatory box says so on the form)
  paint();
  if (moved) { dropQr(); refresh(); }
  if (report) $("#checkBox").replaceChildren(r.bad.length || r.missing.length
    ? h("div", { className: "error", role: "alert" }, ...[...r.missing.map(m => `${m}: required`), ...r.bad].map(l => {
      const nm = (f: Field) => f.ask || f.label, q = allFields().filter(f => nm(f) && l.startsWith(`${nm(f)}: `)).sort((a, b) => nm(b).length - nm(a).length), top = q[0] && nm(q[0]).length, id = (q.filter(f => nm(f).length === top).find(f => r.red.has(f.id)) ?? q[0])?.id;
      return h("div", {}, id ? h("button", { type: "button", className: "link", title: "Go to this box on the form", onclick: () => goToBox(id) }, l) : l); // click a line: the box on the form
    }))
    : h("p", { className: "note", role: "status" }, "Check form: everything is filled in correctly."));
}
const panelEl = document.getElementById("preview");
panelEl?.addEventListener("focusout", e => { if (view === "fill" && (e.target as HTMLElement).matches("input, textarea, select")) void recheck(); });
panelEl?.addEventListener("change", e => { if (view === "fill" && (e.target as HTMLElement).matches("input[type=checkbox], input[type=radio], input[type=date], select")) void recheck(); });

/** Required questions follow the answers: picking an option can make others required. Blank ones are outlined in red. */
function paint() {
  if (view !== "fill") return;
  const locks = isAdded(t, values) ? lockedIds(t, values) : new Set<string>(); // the attached form's boxes the map fills and locks
  for (const f of allFields()) {
    const req = isRequired(f, values) && shownQ(f), on = isActive(f, values) && !locks.has(f.id) && !copyLocked.has(f.id), gone = ruled() && !shownQ(f), bad = wrongBy[f.id];
    document.querySelectorAll(`[data-q="${CSS.escape(f.id)}"]`).forEach(el => { // (one per box of the question on the page)
      el.classList.toggle("missing", (req && blank(f)) || !!bad);
      const say = el.querySelector<HTMLElement>(".bad-msg");
      if (say) { say.textContent = bad ?? ""; say.hidden = !bad; say.id = `bm-${f.id}`; }
      if (say) ctl.get(f.id)?.forEach(i => bad ? i.setAttribute("aria-describedby", say.id) : i.removeAttribute("aria-describedby")); // the input names its message
      el.classList.toggle("inactive", !on); // only answerable once what it depends on is ticked or picked
      el.classList.toggle("gone", gone); // a box the answers do not show is covered
      el.toggleAttribute("inert", gone);
      el.querySelectorAll<HTMLElement>("input, select, textarea").forEach(i => req ? i.setAttribute("aria-required", "true") : i.removeAttribute("aria-required"));
      el.querySelectorAll<HTMLInputElement>("input, select, textarea").forEach(i => (i.disabled = !on));
      if (f.requiredIf) el.setAttribute("title", req ? `Required because ${rule(f)}` : `Required when ${rule(f)}`);
    });
  }
  document.querySelectorAll<HTMLElement>("#preview .fb[data-rep]").forEach(b => { // "+" while there is room, "-" on the rows past the least
    const g = groupsOf(t).find(r => r.id === b.dataset.rep), row = Number(b.dataset.row);
    if (g) b.parentElement!.hidden = row ? row > rowCount(g, values) || row <= g.min : rowCount(g, values) >= g.max;
  });
  const n = missing().length,
    left = document.getElementById("left");
  if (left) {
    left.className = n ? "error" : "note";
    left.textContent = n
      ? `${n} required ${n === 1 ? "question is" : "questions are"} still blank (outlined in red).`
      : "All required questions are answered.";
  }
}

const show = (v: Value) => (v === true ? "Yes" : v === false ? "No" : Array.isArray(v) ? v.join(", ") : v);

// The PDF pane: drawn to fit its width ("Fit"), times the zoom; redrawn when the pane changes size.
let zoom = 1, shown: Uint8Array | undefined;
async function showPdf(bytes: Uint8Array) {
  const box = $("#preview"),
    mine = ++drawn;
  shown = bytes;
  const fit = Math.max(200, box.clientWidth - 32);
  const width = Math.round(fit * zoom), pages = await (await text()).renderWithWidgets(bytes, width);
  if (mine === drawn) { // a newer edit may have drawn already
    if (view === "fill") placeFill(pages, width); // the answers are typed on the page itself
    else { box.setAttribute("role", "img"); box.setAttribute("aria-label", "PDF preview"); box.replaceChildren(...pages.map(p => p.canvas)); }
  }
  $("#zoomPct").textContent = `${Math.round(zoom * 100)}%`;
}
const setZoom = (z: number) => { zoom = Math.min(4, Math.max(0.25, Math.round(z * 100) / 100)); if (shown) void showPdf(shown); };
$("#zoomIn").onclick = () => setZoom(zoom * 1.25);
$("#zoomOut").onclick = () => setZoom(zoom / 1.25);
$("#zoomFit").onclick = () => setZoom(1);
$("#preview").addEventListener("wheel", e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
let resized = 0, lastWidth = 0;
window.addEventListener("resize", () => {
  clearTimeout(resized);
  resized = window.setTimeout(() => { const w = $("#preview").clientWidth; if (shown && w && w !== lastWidth) { lastWidth = w; void showPdf(shown); } }, 150);
});
new ResizeObserver(() => window.dispatchEvent(new Event("resize"))).observe($("#preview"));
panes($(".main"));

// The canvas (Design step for every form but an uploaded PDF).
const canvas = $("#canvas");
const versionDeps: VersionsDeps = {
  form: () => (t.base ? undefined : t.file && isSmart() ? t.file : "custom-form"), // ponytail: the open form that is not a smart form is one slot ("custom-form"): the studio holds one such form at a time
  scopes: () => (isSmart() ? (scope.length ? scope : [""]) : [""]),
  snapshot: s => (isSmart() ? JSON.stringify(tidy((s ? allCountries()[s] : baseChanges()).forms?.[t.file!] ?? {})) : JSON.stringify(cleanForm(t))),
  hasOriginal: () => isSmart(),
  notify: (message, error) => { notice(message, !!error); paintMakeDefault(); },
  load: loadVersion,
  askDefault: () => askDefault(),
  compare: v => compareForms(cleanForm(versionForm(v.data)), cleanForm(t)),
  refresh: () => paintMakeDefault(),
  toDisk: import.meta.env.DEV ? toDisk : undefined, // (the built site has no such call: the dev server is the only thing that can write a file)
};

/** Dev server only: one file written through the save endpoint (throws a sentence). */
async function postSave(o: { path: string; content: string; country?: string }) {
  let r: Response;
  try { r = await fetch("/__studio/save", { method: "POST", headers: { "X-Studio-Save": "1", "Content-Type": "application/json" }, body: JSON.stringify(o) }); } catch { throw new Error("the dev server did not answer"); }
  const j = await r.json().catch(() => ({})) as { ok?: boolean; error?: string };
  if (!r.ok || !j.ok) throw new Error(j.error ?? `the dev server said ${r.status}`);
}
/** Dev server only: the files Save as default writes. A Local form: its own file, in the format local/*.json holds (a copy of the form, the logo as base64 `src`). A smart form: the changes files that were edited. */
async function toDisk() {
  const out: { path: string; content: string; country?: string }[] = [];
  if (isSmart()) for (const c of files().filter(editedFile)) out.push({ path: "countries.json", country: c.country || "BASE", content: changesText(c) });
  else if (!localFile) throw new Error("this form isn't linked to a file (a Local form is written back to its file): reopen it from the Local menu");
  else {
    const f = await embedPictures(cleanForm(t), localSrcs); // every picture the form refers to goes into the file itself (`src`, base64), so the file is complete on another computer
    out.push({ path: `local/${localFile}`, content: `${JSON.stringify(f, null, 1)}\n` });
  }
  if (!out.length) return "";
  for (const o of out) await postSave(o);
  if (isSmart()) { for (const c of files()) downloaded.add(c.country); paintStatus(); }
  return `Wrote ${out.map(o => (o.country ? `${o.path} (${o.country})` : o.path)).join(", ")}${localFile && !isSmart() ? " (previous copy in local/backup/)" : ""}.`;
}

/** A design part named by the canvas; a section's ("sec:<position>") gets its key, the title underneath. */
const partOf = (part: string) => designPart(part.replace(/^sec:(\d+)$/, (_, n) => `sec:${n}:${t.file ? [...sectionKeys(below(t.file))].find(([, i]) => i === +n)?.[0] ?? "" : ""}`));
mountCanvas(canvas, {
  notify: (message, error) => notice(message, !!error),
  form: () => t, values: () => values, setValues: v => { values = v; }, changed: () => { qr = undefined; held = false; save(); record(); paintMakeDefault(); }, // the canvas redraws itself
  country: () => {
    const file = t.file;
    if (!file || !SMART_FORMS.some(f => f.file === file)) return undefined;
    const ch = currentFile().forms?.[file], under = below(file), was = under.sections.flatMap(s => s.fields), mt = matchSections(under, t);
    const keys = sectionKeys(under), gone = new Set(Object.entries(ch?.sections ?? {}).flatMap(([k, c]) => (c.hide && keys.has(k) ? under.sections[keys.get(k)!].fields.map(q => q.id) : []))); // (a deleted section's questions come back with the section, not one by one)
    return { code: country || "All", also: scope, base: !country, changed: changedIds(ch), added: new Set([...(ch?.add ?? []).map(a => a.question.id), ...(ch?.newSections ?? []).flatMap(n => n.fields.map(q => q.id))]), hidden: (ch?.hide ?? []).filter(id => !gone.has(id)).flatMap(id => was.filter(q => q.id === id).map(q => ({ id, label: q.label }))), stale: versions().stale.filter(m => m.includes(`forms[${JSON.stringify(file)}]`)), // (this form's only: the others are not its Review)
      changedSections: new Set(Object.entries(ch?.sections ?? {}).flatMap(([k, c]) => { const i = keys.get(k), ei = i === undefined ? -1 : mt.indexOf(i); return ei < 0 || (c.width === undefined && c.span === undefined && c.min_height === undefined) ? [] : [ei]; })),
      newSections: new Set(mt.flatMap((bi, ei) => (bi < 0 ? [ei] : []))) };
  },
  differs: id => {
    const file = t.file;
    if (!file || scope.length < 2) return [];
    const flags = differingCountries(below(file), files().map(c => c.forms?.[file] ?? {}), id);
    return scope.filter((_, i) => flags[i]);
  },
  differsDesign: part => {
    const file = t.file, p = partOf(part);
    if (!file || !p || scope.length < 2) return [];
    const flags = differingIn(below(file), files().map(c => c.forms?.[file] ?? {}), x => designOf(x, p));
    return scope.filter((_, i) => flags[i]);
  },
  versions: versionDeps,
  hasOverride: part => { const file = t.file, p = partOf(part); return !!file && !!p && !!country && files().some(c => overrides(c.forms?.[file], p)); },
  backDesign: part => {
    const file = t.file!, p = partOf(part);
    if (!p) return;
    updateIn(files(), file, ch => revertDesign(ch, p)).forEach(store); // every selected country
    replace(opened(inCountry(file)));
  },
  backSection: si => {
    const file = t.file!, key = [...sectionKeys(below(file))].find(([, i]) => i === si)?.[0]; // (the key is the title underneath: t may have it renamed)
    if (key === undefined) return;
    updateIn(files(), file, ch => revertSection(ch, key)).forEach(store); // every selected country
    replace(opened(inCountry(file)));
  },
  backToBase: id => {
    const file = t.file!;
    updateIn(files(), file, ch => revertQuestion(ch, id)).forEach(store);
    replace(opened(inCountry(file)));
  },
});

/** A saved version becomes the working copy: read like a file (readCountry for a smart form's changes, cleanForm for any other form), drawn once to prove it works,
 *  then applied as one undoable edit that is recorded like any other. undefined: lc-form's original (smart forms). Throws a sentence if it cannot be read. */
function versionForm(data: string | undefined): Template {
  let next: Template;
  if (isSmart()) {
    const file = t.file!;
    const raw = data === undefined ? {} : JSON.parse(data);
    const c = readCountry(country ? { country, forms: { [file]: raw } } : { forms: { [file]: raw } }, !country);
    next = forCountry(below(file), c.forms?.[file] ?? {}, country, file).form;
  } else {
    if (data === undefined) throw new Error("there is no default version");
    next = JSON.parse(data);
  }
  return next;
}
async function loadVersion(data: string | undefined) {
  const clean = cleanForm(versionForm(data));
  dryRun(clean);
  await preload(hashesOf(clean));
  applyForm(clean);
}
const mkd = $<HTMLButtonElement>("#makeDefault");
/** The top bar's save icon opens the left panel's Versions tab (Make default is a button there); shown on Design and Fill for any form with a canvas. */
function paintMakeDefault() {
  mkd.hidden = !!t.base;
}
// Make default: a dialog (name, and the form version when the form code has one), then one version per selected scope is saved and flagged default.
const mkdDialog = $<HTMLDialogElement>("#mkdDialog");
const codeVersion = () => /v(\d+)\.(\d+)/.exec(baseCode(t.formCode) ?? "");
const when = (n: number) => new Date(n).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
function askDefault() {
  const form = versionDeps.form();
  if (!form || !onCanvas()) return;
  const scopes = versionDeps.scopes(), label = (c: string) => c || "All", info = (c: string) => { const d = defaultOf(form, c); return { next: nextNumber(form, c), cur: d ? `Version ${d.n} (${when(d.time)})` : "none yet" }; };
  $("#mkdTitle").textContent = makeDefaultLabel(scopes.filter(Boolean));
  const list = $("#mkdList");
  list.hidden = scopes.length < 2;
  list.replaceChildren(...scopes.map(c => h("li", {}, `${label(c)}: Version ${info(c).next} (current default: ${info(c).cur})`)));
  $("#mkdText").textContent = scopes.length < 2 ? `This saves Version ${info(scopes[0]).next} for ${label(scopes[0])} and makes it the default. Current default: ${info(scopes[0]).cur}` : "This saves a new version for each of these countries and makes it the default:";
  $<HTMLInputElement>("#mkdName").value = "";
  const m = codeVersion(), box = $("#mkdVerBox");
  box.hidden = !m; // no vX.Y in the form code: no version field
  if (m) {
    $<HTMLInputElement>("#mkdVer").value = `v${m[1]}.${+m[2] + 1}`;
    $<HTMLInputElement>("#mkdTick").checked = true;
    $("#mkdVerNote").textContent = `The form code now says v${m[1]}.${m[2]}. A country's mark (for example -HK) is added for you.`;
  }
  $("#mkdErr").hidden = true;
  mkdDialog.showModal();
  $("#mkdName").focus();
}
$("#mkdCancel").onclick = $("#mkdClose").onclick = () => mkdDialog.close();
$<HTMLFormElement>("#mkdForm").onsubmit = e => {
  e.preventDefault();
  const box = $("#mkdVerBox"), err = $("#mkdErr");
  if (!box.hidden && $<HTMLInputElement>("#mkdTick").checked) {
    const v = /^v?(\d{1,3})\.(\d{1,3})$/.exec($<HTMLInputElement>("#mkdVer").value.trim());
    if (!v) { err.textContent = "The form version must look like v1.1."; err.hidden = false; return; }
    const code = t.formCode?.replace(/v\d+\.\d+/, `v${v[1]}.${v[2]}`);
    if (code && code !== t.formCode) setFormCode(code); // one undo step, before the snapshot
  }
  saveNow(versionDeps, true, $<HTMLInputElement>("#mkdName").value);
  mkdDialog.close();
  renderCanvas(true);
};
mkd.onclick = () => { if (view !== "design") go("design"); showVersions(); askDefault(); };
/** Remembers one file (this browser; c.country "" is Base) and drops what was merged from the old one. */
function store(c: CountryFile) { downloaded.delete(c.country); if (c.country) saveCountry(c); else saveBase(c); merged = baseMerged = undefined; paintCountries(); }
/** The form on screen becomes `next`, changed in place (the canvas holds this object). */
function replace(next: Template) {
  const form = t as unknown as Record<string, unknown>;
  for (const k of Object.keys(form)) delete form[k];
  Object.assign(form, clone(next));
  qr = undefined;
  save();
}
/** What the canvas just changed becomes the selected files' changes (each selected country's, or Base's). What a file cannot hold is undone, with a message. */
function record() {
  const file = t.file;
  if (!file || !SMART_FORMS.some(f => f.file === file)) return;
  const base = below(file), written = recordIn(base, files(), file, t); // the edit, in every selected country (the first as the canvas shows it)
  written.forEach(store);
  const ch = written[0].forms?.[file] ?? {};
  const expected = forCountry(base, ch, country, file).form;
  t.formCode = expected.formCode; // the version follows the changes (a form with none keeps the base's); not something to undo
  if (canon(expected) === canon(t)) return;
  replace(expected);
  const kinds = "hide, move and add questions, change a question's wording, required, most characters, options, width, answer box length, label beside the box and paragraph height, a question's 'mandatory when' and 'locked until' rules, a section's title, note, width and minimum height, add, duplicate, move and delete whole sections (questions, bank use, signature), the header logo, the design blocks, the form's title, instructions, issuer and form code, and the header's Check form / Reset form buttons and rule, and the form's and sections' look (sizes, spacing, colours), and the page items (rectangles, ellipses, lines, text boxes)";
  infoBox(`This can't be changed ${country ? (scope.length > 1 ? "in the country versions" : "in a country version") : "here"} - change it in lc-form's form file.`,
    `${country ? "A country version" : "All"} can ${kinds}. Everything else is changed in lc-form's form files.`);
}

// ---- Shell ----
function go(v: View) {
  view = v;
  document
    .querySelectorAll<HTMLButtonElement>("[data-view]")
    .forEach(b => b.setAttribute("aria-selected", String(b.dataset.view === v)));
  canvas.hidden = !onCanvas();
  $(".main").hidden = onCanvas();
  $("#codeBtn").hidden = !!t.base;
  $("#saveBtn").hidden = v !== "fill";
  $("#cvCodeBtn").hidden = !onCanvas(); // the form file beside the pages: on the canvas only
  document.body.dataset.step = v;
  $("#designTools").hidden = $("#historyTools").hidden = !onCanvas(); // undo, redo, zoom and Design / Preview belong to the canvas
  paintCountries();
  ({ design: () => (onCanvas() ? renderCanvas() : renderDesign()), fill: renderFill })[v]();
  $("#panel").scrollTop = 0;
  refresh(true);
}

if (LOCAL_FORMS.length) $("#otherForms").before(h("optgroup", { label: "Local" }, ...LOCAL_FORMS.map((f, i) => h("option", { value: `local:${i}` }, f.title))));
$("#otherForms").before(h("optgroup", { label: "Designs" }, ...DESIGNS.map((d, i) => h("option", { value: `design:${i}` }, d.label))));
$("#otherForms").before(
  ...groupSmartForms(SMART_FORMS).map(g =>
    h("optgroup", { label: g.label }, ...g.forms.map(f => h("option", { value: `smart:${f.file}` }, smartFormLabel(f)))),
  ),
);
document
  .querySelectorAll<HTMLButtonElement>("[data-view]")
  .forEach(b => (b.onclick = () => go(b.dataset.view as View)));

// The form file: the form as lc-form's forms/<name>_form.py, shown with Copy and Download.
const fileName = () => t.file ?? formFileName(t);
const fileText = () => formFile(t, values, t.pdfName, fileName());
/** Pictures are kept in the browser that made them (image-store); a form file, a changes file and a PDF each say what they do with them. */
const hasPictures = () => hashesOf(t).length > 0;
const PICTURES = {
  form: "The form file has no pictures, headings or logo: they live in this browser only (the file says so in a comment).",
  pdf: "The PDF has the pictures in it, but the form file and the changes file hold only their fingerprints: the pictures themselves live in this browser, so add them again on another computer.",
  changes: "The changes file holds only each picture's fingerprint, not the picture: the pictures live in this browser, so add them again on another computer.",
};
$("#codeBtn").onclick = () => {
  const dialog = $<HTMLDialogElement>("#fileDialog");
  $("#fileDialog header p").querySelector(".pix-note")?.remove();
  if (hasPictures()) $("#fileDialog header p").append(h("span", { className: "pix-note" }, ` Note: ${PICTURES.form}`));
  $("#fileName").textContent = `forms/${fileName()}`;
  $("#fileCode").textContent = fileText();
  dialog.showModal();
};
$("#fileCopy").onclick = async () => { await navigator.clipboard.writeText(fileText()); $("#fileCopy").textContent = "Copied"; setTimeout(() => ($("#fileCopy").textContent = "Copy"), 1500); };
$("#fileSave").onclick = () => { download(fileText(), fileName(), "text/x-python"); if (hasPictures()) infoBox(PICTURES.form); };
// The country buttons (top bar): All | SG | CN | HK | ID | TW, a click toggles a country in or out. All is Base ("" inside). Edits are recorded in each selected country's file.
const cg = $("#cg"), cm = $<HTMLDetailsElement>("#cm"), cmList = $("#cmList");
const NAMES = COUNTRY_NAMES;
const scopeText = () => (scope.length === 0 ? "All countries" : scope.length === 1 ? `${scope[0]} version` : `${scope.length} countries: ${scope.join(", ")}`);
const ALL_TIP = "All countries: changes reach every country, unless a country changed that question itself";
const OFF_TIP = "Only the smart forms have a country version.";
/** A country with changes of its own (a dot on its button). */
const hasOwn = (cc: string) => { const f = allCountries()[cc]; return !!f && (Object.keys(f.forms ?? {}).length > 0 || !!f.menu); };
/** A click toggles a country in or out of the selection (SG then HK: both); the last one off goes back to All, and All clears every country. */
function pickCountry(cc: string) {
  if (!cc) return setScope([]);
  const set = new Set(wanted);
  set.delete(cc) || set.add(cc);
  return setScope([...set]);
}
/** "Irrevocable Documentary Credit Application" -> "Documentary Credit": the Form list is short, the title and the tooltip carry the whole name. */
/** The Form list shows the form that is open (a smart form's own entry, or the open form's title). */
function paintForm() {
  const sel = $<HTMLSelectElement>("#templateSel"), smart = isSmart();
  sel.querySelector("#curForm")?.remove();
  if (!smart) sel.prepend(h("option", { id: "curForm", value: "__current" }, t.title || "Untitled form"));
  sel.value = smart ? `smart:${t.file}` : "__current";
  const full = sel.selectedOptions[0]?.textContent ?? t.title;
  sel.title = full; // the box is as wide as the longest name; on a narrow window it truncates and the whole name is here and in the accessible name
  sel.setAttribute("aria-label", `Form: ${full}`);
}
function paintCountries() {
  paintForm();
  paintMakeDefault();
  const smart = isSmart(), cb = $("#countryBtn"), many = scope.length > 1;
  $("#codeBtn").hidden = !!t.base; // (a form with a changes file has both files)
  cb.hidden = !smart; // a form that is not a smart form has no changes file: its Save is the form file
  if (!smart) {
    paintGroup(false);
    return paintStatus();
  }
  paintGroup(true);
  cb.title = many ? `Downloads one changes file for each of ${scope.join(", ")}, to put in countries.json.` : `Downloads the ${country || "All"} changes file, to put in countries.json.`;
  $("#exportTitle").title = many ? `The PDFs are of ${country}, the first selected country.` : "";
  paintStatus();
}
/** The button group (and, in a narrow window, its checkbox menu), rebuilt on every change; the focus stays where it was. */
function paintGroup(smart: boolean) {
  const focus = document.activeElement instanceof HTMLElement && (cg.contains(document.activeElement) || cmList.contains(document.activeElement)) ? document.activeElement.id : "";
  const tip = (c: string) => (smart ? (c ? NAMES[c] : ALL_TIP) : OFF_TIP);
  const sel = (c: string) => (c ? wanted.includes(c) : wanted.length === 0);
  cg.title = smart ? "Click a country to edit its version; click more to edit them together; click it again to turn it off." : OFF_TIP;
  cg.replaceChildren(
    ...["", ...COUNTRY_MATRIX].map(c => h("button", { type: "button", id: `cg-${c || "all"}`, disabled: !smart, title: tip(c), "aria-pressed": String(smart && sel(c)),
      onclick: () => pickCountry(c) }, c || "All", c && hasOwn(c) ? h("i", { className: "cd", title: "Has its own changes" }) : "")));
  cm.querySelector("summary")!.title = smart ? `Editing: ${scopeText()}` : OFF_TIP;
  cm.querySelector("summary")!.setAttribute("aria-disabled", String(!smart));
  if (!smart) cm.open = false;
  cmList.replaceChildren(
    h("button", { type: "button", id: "cm-all", disabled: !smart, onclick: () => pickCountry("") }, "All countries"),
    ...COUNTRY_MATRIX.map(c => h("label", { className: "cmi" }, h("input", { type: "checkbox", id: `cm-${c}`, disabled: !smart, checked: wanted.includes(c),
      onchange: (e: Event) => {
        const on = (e.target as HTMLInputElement).checked;
        setScope(on ? [...wanted, c] : wanted.filter(x => x !== c));
      } }), `${c} - ${NAMES[c]}`, hasOwn(c) ? h("i", { className: "cd", title: "Has its own changes" }) : "")));
  if (focus) document.getElementById(focus)?.focus();
}
cm.querySelector("summary")!.onclick = e => { if (!isSmart()) e.preventDefault(); };
cg.addEventListener("keydown", e => { // arrow keys move within the group
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const bs = [...cg.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")], i = bs.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  e.preventDefault();
  bs[(i + (e.key === "ArrowRight" ? 1 : bs.length - 1)) % bs.length].focus();
});
addEventListener("pointerdown", e => { if (cm.open && !cm.contains(e.target as Node)) cm.open = false; }, true);
addEventListener("keydown", e => { if (e.key === "Escape" && cm.open) { cm.open = false; cm.querySelector("summary")!.focus(); } });
/** The line under the top bar: what is being edited, where the changes go, and whether they have been downloaded. */
const downloaded = new Set<string>(); // the versions whose changes file was downloaded since their last edit ("" is Base)
const isSmart = () => !!t.file && SMART_FORMS.some(f => f.file === t.file);
const editedFile = (c: CountryFile) => (c.country ? editedHere(c.country) : baseEditedHere());
function paintStatus() {
  const smart = isSmart(), name = smartFormLabel(SMART_FORMS.find(f => f.file === t.file) ?? { form: t } as never);
  const keep = scope.length > 1 ? "Saved in this browser; download the changes files to keep them." : "Saved in this browser; download the changes file to keep them.";
  $("#statusText").textContent = !smart ? `Editing "${t.title}" - not one of the smart forms, so no version applies. Saved in this browser.`
    : scope.length > 1 ? `Editing ${scope.length} countries: ${scope.join(", ")} - each country's changes file is updated. ${keep}`
    : `${country ? `Editing ${name} in ${country} only - All changes still flow in.` : `Editing ${name} in all countries - changes reach every country, except where a country changed the same question itself.`} ${keep}`;
  const edited = files().some(editedFile), todo = smart && files().some(c => editedFile(c) && !downloaded.has(c.country));
  $("#saveState").textContent = !smart ? "" : !edited ? "No changes yet" : todo ? "Not downloaded yet" : "Downloaded";
  $("#saveState").classList.toggle("todo", todo);
  // the status sentence is the country buttons' description (no visible chip); "Not downloaded yet" is a dot on the Help button (the changes file is under Developer files)
  const said = $("#statusText").textContent ?? "";
  cg.setAttribute("aria-description", said);
  $("#helpBtn .todo-dot").hidden = !todo;
  $("#helpBtn").title = todo ? "Help and developer files: changes not downloaded yet" : "Help: keyboard shortcuts and developer files";
}
/** Selects these countries (none: all countries); the form on screen becomes the first one's version.
 *  Every request goes through `newest`, so the last one wins whether or not it needs a form to open. */
async function setScope(next: string[]) {
  next = inButtonOrder(next);
  if (canon(next) === canon(wanted)) return paintCountries();
  const before = wanted; // what the panel showed before this request: where it goes back to if this one fails (not `scope`, which is behind while an earlier request is in flight)
  wanted = next;
  const was = country, first = next[0] ?? "", smart = !!t.file && SMART_FORMS.some(f => f.file === t.file);
  const remember = () => { scope = next; country = first; merged = undefined; try { localStorage.setItem(`${NS}studio-scope`, JSON.stringify(scope)); } catch { /* not remembered */ } };
  const opens = smart && first !== was; // another first country: the form on screen, as this version has it
  try {
    if (opens) {
      const wasScope = scope, wasMerged = merged;
      let f: ReturnType<typeof inCountry>;
      scope = next; country = first; merged = undefined; // look the form up as the new version has it, without switching yet
      try { f = inCountry(t.file!); } finally { scope = wasScope; country = was; merged = wasMerged; }
      if (!await openForm(opened(f), () => { remember(); values = clone(f.defaults); qr = undefined; localOpen = false; localFile = undefined; linkLocal(); })) { if (wanted === next) wanted = before; return paintCountries(); } // failed (not overtaken): the selection goes back
      resetCanvas();
      go(view);
      pristine = JSON.stringify(t);
    } else if (!await newest(async () => {}, remember)) return;
    else if (smart && onCanvas()) renderCanvas(); // the same form: only the notes about the selected countries change
  } catch (err) {
    if (wanted === next) wanted = before;
    alertBox(`This form could not be opened: ${(err as Error).message}`); return paintCountries();
  }
  paintCountries();
  if (versions().stale.length) infoBox(`${versions().stale.length} change${versions().stale.length === 1 ? "" : "s"} in the ${country ? `${country} and All files` : "All file"} no longer fit the forms: see Review.`);
}
/** A changes file as text: what the download button gives (one country's content), and what Save as default puts in that country's entry of countries.json. */
const changesText = (c: CountryFile) => (c.country ? `${JSON.stringify(c, null, 2)}\n` : baseText(c));
$("#countryBtn").onclick = () => { // one file per selected country (separate downloads, no zip)
  if (!isSmart()) return $("#fileSave").click(); // no changes file here: the form file
  for (const c of files()) { downloaded.add(c.country); download(changesText(c), `${c.country || "BASE"}.json`, "application/json"); }
  paintStatus();
  if (files().some(c => Object.values(c.forms ?? {}).some(f => f.logo || Object.values(f.blocks ?? {}).some(b => b?.type === "image")))) infoBox(PICTURES.changes);
};
paintCountries();

/** One form's blank PDF, as the studio draws it in the current scope. */
const formPdf = async (f: Template) => download((await pdfOf(f)) as BlobPart, nameFor(country && f.file ? (f.pdfName ?? `${slug(f.title)}.pdf`) : `${slug(f.title)}.pdf`, country), "application/pdf");
// Save & Export: one dialog with a tick list, all ticked, then one download each, in order. A smart form: the whole form with its main menu (one PDF), then the 13 trade forms as
// separate PDFs. A form that is not a smart form: its form file for lc-form and its own PDF.
const exportList = $("#exportList");
const tradeForms = () => MENU.flatMap(([, list]) => list).map(([file, code]) => ({ file, code, label: smartFormLabel(smartForm(file)) }));
$("#dlMenu").onclick = () => {
  const rows = isSmart() ? [["__menu", "Whole smart form with main menu (one PDF)"], ...tradeForms().map(f => [f.file, `${f.code} - ${f.label}`])] : [["__file", "Form file for lc-form"], ["__pdf", "This form (PDF)"]];
  exportList.replaceChildren(...rows.map(([value, text]) => h("label", { className: "cmi" }, h("input", { type: "checkbox", value, checked: true }), text)));
  $("#exportGo").toggleAttribute("disabled", false);
  $<HTMLDialogElement>("#exportDialog").showModal();
};
exportList.addEventListener("change", () => $("#exportGo").toggleAttribute("disabled", !exportList.querySelector("input:checked")));
$("#exportGo").onclick = async () => {
  const picked = [...exportList.querySelectorAll<HTMLInputElement>("input:checked")].map(i => i.value);
  $<HTMLDialogElement>("#exportDialog").close();
  let pics = false;
  for (const file of picked) {
    if (file === "__menu") await saveMenuPdf();
    else if (file === "__file") $("#fileSave").click();
    else if (file === "__pdf") { await formPdf(t); pics ||= hasPictures(); }
    if (file.startsWith("__")) { await new Promise(r => setTimeout(r, 250)); continue; }
    const f = opened(inCountry(file));
    pics ||= hashesOf(f).length > 0;
    await formPdf(f);
    await new Promise(r => setTimeout(r, 250)); // ponytail: spaced out so the browser keeps every download; a zip would need a library
  }
  if (pics) infoBox(PICTURES.pdf);
};
/** Can a Local form be in the menu? Not one over an uploaded PDF, and not one whose QR code is in a block on a page that is not the last (a placed-by-hand copy):
 *  the menu's scripts count the QR code page as the form's last page (print range, extra QR pages), and those scripts are lc-form's, not changed here. */
const inMenu = (t: Template) => { if (t.base) return false; const l = layout(t); return l.qr.page === l.pages.length - 1; };
// The menu's forms: the smart forms as this version has them, and the Local forms its entries use (dev server), pictures stored.
const menuForms = async (v: ReturnType<typeof versions>): Promise<SmartForm[]> => {
  const used = new Set((v.menu.entries ?? []).map(e => e.file));
  const local = await Promise.all(LOCAL_FILES.flatMap((file, i) => (used.has(file) && inMenu(LOCAL_FORMS[i]) ? [withLogo(clone(LOCAL_FORMS[i])).then(form => ({ file, form, defaults: {} as Values, pdfName: null }))] : [])));
  const designs = await Promise.all(DESIGNS.filter(d => used.has(d.file) && inMenu(d.form)).map(d => withLogo(clone(d.form)).then(form => ({ file: d.file, form, defaults: {} as Values, pdfName: null }))));
  return [...v.forms, ...local, ...designs];
};
// The whole smart form as one PDF with the main menu (as lc-form's build_all.py makes it), built here; the form on screen is not part of it.
async function saveMenuPdf() {
  const { buildMenuPdf, mainMenu } = await import("./pdf");
  const v = versions();
  try { download((await buildMenuPdf(mainMenu(await menuForms(v), v.menu))) as BlobPart, nameFor("Trade-Application-Forms.pdf", country), "application/pdf"); }
  catch (e) { infoBox(`The main menu PDF could not be made: ${(e as Error).message}`); }
}
// Main menu view: the menu page as it prints, the menu's forms by group, a click shows all pages of that form. Cached until the forms change (versions() is rebuilt then).
// The list and Back are disabled while a draw runs; mmSeq makes a stale draw (a closed and reopened dialog) drop its result.
// "Edit menu" turns the list into an editor (mmEditor): each change is written into every selected scope's file (menu.entries) and the dialog is drawn again.
let mmKey: object | undefined, mmBytes: Uint8Array | undefined, mmForms = new Map<string, Uint8Array>(), mmSeq = 0, mmEdit = false, mmUndo: CountryFile[][] = [];
const mmView = $("#mmView"), mmBusy = $("#mmBusy"), mmBack = $<HTMLButtonElement>("#mmBack"), mmList = $("#mmList"), mmDialog = $<HTMLDialogElement>("#mmDialog"), mmMsg = $("#mmMsg"), mmEditBtn = $("#mmEditBtn");
function mmLock(on: boolean) {
  mmBusy.hidden = !on; mmBack.disabled = on;
  mmList.querySelectorAll("button").forEach(b => (b.disabled = on || b.dataset.off === "1")); // (data-off: a button that stays off, like Undo with nothing to undo)
}
/** Builds the bytes with `get`, draws the pages (the menu page alone at the pane's width; a form's pages two to a row); an error shows in the view. */
async function mmShow(get: () => Promise<Uint8Array>, menuPage: boolean) {
  const n = ++mmSeq;
  mmLock(true);
  try {
    const bytes = await get();
    const pane = Math.max(300, mmView.clientWidth - 8), width = menuPage ? pane : Math.floor((pane - 12) / 2);
    const pages = await (await text()).renderPages(bytes, width, menuPage ? 1 : undefined); // menu: page 1 only, the other pages are hidden templates
    if (n !== mmSeq) return;
    pages.forEach((c, i) => { c.setAttribute("role", "img"); c.setAttribute("aria-label", menuPage ? "Main menu page" : `Page ${i + 1}`); });
    mmView.classList.toggle("mm-two", !menuPage);
    mmView.replaceChildren(...pages);
  } catch (e) {
    if (n === mmSeq) { mmView.classList.remove("mm-two"); mmView.replaceChildren(h("p", { className: "error" }, `This could not be built: ${(e as Error).message}`)); }
  } finally { if (n === mmSeq) mmLock(false); }
}
async function openMainMenu() {
  mmEdit = false; mmUndo = []; mmMsg.textContent = "";
  mmDialog.showModal();
  await mmPaint();
}
/** The list (or the editor) and the menu page for the menu as it is now. */
async function mmPaint() {
  const v = versions();
  if (mmKey !== v) { mmKey = v; mmBytes = undefined; mmForms = new Map(); }
  mmBack.hidden = true; mmEditBtn.setAttribute("aria-pressed", String(mmEdit)); mmDialog.classList.toggle("mm-editing", mmEdit);
  mmList.replaceChildren();
  mmView.replaceChildren();
  await mmShow(async () => {
    const seq = mmSeq, gone = () => { if (seq !== mmSeq) throw new Error("closed"); }; // a draw for a dialog closed (or opened again) meanwhile paints nothing
    const { buildMenuPdf, mainMenu, menuItems } = await import("./pdf");
    const forms = await menuForms(v);
    gone();
    const config = mainMenu(forms, v.menu), items = menuItems(v.menu);
    $("#mmTitle").textContent = config.title;
    if (mmEdit) mmList.replaceChildren(mmEditor(items, config.title, forms));
    else mmList.replaceChildren(...config.groups.flatMap(g => [h("h3", {}, g.group), ...g.forms.map(e => {
      const f = forms.find(x => x.file === items.find(i => i.code === e.code)!.file)!;
      return h("button", { type: "button", disabled: true, onclick: () => {
        mmBack.hidden = false;
        void mmShow(async () => {
          let pdf = mmForms.get(f.file);
          if (!pdf) { pdf = await pdfOf(opened(f)); mmForms.set(f.file, pdf); }
          return pdf;
        }, false);
      } }, `${e.code}  ${e.title ?? e.form.title}`);
    })]));
    const away = items.filter(i => !forms.some(f => f.file === i.file)); // listed, but the form is not here (or cannot be in the menu): kept, not drawn
    if (!mmEdit && away.length) mmList.append(h("h3", {}, "Not available here"), ...away.map(i => h("p", { className: "note" }, `${i.code}  ${i.file} (not available here)`)));
    const menuPdf = async () => (mmBytes ??= await buildMenuPdf(config)); // (Back builds it again if the first build failed)
    mmBack.onclick = () => { mmBack.hidden = true; void mmShow(menuPdf, true); };
    return menuPdf();
  }, true);
}
/** One change of the menu: `f` gets the entries and title now and returns the new ones; written into every selected scope's file (one undo step), then the dialog is drawn again. */
async function mmChange(f: (items: MenuItem[]) => { items: MenuItem[]; title?: string }) {
  if (!mmBusy.hidden) return; // a draw is running
  mmMsg.textContent = "";
  const { menuItems } = await import("./pdf"), r = f(clone(menuItems(versions().menu))), before = files().map(clone);
  try {
    const next = files().map(c => {
      const { forms: _old, ...menu } = c.menu ?? {}; // (entries take the place of the old form list)
      if ("title" in r) { if (r.title) menu.title = r.title; else delete menu.title; }
      return { ...c, menu: { ...menu, entries: r.items } };
    });
    for (const c of next) { const { country: _c, name: _n, ...rest } = c; readCountry(c.country ? c : rest, !c.country); } // a change a file cannot hold is refused, nothing written
    if (!r.items.length) { mmMsg.textContent = "A menu needs at least one form."; return; }
    mmUndo.push(before);
    next.forEach(store);
  } catch (e) { mmMsg.textContent = (e as Error).message; return; }
  await mmPaint();
}
const mmUndoNow = () => { const was = mmUndo.pop(); if (was) { was.forEach(store); void mmPaint(); } };
/** The editor in the list's place: the title, each entry with up, down, remove, group and "use form", an Add form row, Undo, Save as default, New blank form (dev server). */
function mmEditor(items: MenuItem[], title: string, forms: SmartForm[]) {
  const choices = [...forms.map(f => [f.file, smartFormLabel(f)]), ...LOCAL_FILES.flatMap((file, i) => (!inMenu(LOCAL_FORMS[i]) || forms.some(f => f.file === file) ? [] : [[file, `${LOCAL_FORMS[i].title} (Local)`]])), ...DESIGNS.flatMap(d => (!inMenu(d.form) || forms.some(f => f.file === d.file) ? [] : [[d.file, d.label]]))];
  const label = (file: string) => choices.find(([f]) => f === file)?.[1] ?? `${file} (not available here)`;
  const groups = [...new Set([...items.map(i => i.group), ...MENU.map(([g]) => g)])];
  const pick = (cur: string, options: string[][], on: (v: string) => void, name: string) => {
    const s = h("select", { "aria-label": name, onchange: () => on(s.value) }, ...options.map(([v, l]) => h("option", { value: v }, l)));
    s.value = cur;
    return s;
  };
  const btn = (text: string, name: string, on: () => void, disabled = false) => h("button", { type: "button", "aria-label": name, disabled, "data-off": disabled ? "1" : "0", onclick: on }, text);
  const swap = (i: number, dir: -1 | 1) => mmChange(list => {
    let j = i + dir;
    while (list[j] && list[j].group !== list[i].group) j += dir; // the next one in the same group
    if (list[j]) [list[i], list[j]] = [list[j], list[i]];
    return { items: list };
  });
  const rows = groups.flatMap(g => [h("h3", {}, g), ...items.flatMap((e, i) => (e.group !== g ? [] : [h("div", { className: "mm-row" },
    h("span", {}, `${e.code}  ${e.title ?? label(e.file)}`),
    h("div", {},
      btn("↑", `Move ${e.code} up`, () => void swap(i, -1)), btn("↓", `Move ${e.code} down`, () => void swap(i, 1)),
      btn("Remove", `Remove ${e.code}`, () => void mmChange(list => ({ items: list.filter(x => x !== list[i]) }))),
      pick(e.group, groups.map(x => [x, x]), v => void mmChange(list => ({ items: list.map((x, k) => (k === i ? { ...x, group: v } : x)) })), `Group of ${e.code}`),
      pick(e.file, choices.some(([f]) => f === e.file) ? choices : [[e.file, label(e.file)], ...choices], v => void mmChange(list => ({ items: list.map((x, k) => (k === i ? { ...x, file: v } : x)) })), `Form for ${e.code}`)))]))]);
  const add = { group: groups[0], file: choices[0]?.[0] ?? "" }, code = h("input", { maxLength: 8, size: 8, "aria-label": "Code for the new entry", placeholder: "Code" }), name = h("input", { maxLength: 120, "aria-label": "Title of the new entry (optional)", placeholder: "Title (optional)" });
  const blank = h("input", { maxLength: 64, "aria-label": "File name of the new blank form", placeholder: "new-form" });
  return h("div", { className: "mm-edit" },
    h("label", {}, "Menu title ", h("input", { value: title, maxLength: MENU_MAX.title, onchange: (ev: Event) => void mmChange(list => ({ items: list, title: (ev.target as HTMLInputElement).value.trim() || undefined })) })),
    h("div", {}, btn("Undo", "Undo the last menu change", mmUndoNow, !mmUndo.length), import.meta.env.DEV ? btn("Save as default", "Write the menu into countries.json", () => void menuToDisk().then(m => (mmMsg.textContent = m), e => (mmMsg.textContent = `Not written: ${(e as Error).message}`))) : ""),
    ...rows,
    h("h3", {}, "Add a form"),
    h("div", {}, pick(add.group, groups.map(x => [x, x]), v => (add.group = v), "Group of the new entry"), pick(add.file, choices, v => (add.file = v), "Form of the new entry"), code, name,
      btn("Add form", "Add the form to the menu", () => {
        const c = code.value.trim().toUpperCase();
        if (items.some(i => i.code === c)) { mmMsg.textContent = `The code ${c} is already in the menu.`; return; }
        void mmChange(list => ({ items: [...list, { group: add.group, code: c, file: add.file, ...(name.value.trim() ? { title: name.value.trim() } : {}) }] }));
      })),
    import.meta.env.DEV ? h("div", {}, blank, btn("New blank form", "Make a new blank Local form file", () => void newLocalForm(blank.value.trim()))) : "");
}
/** Dev server: local/<name>.json with a blank form in it (then "Add form" can use it; the dev server loads the new file). */
async function newLocalForm(name: string) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(name) || LOCAL_FILES.some(f => f.toLowerCase() === `${name}.json`.toLowerCase())) { mmMsg.textContent = "Use 1 to 64 letters, digits, - or _, not already a Local form."; return; }
  try { await postSave({ path: `local/${name}.json`, content: `${JSON.stringify(BLANK_FORM, null, 1)}\n` }); mmMsg.textContent = `Made local/${name}.json. The dev server reloads; then choose it with Add form.`; } catch (e) { mmMsg.textContent = `Not made: ${(e as Error).message}`; }
}
/** Dev server: the edited scopes' menus written into countries.json (the same entries Save as default writes). */
async function menuToDisk() {
  const edited = files().filter(editedFile);
  for (const c of edited) { await postSave({ path: "countries.json", country: c.country || "BASE", content: changesText(c) }); downloaded.add(c.country); }
  paintStatus();
  return edited.length ? `Wrote countries.json (${edited.map(c => c.country || "BASE").join(", ")}).` : "Nothing was changed here, so nothing was written.";
}
mmDialog.addEventListener("close", () => { mmSeq++; mmForms = new Map(); mmLock(false); }); // drop a draw still running and the per-form cache
$("#mainMenuBtn").onclick = () => void openMainMenu();
mmEditBtn.onclick = () => { mmEdit = !mmEdit; mmMsg.textContent = ""; void mmPaint(); };
$("#mmDl").onclick = () => void saveMenuPdf();
$("#saveBtn").onclick = async () => {
  const gaps = missing(),
    save = async (suffix: string) => {
      const filled = await withQr(pdfOf(t, values));
      download(filled as BlobPart, nameFor(`${slug(t.title)}-${suffix}.pdf`, t.file ? country : ""), "application/pdf");
      if (hasPictures()) infoBox(PICTURES.pdf);
    };
  if (!gaps.length) return save("filled");
  // Enforced: a form with blank required answers is only saved as a draft, on purpose.
  if (view !== "fill") go("fill");
  $("#panel").querySelector("#gaps")?.remove();
  $("#panel").prepend(
    h(
      "div",
      { className: "error", role: "alert", id: "gaps" },
      `Not saved: ${gaps.length} required ${gaps.length === 1 ? "question is" : "questions are"} blank: ${gaps
        .slice(0, 6)
        .map(f => f.label)
        .join(", ")}${gaps.length > 6 ? "…" : ""}. Fill the ones outlined in red. `,
      h(
        "button",
        {
          type: "button",
          onclick: () => {
            $("#gaps").remove();
            save("draft");
          },
        },
        "Save as draft anyway",
      ),
    ),
  );
  const first = document.querySelector<HTMLElement>(`[data-q="${CSS.escape(gaps[0].id)}"]`);
  first?.scrollIntoView({ block: "center" });
  (first?.querySelector("input, select, textarea") as HTMLElement | null)?.focus();
};
$("#templateSel").onchange = async e => {
  const v = (e.target as HTMLSelectElement).value;
  if (!v || v === "__current") return paintForm(); // the placeholder, or the form that is already open
  if (v === "open") { paintForm(); return $("#templateIn").click(); }
  if (v && JSON.stringify(t) !== pristine && !SMART_FORMS.some(f => f.file === t.file) && !confirmReplace()) return paintForm(); // only ask when there are edits to lose (a smart form keeps its edits in the Base or country file)
  let next: Template | undefined, vals: Values = {};
  if (v === "guarantee") next = clone(GUARANTEE);
  if (v === "blank") next = clone(BLANK_FORM);
  if (v === "blank-soft") next = blankSoftForm();
  if (v.startsWith("smart:")) {
    const f = inCountry(v.slice(6));
    next = opened(f);
    vals = clone(f.defaults);
  }
  let file: string | undefined; const srcs = new Map<string, string>();
  if (v.startsWith("local:")) {
    const raw = clone(LOCAL_FORMS[+v.slice(6)]);
    file = LOCAL_FILES[+v.slice(6)];
    next = await withLogo(raw, srcs);
  }
  if (v.startsWith("design:")) next = await withLogo(clone(DESIGNS[+v.slice(7)].form));
  if (!next) return paintForm();
  if (!await openForm(next, () => { values = vals; qr = undefined; localOpen = v.startsWith("local:"); localFile = file; localSrcs = srcs; linkLocal(); })) return;
  resetCanvas();
  go(view);
  pristine = JSON.stringify(t);
};
$<HTMLInputElement>("#templateIn").onchange = async e => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  (e.target as HTMLInputElement).value = "";
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    const m = await text(),
      xfa = await m.readXfa(bytes).catch(() => undefined);
    if (xfa) return pickXfaForm(xfa, file.name);
    const r = await (await import("./pdf")).importPdf(bytes, file.name, async () => {
      const m = await text();
      return m.blanks(await m.readText(bytes));
    });
    if (!await openForm(r.template, () => { values = r.values; qr = undefined; localOpen = false; localFile = undefined; linkLocal(); })) return;
    resetCanvas();
    go("design");
    pristine = JSON.stringify(t);
    const n = t.sections.reduce((a, s) => a + s.fields.length, 0);
    if (r.found === "none")
      alertBox(
        `${file.name} has no form fields and no blanks (____ or ☐) to fill.`,
      );
    else
      infoBox(
        r.found === "blanks"
          ? `${file.name} had no form fields, so ${n} were added over its blanks. Check the questions below, then Fill.`
          : `Read ${n} fields from ${file.name}. Any answers already in it are in Fill.`,
      );
  } catch (err) {
    alertBox(`Could not read ${file.name}: ${(err as Error).message}`);
  }
};
/** An XFA bundle holds many forms: let the person pick which one to rebuild on the canvas. */
async function pickXfaForm(xfa: Xfa, name: string) {
  const m = await text(), forms = m.xfaForms(xfa).filter(f => f.count > 1);
  const dialog = $<HTMLDialogElement>("#pickDialog");
  $("#pickText").textContent = `${name} is an Adobe smart form (XFA) with ${forms.length} forms. Pick one to rebuild in the smart-form layout. Its questions, choices and drop-downs are kept; the layout is redrawn.`;
  $("#pickList").replaceChildren(...forms.map(f =>
    h("button", { type: "button", className: "pick", onclick: async () => {
      const { template, values: v } = m.xfaTemplate(xfa, f.code);
      dialog.close();
      if (!await openForm(template, () => { values = v; qr = undefined; localOpen = false; localFile = undefined; linkLocal(); })) return;
      resetCanvas();
      go("design");
      pristine = JSON.stringify(t);
      notice(`Rebuilt ${f.title}: ${f.count} questions. The Review tab lists what to tidy.`);
    } }, h("strong", {}, f.title), h("span", {}, `${f.count} questions${f.answered ? `, ${f.answered} answered` : ""}`))));
  dialog.showModal();
}

const confirmReplace = () => window.confirm("Replace the current form? Your changes to it will be lost.");
/** A message under the header, in every step (the canvas has no panel to put it in). */
function notice(msg: string, error = false, why?: string) {
  const el = $("#notice"), more = $("#noticeMore"), btn = $("#noticeWhy");
  el.className = error ? "notice error" : "notice";
  el.setAttribute("role", error ? "alert" : "status");
  $("#noticeText").textContent = localOpen && !error && !msg.includes(LOCAL_WARNING) ? `${msg} ${LOCAL_WARNING}` : msg; // (a copied bank form: every message that follows a download says so)
  more.textContent = why ?? "";
  more.hidden = true;
  btn.hidden = !why;
  btn.setAttribute("aria-expanded", "false");
  el.hidden = false;
  const d = document.getElementById("noticeDownload");
  if (d) d.hidden = true; // only the unreadable-form message has it
}
$("#noticeWhy").onclick = () => { const more = $("#noticeMore"); more.hidden = !more.hidden; $("#noticeWhy").setAttribute("aria-expanded", String(!more.hidden)); };
$("#noticeClose").onclick = () => ($("#notice").hidden = true);
const alertBox = (msg: string) => notice(msg, true);
const infoBox = (msg: string, why?: string) => notice(msg, false, why);

$("#helpBtn").onclick = () => $<HTMLDialogElement>("#helpDialog").showModal();
$("#helpDialog .dev").addEventListener("click", e => { if ((e.target as HTMLElement).closest("button")) $<HTMLDialogElement>("#helpDialog").close(); }); // the choice closes the sheet (the file dialog or the code view takes over)

addEventListener("dragover", e => e.preventDefault()); // a PDF dropped on the page must not navigate away
addEventListener("drop", e => e.preventDefault());

// ---- Template file and reset (the "Template" menu in the top bar): Export / Import the whole form as one .json, Reset to Default behind an in-page dialog.
const tplMenu = $<HTMLDetailsElement>("#tplMenu"), tplIn = $<HTMLInputElement>("#tplIn"), resetDialog = $<HTMLDialogElement>("#resetDialog");
addEventListener("pointerdown", e => { if (tplMenu.open && !tplMenu.contains(e.target as Node)) tplMenu.open = false; }, true);
tplMenu.addEventListener("click", e => { if ((e.target as HTMLElement).closest("button")) tplMenu.open = false; });
$("#tplExport").onclick = async () => {
  try { download(await templateText(t, localSrcs), templateFileName(t), "application/json"); infoBox("Template exported. The file holds the whole form, pictures included."); } catch (e) { alertBox(`Not exported: ${(e as Error).message}`); }
};
$("#tplImport").onclick = () => tplIn.click();
tplIn.onchange = async () => {
  const file = tplIn.files?.[0];
  tplIn.value = "";
  if (!file) return;
  try {
    const srcs = new Map<string, string>(), next = await withLogo(readTemplate(await file.text()), srcs);
    const smart = !t.base && !next.base && !!next.file && SMART_FORMS.some(f => f.file === next.file);
    // a smart form is opened as the menu opens it, then the file is applied as one undoable edit that is recorded like any other (the country files); any other form replaces the open one
    const form = smart ? opened(inCountry(next.file!)) : next, vals = smart ? clone(inCountry(next.file!).defaults) : {};
    if (!await openForm(form, () => { values = vals; qr = undefined; localOpen = false; localFile = undefined; localSrcs = srcs; linkLocal(); })) return;
    resetCanvas();
    go("design");
    pristine = JSON.stringify(t);
    held = false;
    if (smart) applyForm(next); else save(); // (applyForm saves through the canvas)
    infoBox(`Imported ${file.name}. The draft is saved in this browser.`);
  } catch (e) { alertBox(`${file.name} was not imported (${(e as Error).message}); nothing changed.`); }
};
$("#tplReset").onclick = () => resetDialog.showModal();
$("#resetNo").onclick = () => resetDialog.close();
$("#resetYes").onclick = async () => {
  resetDialog.close();
  if (view !== "design") go("design");
  await resetToDefault(versionDeps); // the default version of the first selected scope, else lc-form's original; one undoable edit, saved like any other
};

initPack(notice); // the team pack's two buttons (Save & Export) and its dialog
try {
  await preload(hashesOf(t)); // pictures are read from this browser's storage before anything is drawn
  go("design");
} catch (err) { // a saved form the studio cannot draw even after the dry run: show the sample, keep the saved one
  unreadableForm ??= { why: (err as Error).message };
  held = true;
  t = await defaultForm();
  values = {};
  pristine = JSON.stringify(t);
  paintCountries();
  go("design");
}
if (storeStatus().sessionOnly) infoBox("Images are kept only until this tab closes");
const unreadable = problems();
if (unreadable.length) alertBox(`A country file could not be read, and is left out: ${unreadable.join("; ")}`);
if (unreadableForm && saved) reportUnreadable(saved, unreadableForm.why);
if (held) paintSave("held");
