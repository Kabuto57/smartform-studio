// The ONE place a form from outside (the copy saved in this browser, an imported PDF or XFA form, a country file) is made safe for the
// rest of the studio: its logo and blocks are coerced to the shapes review, layout and the PDF writer expect, or dropped. A picture whose
// hash is wrong is kept as it is and simply shows up as "Image not found" in the review. Returns a copy; throws if it is not a form.
import { validLines } from "./lines";
import { slug, type Block, type ButtonEdit, type Field, type HeaderButtons, type HeaderSizes, type Logo, type Rule, type RuleEdit, type Section, type Template } from "../model";
import { H, HEADER_SIZE, W } from "./layout";
import { migrateCopy } from "./legacy-copy";

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const str = (x: unknown) => (typeof x === "string" ? x : typeof x === "number" || typeof x === "boolean" ? String(x) : ""); // an object or a list is not text
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const optNum = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
const oneOf = <T extends string | number>(x: unknown, ok: readonly T[]) => (ok.includes(x as T) ? (x as T) : undefined);
const mime = (x: unknown) => oneOf(x, ["image/png", "image/jpeg"] as const) ?? "image/png"; // the store knows a stored picture's real type

/** Sets the optional keys that have a valid value and removes those that do not, so a clean form is the same as it was. */
const put = <T extends object>(o: T, more: Obj) => { for (const [k, v] of Object.entries(more)) { if (v !== undefined) (o as Obj)[k] = v; else delete (o as Obj)[k]; } return o; };

export function cleanLogo(x: unknown): Logo | undefined {
  if (!isObj(x)) return undefined;
  return put({ ...x, img: str(x.img), mime: mime(x.mime), pw: num(x.pw), ph: num(x.ph), alt: str(x.alt) } as unknown as Logo,
    { h: optNum(x.h), align: oneOf(x.align, ["left", "right"] as const) });
}

/** The longest button caption (the buttons are 64 pt wide). */
export const CAPTION_MAX = 30;
const within = (x: unknown, lo: number, hi: number) => { const n = optNum(x); return n === undefined ? undefined : Math.min(hi, Math.max(lo, Math.round(n * 100) / 100)); };
const nonZero = (n: number | undefined) => (n ? n : undefined);
/** One header button's edit: the caption capped, the moves kept inside the page, unknown keys dropped, defaults (0, false, "") removed. */
function cleanButton(x: unknown): ButtonEdit | undefined {
  if (!isObj(x)) return undefined;
  const o = put({} as ButtonEdit, { caption: typeof x.caption === "string" && x.caption.trim() ? x.caption.slice(0, CAPTION_MAX) : undefined, dx: nonZero(within(x.dx, -W, W)), dy: nonZero(within(x.dy, -H, H)), hide: x.hide === true ? true : undefined });
  return Object.keys(o).length ? o : undefined;
}
/** The header buttons' edits ("check", "reset"), or undefined when nothing is left. */
export function cleanButtons(x: unknown): HeaderButtons | undefined {
  if (!isObj(x)) return undefined;
  const o = put({} as HeaderButtons, { check: cleanButton(x.check), reset: cleanButton(x.reset) });
  return Object.keys(o).length ? o : undefined;
}
/** The rule's edit: thickness 0.25 to 6 pt, a move inside the page, hidden; unknown keys dropped. */
export function cleanRule(x: unknown): RuleEdit | undefined {
  if (!isObj(x)) return undefined;
  const o = put({} as RuleEdit, { w: within(x.w, 0.25, 6), dy: nonZero(within(x.dy, -H, H)), hide: x.hide === true ? true : undefined });
  return Object.keys(o).length ? o : undefined;
}
/** The header texts' font sizes: each known key a number kept inside its range (title 10-28, the others 7-14), the default size dropped; unknown keys and non-numbers dropped. */
export function cleanSizes(x: unknown): HeaderSizes | undefined {
  if (!isObj(x)) return undefined;
  const o: HeaderSizes = {};
  for (const k of Object.keys(HEADER_SIZE) as (keyof HeaderSizes)[]) { const n = within(x[k], HEADER_SIZE[k].min, HEADER_SIZE[k].max); if (n !== undefined && n !== HEADER_SIZE[k].dflt) o[k] = n; }
  return Object.keys(o).length ? o : undefined;
}

export function cleanBlock(x: unknown): Block | undefined {
  if (!isObj(x)) return undefined;
  const head = { id: str(x.id), ...(x.before !== undefined && { before: str(x.before) }) };
  const align = oneOf(x.align, ["left", "center", "right"] as const);
  switch (x.type) {
    case "image": return put({ ...x, ...head, type: "image", img: str(x.img), mime: mime(x.mime), pw: num(x.pw), ph: num(x.ph), alt: str(x.alt) } as unknown as Block,
      { cols: optNum(x.cols), h: optNum(x.h), align });
    case "heading": return put({ ...x, ...head, type: "heading", text: str(x.text) } as unknown as Block, { size: oneOf(x.size, [10, 12, 14, 18] as const), cols: optNum(x.cols), align });
    case "divider": return put({ ...x, ...head, type: "divider" } as unknown as Block, { weight: oneOf(x.weight, [0.5, 1, 2] as const), cols: optNum(x.cols), align });
    case "spacer": return { ...x, ...head, type: "spacer", h: num(x.h) } as unknown as Block;
    default: return undefined;
  }
}

