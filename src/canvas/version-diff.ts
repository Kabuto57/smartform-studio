// Plain-words differences between a saved version's form and the working copy, for the Versions tab's Compare. Reuses diffForm (countries/merge.ts):
// what it would record to turn the version into the working copy is read out as a list.
import { allFields } from "./edit";
import { diffForm } from "../countries/merge";
import type { Template } from "../model";

const KEYS: Record<string, string> = { label: "wording", required: "mandatory", max: "most characters", options: "options", cols: "width", box: "answer box length", height: "paragraph height", beside: "label beside the box" };
const HEAD: Record<string, string> = { title: "form title", note: "instructions", issuer: "issuer", code: "form code", buttons: "header buttons", rule: "header rule" };

/** What differs in the working copy compared with the version's form (empty: nothing). */
export function compareForms(version: Template, working: Template): string[] {
  const d = diffForm(version, working), name = new Map([...allFields(version), ...allFields(working)].map(f => [f.id, f.label || f.id]));
  const out: string[] = [];
  for (const id of d.hide ?? []) out.push(`Hidden in the working copy: ${name.get(id) ?? id}`);
  for (const a of d.add ?? []) out.push(`Added in the working copy: ${a.question.label || a.question.id}`);
  for (const [id, c] of Object.entries(d.change ?? {})) out.push(`${name.get(id) ?? id}: ${Object.keys(c).map(k => KEYS[k] ?? k).join(", ")} differ${Object.keys(c).length === 1 ? "s" : ""}`);
  if (d.move?.length) out.push(`Moved: ${d.move.map(m => name.get(m.id) ?? m.id).join(", ")}`);
  for (const k of Object.keys(d.sections ?? {})) out.push(`Section "${k}": width or minimum height differs`);
  for (const k of Object.keys(d.form ?? {})) out.push(`Header: ${HEAD[k] ?? k} differs`);
  if ("logo" in d) out.push("Header logo differs");
  if (d.blocks) out.push(`Design blocks differ (${Object.keys(d.blocks).length})`);
  return out;
}
