// THE RULES IN WORDS: conditions (when a question is mandatory or applies), the if-then builder, and the design review.
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/canvas/conditions.ts           RULES IN PLAIN WORDS: "When must this be answered?", the IF / THEN cards in the inspector,
//   src/canvas/if-then.ts              IF -> THEN: the rules grouped by the question that decides them. A view over the same data
//   src/canvas/review.ts               DESIGN REVIEW: plain rules that look over a form and its layout, and say what to fix. No g

import { h } from "./dom";
import { TODAY, activeRules, isActive, isRequired, hasOptions, FORMATS, allFields, followerIds, locate, rulesOf, wouldCycle, dependents, moveField, type Field, type Rule, type Template, type Values } from "./model";
import { BOTTOM, H, type Laid } from "./layout";
import { READ_NOTES, hasImage } from "./storage";
const readNotes = (t: Template) => READ_NOTES.get(t) ?? [];

// ===== from src/canvas/conditions.ts ============================================================================

// RULES IN PLAIN WORDS: "When must this be answered?", the IF / THEN cards in the inspector, and the pop-up that adds an "if" on the page
//   Optional / Always required / Only if...   what the three choices write into the question (setMode: exactly what the old
//                                             former Mandatory control wrote: required, requiredIf)
//   IF card                                   one Rule: the question that decides it, and which answers (toggleAnswer, tickedRule, anyAnswer)
//   Grey it out until then                    activeIf absent = greyed out until the requiredIf rules are met; activeIf: [] = never greyed out
//   Open it on a different condition          an activeIf card of its own, THEN "... opens"
//   sayEffect                                 the whole rule as a sentence, under the cards
//   Answers here affect                       the questions whose rules name this one (dependentChips)
// "Add an if" on the canvas: click the question that decides it, and a pop-up opens beside it. It asks only
// what that question allows (ticked or not, which options, or any answer) and what the "if" does (required and opens, or only opens).

// ---- what the three choices write

export type Mode = "optional" | "always" | "when";
export type Key = "requiredIf" | "activeIf";
export const modeOf = (f: Field): Mode => (f.required ? "always" : f.requiredIf?.length ? "when" : "optional");

/** Optional / Always required / Only if... `first`: the rule "Only if..." starts with (none: there is no other question to decide it, nothing is written). */
export function setMode(f: Field, mode: Mode, first: Rule | undefined) {
  delete f.required;
  if (mode !== "when") delete f.requiredIf;
  if (mode === "always") f.required = true;
  if (mode === "when" && !f.requiredIf?.length && first) f.requiredIf = [first];
}

/** Can a rule of this question's own switch it on? (The form's rule: a "has any answer" rule never greys anything out.) */
const opens = (f: Field) => (f.requiredIf ?? []).some(r => !r.not);
/** "Grey it out until then": on = activeIf absent, so the requiredIf rules open it; off = activeIf: [], never greyed out. enabled: there is something to switch. */
export function greyOut(f: Field) {
  const custom = !!f.activeIf?.length;
  return { on: !custom && f.activeIf === undefined && opens(f), enabled: opens(f) && !custom };
}
export function setGreyOut(f: Field, on: boolean) {
  if (on) delete f.activeIf; else f.activeIf = [];
}
/** "Open it on a different condition": its own activeIf card (`first`), or none (back to the default). */
export function setCustomOpen(f: Field, on: boolean, first: Rule | undefined) {
  if (!on) delete f.activeIf; else if (first) f.activeIf = [first];
}

// ---- one card's answers

/** A first rule on a question: ticked, its first option, or any answer. */
export function defaultRule(q: Field | undefined): Rule | undefined {
  if (!q) return undefined;
  return q.kind === "check" ? tickedRule(q.id, true) : q.options?.length ? { field: q.id, values: [q.options[0]] } : anyAnswer(q.id);
}
export const tickedRule = (field: string, ticked: boolean): Rule => ({ field, values: [ticked ? "true" : "false"] });
export const anyAnswer = (field: string): Rule => ({ field, values: [""], not: true });
/** What a card shows: "any" (has any answer), "ticked", "unticked", "is", "isnot". */
export function ruleAnswers(r: Rule) {
  if (r.not && r.values.length === 1 && r.values[0] === "") return "any";
  if (!r.not && r.values.length === 1 && r.values[0] === "true") return "ticked";
  if (!r.not && r.values.length === 1 && r.values[0] === "false") return "unticked";
  return r.not ? "isnot" : "is";
}
/** A chip pressed: the answer joins the "or" list or leaves it (the last one stays), in the question's own order; from "any answer" it becomes the only one. */
export function toggleAnswer(r: Rule, q: Field, v: string): Rule {
  if (ruleAnswers(r) === "any") return { field: r.field, values: [v] };
  const vs = r.values.includes(v) ? r.values.filter(x => x !== v) : [...r.values, v];
  if (!vs.length) return r;
  const order = q.options ?? [];
  return { ...r, values: order.length ? [...vs].sort((a, b) => order.indexOf(a) - order.indexOf(b)) : vs };
}

// ---- the sentences

