// THE MAIN-MENU PDF: one PDF with a menu page and every form, built in the browser
// A port of lc-form's build_all.py. The PDF opens with ONLY the menu page. Every form's pages are hidden page templates ("LC_0",
// "LC_1" ..., and "LC_qrx" for the extra QR code page): ticking the terms box and clicking a form runs openForm (the document script
// "00 menu", MENU_JS in acrobat-js.ts), which copies that form's templates in after the menu. Each form keeps its own fields
// ("LC.applicant_name") and its own scripts, renamed to match (scoped()). The caller says WHICH forms and how the menu is grouped
// (MenuConfig), so a version of the menu with other forms uses the same builder.
import { PDFDict, PDFDocument, PDFName, PDFRef } from "pdf-lib";
import type { Template, Values } from "../form/types";
import { ACCENT, H, M, W, safe, width, wrap } from "../canvas/layout";
import { FUNCTIONS, MENU, MENU_JS, TERMS_TEXT } from "./acrobat-js";
import { hiddenPage, addForm, javascript, lit, pageFonts, sealPage, type FormPage } from "./form-pdf";
import { cp1252, fmt, latin1, num, pdfString, replaceAll } from "./text";

export interface MenuEntry { code: string; form: Template; answers: Values }   // code: the form's name in field names ("LC" -> "LC.applicant_name")
export interface MenuConfig { title: string; terms: string; groups: { group: string; forms: MenuEntry[] }[] }

/** A country's menu: its own title, and which forms (by file name) in what order. The groups stay as in lc-form's menu; a group left empty is dropped. */
export interface MenuOptions { title?: string; files?: string[] }

/** The menu lc-form's build_all.py makes: its groups and form codes, the terms wording, from the forms the Studio has (by file name). */
export function mainMenu(forms: { file: string; form: Template; defaults: Values }[], options: MenuOptions = {}): MenuConfig {
  const { files } = options, rank = (file: string) => files?.indexOf(file) ?? 0;
  return {
    title: options.title ?? "Trade Application Forms", terms: TERMS_TEXT,
    groups: MENU.map(([group, list]) => ({
      group, forms: list.filter(([file]) => !files || files.includes(file)).sort((a, b) => rank(a[0]) - rank(b[0])).map(([file, code]) => {
        const f = forms.find(x => x.file === file);
        if (!f) throw new Error(`The main menu needs ${file}, which is not among the smart forms`);
        return { code, form: f.form, answers: f.defaults };
      }),
    })).filter(g => g.forms.length),
  };
}

// ---- One form's scripts, made to work beside the others (build_all.py scoped)
/** A form's JavaScript, rewritten for the joined PDF: its fields are "CODE.name", its functions "lcRules_CODE" ..., Reset form clears only
 *  this form, and Print Form prints only this form's pages (its first page is found when the button is pressed, as the form's QR code page
 *  minus beforeQr, the number of pages in front of it in the form). */
export function scoped(js: string, code: string, beforeQr: number): string {
  // a box with widgets on a template and on a spawned page may give an array (or -1) for .page: lcPageOf gives the spawned page number
  js = js.replace(/\b((?:d|this)\.getField\("__qr"\))\.page\b/g, (_, g: string) => `lcPageOf(${g})`);
  js = js.replace(/\b(qrBox|field)\.page\b/g, (_, g: string) => `lcPageOf(${g})`);
  js = replaceAll(js, "getField(", `getField("${code}." + `);
  js = replaceAll(js, "n = d.getNthFieldName(i);", `n = d.getNthFieldName(i); if (n.indexOf("${code}.") != 0) continue; n = n.slice(${code.length + 1});`);
  js = js.replace(new RegExp(`\\b(${FUNCTIONS.join("|")})\\b`, "g"), m => `${m}_${code}`);
  js = replaceAll(js, "this.print(true, 0, ", `this.print(true, lcPageOf(this.getField("${code}.__qr")) - ${beforeQr}, `);
  // an extra QR code page: this form's template, put right after the QR code page and the extra pages already there
  const call = 'lcSpawnExtra(d, "qrx", d.numPages)';
  if (!js.includes(call) && js.includes("lcSpawnExtra")) throw new Error("scoped(): the extra QR page call changed");
  js = replaceAll(js, call, `lcSpawnExtra(d, "${code}_qrx", lcPageOf(d.getField("${code}.__qr")) + pages.length + 1)`);
  js = replaceAll(js, "this.resetForm();", `this.resetForm(["${code}"]);`);
  // the hidden __checks calculation runs only for this form: its own box changed, or, with no box named, only while one of its pages is on screen
  const here = `(function (d) { var q = lcPageOf(d.getField("${code}.__qr")), p = d.pageNum; return q >= 1 && p >= q - ${beforeQr} && ` +
    `(p <= q || (p <= q + 7 && p <= q + lcExtra_${code}(d).length)); })(this)`;
  return replaceAll(js, "/*calc*/", `if (event.source ? String(event.source.name).indexOf("${code}.") == 0 : ${here}) `);
}

