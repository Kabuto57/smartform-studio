// CONVERT TO FREEFORM, and AUTO-TIDY (issue #60, phase 6 of epic #54).
// convertToFreeform(form): a flowing (laid-out) DESIGN form becomes a hand-placed one: layout() says where everything is now, and that is written down as `frame` (each section) and `at` (each question), the printed header
// (issuer, title, instructions, rule, running title, footers) and static headings / dividers as page items and texts. Ids, rules, options, defaults, repeat configs, theme / profile and the QR keys are not touched.
// The boxes are matched to the flowing layout's WIDGET rectangles (what the PDF's fields are) by measuring the hand-placed layout and correcting `at` a few times, so label wording and sizes may differ a little but the boxes do not move.
// autoTidy(form, si, heights): re-flows one hand-placed card's questions into rows on its 12-column grid.
import { layout, isFixed, W, H, M, PAD, COLUMNS, COLUMN_GAP, BOX_PAD_X, PROFILE_CLASSIC, headerSizes, titleLead, titleDrop, titleWidth, noteLead, ruleY, width, wrap, safe, type Laid } from "./layout";
import type { Field, PageShape, Section, Spot, Template, TextItem } from "./model";
import { rowId, ROW_STEP } from "./repeat";
import { SMART_FORMS } from "./storage";

/** Why this form cannot be converted (undefined: it can). */
export function whyNotConvert(form: Template): string | undefined {
  if (isFixed(form)) return "This form is already placed by hand.";
  if (form.file || form.pipe || form.qrFormat || (form.attach && SMART_FORMS.some(x => x.form.title === form.title))) return "A stock smart form keeps its own layout (it is made from lc-form's form file).";
  if (form.base) return "An uploaded PDF has its own layout.";
  if (form.design) return "This form is drawn in the bank's own design.";
  if (!form.sections.length) return "The form has no sections.";
  const bad = form.sections.find(s => s.signoff);
  if (bad) return `Section "${bad.title}" is a signature block: the hand-placed layout has no signature block yet.`;
  const img = form.sections.find(s => s.blocks?.some(b => b.type === "image"));
  if (img) return `Section "${img.title}" has a picture block: a hand-placed form can only hold the header logo.`;
  if (form.sections.some(s => s.buttons?.length)) return "A section with buttons only exists on the stock smart forms.";
  if (form.sections.some(s => s.fields.some(q => q.id === "application_date" && q.kind === "date"))) return "The application date is drawn in the page header of a flowing form.";
  return undefined;
}

type Rect = [number, number, number, number];
const TEXT_KINDS = ["text", "long", "date", "select"];
const half = (n: number) => Math.round(n * 2) / 2;

/** Each question's widget rectangles in a laid form, by field name. */
const rectsOf = (laid: Laid) => new Map(laid.fields.map(f => [f.name, f.widgets.map(w => w.rect as Rect)] as const));
const hex = (c: readonly number[]) => "#" + c.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
const TOP_PAD = 4; // (layout.ts: the room under a flowed card's heading)