const joinOr = (a: string[]) => a.join(" or ");
/** What a rule says about its question: "is Full Swift or Registered Airmail", "is anything but Brief", "is ticked", "has any answer". */
function verb(r: Rule) {
  const a = ruleAnswers(r);
  return a === "any" ? "has any answer" : a === "ticked" ? "is ticked" : a === "unticked" ? "is not ticked" : `is ${r.not ? "anything but " : ""}${joinOr(r.values) || "…"}`;
}
/** A sentence is text and questions: a question is shown as its number and a short label, and hovering it lights it up on the page (renderSay). */
export type Part = string | { q: string };
/** "94.1 is ticked", "13.3 is Term or Date", "3.1 has any answer" (the question is a Part). */
export const phrase = (r: Rule): Part[] => [{ q: r.field }, ` ${verb(r)}`];
const sameRules = (a: Rule[], b: Rule[]) => JSON.stringify(a) === JSON.stringify(b);
/** The whole rule as a sentence: "94.2 is greyed out. If 94.1 is Term or Date, 94.2 opens and must be completed." */
export function sayEffect(f: Field): Part[] {
  const N: Part = { q: f.id }, act = f.activeIf ?? [], req = f.requiredIf ?? [];
  const list = (rs: Rule[]): Part[] => rs.flatMap((r, i) => [...(i ? ["; "] : []), ...phrase(r)]);
  /** "If X, tail" or, for several cards, "If any of these is true: X; Y. Then tail". */
  const when = (rs: Rule[], ...tail: Part[]): Part[] => (rs.length > 1 ? ["If any of these is true: ", ...list(rs), ". Then ", ...tail] : ["If ", ...list(rs), ", ", ...tail]);
  if (f.required) return act.length ? [N, " is greyed out. ", ...when(act, N, " opens and must always be completed.")] : [N, " must always be completed."];
  if (!req.length) return act.length ? [N, " is greyed out. ", ...when(act, N, " opens.")] : [N, " is optional. No conditions apply."];
  if (act.length) {
    if (sameRules(act, req)) return [N, " is greyed out. ", ...when(act, N, " opens and must be completed.")];
    const open: Part[] = act.length > 1 ? ["opens when any of these is true: ", ...list(act)] : ["opens when ", ...list(act)];
    const need: Part[] = req.length > 1 ? ["must be completed when any of these is true: ", ...list(req)] : ["must be completed when ", ...list(req)];
    return act.length > 1 || req.length > 1 ? [N, " is greyed out. ", N, " ", ...open, ". It ", ...need, "."] : [N, " is greyed out. ", N, " ", ...open, ", and ", ...need, "."];
  }
  if (activeRules(f).length) return [N, " is greyed out. ", ...when(req, N, " opens and must be completed.")];
  return [N, " stays open. ", ...when(req, N, " must be completed.")];
}
const clip = (s: string) => (s.length > 28 ? `${s.slice(0, 27)}…` : s);
/** A sentence as page nodes: each question is a hoverable number and label that lights the question up on the page. */
export function renderSay(parts: Part[], by: (id: string) => Field | undefined, no: (id: string) => string, hover: (ids: string[]) => void): Node[] {
  return parts.map(x => typeof x === "string" ? document.createTextNode(x)
    : h("span", { className: "qref", tabIndex: 0, onmouseover: () => hover([x.q]), onmouseout: () => hover([]), onfocus: () => hover([x.q]), onblur: () => hover([]) },
      h("b", { className: "num" }, no(x.q)), by(x.q)?.label?.trim() ? ` ${clip(by(x.q)!.label.trim())}` : ""));
}

/** Why `trigger` cannot decide question `id` (a loop would form), or undefined. `no`: a question's number. */
export function whyNotDecide(t: Template, id: string, trigger: string, no: (id: string) => string) {
  if (id === trigger) return "A question can't decide itself.";
  return wouldCycle(t, id, trigger) ? `${no(trigger)} already depends on this question, so it can't decide it.` : undefined;
}

/** "Answers here affect": each question whose rules name this one, and what this one's answer does to it ("94.2 Date opens and is required when 94.1 is ticked"). */
export function dependentChips(t: Template, id: string, no: (id: string) => string) {
  const out: { id: string; text: string }[] = [];
  for (const g of allFields(t)) {
    if (g.id === id) continue;
    const by = new Map<string, Set<string>>(); // the rule's own words -> what it does (opens, required, shown)
    for (const [key, what] of [["activeIf", "opens"], ["requiredIf", "is required"], ["showIf", "is shown"]] as const)
      for (const r of g[key] ?? []) if (r.field === id) { const w = verb(r); (by.get(w) ?? by.set(w, new Set()).get(w)!).add(what); }
    for (const [w, whats] of by) out.push({ id: g.id, text: `${no(g.id)}${g.label.trim() ? ` ${g.label.trim()}` : ""} ${[...whats].join(" and ")} when ${no(id)} ${w}` });
  }
  return out;
}

// ---- apply to several questions, copy and paste

/** A question's whole rules: required, requiredIf, activeIf (what is given to other questions, or copied from one). */
export type RuleSet = Pick<Field, "required" | "requiredIf" | "activeIf">;
export function copyRuleSet(f: Field): RuleSet {
  const out: RuleSet = {};
  if (f.required) out.required = true;
  if (f.requiredIf) out.requiredIf = structuredClone(f.requiredIf);
  if (f.activeIf) out.activeIf = structuredClone(f.activeIf);
  return out;
}
/** Puts `set` on `target`, replacing its own rules (a copy each time); refused, with the usual message, when one of its questions would loop. */
export function pasteRuleSet(t: Template, target: Field, set: RuleSet, no: (id: string) => string) {
  for (const r of [...(set.requiredIf ?? []), ...(set.activeIf ?? [])]) { const why = whyNotDecide(t, target.id, r.field, no); if (why) return why; }
  delete target.required; delete target.requiredIf; delete target.activeIf;
  Object.assign(target, structuredClone(set));
  return undefined;
}
/** Applies `set` to each of the question ids (`except`: the one it came from, skipped). The loops are refused one by one; the rest still go through. */
export function applySet(t: Template, set: RuleSet, ids: string[], no: (id: string) => string, except?: string) {
  const done: string[] = [], refused: { id: string; text: string }[] = [];
  for (const id of ids) {
    const target = id === except ? undefined : allFields(t).find(q => q.id === id);
    if (!target) continue;
    const text = pasteRuleSet(t, target, set, no);
    if (text) refused.push({ id, text }); else done.push(id);
  }
  return { done, refused };
}
export const applyRuleSet = (t: Template, from: Field, ids: string[], no: (id: string) => string) => applySet(t, copyRuleSet(from), ids, no, from.id);

// ---- Try it

/** What a question does when the deciding question has this answer (undefined: no answer): "With Full Swift: 1.1 Date is required and open". */
export function tryOutcome(f: Field, rule: Rule, answer: string | boolean | undefined, no: string) {
  const answers: Values = answer === undefined ? {} : { [rule.field]: answer };
  const req = isRequired(f, answers), open = isActive(f, answers);
  const state = open ? (req ? "is required and open" : "is open, not required") : req ? "is greyed out, required" : "is greyed out, not required";
  const lead = answer === undefined ? "Otherwise" : `With ${typeof answer === "boolean" ? (answer ? "ticked" : "not ticked") : answer}`;
  return `${lead}: ${no} ${f.label} ${state}`;
}

// ---- smart start, broken rules, the tree's tooltips

/** The closest tick box or pick-one above it in the same section that may decide it (none: the caller opens pick mode). */
export function suggestTrigger(t: Template, f: Field): Field | undefined {
  const at = locate(t, f.id);
  if (!at) return undefined;
  for (let k = at.qi - 1; k >= 0; k--) {
    const q = t.sections[at.si].fields[k];
    if ((q.kind === "check" || hasOptions(q.kind)) && !wouldCycle(t, f.id, q.id)) return q;
  }
  return undefined;
}

