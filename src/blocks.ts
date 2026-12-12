// SOFT-CARDS BLOCKS (#36): building blocks to make the compact soft-cards LC (src/designs/lc-compact-a.json) from a blank page, on a form placed by hand.
// Every maker is PURE: it reads the form and a drop point (page, x, and y = the top edge, PDF points) and returns a `Made`: what to add and where, in the compact design's own sizes and settings
// (profile looks, `lines`, `spots`, `activeIf` / `requiredIf`, printed texts, page items). `apply` is the one function that changes a form; the editor calls it inside its `edit` and then grows the card (growSection).
// Sizes copied from the design: a half card is 268 or 273 wide (24 / 298 from the left), a full card 547; a card's rows start 13 down (under "NN TITLE"), 6 in from the left, and are 12 apart; a stack's lines 10 apart.
import LC from "./designs/lc-compact-a.json";
import { allFields, outsideLines, slug, type Field, type PageShape, type Repeat, type Rule, type Section, type Template, type TextItem } from "./model";
import { ADD_H, repeatCols, ROW_STEP } from "./repeat";
import { H, W, width } from "./layout";

export interface Pt { page: number; x: number; y: number }
/** What a maker adds: new sections; fields to put into an existing card (`into`: its index, and how tall it must be, from its top, to hold them); the neighbours to narrow (`resize`); printed texts and page items (page positions); what to select. */
export interface Made { sections: Section[]; into?: { si: number; fields: Field[]; need: number }; resize: { id: string; w: number }[]; texts: TextItem[]; shapes: PageShape[]; select: { si: number; id?: string }; auto: Field[]; card?: true; repeat?: Repeat }
/** What the user typed beside the tiles: a label ("Name"), options (after a colon: "Partial shipment: allowed, not allowed"), a sentence with [ ] where boxes go, and whether the question is mandatory. */
export interface Opts { label?: string; options?: string[]; sentence?: string; required?: boolean }
/** "Label: option, option" -> the label and its options. */
export function parseLabel(s: string): Opts {
  const [label, rest] = s.split(/:(.*)/s);
  const options = rest?.split(",").map(x => x.trim()).filter(Boolean);
  return { label: label.trim() || undefined, ...(options?.length ? { options } : {}) };
}

const FS = 7, ROW = 12, PAD = 6, LAB = 73, GREY = "#8a8a8a";
const r2 = (n: number) => Math.round(n * 100) / 100;
const tw = (s: string, bold = false) => width(s, FS, bold);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
type Fr = NonNullable<Section["frame"]>;

// ---- where things are
const cardAt = (form: Template, p: Pt) => form.sections.map((s, si) => ({ s, si, f: s.frame })).find((x): x is { s: Section; si: number; f: Fr } => !!x.f && !x.s.ellipse && x.f.page === p.page && p.x >= x.f.x - 2 && p.x <= x.f.x + x.f.w + 2 && p.y <= x.f.y + 2 && p.y >= x.f.y - (x.f.h || 40) - 2);
const heightOfField = (q: Field) => q.at?.h ?? (q.kind === "long" ? 50 : q.kind === "radio" || q.kind === "checks" ? (q.spots?.length ? Math.max(...q.spots.map(s => s[1])) + 11 : 22) : q.kind === "check" ? 10 : 12);
/** The boxes of a card, from its top left, down (x1, x2, y1, y2): its questions and the printed texts inside it. */
function boxes(form: Template, s: Section) {
  const f = s.frame!, fol = new Set(s.fields.flatMap(q => q.lines ?? []));
  return [
    ...s.fields.flatMap(q => (q.at ? [{ x1: q.at.x, x2: q.at.x + q.at.w, y1: q.at.y, y2: q.at.y + heightOfField(q), q, shrink: !fol.has(q.id) && !q.lines && ["text", "date", "select"].includes(q.kind) }] : [])),
    ...(s.repeat ? [repeatBox(s, f.w)] : []), // (the rows a repeating table may grow into, and its "+ Add row" button)
    ...(form.texts ?? []).filter(t => t.frame.page === f.page && t.frame.x >= f.x - 1 && t.frame.x < f.x + f.w && t.frame.y <= f.y + 1 && t.frame.y - t.frame.h >= f.y - (f.h || 40) - 1).map(t => ({ x1: t.frame.x - f.x, x2: t.frame.x - f.x + t.frame.w, y1: f.y - t.frame.y, y2: f.y - t.frame.y + t.frame.h, q: undefined, shrink: false })),
  ];
}
const repeatBox = (s: Section, w: number) => { const y1 = Math.min(...s.fields.filter(q => s.repeat!.cols.includes(q.id) && q.at).map(q => q.at!.y)); return { x1: 0, x2: w, y1, y2: y1 + 10 + (s.repeat!.max - 1) * (s.repeat!.step ?? ROW_STEP) + 4 + ADD_H, q: undefined, shrink: false }; };
const headed = (form: Template, f: Fr) => [...(form.texts ?? []), ...(form.shapes ?? []).filter(x => x.kind === "text")].some(t => t.frame.page === f.page && t.frame.x >= f.x && t.frame.x < f.x + f.w && Math.abs(t.frame.y - f.y) < 2);
/** The first top at or below `top` where a w x h box at x clear of the other sections of the page fits; else the top of a new page. */
function clearTop(form: Template, page: number, x: number, w: number, top: number, h: number): { page: number; top: number } {
  const on = form.sections.filter(s => s.frame && !s.ellipse && s.frame.page === page).map(s => s.frame!);
  for (let i = 0; i < 80; i++) {
    const o = on.find(f => x < f.x + f.w - 0.5 && x + w > f.x + 0.5 && top > f.y - (f.h || 40) + 0.5 && top - h < f.y - 0.5);
    if (!o) break;
    top = o.y - (o.h || 40) - 3;
  }
  return top - h >= 30 ? { page, top } : { page: page + 1, top: H - 50 };
}
const cwAt = (form: Template, at: Pt) => cardAt(form, at)?.f.w ?? 268;

