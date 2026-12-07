// CHANGING A FORM: the few edits the canvas and the design review make (they change the form in place).
import { PAGE_ROOM } from "./layout";
import { slug, type Block, type Field, type Rule, type Section, type Template } from "../model";

/** Where a question is: section index si, position qi. */
export function locate(t: Template, id: string) {
  for (let si = 0; si < t.sections.length; si++) {
    const qi = t.sections[si].fields.findIndex(f => f.id === id);
    if (qi >= 0) return { si, qi, field: t.sections[si].fields[qi] };
  }
  return undefined;
}

export const allFields = (t: Template) => t.sections.flatMap(s => s.fields);
export const rulesOf = (f: Field): Rule[] => [...(f.requiredIf ?? []), ...(f.activeIf ?? [])];
/** The questions whose rules depend on this one. */
export const dependents = (t: Template, id: string) => allFields(t).filter(f => rulesOf(f).some(r => r.field === id));

/** Would `id` depending on `on` make a loop? True when `on` is `id` itself, or already depends on `id` (through any chain of rules). */
export function wouldCycle(t: Template, id: string, on: string) {
  const byId = new Map(allFields(t).map(f => [f.id, f])), seen = new Set<string>(), todo = [on];
  while (todo.length) {
    const x = todo.pop()!;
    if (x === id) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    for (const r of rulesOf(byId.get(x) ?? { id: x, label: "", kind: "text" })) todo.push(r.field);
  }
  return false;
}

/** A key no other question has: "applicant_name", then "applicant_name_2", ... */
export function uniqueId(t: Template, base: string, self?: Field) {
  const taken = new Set(allFields(t).filter(f => f !== self).map(f => f.id));
  let id = slug(base), n = 2;
  while (taken.has(id)) id = `${slug(base)}_${n++}`;
  return id;
}

/** Moves a question to section si at position qi (counted before it is taken out). */
export function moveField(t: Template, id: string, si: number, qi: number) {
  const from = locate(t, id);
  if (!from) return;
  const next = t.sections[from.si].fields[from.qi + 1]?.id; // blocks above the question stay with their place: they now sit above the next one
  for (const b of t.sections[from.si].blocks ?? []) if (b.before === id) b.before = next;
  t.sections[from.si].fields.splice(from.qi, 1);
  if (from.si === si && from.qi < qi) qi--;
  t.sections[si].fields.splice(Math.max(0, Math.min(qi, t.sections[si].fields.length)), 0, from.field);
}

/** Changes a question's key, and every rule, check and answer that names it. */
export function renameField(t: Template, field: Field, id: string) {
  const old = field.id;
  field.id = id;
  for (const s of t.sections) for (const b of s.blocks ?? []) if (b.before === old) b.before = id;
  for (const f of allFields(t)) {
    for (const r of rulesOf(f)) if (r.field === old) r.field = id;
    if (f.words) f.words = f.words.map(w => (w === old ? id : w));
  }
  for (const c of t.checks ?? []) {
    if (c.a === old) c.a = id;
    if ("b" in c && c.b === old) c.b = id;
  }
}

/** Deletes a question, and the rules and checks that named it (they would point at nothing). */
export function removeField(t: Template, id: string) {
  const at = locate(t, id);
  if (!at) return;
  const next = t.sections[at.si].fields[at.qi + 1]?.id;
  for (const b of t.sections[at.si].blocks ?? []) if (b.before === id) b.before = next;
  t.sections[at.si].fields.splice(at.qi, 1);
  for (const f of allFields(t)) {
    if (f.requiredIf) { f.requiredIf = f.requiredIf.filter(r => r.field !== id); if (!f.requiredIf.length) delete f.requiredIf; }
    if (f.activeIf) { f.activeIf = f.activeIf.filter(r => r.field !== id); if (!f.activeIf.length && !f.requiredIf) delete f.activeIf; }
    if (f.words) f.words = f.words.filter(w => w !== id);
  }
  if (t.checks) t.checks = t.checks.filter(c => c.a !== id && !("b" in c && c.b === id));
}

const allBlocks = (t: Template) => t.sections.flatMap(s => s.blocks ?? []);
/** A key no other block has: "image", then "image_2", ... */
export function uniqueBlockId(t: Template, base: string) {
  const taken = new Set(allBlocks(t).map(b => b.id));
  let id = slug(base), n = 2;
  while (taken.has(id)) id = `${slug(base)}_${n++}`;
  return id;
}

/** Deletes a block. */
export function removeBlock(t: Template, id: string) {
  for (const s of t.sections) if (s.blocks) s.blocks = s.blocks.filter((b: Block) => b.id !== id);
}

/** A section's min_height after dragging its bottom edge to `wanted` points tall: snapped to 5 pt, at most a page, and
 *  undefined (no setting, fit the content) when that is no taller than the content. */
export function minHeightFor(wanted: number, content: number): number | undefined {
  const snapped = Math.min(Math.round(wanted / 5) * 5, Math.floor(PAGE_ROOM / 5) * 5);
  return snapped > content ? snapped : undefined;
}

/** Copies of questions, each with a fresh key (uniqueId, also among the copies). A rule that names a question copied together with it follows the copy;
 *  a rule that names any other question keeps naming it, and one that names a question the form no longer has is dropped. `map` is old key -> new key. */
export function cloneFields(t: Template, src: Field[]) {
  const made: Field[] = [], map = new Map<string, string>();
  const probe: Template = { ...t, sections: [...t.sections, { title: "", fields: made }] };
  for (const f of src) { const c = structuredClone(f); c.id = uniqueId(probe, f.id); made.push(c); map.set(f.id, c.id); }
  const exists = new Set([...allFields(t), ...made].map(f => f.id));
  for (const c of made) {
    for (const k of ["requiredIf", "activeIf"] as const) {
      if (!c[k]) continue;
      c[k] = c[k]!.map(r => ({ ...r, field: map.get(r.field) ?? r.field })).filter(r => exists.has(r.field));
      if (!c[k]!.length) delete c[k];
    }
    if (c.words) c.words = c.words.map(w => map.get(w) ?? w);
  }
  return { fields: made, map };
}

/** Copies of sections (with their questions and blocks, all fresh keys). They flow: the hand placement and "start on a new page" are not copied. */
export function cloneSections(t: Template, src: Section[]): Section[] {
  const { fields, map } = cloneFields(t, src.flatMap(s => s.fields));
  const blocks: Block[] = [], probe: Template = { ...t, sections: [...t.sections, { title: "", fields: [], blocks }] };
  let i = 0;
  return src.map(s => {
    const c: Section = { ...structuredClone(s), fields: fields.slice(i, (i += s.fields.length)) };
    delete c.frame; delete c.new_page;
    if (s.blocks) c.blocks = s.blocks.map(b => { const n = { ...structuredClone(b), id: uniqueBlockId(probe, b.id) }; if (b.before) n.before = map.get(b.before) ?? b.before; blocks.push(n); return n; });
    return c;
  });
}
