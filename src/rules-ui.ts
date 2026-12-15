// THE RULES IN WORDS: conditions (when a question is mandatory or applies), the if-then builder, and the design review.
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/canvas/conditions.ts           RULES IN PLAIN WORDS: "When must this be answered?", the IF / THEN cards in the inspector,
//   src/canvas/if-then.ts              IF -> THEN: the rules grouped by the question that decides them. A view over the same data
//   src/canvas/review.ts               DESIGN REVIEW: plain rules that look over a form and its layout, and say what to fix. No g

import { h } from "./dom";
import { TODAY, DATE_OPS, activeRules, isActive, isRequired, hasOptions, FORMATS, choicesOf, allFields, followerIds, locate, rulesOf, wouldCycle, dependents, moveField, type Check, type DateOp, type Field, type Rule, type SetRule, type Template, type Values } from "./model";
import { BOTTOM, H, type Laid } from "./layout";
import { READ_NOTES, hasImage } from "./storage";
import { REPEAT_CAPTION_MAX, REPEAT_COLS, REPEAT_MAX, type Repeat } from "./model";
import { canRepeat, groupOf, rowKeys } from "./repeat";
const ANOTHER_MAX = 10; // "Add another": the question and up to 9 copies
import { readAttach } from "./attach";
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


const trunc = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 2)}…` : s);

/** "is [ticked] [not ticked]", "is [A] [B] [any answer]", or "has any answer": the answers a rule listens to. */
function answerRow(q: Field | undefined, r: Rule, set: (next: Rule) => void, a: string): Node | "" {
  const btn = (text: string, on: boolean, click: () => void) => h("button", { type: "button", className: "ifc", "aria-pressed": String(on), onclick: click }, text);
  if (q?.kind === "check") return h("div", { className: "ifv" }, h("span", {}, "is"), btn("ticked", a === "ticked", () => set(tickedRule(q.id, true))), btn("not ticked", a === "unticked", () => set(tickedRule(q.id, false))));
  if (q && q.options?.length && hasOptions(q.kind))
    return h("div", { className: "ifv" }, h("span", {}, a === "isnot" ? "is not" : "is"), ...q.options.map(o => btn(o, a !== "any" && r.values.includes(o), () => set(toggleAnswer(r, q, o)))), btn("any answer", a === "any", () => set(anyAnswer(q.id))));
  return q ? h("div", { className: "ifv" }, h("span", {}, "has any answer")) : "";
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

// ---- the "Rules & checks" tab: every rule on one question as a plain sentence, and one "+ Add rule" button.
// A VIEW AND AN EDITOR over the same data the old scattered controls wrote (required, requiredIf, showIf, activeIf, set, default, optionsBy, min, max, format, swiftSet,
// currency, decimals, needs, with / total, oneOf, and the form's checks): nothing new is stored, so the PDF, the QR code, the changes files and Fill need nothing new.

/** What the tab needs from the canvas. */
export interface RulesCtx {
  /** "+ Add a drop-down that depends on this" (for the selected question). */
  addChild(): void;
  /** "Customer can add more rows" saved on section `si`, or taken off (undefined): one undo step; a hand-placed card makes (or gives back) the room for the rows. */
  setRepeat(si: number, g: Repeat | undefined, another?: boolean): void;
  t(): Template;
  /** The form's starting answers (a question's default answer is one of them). */
  values(): Values;
  no(id: string): string;
  /** One undo step: `change` mutates the form (the same object `t()` returns). */
  edit(change: () => void): void;
  /** Draws the panel again (a draft changed shape; what was typed is kept in the draft). */
  redraw(): void;
  hover(ids: string[]): void;
  select(id: string): void;
  /** Base or a country version: the changes file cannot hold a format (nor a default answer), and the form's checks are lc-form's. */
  formatOff: boolean;
  recorded: boolean;
  checksOff: boolean;
  setDefault(v: string | boolean | undefined): void;
  /** "Show on the page": the canvas draws the form as if the deciding answer were chosen; again to go back. */
  preview(rule: Rule): void;
  previewing?: string;
  /** Apply this question's rules to other questions (one undo step), or take another question's rules for this one; the note says what was refused. */
  applyTo(ids: string[]): void;
  copyFrom(id: string): void;
  note?: string;
}

export type RuleKind = "required" | "show" | "lock" | "cascade" | "fill" | "default" | "length" | "chars" | "currency" | "dates" | "bic" | "oneof" | "share" | "first" | "repeat" | "another";
/** One rule on a question, as a sentence card. `key` names it (a kind and, for a list, its place); `at` is its place in the question's list (or the form's checks). */
interface Card { key: string; kind: RuleKind; at?: number; say: Part[]; sub?: string; table?: Node; rule?: Rule; fix?: () => void; why?: string; edit?: boolean; goto?: string; remove?: () => void }

const CHAR_SAY: Record<string, string> = { number: "Numbers only", letters: "Letters only (A-Z)", alnum: "Letters and numbers only (A-Z, 0-9)", phone: "Phone number format", account: "Account number format", cif: "C.I.F.: 7 digits", ref12: "Reference: 12 digits", fx8: "FX contract: 8 digits", fx2: "FX sequence: 2 digits", amount: "Amount: digits and a decimal point" };
const SWIFT_CHARS = "swiftchars";
const OP_SAY: Record<string, string> = { ...DATE_OPS };
const shown = (v: string | boolean | undefined) => (v === true ? "ticked" : v === false ? "not ticked" : `'${clip(String(v ?? ""))}'`);
const textish = (f: Field) => f.kind === "text" || f.kind === "long";

/** Every rule on `f`, in the order a person reads them. */
function cardsOf(f: Field, c: RulesCtx): Card[] {
  const t = c.t(), out: Card[] = [], grey = greyOut(f);
  const when = (rs: Rule[]): Part[] => rs.flatMap((r, i) => [...(i ? [" or "] : []), ...phrase(r)]);
  const drop = (key: "requiredIf" | "showIf" | "activeIf", i: number) => () => c.edit(() => { f[key]!.splice(i, 1); if (!f[key]!.length) delete f[key]; });
  const listed = (key: "requiredIf" | "showIf" | "activeIf", kind: RuleKind, lead: string) => (f[key] ?? []).forEach((r, i) => out.push({
    key: `${kind}:${i}`, kind, at: i, edit: true, rule: r, remove: drop(key, i),
    say: [lead, ...phrase(r), ...(key === "requiredIf" && !r.not && grey.on ? [", locked until then"] : [])],
    ...(brokenRule(t, r) ? { fix: () => c.edit(() => { f[key]![i] = fixBroken(t, r); }), why: brokenRule(t, r)!.kind === "missing" ? "This question no longer exists." : `'${(brokenRule(t, r) as { gone: string[] }).gone.join("' and '")}' ${(brokenRule(t, r) as { gone: string[] }).gone.length > 1 ? "are" : "is"} no longer an answer of ${c.no(r.field)}.` } : {}),
  }));
  const rg = groupOf(t, f.id);
  if (rg?.g.another || rg?.g.addBtn) out.push({ key: "another", kind: "another", edit: true, say: [`Customer can add another of this question: up to ${rg.g.max} in all`], sub: "A + button next to it adds a copy under the last one; each added copy has a - button. The + is moved and resized on the page (on a flowing form the layout places it).", remove: () => c.setRepeat(rg.si, undefined) });
  else if (rg) out.push({ key: "repeat", kind: "repeat", edit: true, say: [`Customer can add rows: up to ${rg.g.max} (${rg.g.max - 1} more lines of ${rg.g.cols.length} field${rg.g.cols.length === 1 ? "" : "s"})`], sub: `${rg.g.min} shown at the start. The buttons add a row and delete a row.`, remove: () => c.setRepeat(rg.si, undefined) });
  if (f.required) out.push({ key: "required:always", kind: "required", edit: true, say: ["Required always"], remove: () => c.edit(() => { delete f.required; }) });
  listed("requiredIf", "required", "Required when ");
  listed("showIf", "show", "Shown only when ");
  listed("activeIf", "lock", "Locked until ");
  if (f.optionsBy) {
    const by = f.optionsBy, p = allFields(t).find(q => q.id === by.field), n = Object.keys(by.lists).length;
    out.push({ key: "cascade", kind: "cascade", edit: true, say: ["Choices depend on ", { q: by.field }, `: ${n} ${n === 1 ? "answer" : "answers"} set`], remove: () => c.edit(() => { delete f.optionsBy; }),
      ...(p ? {} : { why: `The question it depended on (${by.field}) is no longer a drop-down or pick-one.` }),
      table: p ? mapping(f, c) : undefined });
  }
  (f.set ?? []).forEach((s, i) => out.push({ key: `fill:${i}`, kind: "fill", at: i, edit: true, rule: s.when[0], say: s.from ? ["Filled in with the answer to ", { q: s.from }, ...(s.when.length ? [" when ", ...when(s.when)] : [", always"]), " (locked)"] : ["Filled in with ", shown(s.value), " when ", ...when(s.when)],
    remove: () => c.edit(() => { f.set!.splice(i, 1); if (!f.set!.length) delete f.set; }),
    ...(s.when[0] && brokenRule(t, s.when[0]) ? { fix: () => c.edit(() => { s.when[0] = fixBroken(t, s.when[0]); }), why: "One of the answers it listens to is gone." } : {}) }));
  const dv = c.values()[f.id];
  if (dv !== undefined && dv !== "" && dv !== false && !Array.isArray(dv)) out.push({ key: "default", kind: "default", edit: !c.recorded, say: dv === true ? ["Starts ticked"] : ["Starts with: ", shown(dv)], ...(c.recorded ? {} : { remove: () => c.setDefault(undefined) }) });
  if (f.min || f.max) out.push({ key: "length", kind: "length", edit: true, say: [f.min && f.max ? `At least ${f.min}, at most ${f.max} characters` : f.max ? `At most ${f.max} characters` : `At least ${f.min} characters`], remove: () => c.edit(() => { delete f.min; delete f.max; }) });
  if (f.format && f.format !== "swift" && !(f.format === "amount" && f.currency !== undefined)) out.push({ key: "chars:format", kind: "chars", edit: !c.formatOff, say: [CHAR_SAY[f.format] ?? f.format], ...(c.formatOff ? {} : { remove: () => c.edit(() => { delete f.format; }) }) });
  if (f.swiftSet) out.push({ key: "chars:swift", kind: "chars", edit: true, say: ["Only SWIFT characters"], remove: () => c.edit(() => { delete f.swiftSet; }) });
  if (f.format === "swift") out.push({ key: "bic", kind: "bic", say: ["SWIFT BIC format"], ...(c.formatOff ? {} : { remove: () => c.edit(() => { delete f.format; }) }) });
  if (f.currency !== undefined) out.push({ key: "currency", kind: "currency", edit: true, say: ["Amount: decimals follow ", { q: f.currency }], remove: () => c.edit(() => { delete f.currency; }) });
  else if (f.decimals !== undefined) out.push({ key: "currency", kind: "currency", edit: true, say: [`Amount: ${f.decimals} decimal${f.decimals === 1 ? "" : "s"} shown`], remove: () => c.edit(() => { delete f.decimals; }) });
  (t.checks ?? []).forEach((ck, i) => {
    const mine = ck.a === f.id, other = (ck.t === "order" || ck.t === "cmp" || ck.t === "lengths") && ck.b === f.id;
    if (!mine && !other) return;
    const op = ck.t === "order" ? (ck.s ? "after" : "on or after") : ck.t === "cmp" ? OP_SAY[ck.op] : "";
    const say: Part[] = ck.t === "range" ? [`Must be from ${ck.lo} to ${ck.hi}`] : ck.t === "lengths" ? (mine ? ["Length depends on the currency ", { q: ck.b }] : [{ q: ck.a }, " has a length set for this currency"])
      : mine ? ["Must be ", op, " ", ...(ck.b === TODAY ? ["today"] : [{ q: ck.b } as Part])] : [{ q: ck.a }, ` must be ${op} this date`];
    out.push({ key: `dates:${i}`, kind: "dates", at: i, say, sub: `Otherwise: "${ck.m}"`, edit: mine && (ck.t === "order" || ck.t === "cmp") && !c.checksOff, goto: mine ? undefined : ck.a,
      ...(c.checksOff ? {} : { remove: () => c.edit(() => { t.checks!.splice(i, 1); if (!t.checks!.length) delete t.checks; }) }) });
  });
  if (f.oneOf?.length) out.push({ key: "oneof", kind: "oneof", edit: true, say: ["At least one of ", ...f.oneOf.flatMap((id, i) => [...(i ? [", "] : []), { q: id } as Part])], remove: () => c.edit(() => setOneOf(t, f, undefined)) });
  if (f.with) out.push({ key: "share", kind: "share", edit: true, say: [`Shares a ${f.total ?? 65}-character limit with `, { q: f.with }], remove: () => c.edit(() => { delete f.with; delete f.total; }) });
  if (f.needs) out.push({ key: "first", kind: "first", edit: true, say: ["Answer ", { q: f.needs }, " first"], remove: () => c.edit(() => { delete f.needs; }) });
  return out;
}

/** "At least one of": the members all carry the same list (this question first), as lc-form's files have it; `ids` undefined: the group is dissolved. */
function setOneOf(t: Template, f: Field, ids: string[] | undefined) {
  const same = (g: Field) => JSON.stringify(g.oneOf) === JSON.stringify(f.oneOf);
  for (const id of f.oneOf ?? []) { const g = allFields(t).find(x => x.id === id); if (g && g !== f && same(g)) delete g.oneOf; }
  delete f.oneOf;
  if (!ids) return;
  const all = [f.id, ...ids];
  for (const id of all) { const g = allFields(t).find(x => x.id === id); if (g) g.oneOf = [...all]; }
}

/** The rules of a question as plain sentences ("Required when 2.1 Back-to-back is ticked"): the badge on the page, and its hover. */
export function ruleSentences(f: Field, c: RulesCtx): string[] {
  const by = (id: string) => allFields(c.t()).find(q => q.id === id);
  return cardsOf(f, c).map(k => k.say.map(p => (typeof p === "string" ? p : `${c.no(p.q)}${by(p.q)?.label.trim() ? ` ${clip(by(p.q)!.label.trim())}` : ""}`)).join("") + (k.sub ? `. ${k.sub}` : ""));
}

// ---- the mapping: one block per choice of the parent, each with the child's list for it (on the parent's tab and on the child's)

const lines = (v: string) => v.split("\n").map(x => x.trim()).filter(Boolean);
const countSay = (n: number) => (n ? `${n} choice${n === 1 ? "" : "s"}` : "empty: shows its own list");
const peek: Record<string, string> = {}; // child id -> the parent choice "preview as" shows

/** The mapping editor of drop-down `child`: a block per choice of its parent (in the parent's order), "choices, one per line", a count, and a preview of what it would offer. Each box is saved when left. */
function mapping(child: Field, c: RulesCtx): HTMLElement {
  const by = child.optionsBy!, p = allFields(c.t()).find(q => q.id === by.field);
  if (!p) return h("p", { className: "cv-warn" }, "The question it depends on is gone.");
  const blocks = (p.options ?? []).map(o => {
    const n = by.lists[o]?.length ?? 0, count = h("span", { className: "rt-count", "aria-live": "polite" }, countSay(n));
    const ta = h("textarea", { rows: 3, "aria-label": `${child.label}: choices when ${p.label} is ${o}`, placeholder: "choices, one per line", value: (by.lists[o] ?? []).join("\n"),
      oninput: (e: Event) => { count.textContent = countSay(lines((e.target as HTMLTextAreaElement).value).length); },
      onchange: (e: Event) => c.edit(() => { const l = lines((e.target as HTMLTextAreaElement).value); if (l.length) by.lists[o] = l; else delete by.lists[o]; }) });
    return h("div", { className: "rt-block" }, h("div", { className: "rt-bh" }, h("strong", {}, o), count), ta,
      child.options?.length ? h("button", { type: "button", className: "cv-small", "aria-label": `Copy the current list into the box for ${o}`, onclick: () => { ta.value = child.options!.join("\n"); ta.dispatchEvent(new Event("input")); ta.dispatchEvent(new Event("change")); } }, "Copy the current list") : "");
  });
  const stale = Object.keys(by.lists).filter(a => !(p.options ?? []).includes(a));
  const at = peek[child.id] ?? "", offer = choicesOf({ options: child.options, optionsBy: by }, at ? { [p.id]: at } : {});
  return h("div", { className: "rt-rows", role: "group", "aria-label": `Choices of ${child.label} for each choice of ${p.label}` },
    ...blocks,
    ...(stale.length ? [h("p", { className: "cv-warn", role: "status" }, `Lists for choices ${p.label} no longer has: ${stale.join(", ")}. `, h("button", { type: "button", className: "cv-small", onclick: () => c.edit(() => { for (const a of stale) delete by.lists[a]; }) }, "Drop them"))] : []),
    h("small", {}, `Fallback: with no answer yet, or a choice with an empty box, it shows its own list (${child.options?.length ? countSay(child.options.length) : "none"}).`),
    h("label", { className: "rt-peek" }, h("span", {}, "Preview as:"), h("select", { "aria-label": "Preview as this choice", onchange: (e: Event) => { peek[child.id] = (e.target as HTMLSelectElement).value; c.redraw(); } },
      h("option", { value: "" }, "(no answer)"), ...(p.options ?? []).map(o => h("option", { value: o, selected: o === at }, o)))),
    h("small", { className: "rt-offer", "aria-live": "polite" }, `It would offer: ${offer.length ? offer.join(", ") : "nothing"}`));
}

/** On a drop-down or pick-one: the drop-downs that depend on it (each with its mapping), "make another one depend on this", and "+ Add a drop-down that depends on this". */
function dependentsOfTab(f: Field, c: RulesCtx): Node[] {
  if ((f.kind !== "select" && f.kind !== "radio") || !f.options?.length) return [];
  const t = c.t(), kids = allFields(t).filter(q => q.optionsBy?.field === f.id);
  const free = allFields(t).filter(q => q.kind === "select" && q.id !== f.id && !q.optionsBy && !wouldCycle(t, f.id, q.id));
  let pickId = "";
  const pick = h("select", { "aria-label": "Make another drop-down depend on this", onchange: (e: Event) => { pickId = (e.target as HTMLSelectElement).value; go.disabled = !pickId; } }, h("option", { value: "" }, "(choose a drop-down)"), ...free.map(q => h("option", { value: q.id }, qLabel(c, q))));
  const go = h("button", { type: "button", className: "cv-small", disabled: true, onclick: () => { const q = allFields(t).find(x => x.id === pickId); if (q) c.edit(() => { q.optionsBy = { field: f.id, lists: {} }; }); } }, "Make it depend on this");
  return [h("div", { className: "rt-deps", "data-deps": f.id },
    h("strong", {}, kids.length ? "Drop-downs that depend on this one" : "Choices that follow this answer"),
    ...kids.flatMap(k => [h("p", { className: "rt-say" }, ...renderSay([{ q: k.id }, ` shows a list for each choice of this one`], id => allFields(t).find(q => q.id === id), c.no, c.hover),
      " ", h("button", { type: "button", className: "cv-small", onclick: () => c.select(k.id) }, "Open it")), mapping(k, c)]),
    h("button", { type: "button", className: "cv-small", id: "cvAddChildRules", onclick: () => c.addChild() }, "+ Add a drop-down that depends on this"),
    ...(free.length ? [h("div", { className: "cv-inline" }, pick, go)] : []))];
}

// ---- the menu

const MENU: { group: 0 | 1; kind: RuleKind; label: string; fits(f: Field, c: RulesCtx): boolean }[] = [
  { group: 0, kind: "required", label: "Required", fits: f => !f.required },
  { group: 0, kind: "show", label: "Show only when", fits: () => true },
  { group: 0, kind: "lock", label: "Lock until", fits: () => true },
  { group: 0, kind: "repeat", label: "Customer can add more rows", fits: (f, c) => { const at = locate(c.t(), f.id); return !!at && canRepeat(c.t().sections[at.si], f) && !groupOf(c.t(), f.id); } },
  { group: 0, kind: "another", label: "Add another (+ button)", fits: (f, c) => { const at = locate(c.t(), f.id); return !!at && canRepeat(c.t().sections[at.si], f) && !groupOf(c.t(), f.id); } },
  { group: 0, kind: "cascade", label: "Choices depend on", fits: f => f.kind === "select" && !f.optionsBy },
  { group: 0, kind: "fill", label: "Fill in when", fits: f => f.kind !== "checks" },
  { group: 0, kind: "default", label: "Default answer", fits: (f, c) => f.kind !== "checks" && !c.recorded && (c.values()[f.id] === undefined || c.values()[f.id] === "" || c.values()[f.id] === false) },
  { group: 1, kind: "length", label: "Length", fits: f => textish(f) && f.min === undefined && f.max === undefined },
  { group: 1, kind: "chars", label: "Allowed characters", fits: (f, c) => (f.kind === "text" && !f.format && !c.formatOff) || (textish(f) && !f.swiftSet) },
  { group: 1, kind: "currency", label: "Currency amount", fits: f => f.kind === "text" && f.currency === undefined && f.decimals === undefined },
  { group: 1, kind: "dates", label: "Date order", fits: (f, c) => f.kind === "date" && !c.checksOff },
  { group: 1, kind: "bic", label: "SWIFT BIC", fits: (f, c) => f.kind === "text" && !f.format && !c.formatOff },
  { group: 1, kind: "oneof", label: "At least one of", fits: f => f.kind !== "check" && f.kind !== "checks" && !f.oneOf?.length },
  { group: 1, kind: "share", label: "Shared limit", fits: f => f.kind === "text" && !f.with },
  { group: 1, kind: "first", label: "Answer another first", fits: f => f.kind === "text" && !f.needs },
];

// ---- one rule being added or changed: a sentence with inline controls

interface Draft { id: string; kind: RuleKind; key?: string; at?: number; v: Record<string, any> } // eslint-disable-line @typescript-eslint/no-explicit-any
let draft: Draft | undefined, menuOpen = false;
/** Closes the open editor and the menu (another question was chosen). */
export function closeRuleEditor() { draft = undefined; menuOpen = false; }

const qLabel = (c: RulesCtx, q: Field) => `${c.no(q.id)} ${q.label.trim() || q.id}`;
const qDrop = (c: RulesCtx, label: string, pool: Field[], value: string | undefined, set: (id: string) => void, blank?: string) =>
  h("select", { "aria-label": label, onchange: (e: Event) => set((e.target as HTMLSelectElement).value) },
    ...(blank !== undefined ? [h("option", { value: "" }, blank)] : []),
    ...(value && !pool.some(q => q.id === value) ? [h("option", { value, selected: true }, `${c.no(value)} (missing)`)] : []),
    ...pool.map(q => h("option", { value: q.id, selected: q.id === value }, qLabel(c, q))));
const pickOf = (label: string, opts: [string, string][], value: string, set: (v: string) => void) =>
  h("select", { "aria-label": label, onchange: (e: Event) => set((e.target as HTMLSelectElement).value) }, ...opts.map(([v, name]) => h("option", { value: v, selected: v === value }, name)));
const numIn = (label: string, value: number | string | undefined, set: (n: number | undefined) => void, min = 0, max?: number) =>
  h("input", { type: "number", className: "rt-num", min: String(min), ...(max !== undefined ? { max: String(max) } : {}), value: value ?? "", "aria-label": label, oninput: (e: Event) => { const v = (e.target as HTMLInputElement).value; set(v === "" ? undefined : Number(v)); } });
const sentence = (...kids: (Node | string | false)[]) => h("div", { className: "rt-sentence" }, ...kids.map(k => (typeof k === "string" ? h("span", {}, k) : k)));

/** "[Question ▾] is [Yes] [No] [any answer]": the deciding question and its answers (the same chips the IF cards had). */
function whenControls(f: Field, c: RulesCtx, d: Draft): Node[] {
  const t = c.t(), pool = allFields(t).filter(q => q.id !== f.id && !whyNotDecide(t, f.id, q.id, c.no)), r = d.v.rule as Rule | undefined, q = pool.find(x => x.id === r?.field);
  if (!pool.length) return [h("p", { className: "cv-warn", role: "status" }, "No other question can decide this one.")];
  return [qDrop(c, "Question that decides this", pool, r?.field, id => { d.v.rule = defaultRule(pool.find(x => x.id === id)); c.redraw(); }),
    ...(q && r ? [answerRow(q, r, next => { d.v.rule = next; c.redraw(); }, ruleAnswers(r)) as Node] : [])];
}
/** What a condition draft saves as: refuses a loop. */
function ruleOf(f: Field, c: RulesCtx, d: Draft): { rule: Rule } | { err: string } {
  const r = d.v.rule as Rule | undefined;
  if (!r) return { err: "Choose the question that decides it." };
  const why = whyNotDecide(c.t(), f.id, r.field, c.no);
  return why ? { err: why } : { rule: { ...r, values: [...r.values] } };
}
function putRule(f: Field, key: "requiredIf" | "showIf" | "activeIf", d: Draft, rule: Rule) {
  const list = (f[key] ??= []);
  if (d.at !== undefined) list[d.at] = rule; else if (!list.some(x => sameRule(x, rule))) list.push(rule);
}

/** The questions a "fill in" can copy the answer of: not itself, not one in a repeating group (its rows have keys of their own), a tick box only for a tick box, and the other kinds of one answer for the rest. */
const copyable = (t: Template, f: Field) => allFields(t).filter(q => q.id !== f.id && !groupOf(t, q.id) && (f.kind === "check" ? q.kind === "check" : ["text", "long", "select", "date", "radio"].includes(q.kind)));

/** The value a "fill in" or "default" rule gives: a tick, one of the options, or words. */
function valueControl(f: Field, d: Draft): Node {
  const set = (v: string | boolean) => { d.v.value = v; };
  if (f.kind === "check") return pickOf("Value", [["true", "ticked"], ["false", "not ticked"]], String(d.v.value !== false), v => set(v === "true"));
  if (hasOptions(f.kind)) return h("select", { "aria-label": "Value", onchange: (e: Event) => set((e.target as HTMLSelectElement).value) }, h("option", { value: "" }, "(choose)"), ...(f.options ?? []).map(o => h("option", { value: o, selected: d.v.value === o }, o)));
  return h("input", { type: "text", className: "rt-text", "aria-label": "Value", placeholder: "the words", value: typeof d.v.value === "string" ? d.v.value : "", oninput: (e: Event) => set((e.target as HTMLInputElement).value) });
}

/** The editor of one draft: its sentence, and `save`, which returns the reason it cannot (or undefined once it has changed the form). */
function editorOf(f: Field, c: RulesCtx, d: Draft): { body: Node[]; save(): string | undefined } {
  const t = c.t(), fields = allFields(t), others = fields.filter(q => q.id !== f.id), v = d.v;
  switch (d.kind) {
    case "required": {
      return { body: [
        sentence("Required", d.at === undefined && !f.requiredIf?.length ? pickOf("When", [["always", "always"], ["when", "when…"]], v.mode, m => { v.mode = m; c.redraw(); }) : "when", ...(v.mode === "when" ? whenControls(f, c, d) : [])),
        ...(v.mode === "when" && !f.activeIf?.length ? [h("label", { className: "cv-tick" }, h("input", { type: "checkbox", checked: v.lock !== false, onchange: (e: Event) => { v.lock = (e.target as HTMLInputElement).checked; } }), h("span", {}, "Locked (greyed out) until then"))] : []),
      ], save: () => {
        if (v.mode === "always") { c.edit(() => setMode(f, "always", undefined)); return; }
        const r = ruleOf(f, c, d);
        if ("err" in r) return r.err;
        c.edit(() => { delete f.required; putRule(f, "requiredIf", d, r.rule); if (!f.activeIf?.length) setGreyOut(f, v.lock !== false); /* locked until then is what the form does unless it is switched off */ });
      } };
    }
    case "show": case "lock": {
      const key = d.kind === "show" ? "showIf" : "activeIf";
      return { body: [sentence(d.kind === "show" ? "Shown only when" : "Locked until", ...whenControls(f, c, d))],
        save: () => { const r = ruleOf(f, c, d); if ("err" in r) return r.err; c.edit(() => putRule(f, key, d, r.rule)); } };
    }
    case "fill": {
      const pool = copyable(t, f), words = !v.from;
      return { body: [sentence("Filled in with", ...(pool.length ? [pickOf("Fill in with", [["words", f.kind === "check" ? "a tick" : "words"], ["from", "the answer to…"]], words ? "words" : "from", m => { v.from = m === "from" ? (pool.find(q => q.id === v.from)?.id ?? pool[0].id) : ""; c.redraw(); })] : []),
          ...(words ? [valueControl(f, d)] : [qDrop(c, "Question whose answer it copies", pool, v.from, id => { v.from = id; })]),
          ...(words ? ["when", ...whenControls(f, c, d)] : [pickOf("When", [["always", "always"], ["when", "when…"]], v.always ? "always" : "when", m => { v.always = m === "always"; c.redraw(); }), ...(v.always ? [] : whenControls(f, c, d))])),
        h("small", {}, words ? "Once, when the condition starts to hold. The person can change it." : `While the condition holds${v.always ? " (always)" : ""}, this box is locked (it cannot be edited) and always shows that question's answer: each time it changes, this one changes with it, and a blank answer there makes this one blank. When the condition stops holding, the box unlocks and keeps the last answer. Questions in a repeating group, or in an attached form, cannot be copied.`)],
      save: () => {
        const always = !!v.from && v.always, r = always ? { rule: undefined } : ruleOf(f, c, d);
        if ("err" in r) return r.err;
        if (v.from) { if (!pool.some(q => q.id === v.from)) return "Choose the question whose answer it copies."; }
        else if (v.value === undefined || v.value === "") return f.kind === "check" ? undefined : "Say what it is filled in with.";
        c.edit(() => { const s: SetRule = { ...(d.at !== undefined ? f.set![d.at] : {}), when: r.rule ? [r.rule] : [], value: v.from ? "" : v.value as string | boolean }; if (v.from) s.from = v.from; else delete s.from; if (d.at !== undefined) f.set![d.at] = s; else (f.set ??= []).push(s); });
      } };
    }
    case "default": return { body: [sentence("Starts with", valueControl(f, d))], save: () => { if (v.value === undefined || v.value === "") return "Say what it starts with."; c.setDefault(v.value as string | boolean); } };
    case "length": return { body: [sentence("At least", numIn("Fewest characters", v.min, n => { v.min = n; }, 1), "and at most", numIn("Most characters", v.max, n => { v.max = n; }, 1), "characters"), h("small", {}, "Leave a box empty for no limit on that side. Checked when the box is left or Check form is pressed; a blank answer is for Required.")],
      save: () => { if (!(v.min > 0) && !(v.max > 0)) return "Give a fewest or a most."; if (v.min > 0 && v.max > 0 && v.min > v.max) return "The fewest cannot be more than the most."; c.edit(() => { if (v.min > 0) f.min = Math.round(v.min); else delete f.min; if (v.max > 0) f.max = Math.round(v.max); else delete f.max; }); } };
    case "chars": {
      const opts: [string, string][] = [...(!f.swiftSet || d.key === "chars:swift" ? [[SWIFT_CHARS, "Only SWIFT characters"] as [string, string]] : []),
        ...(f.kind === "text" && !c.formatOff && (!f.format || d.key === "chars:format") ? Object.entries(CHAR_SAY).map(([k, n]) => [k, n] as [string, string]) : [])];
      return { body: [sentence("Allowed:", pickOf("Allowed characters", opts, v.pick, p => { v.pick = p; }))],
        save: () => { c.edit(() => {
          if (d.key === "chars:swift") delete f.swiftSet; else if (d.key === "chars:format") delete f.format;
          if (v.pick === SWIFT_CHARS) f.swiftSet = true; else f.format = v.pick as Field["format"];
        }); return undefined; } };
    }
    case "currency": {
      const cands = others.filter(q => (q.kind === "select" || q.kind === "radio" || q.kind === "text") && (/currenc/i.test(`${q.id} ${q.label}`) || (q.options ?? []).includes("USD")));
      return { body: [sentence("Amount:", pickOf("How the decimals are set", [["follow", "decimals follow the currency"], ["fixed", "always show this many decimals"]], v.mode, m => { v.mode = m; c.redraw(); }),
        ...(v.mode === "follow" ? [qDrop(c, "Currency question", cands, v.field, id => { v.field = id; })] : [numIn("Decimals shown", v.n, n => { v.n = n; }, 0, 4)])),
        h("small", {}, v.mode === "follow" ? (cands.length ? "0 decimals (JPY, KRW, VND, CLP, ...), 3 (BHD, IQD, JOD, KWD, LYD, OMR, TND), 4 (CLF, UYW), others 2; too many is wrong." : "Add a currency question (a drop-down of currency codes) first.") : "Shown with this many decimals when the person leaves the box.")],
      save: () => {
        if (v.mode === "follow") { if (!v.field) return "Choose the currency question."; c.edit(() => { f.currency = v.field; if (!f.format) f.format = "amount"; delete f.decimals; }); return; }
        if (!(v.n >= 0)) return "Say how many decimals.";
        c.edit(() => { delete f.currency; f.decimals = Math.round(v.n); });
      } };
    }
    case "dates": {
      const dates = fields.filter(q => q.kind === "date" && q.id !== f.id), ofB = (id: string) => (id === TODAY ? "today's date" : `${c.no(id)} ${fields.find(q => q.id === id)?.label ?? id}`);
      return { body: [sentence("Must be", pickOf("Order", (Object.keys(DATE_OPS) as DateOp[]).map(o => [o, DATE_OPS[o]] as [string, string]), v.op, o => { v.op = o; }),
          h("select", { "aria-label": "Compared with", onchange: (e: Event) => { v.b = (e.target as HTMLSelectElement).value; } }, h("option", { value: TODAY, selected: v.b === TODAY }, "Today"), ...dates.map(q => h("option", { value: q.id, selected: q.id === v.b }, qLabel(c, q))))),
        h("label", { className: "cv-field" }, h("span", {}, "Message when it fails"), h("input", { type: "text", "aria-label": "Message when it fails", placeholder: "Please check this date.", value: v.m ?? "", oninput: (e: Event) => { v.m = (e.target as HTMLInputElement).value; } }))],
      save: () => {
        const op = v.op as DateOp, m = String(v.m ?? "").trim() || `must be ${DATE_OPS[op]} ${ofB(v.b)}`;
        const ck: Check = (op === "ge" || op === "gt") && v.b !== TODAY ? { t: "order", a: f.id, b: v.b, s: op === "gt" ? 1 : 0, m } : { t: "cmp", a: f.id, b: v.b, op, m }; // as the form's checks have always been written
        c.edit(() => { if (d.at !== undefined) t.checks![d.at] = ck; else (t.checks ??= []).push(ck); });
      } };
    }
    case "repeat": {
      const at = locate(t, f.id)!, sec = t.sections[at.si], pool = sec.fields.filter(q => q.id !== f.id && canRepeat(sec, q) && (!sec.repeat || sec.repeat.cols.includes(f.id) || !sec.repeat.cols.includes(q.id)));
      return { body: [
        sentence("Customer can add up to", numIn("Most rows", v.max, n => { v.max = n; }, 2, REPEAT_MAX), "rows; show", numIn("Rows shown at the start", v.min, n => { v.min = n; }, 1, REPEAT_MAX), "at the start; buttons",
          h("input", { type: "text", className: "rt-text rt-cap", maxLength: REPEAT_CAPTION_MAX, placeholder: "+ Add row", "aria-label": "Caption of the add button", value: v.add ?? "", oninput: (e: Event) => { v.add = (e.target as HTMLInputElement).value; } }), "/",
          h("input", { type: "text", className: "rt-text rt-cap", maxLength: REPEAT_CAPTION_MAX, placeholder: "-", "aria-label": "Caption of the delete button", value: v.remove ?? "", oninput: (e: Event) => { v.remove = (e.target as HTMLInputElement).value; } })),
        ...(pool.length ? [h("div", { className: "cv-lead" }, "Also repeat with it:"), h("div", { className: "rbl rt-pool", role: "group", "aria-label": "Questions that repeat with this one" },
          ...pool.map(q => h("label", { className: "rdr" }, h("input", { type: "checkbox", checked: (v.ids as string[]).includes(q.id), onchange: (e: Event) => { v.ids = (e.target as HTMLInputElement).checked ? [...v.ids, q.id] : (v.ids as string[]).filter(x => x !== q.id); } }), h("span", { className: "rbt" }, qLabel(c, q)))))] : []),
        h("small", {}, "Each added row repeats these questions, with the same rules. The PDF draws every row and hides the ones not added yet; leave the room under the line (a hand-placed card makes it for you).")],
      save: () => {
        const ids = [f.id, ...(v.ids as string[])];
        if (!(v.max >= 2 && v.max <= REPEAT_MAX)) return `The most rows is 2 to ${REPEAT_MAX}.`;
        if (!(v.min >= 1 && v.min <= v.max)) return "Rows shown at the start: 1 up to the most rows.";
        if (ids.length > REPEAT_COLS) return `At most ${REPEAT_COLS} questions can repeat together.`;
        const cols = sec.fields.filter(q => ids.includes(q.id)), ys = cols.flatMap(q => (q.at ? [q.at.y] : []));
        if (sec.frame && (ys.length < cols.length || Math.max(...ys) - Math.min(...ys) > 6)) return "On this form the questions must sit on one line to repeat together: untick the ones that are not on it.";
        const g: Repeat = { id: sec.repeat?.cols.includes(f.id) ? sec.repeat.id : `rep_${f.id}`.slice(0, 40), label: f.label.trim() || f.id, cols: cols.map(q => q.id), min: Math.round(v.min), max: Math.round(v.max) };
        if (String(v.add).trim()) g.add = String(v.add).trim().slice(0, REPEAT_CAPTION_MAX);
        if (String(v.remove).trim()) g.remove = String(v.remove).trim().slice(0, REPEAT_CAPTION_MAX);
        const taken = new Set(allFields(t).map(q => q.id));
        if (rowKeys(g).some(k => taken.has(k))) return "Another question already has one of the keys the added rows would use (a key, key_2, key_3 ...). Rename it first.";
        c.setRepeat(at.si, g);
        return undefined;
      } };
    }
    case "another": {
      const at = locate(t, f.id)!;
      return { body: [
        h("label", { className: "rdr" }, h("input", { type: "checkbox", checked: !!v.on, onchange: (e: Event) => { v.on = (e.target as HTMLInputElement).checked; } }), h("span", { className: "rbt" }, "Show a + button next to it")),
        sentence("Up to", numIn("Most copies in all", v.max, n => { v.max = n; }, 2, ANOTHER_MAX), "copies in all"),
        h("small", {}, `2 to ${ANOTHER_MAX}. Each added copy has a - button and the same rules; the copies are ${f.id}_2, ${f.id}_3 ... in the QR code. ${t.sections[at.si].frame ? "Select the + button on the page to move or resize it; the room under the question is made for you." : "On a flowing form the + sits right of the question and each copy's - right of that copy, in a fixed place: the layout decides, so they cannot be moved or resized here. The room for the copies is kept under the question."}`)],
      save: () => {
        if (!v.on) return "Tick the box to turn this on, or delete the rule.";
        if (!(v.max >= 2 && v.max <= ANOTHER_MAX)) return `The most copies is 2 to ${ANOTHER_MAX}.`;
        const g: Repeat = { id: `rep_${f.id}`.slice(0, 40), label: f.label.trim() || f.id, cols: [f.id], min: 1, max: Math.round(v.max) };
        if (rowKeys(g).some(k => allFields(t).some(q => q.id === k))) return "Another question already has one of the keys the copies would use (a key, key_2, key_3 ...). Rename it first.";
        c.setRepeat(at.si, g, true);
        return undefined;
      } };
    }
    case "oneof": return { body: [sentence("At least one of this and:"),
      h("div", { className: "rbl rt-pool", role: "group", "aria-label": "Questions, one of which must be answered" }, ...others.map(q => h("label", { className: "rdr" }, h("input", { type: "checkbox", checked: (v.ids as string[]).includes(q.id), onchange: (e: Event) => { v.ids = (e.target as HTMLInputElement).checked ? [...v.ids, q.id] : (v.ids as string[]).filter(x => x !== q.id); } }), h("span", { className: "rbt" }, qLabel(c, q))))),
      h("small", {}, "One of them must be answered, once this question is required.")],
      save: () => { if (!(v.ids as string[]).length) return "Tick at least one other question."; c.edit(() => setOneOf(t, f, v.ids)); } };
    case "share": return { body: [sentence("Shares a", numIn("Characters shared", v.total, n => { v.total = n; }, 1), "character limit with", qDrop(c, "Shares its limit with", others.filter(q => q.kind === "text"), v.with, id => { v.with = id; }))],
      save: () => { if (!v.with) return "Choose the other question."; if (!(v.total > 0)) return "Give the shared limit."; c.edit(() => { f.with = v.with; f.total = Math.round(v.total); }); } };
    case "first": return { body: [sentence("Answer", qDrop(c, "Needs another answer first", others.filter(q => q.kind !== "check"), v.needs, id => { v.needs = id; }), "first"), h("small", {}, "Nothing can be typed here while that one is blank.")],
      save: () => { if (!v.needs) return "Choose the question."; c.edit(() => { f.needs = v.needs; }); } };
    case "cascade": {
      const parents = others.filter(q => (q.kind === "select" || q.kind === "radio") && q.options?.length), p = parents.find(q => q.id === v.field);
      const rows = p ? p.options!.map(o => {
        const ta = h("textarea", { rows: 3, "aria-label": `Choices when ${p.label} is ${o}`, placeholder: "choices, one per line", value: v.text[o] ?? "", oninput: (e: Event) => { v.text[o] = (e.target as HTMLTextAreaElement).value; } });
        return h("div", { className: "rt-row" }, h("label", {}, h("span", {}, `When it is "${o}", offer:`), ta),
          h("button", { type: "button", className: "cv-small", disabled: !f.options?.length, title: f.options?.length ? "" : "This drop-down has no list of its own yet.", "aria-label": `Copy the current list into the row for ${o}`, onclick: () => { ta.value = (f.options ?? []).join("\n"); v.text[o] = ta.value; } }, "Copy the current list"));
      }) : [];
      return { body: [sentence("Choices depend on", qDrop(c, "Choices depend on", parents, v.field, id => { v.field = id; v.text = id === f.optionsBy?.field ? Object.fromEntries(Object.entries(f.optionsBy.lists).map(([a, l]) => [a, l.join("\n")])) : {}; c.redraw(); }, "(choose a question)")),
        ...(parents.length ? [] : [h("p", { className: "cv-warn", role: "status" }, "Add a drop-down or pick-one with options first: this list follows its answer.")]),
        ...(p ? [h("div", { className: "rt-rows", role: "group", "aria-label": "Choices for each answer above" }, ...rows),
          h("small", {}, `Fallback: with no answer yet, or an answer with no row, this drop-down shows its own list (${f.options?.length ? `${f.options.length} choice${f.options.length === 1 ? "" : "s"}` : "none"}). Changing the answer above clears a pick that is no longer in the list.`)] : [])],
      save: () => {
        if (!p) return "Choose the question the choices depend on.";
        c.edit(() => {
          const lists: Record<string, string[]> = {};
          for (const o of p.options!) { const lines = String(v.text[o] ?? "").split("\n").map(x => x.trim()).filter(Boolean); if (lines.length) lists[o] = lines; }
          for (const [a, l] of Object.entries(f.optionsBy?.field === p.id ? f.optionsBy.lists : {})) if (!p.options!.includes(a)) lists[a] = l; // rows of answers the parent no longer has are kept as they are
          f.optionsBy = { field: p.id, lists };
        });
      } };
    }
    default: return { body: [], save: () => undefined };
  }
}

