// Small helpers the PDF builders share: numbers and text the way lc-form's layout.py writes them into a PDF.
import type { RGB } from "../canvas/layout";

/** A number in a drawing command: at most 4 decimals, no trailing zeros (12.5, not 12.5000). layout.py fmt. */
export const fmt = (n: number) => n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
/** A number stored in a PDF object: whole numbers as integers, others rounded to 4 decimals. layout.py num. */
export const num = (n: number) => (Number.isInteger(n) ? n : Math.round(n * 1e4) / 1e4);
/** A colour as drawing-command text, e.g. "0.8 0 0". */
export const rgbText = (c: RGB) => c.map(fmt).join(" ");
/** Text inside a drawing command, with ( ) and backslash escaped. */
export const pdfString = (s: string) => s.replace(/[\\()]/g, "\\$&");
/** JSON as JavaScript writes it (what lc-form's js_json gives): no spaces, non-ASCII kept. */
export const jsJson = (v: unknown) => JSON.stringify(v);
/** Replaces every occurrence of a piece of text (Python's str.replace; JS replace would read "$" in the new text). */
/** Fills __KEY__ placeholders in ONE pass: inserted text is never scanned again (a label that says "__FORM__" stays a label). */
export const fill = (s: string, values: Record<string, string>) => s.replace(/__([A-Z]+)__/g, (m, k: string) => (Object.hasOwn(values, k) ? values[k] : m));
export const replaceAll = (s: string, from: string, to: string) => s.split(from).join(to);

/** Text as bytes for a page's drawing (Python's cp1252 with "replace"): the Euro sign is 0x80, what it can't draw is "?". */
export function cp1252(s: string): Uint8Array {
  return Uint8Array.from(s, ch => {
    const c = ch.charCodeAt(0);
    return c < 0x80 || (c >= 0xa0 && c <= 0xff) ? c : c === 0x20ac ? 0x80 : 0x3f;
  });
}
/** Text as bytes for a box's look (Python's latin-1 with "replace"). */
export const latin1 = (s: string): Uint8Array => Uint8Array.from(s, ch => (ch.charCodeAt(0) <= 0xff ? ch.charCodeAt(0) : 0x3f));