/** What is wrong with a rule: its question is gone, or answers that are no longer among the question's options (the Review tab reports the same). */
export function brokenRule(t: Template, r: Rule): { kind: "missing" } | { kind: "answers"; gone: string[] } | undefined {
  const q = allFields(t).find(x => x.id === r.field);
  if (!q) return { kind: "missing" };
  if (q.options && !r.not) { const gone = r.values.filter(v => !q.options!.includes(v)); if (gone.length) return { kind: "answers", gone }; }
  return undefined;
}
/** The rule without the answers that are gone (none left: "has any answer"). */
export function fixBroken(t: Template, r: Rule): Rule {
  const q = allFields(t).find(x => x.id === r.field), values = r.values.filter(v => !q?.options || q.options.includes(v));
  return values.length ? { ...r, values } : anyAnswer(r.field);
}
/** "Required only if 9.1 is Others; opens only if ..." for the tree's tooltip, or undefined when it has no rule. */
export function ruleTip(f: Field, no: (id: string) => string): string | undefined {
  const part = (rs: Rule[]) => rs.map(r => `${no(r.field)} ${verb(r)}`).join(", or ");
  const req = f.requiredIf ?? [], act = f.activeIf ?? [];
  const out = [...(req.length ? [`Required only if ${part(req)}`] : []), ...(act.length ? [`${req.length ? "opens" : "Opens"} only if ${part(act)}`] : [])];
  return out.length ? out.join("; ") : undefined;
}

/** The small grey tag on a dependent question: "if 2.1", or "if 2.1 +1" when more than one question decides it. */
export function ifTag(f: Field, no: (id: string) => string): string | undefined {
  const src = [...new Set(rulesOf(f).map(r => r.field))];
  return src.length ? `if ${no(src[0])}${src.length > 1 ? ` +${src.length - 1}` : ""}` : undefined;
}

/** The question a new "if" starts with: the tick box or choice just above, else the first other question that can decide this one. */
export function firstTrigger(t: Template, f: Field): Field | undefined {
  const list = allFields(t), ok = (q: Field) => q.id !== f.id && !wouldCycle(t, f.id, q.id);
  const i = list.findIndex(q => q.id === f.id);
  for (let k = i - 1; k >= 0; k--) if (ok(list[k]) && (list[k].kind === "check" || hasOptions(list[k].kind))) return list[k];
  return list.find(ok);
}

// ---- the inspector's Rules group

export interface RulesCtx {
  t(): Template;
  no(id: string): string;
  edit(change: () => void): void;
  /** Click the question on the page that decides card i. */
  pick(key: Key, i: number): void;
  /** The list (or a page click) chose a question for card i; the canvas refuses a loop with a message. */
  choose(key: Key, i: number, trigger: string): void;
  /** An inline message under card i. */
  message?: { id: string; key: Key; i: number; text: string };
  /** The list that is open (one at a time), and how to open or close it. */
  open?: { id: string; key: Key; i: number };
  toggleList(key: Key, i: number): void;
  hover(ids: string[]): void;
  select(id: string): void;
  /** The hint after "Only if..." filled the first card in; and how to dismiss it. */
  hint?: string;
  dismissHint(): void;
  suggest(text: string): void;
  /** Apply this question's rules to other questions (one undo step), or take another question's rules for this one; the message says what was refused. */
  applyTo(ids: string[]): void;
  copyFrom(id: string): void;
  note?: string;
  /** IF -> THEN cards. pickTargets: start picking THEN questions on the page for this card ("new": a card with no question yet). */
  pickTargets(card: IfThen | "new"): void;
  link(card: IfThen, target: string): void;
  unlink(card: IfThen, target: string): void;
  setAnswers(card: IfThen, rule: Rule): void;
  setThen(card: IfThen, then: Then): void;
  /** "Fill in with": the text the card's questions are filled in with. */
  setValue(card: IfThen, value: string): void;
  /** Show this condition's state on the page (the canvas draws the form as if the answer were chosen); again to go back. */
  preview(card: IfThen): void;
  previewing?: string;
  /** Removes the whole condition (every question of the card). */
  removeCard(card: IfThen): void;
  /** The Edit link: select the deciding question and show that condition. */
  editRuleOf(trigger: string, card: IfThen): void;
  /** The card being filled in by clicking on the page (its key), a card with no question yet, and the refusal text under it. */
  picking?: string;
  fresh?: IfThen;
  ifMessage?: { id: string; key: string; text: string };
}

/** "Try it" answers kept while the panel is redrawn: card -> the answer being tried. */
const tried = new Map<string, string | boolean>();

const svgIcon = (d: string) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", "18"); s.setAttribute("height", "18"); s.setAttribute("aria-hidden", "true");
  s.innerHTML = `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  return s;
};
const TARGET = "M12 3v4M12 17v4M3 12h4M17 12h4M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z", CLOSE = "M6 6l12 12M18 6 6 18";

const trunc = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 2)}…` : s);

/** "is [ticked] [not ticked]", "is [A] [B] [any answer]", or "has any answer": the answers a rule listens to. */
function answerRow(q: Field | undefined, r: Rule, set: (next: Rule) => void, a: string): Node | "" {
  const btn = (text: string, on: boolean, click: () => void) => h("button", { type: "button", className: "ifc", "aria-pressed": String(on), onclick: click }, text);
  if (q?.kind === "check") return h("div", { className: "ifv" }, h("span", {}, "is"), btn("ticked", a === "ticked", () => set(tickedRule(q.id, true))), btn("not ticked", a === "unticked", () => set(tickedRule(q.id, false))));
  if (q && q.options?.length && hasOptions(q.kind))
    return h("div", { className: "ifv" }, h("span", {}, a === "isnot" ? "is not" : "is"), ...q.options.map(o => btn(o, a !== "any" && r.values.includes(o), () => set(toggleAnswer(r, q, o)))), btn("any answer", a === "any", () => set(anyAnswer(q.id))));
  return q ? h("div", { className: "ifv" }, h("span", {}, "has any answer")) : "";
}

