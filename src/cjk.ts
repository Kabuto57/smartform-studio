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

export type CjkName = "ANC" | "ANT"; // Simplified, Traditional (AcroForm field /DA, UCS-2 CMap)
export type PageCjkName = "FSC" | "FTC"; // Simplified, Traditional (page /Contents & widget /AP /N, Identity-H + GIDs)
export interface Cjk {
  fonts: Record<CjkName, PDFFont>;
  has: Record<CjkName, Set<number>>;
  refs: Record<CjkName, PDFRef>;
  pageRefs: Record<PageCjkName, PDFRef>;
  gid: Record<CjkName, (cp: number) => number>;
}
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
/** The 2-byte big-endian GID hex string of `text` for page streams using Identity-H (never calls pdffont.encodeText). */
export const gidHex = (cjk: Cjk, font: CjkName, text: string) =>
  "<" + [...text].map(ch => { const c = ch.codePointAt(0)!; return hex4(cjk.gid[font](c > 0xffff ? 0x3f : c)); }).join("") + ">";

/** Valid ToUnicode CMap mapping 2-byte GIDs to Unicode, chunked to at most 100 entries per beginbfchar block (PDF 1.7 / ISO 32000-1). */
function gidToUnicodeCmap(pairs: [number, number][]): string {
  const blocks: string[] = [];
  for (let k = 0; k < pairs.length; k += 100) {
    const slice = pairs.slice(k, k + 100);
    blocks.push(`${slice.length} beginbfchar\n${slice.map(([g, cp]) => `<${hex4(g)}> <${hex4(cp)}>`).join("\n")}\nendbfchar`);
  }
  return `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
}

export async function embedCjk(doc: PDFDocument): Promise<Cjk> {
  doc.registerFontkit(fontkit);
  const fonts = {} as Cjk["fonts"], has = {} as Cjk["has"], refs = {} as Cjk["refs"], pageRefs = {} as Cjk["pageRefs"], gidMap = {} as Cjk["gid"];
  for (const n of ["ANC", "ANT"] as const) {
    const bytes = await load(urls[n]), tag = n === "ANC" ? "SC" : "TC", fk: any = fontkit.create(bytes);
    const font = fonts[n] = await doc.embedFont(bytes, { subset: false, customName: `ArimoNoto${tag}-Regular` }); // (no random tag on the name)
    await font.embed(); // (before any encodeText: that would mark the font modified and embed it a second time at save; we never call it)
    const cps: number[] = [...(fk.characterSet as Set<number>)].filter(c => c <= 0xffff).sort((a, b) => a - b);
    const glyphIds = new Map<number, number>(), gidToCp = new Map<number, number>();
    for (const c of cps) {
      const g: number = fk.glyphForCodePoint(c).id;
      glyphIds.set(c, g);
      if (g > 0 && c > 0 && !gidToCp.has(g)) gidToCp.set(g, c);
    }
    const fallbackGid: number = fk.glyphForCodePoint(0x3f).id;
    const gid = (c: number): number => glyphIds.get(c) ?? fk.glyphForCodePoint(c).id ?? fallbackGid;
    const lines: string[] = [];
    for (let i = 0, j = 0; i < cps.length; i = j + 1) { // runs of consecutive code points with consecutive glyph ids
      for (j = i; j + 1 < cps.length && cps[j + 1] === cps[j] + 1 && gid(cps[j + 1]) === gid(cps[i]) + (j + 1 - i); j++);
      lines.push(`<${hex4(cps[i])}> <${hex4(cps[j])}> ${gid(cps[i])}`);
    }
    const blocks: string[] = [];
    for (let k = 0; k < lines.length; k += 100) blocks.push(`${Math.min(100, lines.length - k)} begincidrange\n${lines.slice(k, k + 100).join("\n")}\nendcidrange`);
    const name = `ANC-${tag}-UCS2`, cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> def\n/CMapName /${name} def\n/CMapType 1 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
    const stream = doc.context.flateStream(Uint8Array.from(cmap, c => c.charCodeAt(0)), { Type: "CMap", CMapName: name, CIDSystemInfo: { Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Identity"), Supplement: 0 } });
    const type0 = doc.context.lookup(font.ref, PDFDict), cidRef = type0.lookup(PDFName.of("DescendantFonts"), PDFArray).get(0) as PDFRef, cid = doc.context.lookup(cidRef, PDFDict);
    type0.set(PDFName.of("Encoding"), doc.context.register(stream));
    type0.delete(PDFName.of("ToUnicode")); // (pdf-lib's ToUnicode has >100 entries in one block and maps GIDs rather than UCS-2 codes, breaking Acrobat /AP & /DA)
    doc.context.lookup(cid.get(PDFName.of("FontDescriptor")), PDFDict).set(PDFName.of("Flags"), PDFNumber.of(32)); // Nonsymbolic

    // Lightweight Identity-H Type0 wrapper for page /Contents streams, sharing the exact same DescendantFonts cidRef (no duplicate TTF)
    const tuCmap = gidToUnicodeCmap([...gidToCp.entries()].sort((a, b) => a[0] - b[0]));
    const tuRef = doc.context.register(doc.context.flateStream(Uint8Array.from(tuCmap, c => c.charCodeAt(0))));
    const pageName: PageCjkName = n === "ANC" ? "FSC" : "FTC";
    pageRefs[pageName] = doc.context.register(doc.context.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: `ArimoNoto${tag}-Regular`,
      Encoding: "Identity-H",
      DescendantFonts: [cidRef],
      ToUnicode: tuRef,
    }));

    has[n] = new Set(cps);
    refs[n] = font.ref;
    gidMap[n] = gid;
  }
  return { fonts, has, refs, pageRefs, gid: gidMap };
}

/** The font for one run of Chinese: Simplified, unless it holds a character only the Traditional font has (chosen per run, so one line may hold both). */
export const pick = (c: Cjk, text: string): CjkName => ([...text].every(ch => !CJK.test(ch) || c.has.ANC.has(ch.codePointAt(0)!)) ? "ANC" : "ANT");

const fmt = (n: number) => n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
const esc = (s: string) => s.replace(/[\\()]/g, "\\$&");
/** Text-showing operators for `text` at `size`: Latin runs in the font resource `latin`, Chinese runs in the embedded Identity-H font FSC/FTC + GID hex (without it, "?"). `bold`: a stroke colour thickens the Chinese strokes (the font is embedded in one weight). */
export function show(text: string, latin: string, size: number, cjk?: Cjk, bold?: string): string {
  return text.split(new RegExp(`([${CJK_CLASS}]+)`)).map((run, i) => {
    if (!run) return "";
    if (i % 2 === 0) return `/${latin} ${fmt(size)} Tf (${esc(run)}) Tj`;
    if (!cjk) return `/${latin} ${fmt(size)} Tf (${"?".repeat(run.length)}) Tj`;
    const anc = pick(cjk, run), name = anc === "ANC" ? "FSC" : "FTC", hex = gidHex(cjk, anc, run);
    return `/${name} ${fmt(size)} Tf ${bold ? `2 Tr ${bold} RG ${fmt(size * 0.03)} w ${hex} Tj 0 Tr` : `${hex} Tj`}`;
  }).join(" ");
}