/** Where a row goes: inside the card under the point (its x and y relative to the card), else on a card of its own made around it. A row that sits in columns (`cols`) is left or right by the point's x, and narrows or yields to its neighbour on the row. */
interface Slot { si: number; page: number; ox: number; top: number; cw: number; y: number; x0: number; w: number; col: "L" | "R"; resize: { id: string; w: number }[]; bare: boolean }
function slot(form: Template, at: Pt, h: number, want: number, cols: boolean): Slot {
  const hit = cardAt(form, at);
  if (!hit) {
    const cw = 268, x = clamp(at.x, 24, W - 24 - cw), c = clearTop(form, at.page, x, cw, Math.min(at.y, H - 30), h + 8);
    return { si: form.sections.length, page: c.page, ox: x, top: c.top, cw, y: 4, x0: PAD, w: Math.min(want, cw - 15), col: "L", resize: [], bare: true };
  }
  const { f, s, si } = hit, cw = f.w, col = cols && at.x - f.x >= cw * 0.45 ? "R" : "L", used = boxes(form, s), x0 = col === "R" ? Math.round(cw * 0.6) : PAD;
  const wide = col === "R" ? cw - 9 - x0 : Math.min(want, cw - 15), probe = cols && col === "L" ? Math.min(wide, 143) : wide; // (a left row is tried 143 wide: it may sit beside a right-hand one)
  const clip = (b: (typeof used)[number]) => (col === "R" && b.shrink ? Math.min(b.x2, x0 - 11) : b.x2);
  let y = Math.max(f.y - at.y, headed(form, f) ? 13 : 3);
  for (let i = 0; i < 80; i++) {
    const o = used.find(b => x0 < clip(b) - 0.5 && x0 + probe > b.x1 + 0.5 && y < b.y2 - 0.5 && y + h > b.y1 + 0.5);
    if (!o) break;
    y = o.y2;
  }
  const row = used.filter(b => y < b.y2 && y + h > b.y1), resize: Slot["resize"] = [];
  let w = wide;
  if (cols && col === "L") { const right = Math.min(...row.filter(b => b.x1 >= cw * 0.5).map(b => b.x1)); if (right < Infinity) w = Math.min(w, right - 11 - PAD); }
  if (col === "R") for (const b of row) if (b.shrink && b.q?.at && b.x2 > x0 - 11) resize.push({ id: b.q.id, w: r2(x0 - 11 - b.q.at.x) });
  return { si, page: f.page, ox: f.x, top: f.y, cw, y: r2(y), x0, w: r2(w), col, resize, bare: false };
}
const finish = (s: Slot, h: number, o: { fields?: Field[]; texts?: TextItem[]; shapes?: PageShape[]; auto?: Field[] }): Made => {
  const fields = o.fields ?? [];
  const m: Made = { sections: [], resize: s.resize, texts: o.texts ?? [], shapes: o.shapes ?? [], select: { si: s.si, id: fields[0]?.id }, auto: o.auto ?? [] };
  if (s.bare) m.sections.push({ title: "", fields, frame: { page: s.page, x: s.ox, y: s.top, w: s.cw, h: Math.ceil(s.y + h + 4) } });
  else m.into = { si: s.si, fields, need: s.y + h + 4 };
  return m;
};
/** Printed words whose top is `atY` points down in the card, like the design's (a box at atY has its words 1 point higher). */
const say = (s: Slot, text: string, x: number, atY: number, bold = false): TextItem => ({ text, frame: { page: s.page, x: r2(s.ox + x), y: r2(s.top - (atY - 1)), w: Math.ceil(tw(text, bold) + 2), h: 10.5, size: FS, ...(bold ? { bold: true } : {}) } });
/** A key no question has, nor an earlier one of this block: "name", "name_2", ... */
function key(form: Template, used: Set<string>, base: string) {
  const taken = new Set([...allFields(form).map(f => f.id), ...used]), b = slug(base);
  let id = b, n = 2;
  while (taken.has(id)) id = `${b}_${n++}`;
  used.add(id);
  return id;
}
const ownedBy = (id: string): Rule[] => [{ field: id, values: ["true"] }];

