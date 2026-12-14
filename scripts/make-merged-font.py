# Builds src/fonts/ArimoNotoSC.ttf and ArimoNotoTC.ttf: the Noto Sans SC / TC cuts (src/fonts/NotoSans{SC,TC}-Subset.ttf, upem 1000) with their Latin
# glyphs replaced by Arimo's (Arial-metric-compatible, OFL 1.1), scaled to upem 1000, and Arimo's vertical metrics so a viewer lays a
# line out like Arial. These are the PDF's answer-box and Chinese-label fonts (src/cjk.ts).
#   python3 scripts/make-merged-font.py <Arimo-Regular.ttf, from github.com/googlefonts/Arimo fonts/ttf> [fonts folder, default src/fonts]
# Needs fontTools. Licences: src/fonts/OFL.txt (Noto) and src/fonts/OFL-Arimo.txt (Arimo); both OFL 1.1, no Reserved Font Name on Arimo.
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.recordingPen import DecomposingRecordingPen

arimo_path = sys.argv[1]
folder = sys.argv[2] if len(sys.argv) > 2 else "src/fonts"

def build(script):
    noto_path, out = f"{folder}/NotoSans{script}-Subset.ttf", f"{folder}/ArimoNoto{script}.ttf"
    FAMILY, PS = f"Arimo Noto {script}", f"ArimoNoto{script}-Regular"
    ar, f = TTFont(arimo_path), TTFont(noto_path)
    k = 1000 / ar["head"].unitsPerEm
    # Basic Latin + Latin-1 + the punctuation an English form uses (curly quotes, dashes, bullet, ellipsis, euro)
    chars = list(range(0x20, 0x7F)) + list(range(0xA0, 0x100)) + [0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x20AC]
    acmap, gs = ar.getBestCmap(), ar.getGlyphSet()
    order, glyf, hmtx = f.getGlyphOrder(), f["glyf"], f["hmtx"]
    newcmap, added = {}, {}
    for cp in chars:
        an = acmap.get(cp)
        if an is None: continue
        if an not in added:  # one new glyph per Arimo glyph (e.g. space and nbspace share one)
            name = "arimo." + an
            pen = TTGlyphPen(None)
            rec = DecomposingRecordingPen(gs); gs[an].draw(rec)  # flatten composites
            rec.replay(TransformPen(pen, (k, 0, 0, k, 0, 0)))
            g = pen.glyph(); g.recalcBounds(glyf)
            glyf.glyphs[name] = g; order.append(name)
            hmtx.metrics[name] = (round(ar["hmtx"][an][0] * k), round(g.xMin) if g.numberOfContours else 0)
            added[an] = name
        newcmap[cp] = added[an]
    f.setGlyphOrder(order); glyf.glyphOrder = order
    for t in f["cmap"].tables:
        if t.isUnicode(): t.cmap.update(newcmap)

    # vertical metrics: Arimo's, scaled
    h, o, ao = f["hhea"], f["OS/2"], ar["OS/2"]
    s = lambda v: round(v * k)
    h.ascent, h.descent, h.lineGap = s(ar["hhea"].ascent), s(ar["hhea"].descent), s(ar["hhea"].lineGap)
    o.sTypoAscender, o.sTypoDescender, o.sTypoLineGap = s(ao.sTypoAscender), s(ao.sTypoDescender), s(ao.sTypoLineGap)
    o.usWinAscent, o.usWinDescent = s(ao.usWinAscent), s(ao.usWinDescent)
    o.sCapHeight, o.sxHeight, o.xAvgCharWidth = s(ao.sCapHeight), s(ao.sxHeight), s(ao.xAvgCharWidth)
    o.fsSelection |= 1 << 7  # USE_TYPO_METRICS, as Arimo
    o.fsType, o.usWeightClass = 0, 400

    # clean names (the Noto instance still said "Thin")
    copy = "Arimo: Copyright The Arimo Project Authors (github.com/googlefonts/Arimo), OFL 1.1. Noto Sans SC: (c) 2014-2021 Adobe (www.adobe.com), OFL 1.1."
    nm = f["name"]; nm.names = [n for n in nm.names if n.nameID in (13, 14)]
    for i, v in {0: copy, 1: FAMILY, 2: "Regular", 3: "1.0;" + PS, 4: FAMILY, 5: "Version 1.0", 6: PS}.items(): nm.setName(v, i, 3, 1, 0x409)
    f["glyf"].padding = 4  # fontkit (pdf-lib) copies glyph data as it is: unpadded glyphs come out blank in a subset
    f.save(out)
    print(out, len(order), "glyphs;", len(added), "Arimo glyphs for", len(newcmap), "characters")

for script in ('SC', 'TC'): build(script)
