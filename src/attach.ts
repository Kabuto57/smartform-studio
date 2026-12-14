// A SUPPLEMENTARY (ATTACHED) FORM: what the studio does with `Template.attach` besides the PDF (pdfbuild/attach.js runs in the PDF; nothing here is Acrobat code).
//   readAttach    the attach data, checked: every key must be a real question of the two forms and every text plain (a form file or a team pack may carry it)
//   the Fill step shows the attached form's pages BELOW the main form once "Add" is pressed (values[ADDED] = true), its answers live in `values` as "BE.<key>" (the PDF's own box names);
//   rowText / applyMap  the map table, row by row, in the same words as attach.js (lcAttachRow / lcAttachFill: tests/attach.test.mjs holds the two to the same answers)
//   attachedQuestions   the attached form's questions with their keys prefixed ("BE.currency"), so the Fill page treats them like any other question
//   attachReport / attachData  its Check form and its part of the QR payload, by the attached form's own engine (src/fill.ts)

import { SMART_FORMS } from "./storage";
import type { Attach, AttachRow, Field, Rule, Template, Values } from "./model";

/** The key in the answers that says the attached form is added (set by Add, gone after Remove, Clear and every new form). */
export const ADDED = "__attached";

/** The smart forms a design may attach: the Bill of Exchange forms (the only ones with a map the studio has been taught). */
export const attachable = () => SMART_FORMS.filter(f => /^bill_of_exchange/.test(f.file));

const PLAIN = /^[A-Za-z0-9 ()-]{1,40}$/;

/** The attach data as it goes into the script, checked: it may come from a form file or a team pack, so every key must be a real question of the two forms and every text plain. */
export function readAttach(form: Template) {
  const a = form.attach as Attach | undefined, bad = (why: string) => new Error(`${form.title}: the attached form's table is not usable (${why})`);
  if (!a || typeof a !== "object") throw bad("none");
  const other = SMART_FORMS.find(f => f.file === a.form);
  if (!other || other.file === form.file) throw bad(`there is no other smart form "${String(a.form).slice(0, 60)}"`);
  if (typeof a.code !== "string" || !/^[A-Z]{2,6}$/.test(a.code)) throw bad("its code must be 2 to 6 capital letters");
  if (typeof a.label !== "string" || !PLAIN.test(a.label)) throw bad("its name must be plain words");
  for (const c of [a.button, a.removeButton]) if (c !== undefined && (typeof c !== "string" || !PLAIN.test(c))) throw bad("a button caption must be plain words");
  if (!Array.isArray(a.map) || !a.map.length || a.map.length > 50) throw bad("it has no rows or too many");
  const mine = new Set(form.sections.flatMap(s => s.fields.map(q => q.id))), theirs = new Set(other.form.sections.flatMap(s => s.fields.map(q => q.id)));
  const keys = (list: unknown, among: Set<string>, what: string) => {
    if (!Array.isArray(list) || !list.length || list.some(k => typeof k !== "string" || !among.has(k))) throw bad(`${what} is not a question of the form`);
  };
  for (const r of a.map) {
    keys(r.to, theirs, `"to" ${JSON.stringify(r.to)}`);
    keys([r.from], mine, `"from" ${JSON.stringify(r.from)}`);
    if (r.need) keys(r.need, mine, `"need" ${JSON.stringify(r.need)}`);
    if (r.decimals) {
      keys([r.decimals.of], mine, `"decimals.of"`);
      if (!Array.isArray(r.decimals.zero) || r.decimals.zero.some(c => !/^[A-Z]{3}$/.test(c))) throw bad("decimals.zero must be currency codes");
    }
    for (const [pick, text] of Object.entries(r.cases ?? {})) {
      if (typeof text !== "string" || text.length > 100) throw bad(`the text for "${pick}" is too long`);
      for (const m of text.matchAll(/\{([^}]*)\}/g)) keys([m[1]], mine, `"{${m[1]}}"`);
    }
  }
  return { attach: a, other };
}

/** The checked attach data of a form, or undefined (no attach, or one readAttach refuses: the Fill step then offers nothing). */
export function attachOf(t: Template) {
  if (!t.attach) return undefined;
  try { return readAttach(t); } catch { return undefined; }
}
/** The attached form is added in these answers. */
export const isAdded = (t: Template, values: Values) => values[ADDED] === true && !!attachOf(t);

/** The attached form's own answers: `values` keyed "BE.currency" without the prefix. */
export function beValues(values: Values, code: string): Values {
  const out: Values = {};
  for (const [k, v] of Object.entries(values)) if (k.startsWith(`${code}.`)) out[k.slice(code.length + 1)] = v;
  return out;
}