function card(f: Field, key: Key, i: number, r: Rule, c: RulesCtx): HTMLElement {
  const q = c.t().sections.flatMap(s => s.fields).find(x => x.id === r.field);
  const set = (next: Rule) => c.edit(() => { f[key]![i] = next; });
  const lbl = (k: string) => `${k}, card ${i + 1}`;
  const vals = answerRow(q, r, set, ruleAnswers(r));
  const msg = c.message?.id === f.id && c.message.key === key && c.message.i === i ? c.message.text : "";
  const broken = brokenRule(c.t(), r);
  const warn = broken ? h("div", { className: "cv-warn", role: "alert" },
    h("span", {}, broken.kind === "missing" ? "This question no longer exists."
      : broken.gone.length === 1 ? `'${broken.gone[0]}' is no longer an answer of ${c.no(r.field)}` : `${broken.gone.map(g => `'${g}'`).join(" and ")} are no longer answers of ${c.no(r.field)}`),
    h("span", { className: "cv-inline" },
      ...(broken.kind === "answers" ? [h("button", { type: "button", className: "cv-small", onclick: () => set(fixBroken(c.t(), r)) }, "Remove that answer")] : []),
      h("button", { type: "button", className: "cv-small", onclick: () => c.toggleList(key, i) }, "Pick another"))) : "";
  const listed = c.open?.id === f.id && c.open.key === key && c.open.i === i;
  return h("div", { className: "ifcard", "data-hl": r.field, onmouseover: () => c.hover([r.field]), onmouseout: () => c.hover([]), onfocusin: () => c.hover([r.field]), onfocusout: () => c.hover([]) },
    h("div", { className: "ifr" }, h("b", { className: "ifw" }, "IF"),
      h("button", { type: "button", className: `rbchip${q ? "" : " empty"}`, "aria-expanded": String(listed), "aria-label": lbl("Question that decides this"), onclick: () => c.toggleList(key, i) },
        h("span", { className: "rbt" }, q ? h("b", { className: "num" }, c.no(q.id)) : "", q ? ` ${q.label}` : "Choose a question…")),
      h("button", { type: "button", className: "ib", title: "Pick on the page", "aria-label": lbl("Pick the question on the page"), onclick: () => c.pick(key, i) }, svgIcon(TARGET)),
      h("button", { type: "button", className: "ib cv-x", title: "Remove this if", "aria-label": lbl("Remove this if"), onclick: () => c.edit(() => {
        f[key]!.splice(i, 1);
        if (!f[key]!.length) delete f[key]; // requiredIf: back to Optional; activeIf: back to the default
      }) }, svgIcon(CLOSE))),
    listed ? questionList(f, key, i, c) : "",
    warn,
    vals,
    q && !broken ? tryIt(f, key, i, r, q, c) : "",
    msg ? h("div", { className: "err", role: "alert" }, msg) : "",
    h("div", { className: "ifr" }, h("b", { className: "ifw" }, "THEN"), h("span", { className: "ift" }, `${c.no(f.id)} ${f.label} ${key === "requiredIf" ? "is required" : "opens"}`)));
}

/** "Try it": pick an answer of the deciding question and read what this question would do. Only a read-out: nothing is changed. */
function tryIt(f: Field, key: Key, i: number, r: Rule, q: Field, c: RulesCtx): HTMLElement {
  const id = `${f.id}:${key}:${i}`, out = h("p", { className: "cv-try-out", "aria-live": "polite" });
  const choices: [string, string | boolean][] = q.kind === "check" ? [["ticked", true], ["not ticked", false]] : q.options?.length ? q.options.map(o => [o, o]) : [["has an answer", "x"]];
  const chips = choices.map(([name, v]) => h("button", { type: "button", className: "ifc", "aria-pressed": String(tried.get(id) === v),
    onclick: () => { if (tried.get(id) === v) tried.delete(id); else tried.set(id, v); paint(); } }, name));
  const paint = () => {
    chips.forEach((b, k) => b.setAttribute("aria-pressed", String(tried.get(id) === choices[k][1])));
    out.textContent = tryOutcome(f, r, tried.get(id), c.no(f.id));
  };
  paint();
  return h("details", { className: "cv-try" }, h("summary", {}, "Try it"), h("div", { className: "ifv" }, ...chips), out);
}

/** The searchable list of questions that can decide this one (a loop is refused with a message when chosen). */
function questionList(f: Field, key: Key, i: number, c: RulesCtx): HTMLElement {
  const t = c.t(), list = h("div", { className: "rbl", role: "listbox", "aria-label": "Questions" });
  const fill = (q: string) => {
    const items = allFields(t).filter(x => x.id !== f.id && (!q || [c.no(x.id), x.label, x.id].join(" ").toLowerCase().includes(q.toLowerCase())))
      .map(x => h("button", { type: "button", role: "option", className: wouldCycle(t, f.id, x.id) ? "bad" : "", onclick: () => c.choose(key, i, x.id) }, h("span", { className: "num" }, c.no(x.id)), h("span", { className: "rbt" }, x.label)));
    list.replaceChildren(...(items.length ? items : [h("div", { className: "note" }, "No question matches.")]));
  };
  fill("");
  const search = h("input", { type: "search", id: "cvIfSearch", "aria-label": "Search questions", placeholder: "Search questions", autocomplete: "off", oninput: (e: Event) => fill((e.target as HTMLInputElement).value) });
  requestAnimationFrame(() => search.focus());
  return h("div", { className: "rbd" }, search, list);
}

/** The two rule pickers under the Rules cards. "give": choose the questions that get a copy of this question's rules. "take": choose ONE question and see its rules before using them here. One undo step. */
function rulePicker(f: Field, c: RulesCtx, mode: "give" | "take", done: () => void): HTMLElement {
  const t = c.t(), at = locate(t, f.id), by = (id: string) => allFields(t).find(q => q.id === id), chosen = new Set<string>(), many = mode === "give";
  const list = h("div", { className: "rbl", role: "group", "aria-label": many ? "Questions to give these rules to" : "Questions to copy rules from" });
  let whole = false, q = "";
  const sum = h("p", { className: "cv-psum", "aria-live": "polite" });
  const warn = h("p", { className: "cv-warn", role: "status", hidden: true });
  const preview = h("p", { className: "rbs", "aria-live": "polite", hidden: true });
  const go = h("button", { type: "button", className: "primary", disabled: true }) as HTMLButtonElement;
  const has = (x: Field) => rulesOf(x).length > 0 || !!x.required;
  const sync = () => {
    const n = chosen.size;
    if (many) {
      sum.textContent = n === 1 ? "1 question selected" : `${n} questions selected`;
      go.textContent = n === 1 ? "Apply to 1 question" : `Apply to ${n} questions`;
      warn.hidden = ![...chosen].some(id => { const x = by(id); return x && has(x); });
      warn.textContent = "Their own rules will be replaced.";
    } else {
      const src = n ? by([...chosen][0]) : undefined;
      sum.textContent = src ? `${c.no(src.id)} ${src.label}` : "No question chosen";
      preview.hidden = !src;
      preview.replaceChildren(...(src ? renderSay(sayEffect(src), by, c.no, c.hover) : []));
      go.textContent = "Use these rules";
      warn.hidden = !src || !has(f);
      warn.textContent = "This question's own rules will be replaced.";
    }
    go.disabled = !n;
  };
  const fill = () => {
    const pool = (whole ? allFields(t) : t.sections[at?.si ?? 0]?.fields ?? []).filter(x => x.id !== f.id && (many || has(x)) && (!q || [c.no(x.id), x.label, x.id].join(" ").toLowerCase().includes(q.toLowerCase())));
    list.replaceChildren(...(pool.length ? pool.map(x => h("label", { className: "rdr" },
      h("input", { type: many ? "checkbox" : "radio", name: "cv-rp-" + mode, checked: chosen.has(x.id), onchange: (e: Event) => {
        if (!many) chosen.clear();
        if ((e.target as HTMLInputElement).checked) chosen.add(x.id); else chosen.delete(x.id);
        sync();
      } }), h("span", { className: "rbt" }, `${c.no(x.id)} ${x.label}`))) : [h("div", { className: "note" }, many ? "No question matches." : "No question with rules matches.")]));
  };
  fill(); sync();
  go.onclick = () => { if (many) c.applyTo([...chosen]); else c.copyFrom([...chosen][0]); done(); };
  return h("div", { className: "cv-picker", role: "group", "aria-label": many ? "Give these rules to other questions" : "Copy rules from another question" },
    h("strong", {}, many ? "Give these rules to:" : "Copy rules from:"),
    h("input", { type: "search", "aria-label": "Search questions", placeholder: "Search questions", autocomplete: "off", oninput: (e: Event) => { q = (e.target as HTMLInputElement).value; fill(); } }),
    h("label", { className: "cv-tick" }, h("input", { type: "checkbox", onchange: (e: Event) => { whole = (e.target as HTMLInputElement).checked; fill(); } }), h("span", {}, "Show questions from the whole form")),
    list, sum, preview, warn,
    h("div", { className: "cv-inline cv-pbtns" }, go, h("button", { type: "button", onclick: done }, "Cancel")));
}

