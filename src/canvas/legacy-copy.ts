// An older fixed copy kept every piece of printed text as its own section (no title, no questions, the words in `note`, placed by `frame`).
// Now such words are `Template.texts`. This turns the old shape into the new one when a form is opened; running it again changes nothing.
import type { Template } from "../model";

export function migrateCopy(t: Template): Template {
  if (!t.sections.length || !t.sections.every(s => s.frame)) return t; // only a fixed copy
  const texts = [...(t.texts ?? [])], keep: Template["sections"] = [];
  for (const s of t.sections) {
    const bare = !s.title && !s.fields.length && !s.bankOnly && !s.ellipse && !s.signoff && !s.blocks?.length && !s.buttons?.length && !(s.frame as { edges?: string }).edges; // draws nothing but its words
    if (!bare) keep.push(s);
    else if (s.note) texts.push({ text: s.note, frame: s.frame!, layer: keep.length, ...(s.showIf && { showIf: s.showIf }), ...(s.move && { move: s.move }) });
    // (no words, nothing drawn: dropped)
  }
  if (!keep.length || keep.length === t.sections.length) return t; // (a form of nothing but words is left alone: it would stop being a fixed copy)
  return { ...t, sections: keep, texts };
}
