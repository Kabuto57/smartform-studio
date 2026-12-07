// IS THIS FORM STILL THE SMART FORM IT CAME FROM? An edited form (a country version, edits in a changes file, added questions or
// sections, rules) is any smart form whose description differs from the one copied from lc-form (canvas/smartforms.json).
import { SMART_FORMS } from "../canvas/forms";
import type { Template } from "../form/types";

/** JSON with the keys of every object sorted: equal whatever order the keys were added in. */
export const canonical = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));

let stock: Map<string, (typeof SMART_FORMS)[number]> | undefined;
/** The smart form `t` still is (the same description, whatever its file and pdfName say), or undefined for an edited or other form. */
export function stockForm(t: Template) {
  stock ??= new Map(SMART_FORMS.map(f => [canonical(f.form), f]));
  return stock.get(canonical({ ...t, file: undefined, pdfName: undefined }));
}