/** Under the cards: "Use these rules on other questions…" and "Copy rules from another question…", each opening its picker in place. */
function ruleTools(f: Field, c: RulesCtx): HTMLElement {
  const slot = h("div", { className: "cv-pslot" });
  const open = (mode: "give" | "take") => slot.replaceChildren(rulePicker(f, c, mode, () => slot.replaceChildren()));
  return h("div", { className: "cv-ruletools" },
    h("div", { className: "cv-inline" },
      h("button", { type: "button", className: "cv-small", id: "cvGiveRules", disabled: (!rulesOf(f).length && !f.required), title: !rulesOf(f).length && !f.required ? "This question has no rules to give yet." : "", onclick: () => open("give") }, "Use these rules on other questions…"),
      h("button", { type: "button", className: "cv-small", id: "cvTakeRules", onclick: () => open("take") }, "Copy rules from another question…")),
    slot, c.note ? h("div", { className: "err", role: "alert" }, c.note) : "");
}

/** One IF -> THEN card on the deciding question `f`: the answers, the action, the questions it reaches (chips), and a read-back. */
function ifCard(f: Field, cd: IfThen, c: RulesCtx): HTMLElement {
  const t = c.t(), by = (id: string) => allFields(t).find(q => q.id === id), key = cardKey(cd), picking = c.picking === key;
  const msg = c.ifMessage?.id === f.id && c.ifMessage.key === key ? c.ifMessage.text : "";
  const chips = cd.targets.map(id => {
    const q = by(id);
    return h("button", { type: "button", className: "ifc ifchip", "aria-label": `Remove ${q?.label ?? id} from this condition`, title: "Remove from this condition", onclick: () => c.unlink(cd, id),
      onmouseover: () => c.hover([id]), onmouseout: () => c.hover([]), onfocus: () => c.hover([id]), onblur: () => c.hover([]) },
      h("b", { className: "num" }, c.no(id)), ` ${q?.label ?? id} `, svgIcon(CLOSE));
  });
  const then = h("select", { "aria-label": "What happens", onchange: (e: Event) => c.setThen(cd, (e.target as HTMLSelectElement).value as Then) },
    h("option", { value: "required", selected: cd.then === "required" }, "Make required"), h("option", { value: "opens", selected: cd.then === "opens" }, "Grey out until then"), h("option", { value: "shows", selected: cd.then === "shows" }, "Show / Hide"), h("option", { value: "fills", selected: cd.then === "fills" }, "Fill in with…"));
  const fill = cd.then === "fills" ? h("div", { className: "ifr" }, h("b", { className: "ifw" }, "WITH"),
    h("input", { type: "text", "aria-label": "Fill in with", value: String(cd.value ?? ""), placeholder: "the words to fill in", onchange: (e: Event) => c.setValue(cd, (e.target as HTMLInputElement).value) })) : "";
  return h("div", { className: "ifcard ifthen", "data-ifkey": key },
    h("div", { className: "ifr" }, h("b", { className: "ifw" }, "IF"), h("span", { className: "ift" }, h("b", { className: "num" }, c.no(f.id)), ` ${f.label}`)),
    answerRow(f, cd.rule, rule => c.setAnswers(cd, rule), ruleAnswers(cd.rule)),
    h("div", { className: "ifr" }, h("b", { className: "ifw" }, "THEN"), then), fill,
    h("div", { className: "ifchips" }, ...chips,
      h("button", { type: "button", className: "cv-small ifpick", "aria-pressed": String(picking), onclick: () => c.pickTargets(cd) },
        picking ? "Picking on the page…" : cd.targets.length ? "+ Pick more on the page" : "Click the questions it affects on the page")),
    msg ? h("div", { className: "err", role: "alert" }, msg) : "",
    h("p", { className: "rbs", "aria-live": "polite" }, ...renderSay(sayIfThen(cd), by, c.no, c.hover)),
    h("button", { type: "button", className: "cv-small", "aria-pressed": String(c.previewing === key), onclick: () => c.preview(cd) }, c.previewing === key ? "Back to the blank page" : "Show this on the page"),
    h("button", { type: "button", className: "cv-small", onclick: () => c.removeCard(cd) }, "Remove condition"));
}

/** "Conditions": what this question's answers do to other questions. */
function conditionsGroup(f: Field, c: RulesCtx): Node {
  const cards = conditionsOf(c.t(), f.id);
  const fresh = c.fresh && c.fresh.trigger === f.id && !cards.some(x => cardKey(x) === cardKey(c.fresh!)) ? c.fresh : undefined;
  return h("div", { className: "cv-field cv-conds" }, h("span", {}, "Conditions"),
    h("small", {}, "When this question has a certain answer, make other questions required, show or hide them, grey them out until then, or fill them in."),
    ...cards.map(x => ifCard(f, x, c)), ...(fresh ? [ifCard(f, fresh, c)] : []),
    h("button", { type: "button", className: "cv-small", id: "cvAddCond", onclick: () => c.pickTargets("new") }, "+ Add condition"));
}

/** A rule on this question, read only: it is changed on the question that decides it. */
function ruleLine(f: Field, key: Key, r: Rule, c: RulesCtx): HTMLElement {
  const q = c.t().sections.flatMap(s => s.fields).find(x => x.id === r.field);
  return h("div", { className: "ifline" },
    h("span", { className: "ift" }, `${key === "requiredIf" ? "Required if" : "Opens if"} `, ...renderSay(phrase(r), (id) => q?.id === id ? q : undefined, c.no, c.hover)),
    h("button", { type: "button", className: "cv-small", "aria-label": `Edit this condition on ${q?.label ?? r.field}`, onclick: () => c.editRuleOf(r.field, { trigger: r.field, rule: r, then: key === "requiredIf" ? "required" : "opens", targets: [f.id] }) }, "Edit"));
}

