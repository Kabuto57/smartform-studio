// STEP 2's TEXT: the rules table and the document script, filled in for one form (lc-form pdf_writer.py: rules_table,
// dependency_index, document_script, script). The script texts themselves are acrobat-js.ts, generated from acrobat_js.py.
import { activeRules } from "../form/rules";
import type { Check, Field, Rule, Template } from "../form/types";
import { isFixed, noteLines, safe, type FixedFrame } from "../canvas/layout";
import { BUTTON_JS, DOCUMENT_JS, FORMATS, PIPE_JS } from "./acrobat-js";
import { stockForm } from "./edited";
import { LC } from "../lc";
import { withLabels } from "./labels-patch.js";
import { jsJson, replaceAll } from "./text";

// Acrobat stops reading the whole form script at the first character it does not expect, so scripts must be plain ASCII (pdf_writer.py).
for (const [name, text] of [["DOCUMENT_JS", DOCUMENT_JS], ["PIPE_JS", PIPE_JS], ...Object.entries(BUTTON_JS)])
  if (/[^\n\t\x20-\x7e]/.test(text)) throw new Error(`The script ${name} has characters that break Acrobat: regenerate src/smartform/acrobat-js.ts with scripts/fill-engine.py`);

/** A script ("document", or a button's name such as "check-form") with its __PLACEHOLDERS__ filled in. */
export function script(name: string, values: Record<string, string> = {}): string {
  let text = name === "document" ? DOCUMENT_JS : BUTTON_JS[name];
  if (text === undefined) throw new Error(`no script called ${name}`);
  for (const [key, value] of Object.entries(values)) text = replaceAll(text, `__${key}__`, value);
  return text;
}

type Item = Record<string, unknown> & { kind: string; label: string; options?: string[] };
export type RulesTable = Record<string, Item>;

/** What the rules engine needs to know about each question, in form order (so Check form lists problems top to bottom). */
export function rulesTable(form: Template): RulesTable {
  const questions = form.sections.flatMap(s => s.fields), byId = new Map(questions.map(q => [q.id, q]));
  const asList = (rules: Rule[]) => rules.map(r => [r.field, r.values.map(safe), r.not ? 1 : 0]);
  const table: RulesTable = {}, order: string[] = [];
  const entry = (q: Field) => {
    if (!table[q.id]) {
      table[q.id] = { kind: q.kind, label: safe(q.ask ?? q.label) };
      if (q.kind === "checks") table[q.id].options = (q.options ?? []).map(safe);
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
  if (form.quiet) for (const q of questions) if (table[q.id] && (q.required || q.requiredIf?.length)) table[q.id].quiet = q.required ? 1 : 2; // no red until Check form: an always-mandatory box (1); a box a tick made mandatory (2) is red only when the form opens, as in the old form
  for (const q of questions.filter(q => q.move?.when.length)) { entry(q).move = [asList(q.move!.when), q.move!.dy]; look(q.move!.when); }
  for (const q of questions.filter(q => q.set?.length)) { // "Fill in with ..."
    const item = entry(q);
    item.set = q.set!.map(r => [asList(r.when), typeof r.value === "boolean" ? String(r.value) : safe(r.value), r.blank ? 1 : 0]);
    for (const r of q.set!) look(r.when);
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
  for (const q of questions.filter(q => ["text", "long", "date"].includes(q.kind))) // typed answers are checked
    entry(q).check = q.format ? [FORMATS[q.format][1], FORMATS[q.format][2]] : 1;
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
    for (const o of (item.oneOf as string[]) ?? []) reads.get(q)!.add(o);
    for (const w of (item.words as string[]) ?? []) reads.get(q)!.add(w);
    for (const w of ACROSS_READS[q] ?? []) reads.get(q)!.add(w);
  }
  for (const c of checks) {
    if (!["order", "range", "lengths"].includes(c.t)) return null;
    const own = reads.get(c.a);
    // lc-form's c.get("b", c["a"]): a check whose b is None (a null) adds that None, which becomes the key "null" of the index. Kept, so the script is the same.
    if (own) { own.add(c.a); own.add(c.t !== "range" ? ("b" in c ? (c.b as string | null) : (c as { a: string }).a) : c.a); }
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
  const questions = form.sections.flatMap(s => s.fields);
  // a fixed copy that names the form the Trade Ops reader has built in (its form code and version): the code carries wording only for questions that form does not have; the reader shows the rest from its own description
  const baseIds = new Set(isFixed(form) && form.formCode === LC.template.formCode ? LC.template.sections.flatMap(sec => sec.fields.map(q => q.id)) : []);
  const code = /[A-Z]+-\d+/.exec(form.formCode ?? ""), version = /v([\d.]+(?:-[A-Z]{2})?)/.exec(form.formCode ?? "");
  return {
    model: table, deps: dependencyIndex(table, form.checks ?? []), dates: questions.filter(q => q.kind === "date").map(q => q.id),
    groups: questions.filter(q => q.kind === "checks").map(q => [q.id, q.options ?? []] as [string, string[]]), long: questions.filter(q => q.kind === "long").map(q => q.id),
    form: code ? code[0] : safe(form.title), version: version ? version[1] : "1",
    checks: (form.checks ?? []).map(c => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, k === "m" ? safe(v as string) : v]))),
    /** every question's wording: carried in the QR code (answered ones only) by an edited form, so a reader needs no copy of the form */
    labels: Object.fromEntries(questions.filter(q => !baseIds.has(q.id)).map(q => [q.id, safe(q.ask ?? q.label)])),
  };
}

/** The one document-level script (DOCUMENT_JS), filled in for this form. An edited form's QR code also carries its questions' wording (labels-patch.js). */
export function documentScript(form: Template, table: RulesTable): string {
  const d = scriptData(form, table), tickAny = d.groups.map(([id, options]) => `${JSON.stringify(id)}: ${jsJson(options)}`).join(", ");
  let text = script("document", {
    MODEL: jsJson(d.model), DEPS: jsJson(d.deps), DATES: jsJson(d.dates), GROUPS: tickAny, LONG: jsJson(d.long),
    FORM: JSON.stringify(d.form), VERSION: JSON.stringify(d.version), CHECKS: jsJson(d.checks),
  });
  if (!stockForm(form)) text = withLabels(text, jsJson(d.labels));
  if (form.qrFormat === "pipe") text += "\n" + replaceAll(replaceAll(PIPE_JS, "__PIPE__", jsJson(form.pipe)), "__GROUPS__", tickAny);
  return text;
}