// ---- 2. a soft card: "NN TITLE"
/** The next card number: one more than the biggest two-digit number printed in a card's corner (the grey bold 7 pt ones this block and the design use). */
const nextNum = (form: Template) => Math.max(0, ...(form.shapes ?? []).flatMap(x => (x.kind === "text" && x.bold && x.size === FS && /^\d{2}$/.test(x.text ?? "") ? [+x.text!] : []))) + 1;
export function makeCard(form: Template, at: Pt, o: { full?: boolean; title?: string; room?: number } = {}): Made {
  const right = at.x > W / 2, x = o.full || !right ? 24 : 298, w = o.full ? 547 : right ? 273 : 268, h = 30, title = o.title?.trim() || "NEW CARD";
  const c = clearTop(form, at.page, x, w, clamp(at.y, 60, H - 30), h + (o.room ?? 0)), nn = String(nextNum(form)).padStart(2, "0"), si = form.sections.length;
  const sid = new Set((form.shapes ?? []).map(s => s.id));
  let id = `num_${nn}`, n = 2;
  while (sid.has(id)) id = `num_${nn}_${n++}`;
  return {
    sections: [{ title: "", fields: [], frame: { page: c.page, x, y: r2(c.top), w, h } }], resize: [], auto: [], select: { si }, card: true,
    texts: [{ text: title, frame: { page: c.page, x: x + 15, y: r2(c.top - 0.6), w: Math.ceil(tw(title, true) + 2), h: 10.5, size: FS, bold: true } }],
    shapes: [{ id, kind: "text", text: nn, size: FS, bold: true, color: GREY, align: "left", frame: { page: c.page, x: x + 4, y: r2(c.top - 0.65), w: 16, h: 10 } }],
  };
}

// ---- 2b. palette items (#57): a single tick, and a card that repeats its rows
/** One tick box with its name beside it (`label` on a flowing form). */
export function makeCheck(form: Template, at: Pt, o: Opts = {}): Made {
  const name = o.label || "Tick if it applies", s = slot(form, at, ROW, 999, false), used = new Set<string>();
  const f: Field = { id: key(form, used, name), label: "", kind: "check", ask: name, ...(o.required ? { required: true } : {}), at: { x: s.x0, y: s.y + 1.5, w: 9.92 } };
  return finish(s, ROW, { fields: [f], texts: [say(s, name, s.x0 + 15, s.y + 1.5)], auto: o.label ? [] : [f] });
}
/** A card with a repeating group: two Text columns, 1 row shown, up to 5 ("+ Add row" / "-"). The editor makes the room (setRepeat) and keeps `repeat` apart from the section. */
export function makeTable(form: Template, at: Pt, o: Opts = {}): Made {
  const max = 5, m = makeCard(form, at, { title: o.label?.trim() || "TABLE", room: (max - 1) * ROW_STEP + 40 }), used = new Set<string>(), cw = m.sections[0].frame!.w;
  const { xs, cw: w } = repeatCols({ cols: [0, 1] }, cw - 2 * PAD);
  const fields = ["Description", "Quantity"].map((label, i): Field => ({ id: key(form, used, label), label, kind: "text", max: 35, at: { x: r2(PAD + xs[i]), y: 13, w: r2(w) } }));
  m.sections[0].fields.push(...fields);
  m.sections[0].frame!.h = 44;
  m.select = { si: m.select.si, id: fields[0].id };
  m.repeat = { id: `rep_${fields[0].id}`.slice(0, 40), label: "Table", cols: fields.map(f => f.id), min: 1, max };
  return m;
}