/** The Rules group: the radio choice, this question's rules (read only), the read-back, its own conditions, and "Answers here affect". */
export function rulesEditor(f: Field, c: RulesCtx): Node[] {
  const t = c.t(), by = (id: string) => allFields(t).find(q => q.id === id);
  const mode = modeOf(f);
  // "Only if..." is not chosen here: a rule is made on the question that decides it, so there is one place to change it
  const radio = (v: Mode, text: string, off = false) => h("label", { className: "rdr", ...(off ? { title: "Set on the question that decides it." } : {}) },
    h("input", { type: "radio", name: `cv-when-${f.id}`, value: v, checked: mode === v, disabled: off, onchange: () => c.edit(() => setMode(f, v, undefined)) }), text);
  const rules = (["requiredIf", "activeIf"] as const).flatMap(key => (f[key] ?? []).map((r, i) => brokenRule(t, r) ? card(f, key, i, r, c) : ruleLine(f, key, r, c)));
  const out: Node[] = [h("div", { className: "cv-field" }, h("span", { id: "cvWhenQ" }, "When must this be answered?"),
    h("div", { className: "rdo", role: "radiogroup", "aria-labelledby": "cvWhenQ" },
      radio("optional", "Optional"), radio("always", "Always required"), radio("when", "Only if…", true)),
    mode === "always" ? h("small", {}, "Marked * and outlined in red until answered.") : "",
    mode === "when" ? h("small", {}, "Set on the question that decides it.") : "")];
  if (rules.length) out.push(...rules);
  if (mode === "when") {
    const grey = greyOut(f);
    out.push(h("label", { className: "cv-tick" }, h("input", { type: "checkbox", checked: grey.on, disabled: !grey.enabled, onchange: (e: Event) => c.edit(() => setGreyOut(f, (e.target as HTMLInputElement).checked)) }),
      h("span", {}, "Grey it out until then")));
  }
  out.push(h("p", { className: "rbs", "aria-live": "polite" }, ...renderSay(sayEffect(f), by, c.no, c.hover)));
  out.push(conditionsGroup(f, c));
  out.push(ruleTools(f, c));
  const chips = dependentChips(t, f.id, c.no);
  if (chips.length)
    out.push(h("div", { className: "cv-field" }, h("span", {}, "Answers here affect:"),
      h("div", { className: "dchips" }, ...chips.map(d => h("button", { type: "button", className: "dchip", "data-id": d.id, onclick: () => c.select(d.id),
        onmouseover: () => c.hover([d.id]), onmouseout: () => c.hover([]), onfocus: () => c.hover([d.id]), onblur: () => c.hover([]) }, d.text)))));
  return out;
}

// ---- the pop-up that adds an "if" on the page

export type Effect = "required" | "opens";

/** The pop-up for an "if" on `trigger`, for question `target`. `done` gets the rule and what it does. `blocked`: why this question cannot decide it (Add stays off). */
export function conditionPopup(trigger: Field, target: Field, no: string, done: (rule: Rule, effect: Effect) => void, cancel: () => void, blocked?: string): HTMLElement {
  let values: string[] = trigger.kind === "check" ? ["true"] : trigger.options?.length ? [trigger.options[0]] : [""];
  let any = !trigger.options?.length && trigger.kind !== "check";
  let effect: Effect = "required";
  const add = h("button", { type: "button", className: "primary", disabled: !!blocked }, "Add this if");

  const choices = trigger.kind === "check"
    ? choiceRow([["Ticked", "true"], ["Not ticked", "false"]], v => { values = [v]; }, "true")
    : hasOptions(trigger.kind)
      ? h("div", { className: "cv-chips", role: "group", "aria-label": "Options" },
        ...[...(trigger.options ?? []).map(o => [o, o] as const), ["Any answer", ""] as const].map(([name, v], i) => {
          const b = h("button", { type: "button", "aria-pressed": String(i === 0) }, name);
          b.onclick = () => {
            const chips = [...b.parentElement!.querySelectorAll("button")];
            if (v === "") { any = true; chips.forEach(c => c.setAttribute("aria-pressed", String(c === b))); }
            else {
              any = false;
              chips.at(-1)!.setAttribute("aria-pressed", "false");
              b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
            }
            values = chips.filter(c => c.getAttribute("aria-pressed") === "true" && c !== chips.at(-1)).map(c => c.textContent!);
            add.disabled = !!blocked || (!any && !values.length);
          };
          return b;
        }))
      : h("p", { className: "cv-lead" }, "When it has any answer.");

  add.onclick = () => done(any ? anyAnswer(trigger.id) : { field: trigger.id, values }, effect);
  return h("div", { className: "cv-pop", role: "dialog", "aria-label": "Add an if" },
    h("p", { className: "cv-pop-title" }, `If ${no} ${trunc(trigger.label, 60)}`),
    choices,
    h("p", { className: "cv-pop-sub" }, `then "${trunc(target.label, 40)}"`),
    choiceRow([["is required", "required"], ["only opens", "opens"]], v => { effect = v as Effect; }, "required"),
    ...(blocked ? [h("p", { className: "err", role: "alert" }, blocked)] : []),
    h("div", { className: "cv-pop-actions" }, h("button", { type: "button", onclick: cancel }, "Cancel"), add),
  );
}

/** A row of buttons, one pressed. */
function choiceRow(choices: [string, string][], set: (v: string) => void, start: string) {
  const row = h("div", { className: "cv-seg", role: "radiogroup" });
  for (const [name, v] of choices) {
    const b = h("button", { type: "button", role: "radio", "aria-checked": String(v === start) }, name);
    b.onclick = () => { row.querySelectorAll("button").forEach(x => x.setAttribute("aria-checked", String(x === b))); set(v); };
    row.append(b);
  }
  return row;
}


// ===== from src/canvas/if-then.ts ===============================================================================

// IF -> THEN: the rules grouped by the question that decides them. A view over the same data: the rule stays on the THEN question as
// requiredIf ("Make required") or activeIf ("Grey out until then"), so the PDF, the QR code, changes files and Fill online need nothing new.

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

/** "If 94.1 is ticked, 94.2 must be completed." */
export function sayIfThen(c: IfThen): Part[] {
  const many = c.targets.length > 1;
  if (!c.targets.length) return ["Click, on the page, the questions this affects."];
  const list: Part[] = c.targets.flatMap((id, i) => [...(i ? [i === c.targets.length - 1 ? " and " : ", "] : []), { q: id }]);
  const effect = c.then === "fills" ? `${many ? "are" : "is"} filled in with "${String(c.value ?? "")}" (once; the person can change it)` : c.then === "required" ? "must be completed" : c.then === "shows" ? `${many ? "show" : "shows"} (hidden until then)` : `${many ? "open" : "opens"} (greyed out until then)`;
  return ["If ", ...phrase(c.rule), ", ", ...list, ` ${effect}.`];
}


