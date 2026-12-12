# Regenerates the two vendored fonts from the official Noto Sans SC / TC variable fonts (see README "Chinese text").
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset
def gb2312():
    s=set()
    for hi in range(0xB0,0xD8):
        for lo in range(0xA1,0xFF):
            try: s.add(bytes([hi,lo]).decode("gb2312"))
            except: pass
    return s
def big5_common():  # Big5 level 1, the 4808 most used
    s=set()
    for hi in range(0xA4,0xC7):
        for lo in list(range(0x40,0x7F))+list(range(0xA1,0xFF)):
            try: s.add(bytes([hi,lo]).decode("big5"))
            except: pass
    return set(sorted(s,key=lambda c:c.encode("big5"))[:4808+0])
extra=set(chr(c) for c in range(0x20,0x7f))|set(chr(c) for c in list(range(0x3000,0x3040))+list(range(0xFF00,0xFFF0))+list(range(0x2010,0x2030))+list(range(0x2460,0x2470)))
for name,chars in (("SC",gb2312()),("TC",big5_common()|gb2312()&set()))if False else (("SC",gb2312()),("TC",big5_common())):
    f=TTFont(f"dl/NotoSans{name}.ttf")
    f=instancer.instantiateVariableFont(f,{"wght":400})
    opt=subset.Options(); opt.layout_features=[]; opt.hinting=False; opt.notdef_outline=True; opt.name_IDs=[0,1,2,3,4,5,6,13,14]; opt.glyph_names=False; opt.drop_tables+=["DSIG","GPOS","GSUB","GDEF","BASE","vhea","vmtx","kern","MVAR","STAT","meta"]
    s=subset.Subsetter(opt); s.populate(text="".join(sorted(chars|extra))); s.subset(f)
    f.save(f"sub/NotoSans{name}-Subset.ttf"); print(name,len(chars|extra))