// ---- 3. label + field row
const ROWS = { text: "Text", number: "Whole number", amount: "Currency amount", date: "Date", select: "Drop-down" } as const;
export type RowKind = keyof typeof ROWS;
export const ROW_NAMES = ROWS;
export function makeRow(form: Template, at: Pt, kind: RowKind, o: Opts = {}): Made {
  const label = o.label || ROWS[kind], s = slot(form, at, ROW, kind === "text" ? 260 : 143, true), used = new Set<string>();
  const lab = s.col === "R" ? Math.min(60, Math.ceil(tw(label) + (o.required ? 14 : 6))) : LAB;
  const f: Field = {
    id: key(form, used, label), label, kind: kind === "date" ? "date" : kind === "select" ? "select" : "text",
    ...(kind === "text" ? { max: 35 } : kind === "number" ? { max: 12, format: "number" } : kind === "amount" ? { max: 15, format: "amount", decimals: 2 } : kind === "select" ? { options: o.options?.length ? o.options : ["Option 1", "Option 2"] } : {}),
    ...(o.required ? { required: true } : {}), line: true, at: { x: s.x0, y: s.y, w: s.w, lab },
  };
  return finish(s, ROW, { fields: [f], auto: o.label ? [] : [f] });
}

// ---- 4. SWIFT multi-line stack: key, key_2, ... as the lines of one rounded box
export function makeStack(form: Template, at: Pt, n: 2 | 3 | 4, o: Opts = {}): Made {
  const label = o.label || "Name", h = 10 * n + 2, s = slot(form, at, h, 260, false), used = new Set<string>(), lead = key(form, used, label);
  const ids = [lead, ...Array.from({ length: n - 1 }, (_, i) => key(form, used, `${lead}_${i + 2}`))];
  const fields = ids.map((id, i): Field => ({
    id, label: i ? "" : label, kind: "text", max: 35, ...(i === 0 && o.required ? { required: true } : {}), ...(i ? { ask: `${label} (line ${i + 1})` } : {}),
    line: true, at: { x: s.x0, y: s.y + 10 * i, w: s.w, lab: LAB }, ...(i === 0 ? { lines: ids.slice(1) } : {}),
  }));
  return finish(s, h, { fields });
}

// ---- 5. option strip: a label and its choices on one line (pick one, or tick any)
/** Where each choice's circle (or box) sits, from the question's left: the first after `first`, each next after the words before it; a line that would pass `w` starts a new one 12 points down. */
function spotsFor(opts: string[], first: number, w: number) {
  let x = first, dy = 0;
  const spots = opts.map((o): [number, number] => {
    const ow = 12 + tw(o) + 8;
    if (x > first && x + ow > w) { x = first; dy += ROW; }
    const p: [number, number] = [r2(x), dy];
    x += ow;
    return p;
  });
  return { spots, h: dy + ROW };
}
export function makeStrip(form: Template, at: Pt, multi: boolean, o: Opts = {}): Made {
  const label = o.label || (multi ? "Sent by" : "Partial shipment"), opts = o.options?.length ? o.options : multi ? ["fax", "mail", "courier"] : ["allowed", "not allowed"];
  const first = Math.max(86, Math.ceil(tw(label) + (o.required ? 7 : 0) + 30)), w0 = Math.min(260, cwAt(form, at) - 15), { spots, h } = spotsFor(opts, first, w0);
  const s = slot(form, at, h, 260, false), used = new Set<string>();
  const f: Field = { id: key(form, used, label), label, kind: multi ? "checks" : "radio", options: opts, ...(o.required ? { required: true } : {}), at: { x: s.x0, y: s.y, w: s.w }, spots };
  return finish(s, h, { fields: [f] });
}