/** The starting values of a new rule, or of an existing one being changed. */
function begin(f: Field, c: RulesCtx, kind: RuleKind, key?: string, at?: number): Draft {
  const t = c.t(), v: Record<string, any> = {}; // eslint-disable-line @typescript-eslint/no-explicit-any
  const first = defaultRule(firstTrigger(t, f)), others = allFields(t).filter(q => q.id !== f.id);
  const startValue = f.kind === "check" ? true : hasOptions(f.kind) ? "" : "";
  switch (kind) {
    case "required": {
      const r = at !== undefined ? f.requiredIf?.[at] : undefined;
      v.mode = at !== undefined || f.requiredIf?.length ? "when" : "always"; v.rule = structuredClone(r ?? first); v.lock = f.activeIf === undefined || f.activeIf.length > 0; break;
    }
    case "show": v.rule = structuredClone(at !== undefined ? f.showIf?.[at] : first); break;
    case "lock": v.rule = structuredClone(at !== undefined ? f.activeIf?.[at] : first); break;
    case "fill": { const s = at !== undefined ? f.set?.[at] : undefined; v.rule = structuredClone(s?.when[0] ?? first); v.value = s ? s.value : startValue; v.from = s?.from ?? ""; v.always = s ? !s.when.length : true; break; }
    case "default": { const cur = c.values()[f.id]; v.value = key && cur !== undefined && !Array.isArray(cur) ? cur : startValue; break; }
    case "length": v.min = f.min; v.max = f.max; break;
    case "chars": v.pick = key === "chars:swift" ? SWIFT_CHARS : key === "chars:format" ? f.format : !f.swiftSet && (f.kind !== "text" || f.format) ? SWIFT_CHARS : f.kind === "text" && !f.format ? "number" : SWIFT_CHARS; break;
    case "currency": v.mode = key && f.currency === undefined ? "fixed" : "follow"; v.field = f.currency ?? others.find(q => (q.kind === "select" || q.kind === "radio" || q.kind === "text") && (/currenc/i.test(`${q.id} ${q.label}`) || (q.options ?? []).includes("USD")))?.id; v.n = f.decimals ?? 2; break;
    case "dates": { const ck = at !== undefined ? t.checks?.[at] : undefined; if (ck?.t === "order") { v.op = ck.s ? "gt" : "ge"; v.b = ck.b; v.m = ck.m; } else if (ck?.t === "cmp") { v.op = ck.op; v.b = ck.b; v.m = ck.m; } else { v.op = "ge"; v.b = TODAY; v.m = ""; } break; }
    case "repeat": { // the question, and (hand-placed) the others on its line
      const at = locate(t, f.id)!, sec = t.sections[at.si], g = sec.repeat?.cols.includes(f.id) ? sec.repeat : undefined;
      v.max = g?.max ?? 5; v.min = g?.min ?? 1; v.add = g?.add ?? ""; v.remove = g?.remove ?? "";
      v.ids = (g ? g.cols : sec.fields.filter(q => q.id === f.id || (f.at && q.at && canRepeat(sec, q) && Math.abs(q.at.y - f.at.y) < 6)).map(q => q.id)).filter(id => id !== f.id);
      break;
    }
    case "another": { const at = locate(t, f.id)!, g = t.sections[at.si].repeat; v.on = true; v.max = g?.cols.includes(f.id) && (g.another || g.addBtn) ? g.max : 10; break; }
    case "oneof": v.ids = (f.oneOf ?? []).filter(id => id !== f.id); break;
    case "share": v.with = f.with ?? others.find(q => q.kind === "text")?.id; v.total = f.total ?? 65; break;
    case "first": v.needs = f.needs ?? others.find(q => q.kind !== "check")?.id; break;
    case "cascade": { const by = f.optionsBy; v.field = by?.field ?? others.find(q => (q.kind === "select" || q.kind === "radio") && q.options?.length)?.id; v.text = Object.fromEntries(Object.entries(by?.lists ?? {}).map(([a, l]) => [a, l.join("\n")])); break; }
  }
  return { id: f.id, kind, key, at, v };
}

