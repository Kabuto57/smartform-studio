// CHINESE IN THE PDF. Page text in Chinese is drawn with Noto Sans SC / TC (src/fonts, pre-cut to the common characters), embedded WHOLE
// (not subset) by pdf-lib + fontkit: Acrobat does not draw newly typed characters from a subset, and answer boxes use the same fonts, so a
// customer needs no Asian font pack. Latin text stays Arial/Helvetica in labels; a mixed label is drawn in runs.
import { PDFDocument, PDFFont, PDFRef } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { CJK, CJK_CLASS } from "./layout";

export type CjkName = "FSC" | "FTC";
export interface Cjk { fonts: Record<CjkName, PDFFont>; has: Record<CjkName, Set<number>>; refs: Record<CjkName, PDFRef> }

// (literal `new URL(.., import.meta.url)` so vite bundles the files; in node (tests, headless export) the URL is a file: path)
const urls = { FSC: new URL("./fonts/NotoSansSC-Subset.ttf", import.meta.url), FTC: new URL("./fonts/NotoSansTC-Subset.ttf", import.meta.url) };
async function load(u: URL): Promise<Uint8Array> {
  if (u.protocol === "file:") { const mod = "node:fs/promises"; return new Uint8Array(await (await import(/* @vite-ignore */ mod)).readFile(u)); }
  return new Uint8Array(await (await fetch(u)).arrayBuffer());
}

/** Does this form (or its answers) hold any Chinese? Only then are the fonts loaded and embedded. */
export const needsCjk = (...v: unknown[]) => CJK.test(JSON.stringify(v));

export async function embedCjk(doc: PDFDocument): Promise<Cjk> {
  doc.registerFontkit(fontkit);
  const fonts = {} as Cjk["fonts"], has = {} as Cjk["has"], refs = {} as Cjk["refs"];
  for (const n of ["FSC", "FTC"] as const) {
    fonts[n] = await doc.embedFont(await load(urls[n]), { subset: false });
    has[n] = new Set(fonts[n].getCharacterSet());
    refs[n] = fonts[n].ref;
  }
  return { fonts, has, refs };
}

/** The font for one run of Chinese: Simplified, unless it holds a character only the Traditional font has (chosen per run, so one line may hold both). */
export const pick = (c: Cjk, text: string): CjkName => ([...text].every(ch => !CJK.test(ch) || c.has.FSC.has(ch.codePointAt(0)!)) ? "FSC" : "FTC");

const fmt = (n: number) => n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
const esc = (s: string) => s.replace(/[\\()]/g, "\\$&");
/** Text-showing operators for `text` at `size`: Latin runs in the font resource `latin`, Chinese runs in the embedded font (without it, "?"). `bold`: a stroke colour thickens the Chinese strokes (Noto is embedded in one weight). */
export function show(text: string, latin: string, size: number, cjk?: Cjk, bold?: string): string {
  return text.split(new RegExp(`([${CJK_CLASS}]+)`)).map((run, i) => {
    if (!run) return "";
    if (i % 2 === 0) return `/${latin} ${fmt(size)} Tf (${esc(run)}) Tj`;
    if (!cjk) return `/${latin} ${fmt(size)} Tf (${"?".repeat(run.length)}) Tj`;
    const name = pick(cjk, run), hex = cjk.fonts[name].encodeText(run).toString();
    return `/${name} ${fmt(size)} Tf ${bold ? `2 Tr ${bold} RG ${fmt(size * 0.03)} w ${hex} Tj 0 Tr` : `${hex} Tj`}`;
  }).join(" ");
}