// ---- 6. fill-in-the-blank sentence: words and small boxes on one line, wrapped when the card is too narrow
export const DEFAULT_SENTENCE = "Tolerance on credit amount & goods quantity: + [ ] % / - [ ] %";
export function makeSentence(form: Template, at: Pt, o: Opts = {}): Made {
  const parts = (o.sentence?.trim() || DEFAULT_SENTENCE).split(/\[\s*\]/), BOX = 19, sp = tw(" "), avail = cwAt(form, at) - 2 * PAD;
  const runs: { line: number; x: number; words: string[] }[] = [], boxes_: { line: number; x: number }[] = [];
  let x = 0, line = 0, cur: (typeof runs)[number] | undefined;
  parts.forEach((part, i) => {
    for (const word of part.split(/\s+/).filter(Boolean)) {
      const ww = tw(word);
      if (x > 0 && x + ww > avail) { line++; x = 0; cur = undefined; }
      if (cur && cur.line === line) cur.words.push(word); else runs.push((cur = { line, x, words: [word] }));
      x += ww + sp;
    }
    if (i < parts.length - 1) {
      if (x > 0 && x + BOX > avail) { line++; x = 0; }
      boxes_.push({ line, x: Math.max(0, x - sp + 1) });
      x += BOX + 2;
      cur = undefined;
    }
  });
  const h = ROW * (line + 1), s = slot(form, at, h, 999, false), used = new Set<string>();
  const start = parts[0].trim().split(/\s+/).slice(0, 3).join(" ") || "blank", head = parts.join(" ").trim().slice(0, 40);
  const fields = boxes_.map((b, i): Field => ({ id: key(form, used, start), label: "", kind: "text", max: 3, ask: `${head} (box ${i + 1})`, line: true, at: { x: r2(s.x0 + b.x), y: s.y + ROW * b.line, w: BOX, lab: 3 } }));
  return finish(s, h, { fields, texts: runs.map(r => say(s, r.words.join(" "), s.x0 + r.x, s.y + ROW * r.line)) });
}

// ---- 7. document checklist row: a master tick box with a bold name; ticking it opens and requires the block beside it
export function makeChecklist(form: Template, at: Pt, o: Opts = {}): Made {
  const name = o.label || "Bill of lading", opts = o.options?.length ? o.options : ["order of the Bank", "order blank endorsed", "other"], cw = cwAt(form, at);
  const ind = cw >= 400 ? 104 : Math.max(70, Math.ceil(tw(name, true) + 25)), { spots, h: oh } = spotsFor(opts, 0, cw - ind - 9), h = 27 + oh;
  const s = slot(form, at, h, 999, false), used = new Set<string>(), master = key(form, used, name), on = { requiredIf: ownedBy(master), activeIf: ownedBy(master) };
  const fields: Field[] = [
    { id: master, label: "", kind: "check", ask: name, at: { x: PAD, y: s.y + 1.5, w: 9.92 } },
    { id: key(form, used, `${name}_options`), label: "", kind: "radio", options: opts, ask: `${name}: choice`, ...on, at: { x: ind, y: s.y + 13.5, w: cw - ind - 9 }, spots },
    { id: key(form, used, `${name}_details`), label: "Details", kind: "text", max: 70, ask: `${name}: details`, ...on, line: true, at: { x: ind, y: s.y + 13.5 + oh + 1, w: cw - ind - 9, lab: 36 } },
  ];
  return finish(s, h, { fields, texts: [say(s, name, 15, s.y + 1.5, true), say(s, "Describe what is required", ind, s.y + 1.5)] });
}

// ---- 8. declaration + signature / stamp
export const DECLARATION = "We request you to issue an irrevocable documentary credit on the terms above. We confirm that the details given are true and complete, and agree that the credit is subject to the Uniform Customs and Practice for Documentary Credits (UCP 600) and to the Bank's terms and conditions for documentary credits.";
export function makeSignoff(form: Template, at: Pt): Made {
  const w = 547, h = 61.5, c = clearTop(form, at.page, 24, w, clamp(at.y, 100, H - 30), h), x = 24, top = c.top, pg = c.page, si = form.sections.length;
  const used = new Set<string>(), label = "Name and title of authorised person(s)", stamp = "Authorised Person(s) & Company Stamp", sid = new Set((form.shapes ?? []).map(q => q.id));
  const t = (text: string, dx: number, dy: number, fw: number, fh: number, size = FS): TextItem => ({ text, frame: { page: pg, x: r2(x + dx), y: r2(top - dy), w: fw, h: fh, size } });
  let line = "signature_line", n = 2;
  while (sid.has(line)) line = `signature_line_${n++}`;
  return {
    sections: [
      { title: "", fields: [{ id: key(form, used, "authorised_person"), label, kind: "text", required: true, line: true, at: { x: PAD, y: 46.5, w: 242, lab: 136.05 } }], frame: { page: pg, x, y: top, w, h } },
      { title: "", ellipse: true, fields: [], frame: { page: pg, x: x + 288, y: r2(top - 7), w: 60, h: 24 }, look: { secCard: false } },
    ],
    resize: [], auto: [], select: { si, id: undefined }, card: true,
    texts: [t(DECLARATION, 4, 0.5, 262, 37), t("S.V.", 310, 6, 24, 12, 8), t(stamp, 541 - Math.ceil(tw(stamp) + 2), 44.5, Math.ceil(tw(stamp) + 2), 10.5)],
    shapes: [{ id: line, kind: "line", stroke: "#000000", sw: 0.75, frame: { page: pg, x: x + 276, y: r2(top - 43.5), w: 265, h: 0 } }],
  };
}