/** The open editor as a card: the sentence, Save and Cancel. */
function editorCard(f: Field, c: RulesCtx, d: Draft): HTMLElement {
  const e = editorOf(f, c, d), err = h("div", { className: "err", role: "alert", hidden: true });
  const save = () => { draft = undefined; const why = e.save(); if (why) { draft = d; err.textContent = why; err.hidden = false; } }; // saved: the form redraws without the editor
  return h("form", { className: "ifcard rt-edit", "aria-label": `${d.key ? "Change" : "Add"} rule: ${MENU.find(m => m.kind === d.kind)?.label ?? ""}`, onsubmit: (ev: Event) => { ev.preventDefault(); save(); },
    onkeydown: (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); draft = undefined; c.redraw(); } } },
    ...e.body, err,
    h("div", { className: "cv-inline rt-btns" }, h("button", { type: "submit", className: "primary", id: "cvRuleSave" }, "Save"), h("button", { type: "button", id: "cvRuleCancel", onclick: () => { draft = undefined; c.redraw(); } }, "Cancel")));
}

function cardNode(f: Field, c: RulesCtx, k: Card): HTMLElement {
  const by = (id: string) => allFields(c.t()).find(q => q.id === id), name = k.say.map(p => (typeof p === "string" ? p : c.no(p.q))).join("");
  const ids = k.say.flatMap(p => (typeof p === "string" ? [] : [p.q]));
  const pv = k.rule ? JSON.stringify(k.rule) : undefined;
  return h("div", { className: "ifcard rt-card", "data-rule": k.key, onmouseover: () => c.hover(ids), onmouseout: () => c.hover([]), onfocusin: () => c.hover(ids), onfocusout: () => c.hover([]) },
    h("p", { className: "rt-say" }, ...renderSay(k.say, by, c.no, c.hover)),
    k.sub ? h("small", {}, k.sub) : "",
    k.table ?? "",
    k.why ? h("div", { className: "cv-warn", role: "alert" }, h("span", {}, k.why), k.fix ? h("button", { type: "button", className: "cv-small", onclick: k.fix }, "Remove that answer") : "") : "",
    h("div", { className: "cv-inline rt-btns" },
      k.edit ? h("button", { type: "button", className: "cv-small", "aria-label": `Edit: ${name}`, onclick: () => { draft = begin(f, c, k.kind, k.key, k.at); menuOpen = false; c.redraw(); } }, "Edit") : "",
      k.goto ? h("button", { type: "button", className: "cv-small", "aria-label": `Edit on ${c.no(k.goto)}: ${name}`, onclick: () => c.select(k.goto!) }, `Edit on ${c.no(k.goto)}`) : "",
      k.remove ? h("button", { type: "button", className: "cv-small danger", "aria-label": `Delete: ${name}`, onclick: () => { if (draft?.key === k.key) draft = undefined; k.remove!(); } }, "Delete") : "",
      pv ? h("button", { type: "button", className: "cv-small", "aria-pressed": String(c.previewing === pv), onclick: () => c.preview(k.rule!) }, c.previewing === pv ? "Back to the blank page" : "Show on the page") : ""));
}