const MAX_SECTIONS = 200, MAX_FIELDS = 500, MAX_BLOCKS = 500; // far more than any real form; a bigger one is refused, not cut short

function cleanRules(x: unknown): Rule[] | undefined {
  return Array.isArray(x) ? x.filter(isObj).map(r => ({ ...r, field: str(r.field), values: Array.isArray(r.values) ? r.values.map(str) : [] }) as Rule) : undefined;
}
export function cleanField(x: Obj): Field {
  const f = { ...x, id: str(x.id), label: str(x.label), kind: typeof x.kind === "string" ? x.kind : "text" } as unknown as Field;
  return put(f, {
    options: Array.isArray(x.options) ? x.options.map(str) : undefined,
    requiredIf: cleanRules(x.requiredIf), activeIf: cleanRules(x.activeIf),
    cols: optNum(x.cols), max: optNum(x.max), box: optNum(x.box), beside: optNum(x.beside), height: optNum(x.height),
    lines: Array.isArray(x.lines) ? x.lines.filter((i): i is string => typeof i === "string") : undefined,
  });
}

export function cleanForm(raw: unknown): Template {
  if (!isObj(raw) || !Array.isArray(raw.sections)) throw new Error("it is not a form");
  if (raw.sections.length > MAX_SECTIONS) throw new Error(`it has more than ${MAX_SECTIONS} sections`);
  const out = { ...raw, title: str(raw.title), note: str(raw.note) } as unknown as Template;
  for (const k of ["issuer", "formCode"] as const) if (k in raw) out[k] = str(raw[k]);
  if ("checks" in raw) { if (Array.isArray(raw.checks)) out.checks = raw.checks.filter(isObj) as unknown as Template["checks"]; else delete out.checks; }
  out.sections = raw.sections.map((s: unknown) => {
    if (!isObj(s) || !Array.isArray(s.fields)) throw new Error("a section of it is not readable");
    if (s.fields.length > MAX_FIELDS) throw new Error(`a section has more than ${MAX_FIELDS} questions`);
    if (Array.isArray(s.blocks) && s.blocks.length > MAX_BLOCKS) throw new Error(`a section has more than ${MAX_BLOCKS} pictures and blocks`);
    const sec = { ...s, title: str(s.title), fields: s.fields.filter(isObj).map(cleanField) } as unknown as Section;
    if ("note" in s) sec.note = str(s.note);
    sec.fields.forEach((f, i) => { const v = validLines(sec.fields, i); if (v.length) f.lines = v; else delete f.lines; }); // combined lines: only a real run right after the question (unknown ids and gaps dropped)
    put(sec, { cols: optNum(s.cols), min_height: optNum(s.min_height), width: oneOf(s.width, ["full", "half"] as const) });
    if ("blocks" in s) {
      const blocks = Array.isArray(s.blocks) ? s.blocks.map(cleanBlock).filter((b): b is Block => !!b) : undefined;
      if (blocks) sec.blocks = blocks; else delete sec.blocks;
    }
    return sec;
  });
  // a question with no key gets one from its wording (applicant_name, then applicant_name_2 ...); a key that is there is never changed
  const used = new Set(out.sections.flatMap(s => s.fields.map(f => f.id)).filter(Boolean));
  for (const f of out.sections.flatMap(s => s.fields)) {
    if (f.id) continue;
    const base = slug(f.label);
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}_${n}`;
    used.add(id);
    f.id = id;
  }
  for (const [k, clean] of [["buttons", cleanButtons], ["rule", cleanRule], ["sizes", cleanSizes]] as const) { const v = k in raw ? clean(raw[k]) : undefined; if (v) (out as unknown as Obj)[k] = v; else delete out[k]; }
  if ("logo" in raw) { const l = cleanLogo(raw.logo); if (l) out.logo = l; else delete out.logo; }
  if ("texts" in raw) { // a fixed copy's printed words: only the well-formed ones
    const ok = Array.isArray(raw.texts) ? raw.texts.filter((x): x is Obj => isObj(x) && typeof x.text === "string" && isObj(x.frame) && ["page", "x", "y", "w", "h"].every(k => optNum((x.frame as Obj)[k]) !== undefined)) : [];
    if (ok.length) out.texts = ok as unknown as Template["texts"]; else delete out.texts;
  }
  return migrateCopy(out);
}