// ===== from src/canvas/review.ts ================================================================================

// DESIGN REVIEW: plain rules that look over a form and its layout, and say what to fix. No guessing:
//   problems  what lc-form's build would refuse (build.py check_form), so the form file wouldn't build
//   tips      what makes a form harder to read or fill in: logic that runs backwards, the wrong kind of choice,
//             a half-empty page, uneven rows. Most come with a one-click fix.

export interface Issue {
  level: "problem" | "tip";
  si: number;          // the section it is about
  id?: string;         // the question, if it is about one
  say: string;
  fix?: { label: string; apply: (t: Template) => void };
  block?: string;      // the design block it is about (its id), or
  logo?: boolean;      // the header logo
}

const SIGNOFF_SECTION = { title: "Authorised Signature(s)", signoff: true, fields: [{ id: "signatory_name", label: "Name of authorised signatory", kind: "text" as const, half: true, max: 35 }] };
const short = (s: string) => (s.length > 48 ? `${s.slice(0, 45)}…` : s);

export function review(t: Template, laid?: Laid): Issue[] {
  const out: Issue[] = [];
  const problem = (si: number, say: string, id?: string, fix?: Issue["fix"], on?: Pick<Issue, "block" | "logo">) => out.push({ level: "problem", si, id, say, fix, ...on });
  const tip = (si: number, say: string, id?: string, fix?: Issue["fix"], on?: Pick<Issue, "block" | "logo">) => out.push({ level: "tip", si, id, say, fix, ...on });
  const fields = allFields(t), byId = new Map(fields.map(f => [f.id, f]));
  const no = (id: string) => { const at = locate(t, id); return at ? `${at.si + 1}.${at.qi + 1}` : id; };

  // ---- problems: what build.py's check_form refuses
  const seen = new Set<string>();
  t.sections.forEach((s, si) => {
    if (!s.title.trim()) problem(si, `Section ${si + 1} has no title.`);
    if (!s.fields.length) problem(si, `"${s.title}" has no questions. Add one, or delete the section.`, undefined,
      { label: "Delete section", apply: f => { f.sections.splice(si, 1); } });
    if ((s.width === "half" || s.span) && s.signoff) problem(si, `"${s.title}" has signature lines, so it needs the whole width.`, undefined,
      { label: "Make it auto width", apply: f => { delete f.sections[si].width; delete f.sections[si].span; } });
    const later = followerIds(s.fields);
    for (const q of s.fields) {
      if (!/^[A-Za-z_]\w*$/.test(q.id) || q.id.startsWith("__")) problem(si, `${no(q.id)}: the key "${q.id}" may only have letters, digits and _ (not starting with a digit).`, q.id);
      if (seen.has(q.id)) problem(si, `${no(q.id)}: the key "${q.id}" is used twice. Every key must be different.`, q.id);
      seen.add(q.id);
      if (!q.label.trim() && !q.ask?.trim() && !later.has(q.id)) problem(si, `${no(q.id)} has no wording.`, q.id); // (not a later line of a box with lines: the box's first line has the words; nor a question whose words are switched off: `ask` keeps its name)
      if (hasOptions(q.kind) && !q.options?.length) problem(si, `${no(q.id)} "${short(q.label)}" needs its options.`, q.id);
      if (q.format && !(q.format in FORMATS)) problem(si, `${no(q.id)}: unknown answer format "${q.format}".`, q.id);
      if (q.min && q.max && q.min > q.max) problem(si, `${no(q.id)}: "Fewest characters" (${q.min}) is more than "Most characters" (${q.max}).`, q.id, { label: "Remove the fewest", apply: f => { delete locate(f, q.id)!.field.min; } });
      if (q.currency !== undefined) {
        const c = byId.get(q.currency);
        if (!c || c === q || q.kind !== "text") problem(si, `${no(q.id)}: "Validate as currency amount" names a currency question that is not there.`, q.id, { label: "Switch it off", apply: f => { delete locate(f, q.id)!.field.currency; } });
        else if (q.format && q.format !== "amount") problem(si, `${no(q.id)}: a currency amount cannot also have the format "${q.format}".`, q.id, { label: "Switch it off", apply: f => { delete locate(f, q.id)!.field.currency; } });
      }
      if (q.optionsBy) {
        const p = byId.get(q.optionsBy.field), drop = { label: "Remove \"Choices depend on\"", apply: (f: Template) => { delete locate(f, q.id)!.field.optionsBy; } };
        if (q.kind !== "select") problem(si, `${no(q.id)}: only a drop-down can have "Choices depend on".`, q.id, drop);
        else if (!p || p === q || !(p.kind === "select" || p.kind === "radio")) problem(si, `${no(q.id)} "${short(q.label)}": its choices depend on a question that is not there (or not a drop-down or pick-one).`, q.id, drop);
        else {
          const row = Object.keys(q.optionsBy.lists).find(k => p.options && !p.options.includes(k));
          if (row !== undefined) problem(si, `${no(q.id)} "${short(q.label)}": the row "${row}" is not one of ${no(p.id)}'s options.`, q.id, { label: "Remove that row", apply: f => { delete locate(f, q.id)!.field.optionsBy!.lists[row]; } });
          for (const [k, list] of Object.entries(q.optionsBy.lists)) if (!list.length) tip(si, `${no(q.id)} "${short(q.label)}": when ${no(p.id)} is "${k}" there are no choices.`, q.id);
        }
      }
      for (const key of ["requiredIf", "activeIf"] as const) {
        q[key]?.forEach((r, ri) => {
          const other = byId.get(r.field);
          const drop = { label: "Remove this condition", apply: (f: Template) => { const x = locate(f, q.id)?.field; x?.[key]?.splice(ri, 1); if (x && !x[key]?.length && key === "requiredIf") delete x[key]; } };
          if (!other) return problem(si, `${no(q.id)} waits for a question that no longer exists ("${r.field}").`, q.id, drop);
          const bad = other.options && !r.not ? r.values.find(v => !other.options!.includes(v)) : undefined;
          if (bad !== undefined) problem(si, `${no(q.id)} waits for ${no(other.id)} to be "${bad}", which is not one of its options.`, q.id, drop);
        });
      }
    }
  });
  // a picture the browser doesn't hold (its hash is not in the store): the form would show a grey box
  const gone = "Image not found – replace or remove it";
  if (t.logo && !hasImage(t.logo.img)) problem(0, `The header logo: ${gone}`, undefined, { label: "Remove the logo", apply: f => { delete f.logo; } }, { logo: true });
  t.sections.forEach((s, si) => s.blocks?.forEach(b => {
    if (b.type === "image" && !hasImage(b.img)) problem(si, `A picture in "${s.title}": ${gone}`, undefined, { label: "Remove the picture", apply: f => { f.sections[si].blocks = f.sections[si].blocks?.filter(x => x.id !== b.id); if (!f.sections[si].blocks?.length) delete f.sections[si].blocks; } }, { block: b.id });
  }));
  for (const note of readNotes(t)) problem(0, `Not accepted when the form was read: ${note}.`);
  t.checks?.forEach((c, ci) => {
    for (const id of [c.a, "b" in c ? c.b : undefined]) if (id && id !== TODAY && !byId.has(id))
      problem(0, `A check across answers names "${id}", which no question has.`, undefined, { label: "Remove the check", apply: f => { f.checks?.splice(ci, 1); } });
  });

  // ---- tips: reading and filling in
  t.sections.forEach((s, si) => s.fields.forEach((q, qi) => {
    // a condition on a question further down: the person meets the follow-up before what switches it on
    const later = rulesOf(q).map(r => locate(t, r.field)).find(at => at && (at.si > si || (at.si === si && at.qi > qi)));
    if (later) tip(si, `${no(q.id)} "${short(q.label)}" depends on ${no(later.field.id)}, which comes after it. Put follow-ups under what switches them on.`, q.id,
      { label: "Move it under", apply: f => moveUnder(f, q.id, later.field.id) });

    if (q.kind === "select" && q.options && q.options.length <= 3 && q.options.every(o => o.length <= 30))
      tip(si, `${no(q.id)} "${short(q.label)}" is a drop-down with ${q.options.length} options. Pick-one shows them all at a glance.`, q.id,
        { label: "Make it pick-one", apply: f => { locate(f, q.id)!.field.kind = "radio"; } });
    if (q.kind === "radio" && q.options && q.options.length >= 8)
      tip(si, `${no(q.id)} "${short(q.label)}" has ${q.options.length} options to pick from. A drop-down is tidier.`, q.id,
        { label: "Make it a drop-down", apply: f => { locate(f, q.id)!.field.kind = "select"; } });
    if (q.label.length > 90 && (q.kind === "text" || q.kind === "date" || q.kind === "select"))
      tip(si, `${no(q.id)}'s wording is ${q.label.length} characters, so its label sits above the box. Shorten it, or move the explanation into the section's note.`, q.id);
    if (q.kind === "check" && dependents(t, q.id).length === 0 && /:\s*$/.test(q.label))
      tip(si, `${no(q.id)} "${short(q.label)}" ends with ":" but nothing depends on it. Add the follow-up question, or drop the colon.`, q.id);
  }));

  if (t.logo && !t.logo.alt.trim()) tip(0, "The header logo has no description. Add one for people who use a screen reader.", undefined, undefined, { logo: true });
  t.sections.forEach((s, si) => s.blocks?.forEach(b => {
    if (b.type === "image" && !b.alt.trim()) tip(si, `A picture in "${s.title}" has no description. Add one for people who use a screen reader.`, undefined, undefined, { block: b.id });
  }));

  if (t.sections.length && !t.sections.some(s => s.signoff))
    tip(t.sections.length - 1, "The form has no signature block. Applications are usually signed.", undefined,
      { label: "Add a signature section", apply: f => { f.sections.push(structuredClone(SIGNOFF_SECTION)); } });

  if (laid) layoutTips(t, laid, tip, no);
  return out;
}