/** The "Rules & checks" tab of a question: its rules as sentences, the open editor, "+ Add rule", and the rule tools. */
export function rulesTab(f: Field, c: RulesCtx): Node[] {
  if (draft && draft.id !== f.id) closeRuleEditor();
  const cards = cardsOf(f, c);
  if (draft?.key && !cards.some(k => k.key === draft!.key)) draft = undefined; // the rule it was changing is gone (deleted, undone)
  const list = cards.map(k => (draft?.key === k.key ? editorCard(f, c, draft) : cardNode(f, c, k)));
  const fresh = draft && !draft.key ? editorCard(f, c, draft) : undefined;
  const items = MENU.filter(m => m.fits(f, c));
  const choose = (m: typeof MENU[number]) => {
    menuOpen = false;
    if (m.kind === "bic") { c.edit(() => { f.format = "swift"; }); return; }
    draft = begin(f, c, m.kind);
    c.redraw();
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".rt-edit select, .rt-edit input, .rt-edit textarea")?.focus());
  };
  const group = (g: 0 | 1, title: string) => items.some(m => m.group === g) ? [h("div", { className: "rt-gt", role: "presentation" }, title), ...items.filter(m => m.group === g).map(m => h("button", { type: "button", role: "menuitem", className: "rt-mi", "data-kind": m.kind, onclick: () => choose(m) }, m.label))] : [];
  const menu = menuOpen ? h("div", { className: "rt-menu", role: "menu", "aria-label": "Add a rule", onkeydown: (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); menuOpen = false; c.redraw(); requestAnimationFrame(() => document.getElementById("cvAddRule")?.focus()); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const mi = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(".rt-mi")], i = mi.indexOf(document.activeElement as HTMLElement); mi[(i + (e.key === "ArrowDown" ? 1 : -1) + mi.length) % mi.length]?.focus(); }
  } }, ...group(0, "When it applies"), ...group(1, "What the answer must be"), ...(items.length ? [] : [h("p", { className: "cv-lead" }, "Every rule that fits this question is already set.")])) : "";
  if (menu) requestAnimationFrame(() => (menu as HTMLElement).querySelector<HTMLElement>(".rt-mi")?.focus());
  const chips = dependentChips(c.t(), f.id, c.no);
  return [
    ...(cards.length || fresh ? list : [h("p", { className: "cv-lead rt-empty" }, "No rules yet. Add one below.")]),
    ...(fresh ? [fresh] : []),
    h("div", { className: "rt-add" },
      h("button", { type: "button", className: "primary", id: "cvAddRule", "aria-haspopup": "menu", "aria-expanded": String(menuOpen), onclick: () => { menuOpen = !menuOpen; c.redraw(); } }, "+ Add rule"),
      menu),
    ...dependentsOfTab(f, c),
    ruleTools(f, c),
    ...(chips.length ? [h("div", { className: "cv-field" }, h("span", {}, "Answers here affect:"),
      h("div", { className: "dchips" }, ...chips.map(x => h("button", { type: "button", className: "dchip", "data-id": x.id, onclick: () => c.select(x.id),
        onmouseover: () => c.hover([x.id]), onmouseout: () => c.hover([]), onfocus: () => c.hover([x.id]), onblur: () => c.hover([]) }, x.text))))] : []),
  ];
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
    for (const sr of f.set ?? []) if (!sr.from) for (const r of sr.when) if (r.field === trigger) { // Fill in with ...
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
    if (!(f.set ??= []).some(x => !x.from && x.value === (c.value ?? "") && x.when.some(r => sameRule(r, c.rule)))) f.set.push({ when: [{ ...c.rule, values: [...c.rule.values] }], value: c.value ?? "" });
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
    const left = (f.set ?? []).filter(x => !(!x.from && x.value === (c.value ?? "") && x.when.some(r => sameRule(r, c.rule))));
    if (left.length) f.set = left; else delete f.set;
    return;
  }
  const k = KEY[c.then], rest = (f[k] ?? []).filter(r => !sameRule(r, c.rule));
  if (rest.length) f[k] = rest; else delete f[k];
}

/** The card's answers changed: every question of the card gets the new rule in place of the old (no duplicate if it already had it). */
export function setAnswers(t: Template, c: IfThen, rule: Rule): void {
  if (c.then === "fills") {
    for (const id of c.targets) for (const x of locate(t, id)?.field.set ?? []) if (!x.from && x.value === (c.value ?? "")) x.when = x.when.map(r => (sameRule(r, c.rule) ? { ...rule, values: [...rule.values] } : r));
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
  for (const id of c.targets) for (const x of locate(t, id)?.field.set ?? []) if (!x.from && x.value === (c.value ?? "") && x.when.some(r => sameRule(r, c.rule))) x.value = value;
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
  if (t.attach) try { readAttach(t); } catch (e) { problem(0, (e as Error).message, undefined, { label: "Remove the supplementary form", apply: f => { delete f.attach; } }); } // (the PDF would not build)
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
  if (t.qrFormat !== "pipe" && !t.sfCode) tip(0, "This form has no sf_code: set Form code in QR (sf_code) in the Form panel.", undefined, undefined); // (every JSON QR code opens its data with "sf_code"; without a code it says "")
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
