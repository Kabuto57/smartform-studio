import { isHash } from "./image-store";
import type { Template } from "../model";

/** The image hashes a form refers to (its logo and image blocks), each once. */
export function hashesOf(t: Template): string[] {
  const all = [t.logo?.img, ...t.sections.flatMap(s => (s.blocks ?? []).map(b => (b.type === "image" ? b.img : undefined)))];
  return [...new Set(all.filter(isHash))];
}
