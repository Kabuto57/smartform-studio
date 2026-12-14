// CHINESE IN THE PDF. One packed font per script (src/fonts/ArimoNotoSC.ttf / ArimoNotoTC.ttf, built by scripts/make-merged-font.py): Arimo's Latin (Arial's metrics)
// + the Noto Sans SC / TC Chinese cut, upem 1000, Arimo's vertical metrics. Embedded WHOLE (not subset) by pdf-lib + fontkit, then made to take typed Unicode in Acrobat
// (tested, #65): an embedded Unicode CMap (2-byte UCS-2 code -> glyph id) as /Encoding, untagged BaseFont, Nonsymbolic flags, ToUnicode. Acrobat uses it for TYPED text:
// one box takes English, Chinese and a mix, one line, centred. It draws Chinese labels, every Chinese-capable answer box (/DA `/ANC 0 Tf 0 g`) and its appearance.
// (Subset would save about 2 MB, but tests/chinese.test.mjs checks the whole fonts' outlines through their cmap; a subset has none.)
import { PDFArray, PDFDict, PDFDocument, PDFFont, PDFName, PDFNumber, PDFRef, PDFString } from "pdf-lib";
import * as fkmod from "@pdf-lib/fontkit";
// fontkit 1.x has a default export, 2.x only named ones (the work mirror installs 2.0.4 under this name): take whichever exists.
const fontkit: any = (fkmod as any).default ?? fkmod;
import { CJK, CJK_CLASS } from "./layout";

export type CjkName = "ANC" | "ANT"; // Simplified, Traditional
export interface Cjk { fonts: Record<CjkName, PDFFont>; has: Record<CjkName, Set<number>>; refs: Record<CjkName, PDFRef> }
/** Arimo's metrics per em (hhea, scaled to upem 1000): a line is ASC + DESC high. */
export const ASC = 0.905, DESC = 0.212, LINE = ASC + DESC;

// (literal `new URL(.., import.meta.url)` so vite bundles the files; in node (tests, headless export) the URL is a file: path)
const urls = { ANC: new URL("./fonts/ArimoNotoSC.ttf", import.meta.url), ANT: new URL("./fonts/ArimoNotoTC.ttf", import.meta.url) };
async function load(u: URL): Promise<Uint8Array> {
  if (u.protocol === "file:") { const mod = "node:fs/promises"; return new Uint8Array(await (await import(/* @vite-ignore */ mod)).readFile(u)); }
  return new Uint8Array(await (await fetch(u)).arrayBuffer());
}

/** Does this form (or its answers) hold any Chinese? Only then are the fonts loaded and embedded. */
export const needsCjk = (...v: unknown[]) => CJK.test(JSON.stringify(v));

const hex4 = (n: number) => n.toString(16).padStart(4, "0").toUpperCase();
/** The code string of `text`: 2-byte UCS-2 codes (the font's /Encoding CMap maps them to glyphs; a character above U+FFFF draws "?"). */
export const code = (text: string) => "<" + [...text].map(ch => { const c = ch.codePointAt(0)!; return hex4(c > 0xffff ? 0x3f : c); }).join("") + ">";

export async function embedCjk(doc: PDFDocument): Promise<Cjk> {
  doc.registerFontkit(fontkit);
  const fonts = {} as Cjk["fonts"], has = {} as Cjk["has"], refs = {} as Cjk["refs"];
  for (const n of ["ANC", "ANT"] as const) {
    const bytes = await load(urls[n]), tag = n === "ANC" ? "SC" : "TC", fk: any = fontkit.create(bytes);
    const font = fonts[n] = await doc.embedFont(bytes, { subset: false, customName: `ArimoNoto${tag}-Regular` }); // (no random tag on the name)
    await font.embed(); // (before any encodeText: that would mark the font modified and embed it a second time at save; we never call it)
    const cps: number[] = [...(fk.characterSet as Set<number>)].filter(c => c <= 0xffff).sort((a, b) => a - b), gid = (c: number): number => fk.glyphForCodePoint(c).id;
    const lines: string[] = [];
    for (let i = 0, j = 0; i < cps.length; i = j + 1) { // runs of consecutive code points with consecutive glyph ids
      for (j = i; j + 1 < cps.length && cps[j + 1] === cps[j] + 1 && gid(cps[j + 1]) === gid(cps[i]) + (j + 1 - i); j++);
      lines.push(`<${hex4(cps[i])}> <${hex4(cps[j])}> ${gid(cps[i])}`);
    }
    const blocks: string[] = [];
    for (let k = 0; k < lines.length; k += 100) blocks.push(`${Math.min(100, lines.length - k)} begincidrange\n${lines.slice(k, k + 100).join("\n")}\nendcidrange`);
    const name = `ANC-${tag}-UCS2`, cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> def\n/CMapName /${name} def\n/CMapType 1 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
    const stream = doc.context.flateStream(Uint8Array.from(cmap, c => c.charCodeAt(0)), { Type: "CMap", CMapName: name, CIDSystemInfo: { Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Identity"), Supplement: 0 } });
    const type0 = doc.context.lookup(font.ref, PDFDict), cid = doc.context.lookup(type0.lookup(PDFName.of("DescendantFonts"), PDFArray).get(0), PDFDict);
    type0.set(PDFName.of("Encoding"), doc.context.register(stream));
    doc.context.lookup(cid.get(PDFName.of("FontDescriptor")), PDFDict).set(PDFName.of("Flags"), PDFNumber.of(32)); // Nonsymbolic
    has[n] = new Set(cps);
    refs[n] = font.ref;
  }
  return { fonts, has, refs };
}

/** The font for one run of Chinese: Simplified, unless it holds a character only the Traditional font has (chosen per run, so one line may hold both). */
export const pick = (c: Cjk, text: string): CjkName => ([...text].every(ch => !CJK.test(ch) || c.has.ANC.has(ch.codePointAt(0)!)) ? "ANC" : "ANT");

const fmt = (n: number) => n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
const esc = (s: string) => s.replace(/[\\()]/g, "\\$&");
/** Text-showing operators for `text` at `size`: Latin runs in the font resource `latin`, Chinese runs in the embedded font (without it, "?"). `bold`: a stroke colour thickens the Chinese strokes (the font is embedded in one weight). */
export function show(text: string, latin: string, size: number, cjk?: Cjk, bold?: string): string {
  return text.split(new RegExp(`([${CJK_CLASS}]+)`)).map((run, i) => {
    if (!run) return "";
    if (i % 2 === 0) return `/${latin} ${fmt(size)} Tf (${esc(run)}) Tj`;
    if (!cjk) return `/${latin} ${fmt(size)} Tf (${"?".repeat(run.length)}) Tj`;
    const name = pick(cjk, run), hex = code(run);
    return `/${name} ${fmt(size)} Tf ${bold ? `2 Tr ${bold} RG ${fmt(size * 0.03)} w ${hex} Tj 0 Tr` : `${hex} Tj`}`;
  }).join(" ");
}