/** Tips that need to know where things landed. */
function layoutTips(t: Template, laid: Laid, tip: (si: number, say: string, id?: string, fix?: Issue["fix"]) => void, no: (id: string) => string) {
  // rows sized by hand that leave part of the row empty
  for (const row of laid.rows) {
    const qs = row.ids.map(id => locate(t, id)?.field).filter((f): f is Field => !!f);
    if (!qs.length || !qs.every(q => q.cols) || qs.some(q => q.kind === "check")) continue;
    const used = row.cols.reduce((a, b) => a + b, 0), gap = row.of - used;
    if (gap >= 2 && row.ids.length > 1) {
      const last = qs[qs.length - 1];
      tip(row.si, `A row in "${t.sections[row.si].title}" leaves ${gap} of ${row.of} columns empty. Widen ${no(last.id)} to close the gap.`, last.id,
        { label: "Fill the row", apply: f => { const x = locate(f, last.id)!.field; x.cols = (x.cols ?? 0) + gap; } });
    }
  }

  // a page that ends early: the next section was pushed over
  for (let p = 0; p < laid.lastQuestionPage; p++) {
    const onPage = laid.sections.filter(s => s.page === p);
    if (!onPage.length) continue;
    const lowest = Math.min(...onPage.map(s => s.y)), blank = lowest - BOTTOM;
    if (blank < (H - 80) * 0.22) continue;
    const next = laid.sections.find(s => s.page === p + 1);
    const sec = next ? t.sections[next.si] : undefined;
    const cm = (blank / 72 * 2.54).toFixed(1);
    if (sec?.new_page) tip(next!.si, `Page ${p + 1} ends with ${cm} cm blank because "${sec.title}" starts a new page.`, undefined,
      { label: "Let it follow on", apply: f => { delete f.sections[next!.si].new_page; } });
    else if (sec) tip(next!.si, `Page ${p + 1} ends with ${cm} cm blank: "${sec.title}" doesn't fit under it${sec.signoff || sec.bankOnly ? " and is kept whole" : ""}. Moving a shorter section up, or trimming paragraph boxes, fills the page.`);
  }

  // two half sections side by side, one much taller: the short one ends in an empty box
  for (let si = 0; si + 1 < t.sections.length; si++) {
    const [a, b] = [t.sections[si], t.sections[si + 1]];
    if (a.width !== "half" || b.width !== "half") continue;
    const content = (i: number) => {
      const qs = laid.questions.filter(q => q.si === i);
      const box = laid.sections.find(s => s.si === i);
      return qs.length && box ? box.y + box.h - Math.min(...qs.map(q => q.y)) : 0;
    };
    const [ha, hb] = [content(si), content(si + 1)];
    if (Math.min(ha, hb) < 0.45 * Math.max(ha, hb))
      tip(si, `"${a.title}" and "${b.title}" are set side by side, but one is less than half the other's height, leaving an empty box.`, undefined,
        { label: "Let the layout decide", apply: f => { delete f.sections[si].width; delete f.sections[si + 1].width; } });
  }
}

/** Moves a question to just after its trigger and the trigger's other follow-ups. */
function moveUnder(t: Template, id: string, trigger: string) {
  const at = locate(t, trigger);
  if (!at) return;
  const fields = t.sections[at.si].fields;
  let qi = at.qi + 1;
  while (qi < fields.length && fields[qi].id !== id && rulesOf(fields[qi]).some(r => r.field === trigger)) qi++;
  moveField(t, id, at.si, qi);
}