export function convertToFreeform(form: Template): Template {
  const why = whyNotConvert(form);
  if (why) throw new Error(why);
  const c: Template = structuredClone(form);
  const laid = layout(form, {}), want = rectsOf(laid), SEEN = ["text", "long", "date", "select", "check"];
  const pages = laid.lastQuestionPage + 1;
  const TD = (PROFILE_CLASSIC.tickSize - 8) / 2;
  const texts: TextItem[] = [], shapes: PageShape[] = [...(c.shapes ?? [])];

  c.sections.forEach((s, si) => {
    const boxes = laid.sections.filter(b => b.si === si);
    if (boxes.length !== 1) throw new Error(`Section ${si + 1} "${s.title}" runs over ${boxes.length > 1 ? "two pages" : "no page"}: put it on one page first.`);
    const b = boxes[0], top = b.y + b.h;
    s.frame = { page: b.page, x: half(b.x), y: half(top), w: half(b.w), h: Math.ceil(b.h) };
    for (const k of ["width", "span", "new_page", "min_height", "cols"] as const) delete s[k];
    const blocks = s.blocks ?? [];
    delete s.blocks;
    for (const bl of blocks) { // static blocks: a heading is printed words, a divider a line, a spacer nothing
      const at = laid.blocks.find(x => x.id === bl.id);
      if (!at) continue;
      if (bl.type === "heading") {
        const size = [10, 12, 14, 18].includes(bl.size as number) ? bl.size! : 12, tw = width(safe(bl.text), size, true);
        const x = bl.align === "right" ? at.x + at.w - tw : bl.align === "center" ? at.x + (at.w - tw) / 2 : at.x;
        texts.push({ text: bl.text, frame: { page: at.page, x: half(x - 2), y: half(at.y + at.h + 1), w: Math.ceil(tw + 8), h: Math.ceil(size * 1.25), size, bold: true } });
      } else if (bl.type === "divider") shapes.push({ id: `rule-${bl.id}`.slice(0, 60), kind: "line", frame: { page: at.page, x: half(at.x), y: half(at.y + 3), w: half(at.w), h: 0 }, stroke: "#bfbfbf", sw: bl.weight ?? 0.5 });
    }
    // the card's heading as page items (the chip with its number, the title, the band, the rule under it): the hand-placed renderer's own plain title would look different
    const pg = laid.pages[b.page], rule = pg.find(x => x.t === "line" && Math.abs(x.y1 - x.y2) < 0.01 && Math.abs(x.x1 - b.x) < 0.5 && Math.abs(x.x2 - (b.x + b.w)) < 0.5 && top - x.y1 > 8 && top - x.y1 < 40);
    if (rule && rule.t === "line") {
      const hh = top - rule.y1;
      let k = 0;
      for (const x of pg) {
        const id = `head-${si + 1}-${++k}`;
        if (x.t === "text" && x.x >= b.x - 0.5 && x.x <= b.x + b.w && x.y >= top - hh - 2 && x.y <= top) shapes.push({ id, kind: "text", frame: { page: b.page, x: half(x.x - 2), y: half(x.y + 2 + 0.85 * x.size), w: Math.ceil(width(x.s, x.size, x.bold) + (x.ls ?? 0) * x.s.length + 8), h: Math.ceil(x.size * 1.2 + 4) }, text: x.s, size: x.size, bold: x.bold, color: hex(x.color) });
        else if (x.t === "rect" && x.x >= b.x - 0.5 && x.x + x.w <= b.x + b.w + 0.5 && x.y >= top - hh - 0.5 && x.y + x.h <= top + 0.5 && x.fill && !x.border) shapes.push({ id, kind: x.r ? "round" : "rect", frame: { page: b.page, x: half(x.x), y: half(x.y + x.h), w: half(x.w), h: half(x.h) }, fill: hex(x.fill), sw: 0, ...(x.r ? { r: x.r } : {}) });
      }
      shapes.push({ id: `head-${si + 1}-rule`, kind: "line", frame: { page: b.page, x: half(b.x), y: half(rule.y1), w: half(b.w), h: 0 }, stroke: hex(rule.color), sw: rule.w });
      s.headed = half(hh + TOP_PAD);
    }
    // each question: where it sits (page coordinates first, then relative to the card's top left)
    for (const q of s.fields) {
      const qb = laid.questions.find(x => x.id === q.id);
      if (!qb) continue; // (a question that is not drawn: nothing to place)
      const r0 = want.get(q.id)?.[0], limit = b.x + b.w - PAD;
      const r = r0 && SEEN.includes(q.kind) && r0[2] > limit ? [r0[0], r0[1], Math.max(r0[0] + 20, limit), r0[3]] as Rect : r0; // (a box must stay inside its card: the flowing "Amount in words" runs past it)
      if (r && r !== r0) want.set(q.id, [r, ...(want.get(q.id) ?? []).slice(1)]);
      delete q.half; delete q.cols; delete q.colsOffset; delete q.align; delete q.box; delete q.beside; delete q.height;
      if (q.showIf?.length && SEEN.includes(q.kind) && q.label.trim()) { // flowing prints this label always; hand-placed hides it with the question, so it is printed words and the question's own label is switched off (Show label off: the name stays as `ask`)
        const ink = laid.pages[qb.page].filter(x => x.t === "text" && !x.hint && x.x >= qb.x - 1 && x.x <= qb.x + qb.w + 1 && x.y >= qb.y - 1 && x.y <= qb.y + qb.h + 1);
        if (ink.length) {
          for (const x of ink) if (x.t === "text") {
            if (x.s === "*") shapes.push({ id: `lab-${q.id}`.slice(0, 55) + "-star", kind: "text", frame: { page: qb.page, x: half(x.x - 2), y: half(x.y + 2 + 0.85 * x.size), w: Math.ceil(width("*", x.size, true) + 8), h: Math.ceil(x.size * 1.2 + 4) }, text: "*", size: x.size, bold: true, color: hex(x.color) });
            else texts.push({ text: x.s, frame: { page: qb.page, x: half(x.x - 2), y: half(x.y + 1 + x.size), w: Math.ceil(width(x.s, x.size, x.bold) + 8), h: Math.ceil(x.size * 1.3), size: x.size, bold: x.bold } });
          }
          const had = q.ask !== undefined;
          q.ask ??= q.label;
          q.was = { label: q.label, made: !had };
          q.label = "";
        }
      }
      const ax = qb.x - b.x, ay = top - (qb.y + qb.h);
      if (q.kind === "check") {
        if (r) q.at = { x: r[0] - b.x, y: top - r[1] - 8.5, w: qb.w };
      } else if (q.kind === "radio" || q.kind === "checks") {
        const ws = q.kind === "radio" ? want.get(q.id) : (q.options ?? []).map((_o, i) => want.get(`${q.id}__${i}`)?.[0]);
        if (!ws || ws.length !== (q.options ?? []).length || ws.some(w => !w)) continue;
        q.at = { x: ax, y: ay, w: qb.w };
        q.spots = ws.map(w => [half(w![0] + TD - qb.x), half(qb.y + qb.h - 10.5 - (w![1] + TD))] as [number, number]);
      } else if (TEXT_KINDS.includes(q.kind) && r) {
        const lab = !!(q.label || "").trim(), above = lab && qb.y + qb.h - r[3] > 5, tall = q.kind === "long";
        const at: Spot = { x: r[0] - b.x, y: 0, w: r[2] - r[0], h: r[3] - r[1] + (tall ? 0 : 1.5) };
        if (lab && above) at.above = true;
        if (lab && !above) { at.lab = Math.max(1, r[0] - qb.x); at.x = qb.x - b.x; at.w = r[2] - qb.x; }
        at.y = top - (r[1] + at.h! + (above ? 8 : 0));
        q.at = at;
      }
    }
  });

  for (const s of c.sections) { // a repeating group keeps the flowing table's row spacing
    const g = s.repeat, r1 = g && want.get(g.cols[0])?.[0], r2 = g && g.max > 1 ? want.get(rowId(g.cols[0], 2))?.[0] : undefined;
    if (g && r1 && r2 && Math.abs(r1[1] - r2[1] - ROW_STEP) > 0.25) g.step = half(r1[1] - r2[1]);
  }

  // the printed header and footers (a hand-placed form draws none of them itself)
  const z = headerSizes(c.sizes), issuer = safe(c.issuer).toUpperCase(), lg = laid.logo;
  const logoLeft = !!c.logo && c.logo.align !== "right", gap = logoLeft && lg ? lg.w + 8 : 0;
  if (c.logo && lg) Object.assign(c, { logo: { ...c.logo, x: half(lg.x), y: half(lg.y), w: half(lg.w), h: half(lg.h) } });
  const rule = c.rule;
  const id = (k: string, p: number) => `hdr-${k}-p${p + 1}`;
  const say = (k: string, page: number, text: string, x: number, base: number, size: number, o: { bold?: boolean; color?: string; right?: boolean } = {}) => {
    const w = Math.ceil(width(text, size, !!o.bold) + 8), fx = o.right ? x - w + 2 : x - 2;
    shapes.push({ id: id(k, page), kind: "text", frame: { page, x: half(fx), y: half(base + 2 + 0.85 * size), w, h: Math.ceil(size * 1.2 + 4) }, text, size, bold: !!o.bold, color: o.color ?? "#000000", ...(o.right ? { align: "right" as const } : {}) });
  };
  for (let p = 0; p < pages; p++) {
    if (issuer) say("issuer", p, issuer, M + gap, H - 22, p ? 7 : z.issuer, { bold: true });
    if (p) {
      const tx = M + gap + (issuer ? width(issuer, 7, true) + 8 : 0), t = safe(c.title), room = W - M - 136 + 4 - 8 - tx;
      say("run", p, t, tx, H - 22, Math.min(7, (7 * Math.max(room, 20)) / Math.max(width(t, 7), 1)), { color: "#595959" });
    }
    if (!rule?.hide) shapes.push({ id: id("rule", p), kind: "line", frame: { page: p, x: M, y: ruleY(rule), w: W - 2 * M, h: 0 }, stroke: "#000000", sw: rule ? Math.min(6, Math.max(0.25, rule.w ?? (p ? 0.5 : 1.5))) : p ? 0.5 : 1.5 });
    const foot = safe(c.formCode || c.title), pn = `Page ${p + 1} of ${laid.pages.length}`;
    say("foot", p, foot, M, 12, 6.5, { color: "#595959" });
    say("page", p, pn, W - M, 12, 6.5, { color: "#595959", right: true });
  }
  const lines = wrap(c.title, z.title, titleWidth("", z.code), true), drop = titleDrop(z.title);
  const tw = Math.ceil(titleWidth("", z.code) + 8);
  shapes.push({ id: "hdr-title", kind: "text", frame: { page: 0, x: M - 2, y: half(H - 48 - drop + 2 + 0.85 * z.title), w: tw, h: Math.ceil(lines.length * titleLead(z.title) + 4) }, text: c.title, size: z.title, bold: true, color: "#000000" });
  const top1 = H - 54 - drop - (lines.length - 1) * titleLead(z.title), note = `${safe(c.note ?? "")}  * Mandatory. Boxes outlined in red must be completed; a red note under a question says when it becomes mandatory.`;
  const nl = wrap(note, z.note, W - 2 * M);
  shapes.push({ id: "hdr-note", kind: "text", frame: { page: 0, x: M - 2, y: half(top1 - (z.note + 0.5) + 2 + 0.85 * z.note), w: W - 2 * M + 4, h: Math.ceil(nl.length * noteLead(z.note) + 4) }, text: note, size: z.note, color: "#595959" });

  if (texts.length) c.texts = [...(c.texts ?? []), ...texts];
  c.shapes = shapes;
  c.pages = pages;

  // make the boxes land where the flowing layout had them: measure, correct, three times
  for (let pass = 0; pass < 3; pass++) {
    const got = rectsOf(layout(c, {}));
    for (const s of c.sections) for (const q of s.fields) {
      if (!q.at || !TEXT_KINDS.includes(q.kind) && q.kind !== "check") continue;
      const t = want.get(q.id)?.[0], g = got.get(q.id)?.[0];
      if (!t || !g) continue;
      const at = q.at;
      if (q.kind === "check") { at.x += t[0] - g[0]; at.y -= t[1] - g[1]; continue; }
      const dh = (t[3] - t[1]) - (g[3] - g[1]), d1 = t[0] - g[0], d2 = t[2] - g[2];
      at.h = (at.h ?? (q.kind === "long" ? 50 : 10)) + dh;
      at.y -= t[1] - g[1];
      at.x += d1; at.w += d2 - d1;
    }
  }
  for (const s of c.sections) for (const q of s.fields) if (q.at) { q.at.x = half(q.at.x); q.at.y = half(q.at.y); q.at.w = half(q.at.w); if (q.at.h !== undefined) q.at.h = half(q.at.h); if (q.at.lab !== undefined) q.at.lab = half(q.at.lab); }
  return c;
}

