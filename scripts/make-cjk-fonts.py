# Regenerates src/fonts/NotoSans{SC,TC}-Subset.ttf from the official Noto Sans SC / TC variable fonts (see README, "Chinese text").
#   python3 scripts/make-cjk-fonts.py <folder holding NotoSansSC.ttf and NotoSansTC.ttf, as downloaded> <output folder, e.g. src/fonts>
# Needs fontTools (pip install fonttools). Cuts: the Regular weight, no hinting or layout tables, and only the characters of
#   SC: GB2312 level 1 (3,755 common characters);  TC: Big5 level 1 (the 5,401 most used traditional characters);  both: ASCII, CJK and full-width punctuation.
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

src, out = sys.argv[1], sys.argv[2]

def gb2312_level1():
    s = set()
    for hi in range(0xB0, 0xD8):
        for lo in range(0xA1, 0xFF):
            try: s.add(bytes([hi, lo]).decode("gb2312"))
            except UnicodeDecodeError: pass
    return s

def big5_common():
    s = set()
    for hi in range(0xA4, 0xC7):  # A440-C67E, Big5 level 1
        for lo in list(range(0x40, 0x7F)) + list(range(0xA1, 0xFF)):
            try: s.add(bytes([hi, lo]).decode("big5"))
            except UnicodeDecodeError: pass
    return s  # (Big5 is in stroke order: cutting it short would drop the many-stroke characters, e.g. 體)

extra = set(chr(c) for c in range(0x20, 0x7F)) | set(chr(c) for c in list(range(0x3000, 0x3040)) + list(range(0xFF00, 0xFFF0)) + list(range(0x2010, 0x2030)) + list(range(0x2460, 0x2470)))
for name, chars in (("SC", gb2312_level1()), ("TC", big5_common())):
    f = instancer.instantiateVariableFont(TTFont(f"{src}/NotoSans{name}.ttf"), {"wght": 400})
    opt = subset.Options()
    opt.layout_features = []; opt.hinting = False; opt.notdef_outline = True; opt.glyph_names = False
    opt.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    opt.drop_tables += ["DSIG", "GPOS", "GSUB", "GDEF", "BASE", "vhea", "vmtx", "kern", "MVAR", "STAT", "meta"]
    s = subset.Subsetter(opt); s.populate(text="".join(sorted(chars | extra))); s.subset(f)
    f["glyf"].padding = 4  # fontkit (pdf-lib) copies glyph data as it is: unpadded glyphs come out blank in a subset
    f.save(f"{out}/NotoSans{name}-Subset.ttf")
    print(name, len(chars | extra), "characters")