/** Python's json.dumps of a flat object ("key": value, separated by ", "), which MENU_JS's placeholders are filled with. */
function pyJson(o: Record<string, string | number>): string {
  const str = (s: string) => `"${s.replace(/[\\"\u0000-\u001f\u007f-￿]/g, c =>
    ({ "\\": "\\\\", '"': '\\"', "\n": "\\n", "\r": "\\r", "\t": "\\t", "\b": "\\b", "\f": "\\f" } as Record<string, string>)[c] ?? (c === "\u007f" ? c : `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`))}"`;
  return `{${Object.entries(o).map(([k, v]) => `${str(k)}: ${typeof v === "number" ? v : str(v)}`).join(", ")}}`;
}

// ---- The menu page
const GREY: [number, number, number] = [0.35, 0.35, 0.35];
const textOp = (s: string, x: number, y: number, size: number, bold = false, colour: readonly number[] = [0, 0, 0]) =>
  `BT /${bold ? "F2" : "F1"} ${fmt(size)} Tf ${colour.map(fmt).join(" ")} rg ${fmt(x)} ${fmt(y)} Td (${pdfString(safe(s))}) Tj ET`;

export async function buildMenuPdf(config: MenuConfig): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context, fonts = pageFonts(doc);
  const menu = doc.addPage([W, H]);
  const menuPage: FormPage = { dict: menu.node, ref: menu.ref, ops: [], annots: [] };
  const zapf = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "ZapfDingbats" }));

  const parents: PDFRef[] = [], recalcs: PDFRef[] = [], scripts: [string, PDFRef][] = [], templates: [string, PDFRef][] = [];
  const entries: { group: string; title: string; formCode: string; code: string }[] = [], pagesOf: Record<string, number> = {};
  const action = (code: string) => javascript(doc, code);

  for (const { group, forms } of config.groups)
    for (const { code, form, answers } of forms) {
      let before = 0;
      const parts = addForm(doc, form, answers, {
        makePage: () => hiddenPage(doc), scriptLinks: true,
        js: pages => { before = pages - 1; return text => scoped(text, code, before); },
      });
      if (parts.laid.qr.page !== parts.pages.length - 1) throw new Error(`${code}: the QR code page is not the last page`);
      // the form's fields go under one parent field named after the form ("BG" -> "BG.applicant_name")
      const parent = ctx.obj({ T: lit(code), Kids: parts.fields });
      const parentRef = ctx.register(parent);
      for (const f of parts.fields) ctx.lookup(f, PDFDict).set(PDFName.of("Parent"), parentRef);
      parents.push(parentRef);
      recalcs.push(parts.checks);
      scripts.push([`${String(scripts.length).padStart(2, "0")} ${code}`, ctx.register(ctx.obj({ S: "JavaScript", JS: ctx.register(ctx.flateStream(cp1252(parts.docScript))) }))]);
      parts.pages.forEach((p, pi) => { // a "Main menu" button beside Check form / Reset form
        const x = W - M - 3 * 68 + 4 - (pi === 0 ? parts.laid.headerShift : 0);
        p.ops.push(`q ${ACCENT.map(fmt).join(" ")} rg ${fmt(x)} ${fmt(H - 25)} 64 13 re f Q ` + textOp("Main menu", x + (64 - width("Main menu", 8)) / 2, H - 21.5, 8, false, [1, 1, 1]));
        p.annots.push(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: [x, H - 25, x + 64, H - 12].map(num), Border: [0, 0, 0], A: action(`menuBack(this, "${code}");`) })));
      });
      for (const p of [...parts.pages, parts.template]) sealPage(doc, p, fonts);
      parts.pages.forEach((p, k) => templates.push([`${code}_${k}`, p.ref]));
      templates.push([`${code}_qrx`, parts.template.ref]);
      entries.push({ group, title: form.title, formCode: /[A-Z]+-\d+/.exec(form.formCode ?? "")?.[0] ?? "", code });
      pagesOf[code] = before + 1;
    }

  // the menu page
  const ops = [textOp("DEMO BANK · TRADE SERVICES", M, H - 28, 9, true), `0 G 0.8 w ${fmt(M)} ${fmt(H - 34)} m ${fmt(W - M)} ${fmt(H - 34)} l S`, textOp(config.title, M, H - 58, 15, true),
    textOp("Please select the form that you require. Every form is kept in this PDF after this page, with its own answers; Main menu brings you back here.", M, H - 76, 9)];
  const terms = wrap(config.terms, 9, W - 2 * M - 24);
  terms.forEach((ln, k) => ops.push(textOp(ln, M + 24, H - 98 - k * 11, 9)));
  const boxRect = [M, H - 100, M + 12, H - 88];
  let y = H - 128 - 11 * (terms.length - 1);
  const links: [number[], string][] = [];
  for (const { group } of config.groups) {
    ops.push(textOp(group, M, y, 12, true));
    y -= 18;
    for (const e of entries.filter(e => e.group === group)) {
      const lines = wrap(e.title, 9.5, W - 2 * M - 18 - 130);
      lines.forEach((ln, k) => ops.push(textOp(ln, M + 18, y - k * 11.5, 9.5)));
      ops.push(textOp(`Form ${e.formCode}`, W - M - width(`Form ${e.formCode}`, 8), y, 8, false, GREY));
      links.push([[M + 14, y - 4 - 11.5 * (lines.length - 1), W - M, y + 11], e.code]);
      y -= 17 + 11.5 * (lines.length - 1);
    }
    y -= 10;
  }
  ops.push(textOp("Open this PDF in Adobe Acrobat or Reader with JavaScript on: the forms are checked, and a click here goes to a form, only with JavaScript.", M, 50, 8, false, GREY));
  if (y <= 70) throw new Error("menu text runs into the footer");
  menuPage.ops = ops;
  for (const [rect, code] of links)
    menuPage.annots.push(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: rect.map(num), Border: [0, 0, 0], A: action(`openForm(this, "${code}");`) })));

  // the terms tick box (field "ACCEPT"): black outline, white, a tick when on; off = /Off, on = /Yes
  const [bw, bh] = [boxRect[2] - boxRect[0], boxRect[3] - boxRect[1]];
  const box = `1 g 0 0 ${fmt(bw)} ${fmt(bh)} re f 0 G 0.75 w 0.375 0.375 ${fmt(bw - 0.75)} ${fmt(bh - 0.75)} re S `;
  const ap = (body: string) => ctx.register(ctx.flateStream(latin1(body), { Type: "XObject", Subtype: "Form", BBox: [0, 0, bw, bh], Resources: { Font: { ZaDb: zapf } } }));
  const on = ap(box + `q 0 g BT /ZaDb ${fmt(bh * 0.8)} Tf ${fmt(bw * 0.15)} ${fmt(bh * 0.22)} Td (4) Tj ET Q`), off = ap(box);
  const accept = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Widget", FT: "Btn", T: lit("ACCEPT"), TU: lit(config.terms), V: "Off", AS: "Off", Rect: boxRect.map(num), F: 4, P: menu.ref,
    DA: lit("/ZaDb 0 Tf 0 g"), MK: { CA: lit("4") }, AP: { N: { Yes: on, Off: off }, D: { Yes: on, Off: off } } }));
  menuPage.annots.push(accept);
  sealPage(doc, menuPage, fonts);
  menu.node.set(PDFName.of("AA"), ctx.obj({ O: action("try { menuPageOpen(this); } catch (e) {}") }));

  // one AcroForm for all, every form's document script, the menu's own script, bookmarks
  const helv = fonts.helvetica;
  const dr = { Font: { Helv: helv, Helvetica: helv, ZaDb: zapf } };
  doc.catalog.set(PDFName.of("AcroForm"), ctx.register(ctx.obj({ Fields: [...parents, accept], DR: dr, DA: lit("/Helv 0 Tf 0 g"), CO: recalcs })));
  const menuJs = replaceAll(replaceAll(MENU_JS, "__PAGES__", pyJson(pagesOf)), "__TITLES__", pyJson(Object.fromEntries(entries.map(e => [e.code, e.title]))));
  if (/[^\n\t\x20-\x7e]/.test(menuJs)) throw new Error("the menu script has characters that break Acrobat");
  scripts.push(["00 menu", ctx.register(action(menuJs))]);
  const byName = (a: [string, PDFRef], b: [string, PDFRef]) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  doc.catalog.set(PDFName.of("Names"), ctx.obj({
    JavaScript: { Names: scripts.sort(byName).flatMap(([n, r]) => [lit(n), r]) },
    Templates: { Names: templates.sort(byName).flatMap(([n, r]) => [lit(n), r]) },
  }));

  // bookmarks: Main menu, then every form
  const marks = [{ title: "Main menu", js: "menuBookmark(this);" }, ...entries.map(e => ({ title: e.title, js: `openForm(this, "${e.code}");` }))];
  const outlines = ctx.nextRef(), refs = marks.map(() => ctx.nextRef());
  marks.forEach((m, i) => ctx.assign(refs[i], ctx.obj({ Title: lit(m.title), Parent: outlines, ...(i ? { Prev: refs[i - 1] } : {}), ...(i < marks.length - 1 ? { Next: refs[i + 1] } : {}), A: action(m.js) })));
  ctx.assign(outlines, ctx.obj({ Type: "Outlines", First: refs[0], Last: refs[refs.length - 1], Count: marks.length }));
  doc.catalog.set(PDFName.of("Outlines"), outlines);
  doc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
  doc.setTitle(config.title);
  doc.setCreator("PDF Template Studio");
  return doc.save({ useObjectStreams: false });
}