/** Auto-tidy one hand-placed card: its questions (reading order, rows by overlapping height) re-flowed into rows on the card's 12 columns with even gaps; the card grows or shrinks to fit. `heights`: each question's drawn height (laid.questions). Returns a reason when it does nothing. */
export function autoTidy(form: Template, si: number, heights: Record<string, number>): string | undefined {
  const s = form.sections[si] as Section | undefined, fr = s?.frame;
  if (!s || !fr) return "Only a card placed by hand can be tidied.";
  if (s.repeat) return "A card with repeating rows keeps its line as it is.";
  const qs = s.fields.filter((q): q is Field & { at: Spot } => !!q.at);
  if (!qs.length) return "There is nothing in this card to tidy.";
  const h = (q: Field & { at: Spot }) => Math.max(1, heights[q.id] ?? q.at.h ?? 10);
  const GAPY = 6, GAPX = COLUMN_GAP + 2 * BOX_PAD_X, EDGE = PAD + BOX_PAD_X, inner = fr.w - 2 * EDGE, colW = (inner - (COLUMNS - 1) * GAPX) / COLUMNS, span = (k: number) => k * colW + (k - 1) * GAPX; // (a rounded box grows BOX_PAD_X beyond its field on each side: the gap and the card's edge leave room for that)
  const sorted = [...qs].sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x);
  const rows: (typeof qs)[] = [];
  let bottom = -Infinity;
  for (const q of sorted) { // a question that starts above the row's lowest edge (less 2 points) belongs to that row
    if (rows.length && q.at.y < bottom - 2) { rows[rows.length - 1].push(q); bottom = Math.max(bottom, q.at.y + h(q)); } else { rows.push([q]); bottom = q.at.y + h(q); }
  }
  const start = Math.min(...qs.map(q => q.at.y));
  let y = start;
  const next: [Field & { at: Spot }, Spot][] = [];
  for (const row of rows) {
    row.sort((a, b) => a.at.x - b.at.x);
    let rest = row.slice(), tall = 0;
    while (rest.length) { // (more than 12 columns in a row: the rest start another row)
      const want = rest.map(q => Math.max(1, Math.min(COLUMNS, Math.round((q.at.w + GAPX) / (colW + GAPX)))));
      let n = 0, sum = 0;
      while (n < rest.length && sum + want[n] <= COLUMNS) sum += want[n++];
      n = Math.max(1, n);
      let col = 0;
      const line = rest.slice(0, n);
      line.forEach((q, i) => { const k = want[i]; next.push([q, { ...q.at, x: half(EDGE + col * (colW + GAPX)), y: half(y), w: half(span(k)) }]); col += k; tall = Math.max(tall, h(q)); });
      y += tall + GAPY; tall = 0;
      rest = rest.slice(n);
    }
  }
  for (const [q, at] of next) q.at = at;
  fr.h = Math.ceil(y - GAPY + 4);
  return undefined;
}