/** The attached form's questions as the Fill page asks them: keys "BE.currency" (the PDF's box names), wording "Bill of Exchange: For (currency)" (the words Check form uses), every pointer to another question prefixed too. */
export function attachedQuestions(t: Template): Field[] {
  const a = attachOf(t);
  if (!a) return [];
  const { code, label } = a.attach, p = (id: string) => `${code}.${id}`, rules = (r?: Rule[]) => r?.map(x => ({ ...x, field: p(x.field) }));
  return a.other.form.sections.flatMap(s => s.fields).map(q => {
    const f: Field = { ...q, id: p(q.id), label: `${label}: ${q.label}` };
    if (q.ask) f.ask = `${label}: ${q.ask}`;
    if (q.words) f.words = q.words.map(p);
    if (q.with) f.with = p(q.with);
    if (q.needs) f.needs = p(q.needs);
    if (q.currency) f.currency = p(q.currency);
    if (q.oneOf) f.oneOf = q.oneOf.map(p);
    if (q.lines) f.lines = q.lines.map(p);
    if (q.optionsBy) f.optionsBy = { ...q.optionsBy, field: p(q.optionsBy.field) };
    for (const k of ["requiredIf", "showIf", "activeIf"] as const) if (q[k]) f[k] = rules(q[k]);
    if (q.set) f.set = q.set.map(r => ({ ...r, when: rules(r.when)!, ...(r.from ? { from: p(r.from) } : {}) }));
    if (q.move) f.move = { ...q.move, when: rules(q.move.when)! };
    return f;
  });
}

// ---- the map table, in the words of pdfbuild/attach.js
/** A box's answer as attach.js reads it: text, "" when blank (a tick: "Yes" or blank). */
const answer = (values: Values, key: string) => {
  const v = values[key];
  return (v === true ? "Yes" : Array.isArray(v) ? v.join(", ") : typeof v === "string" ? v : "").trim();
};
/** 1250.5 -> "1,250.50" ("1,251" for a currency with no decimals): lcAttachAmount. */
function amount(text: string, currency: string, zero: string[]) {
  const n = Number(text.replace(/,/g, ""));
  if (text === "" || Number.isNaN(n)) return text;
  const [whole, frac] = n.toFixed(zero.includes(currency) ? 0 : 2).split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac ? `.${frac}` : "");
}
/** The text a row gives, or null when it gives none (its boxes are then blank and open): lcAttachRow. */
export function rowText(row: AttachRow, values: Values): string | null {
  let text = answer(values, row.from);
  if ((row.need ?? []).some(k => answer(values, k) === "")) return null;
  if (row.cases) {
    if (!Object.hasOwn(row.cases, text)) return null;
    let holes = 0, answered = 0;
    text = row.cases[text].replace(/\{([A-Za-z0-9_]+)\}/g, (_, key: string) => { const a = answer(values, key); holes++; if (a !== "") answered++; return a; });
    return holes && !answered ? "" : text.trim(); // "{days} days {after}" with both blank is blank
  }
  if (text === "") return null;
  return row.decimals ? amount(text, answer(values, row.decimals.of), row.decimals.zero) : text;
}
/** Writes the table into the attached form's answers (all = every row, else only the rows whose text changed since `last`, so a box the person typed over stays): lcAttachFill. True when an answer changed. */
export function applyMap(t: Template, values: Values, last: (string | null | undefined)[], all: boolean): boolean {
  const a = attachOf(t);
  if (!a) return false;
  let changed = false;
  a.attach.map.forEach((row, i) => {
    const text = rowText(row, values);
    if (!all && last[i] === text) return;
    last[i] = text;
    for (const k of row.to) {
      const id = `${a.attach.code}.${k}`;
      if (text === null) { if (id in values) { delete values[id]; changed = true; } } else if (values[id] !== text) { values[id] = text; changed = true; }
    }
  });
  return changed;
}
/** The attached form's keys ("BE.currency") that are read-only now: a `lock` row that gives a text. */
export function lockedIds(t: Template, values: Values): Set<string> {
  const a = attachOf(t), out = new Set<string>();
  for (const row of a?.attach.map ?? []) if (row.lock && rowText(row, values) !== null) for (const k of row.to) out.add(`${a!.attach.code}.${k}`);
  return out;
}
/** Remove: the attached form's answers and its flag go. */
export function dropAttached(t: Template, values: Values) {
  const code = t.attach?.code ?? "";
  for (const k of Object.keys(values)) if (k === ADDED || (code && k.startsWith(`${code}.`))) delete values[k];
}

// ---- Check form and the QR payload, by the attached form's own engine
/** The attached form's Check form on its answers: its blank and wrong answers worded as the PDF's lcAttachCheck words them ("Bill of Exchange: <question>"), the amounts in words it writes and the boxes it painted red, all by "BE.<key>". Undefined while it is not added. */
export async function attachReport(t: Template, values: Values) {
  const a = attachOf(t);
  if (!a || !isAdded(t, values)) return undefined;
  const { openForm, fillIn } = await import("./fill"), eng = await openForm(a.other.file), { code, label } = a.attach;
  fillIn(eng, a.other.form, { ...a.other.defaults, ...beValues(values, code) });
  const { missing, bad } = eng.check(), words: Record<string, string> = {}, red = new Set<string>();
  for (const q of a.other.form.sections.flatMap(s => s.fields)) {
    if (q.words) words[`${code}.${q.id}`] = eng.doc.getField(q.id)?.value ?? "";
    const c = eng.doc.getField(q.id)?.strokeColor;
    if (c?.[0] === "RGB" && c[1] === 1) red.add(`${code}.${q.id}`);
  }
  return { missing: missing.map(m => `${label}: ${m}`), bad: bad.map(m => `${label}: ${m}`), words, red, data: JSON.parse(eng.payload()).data as Record<string, unknown> };
}
/** The payload with the attached form's answers under "BE" (only while it is added; else the payload is as it was): what the PDF's lcPayload does. */
export function withAttached(payload: Record<string, unknown>, t: Template, values: Values, data: Record<string, unknown> | undefined) {
  if (data && isAdded(t, values)) payload[t.attach!.code] = data;
  return payload;
}
