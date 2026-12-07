// Questions combined into one box with lines: the first question's `lines` lists the ids of the questions after it (each stays its own field).
import type { Field } from "../model";

/** The most questions in one box (the first one and 7 more). */
export const LINES_MAX = 8;
const plain = (f: Field | undefined) => !!f && f.kind === "text" && !f.lines?.length;

/** The ids `fields[i].lines` names, when they really are the questions straight after it (one-line text, not combined themselves); otherwise none. */
export function validLines(fields: Field[], i: number): string[] {
  const f = fields[i], want = f?.lines;
  if (!f || f.kind !== "text" || !Array.isArray(want) || !want.length || want.length >= LINES_MAX) return [];
  return want.every((id, k) => fields[i + 1 + k]?.id === id && plain(fields[i + 1 + k])) ? [...want] : [];
}
/** The ids of the questions that are a later line of another question's box. */
export function followerIds(fields: Field[]): Set<string> {
  return new Set(fields.flatMap((_, i) => validLines(fields, i)));
}
/** What "Combine into one box with lines" would take after fields[i]: the "(line N)" questions right after it, else the next question when it is a one-line text with the same width and box. */
export function lineRun(fields: Field[], i: number): string[] {
  const f = fields[i];
  if (!plain(f) || followerIds(fields).has(f.id)) return [];
  const like = (g: Field | undefined) => plain(g) && g!.cols === f.cols && g!.box === f.box;
  const out: string[] = [];
  for (let j = i + 1; j < fields.length && out.length < LINES_MAX - 1 && like(fields[j]) && /\(line \d+\)\s*$/i.test(fields[j].label); j++) out.push(fields[j].id);
  if (!out.length && like(fields[i + 1])) out.push(fields[i + 1].id);
  return out;
}
