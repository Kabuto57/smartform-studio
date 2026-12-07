// IF -> THEN: the rules grouped by the question that decides them. A view over the same data: the rule stays on the THEN question as
// requiredIf ("Make required") or activeIf ("Grey out until then"), so the PDF, the QR code, changes files and Fill online need nothing new.
import { allFields, locate } from "./edit";
import { phrase, whyNotDecide } from "./conditions";
import type { Rule, Template } from "../model";

/** "opens" = Grey out until then = the THEN question's activeIf. "shows" = Show / Hide = its showIf (hidden until the rule holds). */
export type Then = "required" | "opens" | "shows" | "fills";
/** "fills" = Fill in with ...: the THEN question's `set` rule (`value` is what it is filled in with, once, when the condition starts to hold). */
export interface IfThen { trigger: string; rule: Rule; then: Then; targets: string[]; value?: string | boolean }

const KEY = { required: "requiredIf", opens: "activeIf", shows: "showIf" } as const;
const values = (r: Rule) => [...r.values].sort();
const groupKey = (then: Then, r: Rule, value?: string | boolean) => `${then === "fills" ? `fills:${String(value ?? "")}` : then}|${r.not ? 1 : 0}|${values(r).join("\u0001")}`;
/** A card's identity, to find it again after the panel is redrawn. */
export const cardKey = (c: Pick<IfThen, "then" | "rule" | "value">) => groupKey(c.then, c.rule, c.value);

export function sameRule(a: Rule, b: Rule): boolean {
  const x = values(a), y = values(b);
  return a.field === b.field && !!a.not === !!b.not && x.length === y.length && x.every((v, i) => v === y[i]);
}

/** Every rule that names `trigger`, one card per (action, answers); its questions in form order. */
export function conditionsOf(t: Template, trigger: string): IfThen[] {
  const cards = new Map<string, IfThen>();
  for (const f of allFields(t)) {
    for (const then of ["required", "opens", "shows"] as const)
      for (const r of f[KEY[then]] ?? []) if (r.field === trigger) {
        const k = groupKey(then, r), c = cards.get(k) ?? { trigger, rule: r, then, targets: [] };
        if (!c.targets.includes(f.id)) c.targets.push(f.id);
        cards.set(k, c);
      }
    for (const sr of f.set ?? []) for (const r of sr.when) if (r.field === trigger) { // Fill in with ...
      const k = groupKey("fills", r, sr.value), c = cards.get(k) ?? { trigger, rule: r, then: "fills" as Then, targets: [], value: sr.value };
      if (!c.targets.includes(f.id)) c.targets.push(f.id);
      cards.set(k, c);
    }
  }
  return [...cards.values()];
}

/** The refusal text, or adds a copy of the card's rule to the question and returns undefined. */
export function linkTarget(t: Template, c: IfThen, target: string, no: (id: string) => string): string | undefined {
  const f = locate(t, target)?.field;
  if (!f) return "That question no longer exists.";
  const why = whyNotDecide(t, target, c.trigger, no);
  if (why) return why;
  if (c.then === "required" && f.required) return "Already always required: this condition changes nothing";
  if (c.then === "fills") {
    if (!(f.set ??= []).some(x => x.value === (c.value ?? "") && x.when.some(r => sameRule(r, c.rule)))) f.set.push({ when: [{ ...c.rule, values: [...c.rule.values] }], value: c.value ?? "" });
    return undefined;
  }
  const list = (f[KEY[c.then]] ??= []);
  if (!list.some(r => sameRule(r, c.rule))) list.push({ ...c.rule, values: [...c.rule.values] });
  return undefined;
}

export function unlinkTarget(t: Template, c: IfThen, target: string): void {
  const f = locate(t, target)?.field;
  if (!f) return;
  if (c.then === "fills") {
    const left = (f.set ?? []).filter(x => !(x.value === (c.value ?? "") && x.when.some(r => sameRule(r, c.rule))));
    if (left.length) f.set = left; else delete f.set;
    return;
  }
  const k = KEY[c.then], rest = (f[k] ?? []).filter(r => !sameRule(r, c.rule));
  if (rest.length) f[k] = rest; else delete f[k];
}

/** The card's answers changed: every question of the card gets the new rule in place of the old (no duplicate if it already had it). */
export function setAnswers(t: Template, c: IfThen, rule: Rule): void {
  if (c.then === "fills") {
    for (const id of c.targets) for (const x of locate(t, id)?.field.set ?? []) if (x.value === (c.value ?? "")) x.when = x.when.map(r => (sameRule(r, c.rule) ? { ...rule, values: [...rule.values] } : r));
    c.rule = rule;
    return;
  }
  const k = KEY[c.then];
  for (const id of c.targets) {
    const f = locate(t, id)?.field;
    if (!f?.[k]) continue;
    const next: Rule[] = [];
    for (const r of f[k]!) { const x = sameRule(r, c.rule) ? { ...rule, values: [...rule.values] } : r; if (!next.some(y => sameRule(y, x))) next.push(x); }
    f[k] = next;
  }
  c.rule = rule;
}

/** What a "Fill in with" card fills in: every question of the card gets the new value. */
export function setValue(t: Template, c: IfThen, value: string | boolean): void {
  for (const id of c.targets) for (const x of locate(t, id)?.field.set ?? []) if (x.value === (c.value ?? "") && x.when.some(r => sameRule(r, c.rule))) x.value = value;
  c.value = value;
}

/** The card's action changed: each question's rule moves to the other list. A refusal (nothing changes) comes back as text. */
export function setThen(t: Template, c: IfThen, then: Then, no: (id: string) => string): string | undefined {
  if (then === c.then) return undefined;
  if (then === "required") {
    const done = locate(t, c.targets.find(id => locate(t, id)?.field.required) ?? "")?.field;
    if (done) return `${no(done.id)} ${done.label}: Already always required: this condition changes nothing`;
  }
  const from = { ...c }, to = { ...c, then };
  for (const id of c.targets) { unlinkTarget(t, from, id); linkTarget(t, to, id, no); }
  c.then = then;
  return undefined;
}

/** "If Mode of advising is Full Swift, Applicant name must be filled in." */
export function sayIfThen(t: Template, c: IfThen): string {
  const by = (id: string) => allFields(t).find(q => q.id === id);
  const names = c.targets.map(id => by(id)?.label ?? id), many = names.length > 1;
  if (!names.length) return "Click, on the page, the questions this affects.";
  const list = many ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  const effect = c.then === "fills" ? `${many ? "are" : "is"} filled in with "${String(c.value ?? "")}" (once; the person can change it)` : c.then === "required" ? "must be filled in" : c.then === "shows" ? `${many ? "show" : "shows"} (hidden until then)` : `${many ? "open" : "opens"} (greyed out until then)`;
  return `If ${phrase(c.rule, by)}, ${list} ${effect}.`;
}