/** Puts what a maker made into the form (one `edit`). The caller grows the card (`into.need`) with growSection. */
export function apply(form: Template, m: Made) {
  for (const r of m.resize) { const q = allFields(form).find(f => f.id === r.id); if (q?.at) q.at.w = r.w; }
  if (m.into) {
    const s = form.sections[m.into.si], a = m.into.fields[0]?.at;
    if (a) {
      const ix = s.fields.findIndex(o => o.at && (o.at.y > a.y + 3 || (o.at.y > a.y - 3 && o.at.x > a.x))); // (reading order: down the card, then across)
      s.fields.splice(outsideLines(s.fields, ix < 0 ? s.fields.length : ix), 0, ...m.into.fields);
    }
  }
  form.sections.push(...m.sections);
  if (m.texts.length) (form.texts ??= []).push(...m.texts);
  if (m.shapes.length) (form.shapes ??= []).push(...m.shapes);
}

/** A Made on a FLOWING form: the same questions, kinds and rules, without the hand positions (`at`, `spots`, `line`), and without the printed texts and page items that only imitate the card look. A card (or the signature block) becomes a section; anything else, fields to put into a section. */
export function flowing(m: Made): { section?: Section; fields: Field[] } {
  const lead = new Set(m.sections.flatMap(s => s.fields.flatMap(q => q.lines ?? [])));
  const strip = (q: Field): Field => { const { at, spots, line, ...r } = q; if (!r.label && r.ask && !lead.has(q.id)) { r.label = r.ask; delete r.ask; } return r; }; // (a box with no printed label takes its Check-form name as its label)
  const [s0, s1] = m.sections;
  if (m.card && s1) return { section: { title: "Authorised Signature(s)", note: m.texts[0]?.text, signoff: true, fields: s0.fields.map(strip) }, fields: [] }; // ponytail: the S.V. circle and stamp line are the signoff section's own
  if (m.card) return { section: { title: m.texts[0]?.text ?? "", fields: s0.fields.map(strip), ...(m.repeat ? { repeat: m.repeat } : {}), width: s0.frame!.w > 400 ? "full" : "half" }, fields: [] };
  return { fields: (s0?.fields ?? []).map(strip) };
}

// ---- 1. a blank soft-cards form: the compact design's profile, header, small buttons and QR block, no cards yet
const D = LC as unknown as Template;
/** "Blank soft-cards form": an empty hand-placed A4 form with the compact design's looks (profile, ring, small Check / Reset buttons, QR block on page 2, its page-1 header and Date box). */
export function blankSoftForm(): Template {
  const title = "Untitled form", issuer = "Demo Bank · Trade Services", mand = (page: number): TextItem => ({ text: "* Mandatory", frame: { page, x: 22, y: 819.19, w: 40.35, h: 9, size: 6 } });
  const tw1 = Math.ceil(width(title, 11, true) + 4);
  return structuredClone({
    title, note: "", issuer, pages: 2, quiet: true, theme: "soft-compact", ring: D.ring, buttons: D.buttons, qrBlock: D.qrBlock,
    sections: [D.sections[0]],
    texts: [mand(0), { text: issuer, frame: { page: 0, x: 22, y: 811.49, w: Math.ceil(width(issuer, 6) + 2), h: 9, size: 6 } }, { text: title, frame: { page: 0, x: r2((W - tw1) / 2), y: 820.09, w: tw1, h: 16.5, size: 11, bold: true } }, mand(1)],
    shapes: D.shapes!.filter(x => x.id === "card25" || x.id === "box80").map(x => ({ ...x, id: x.id === "card25" ? "qr_card" : "qr_box", locked: undefined })),
  });
}
