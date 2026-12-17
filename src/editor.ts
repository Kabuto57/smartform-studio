// THE DESIGN EDITOR: the canvas where a form is drawn and edited (questions, sections, header, pictures), its pages as SVG, snap guides, edit helpers and the pane resizer.
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/resizer.ts                     ONE DRAGGABLE DIVIDER for every resizable column (the canvas's side panels and code pane, 
//   src/canvas/guides.ts               ALIGNMENT GUIDES (canvas.ts): while a box is dragged or resized, its edge is compared with
//   src/canvas/render.ts               DRAWING A LAID-OUT FORM AS SVG: one <svg> per page, in PDF points, looking like the PDF lc
//   src/canvas/edit.ts                 (only minHeightFor; the other edits, and the lines helpers, are in model.ts)
//   src/canvas/canvas.ts               THE CANVAS (studio, Design step, for every form drawn in the smart-form layout)

import {
  ACCENT, PAD, H, W, WHITE, SOFT_INK, headerButtons, hexRGB, PAGE_ROOM, BAND, COLUMN_GAP, M, TEXT, HEADER_SIZE, headerSizes, isFixed, layout, noteLead, noteLines, ruleY, tooRed,
  titleDrop, titleLead, safe, QR_BLOCK, qrFrame, width, wrap, STYLE_DEFAULT, STYLE_RANGE, styleOf, readShape, SHAPE_MAX, SHAPE_SIZE, SHAPE_SW, type Box, type Laid, type RGB, type Widget,
} from "./layout";
import {
  BUTTONS, DATE_OPS, KINDS, TODAY, hasOptions, locate, allFields, rulesOf, dependents, wouldCycle, uniqueId, moveField, renameField, removeField, removeSection, uniqueBlockId, removeBlock,
  cloneFields, cloneSections, pruneRepeat, lineRun, joinWith, joinBoxes, setLineCount, lineLoss, leadOf, validLines, LINES_MAX, boxGroup, outsideLines, followerIds, type ButtonEdit, type Field, type Block, type Rule, type Section, type AttachRow, type Template, type ButtonName, type Check, type DateOp,
  type HeaderSizes, type Repeat, type Spot, type Kind, type PageShape, type ShapeKind, type Values,
} from "./model";
import { imageUrl, putImage, bankLogo, storeStatus, LISTS, CAPTION_MAX, cleanButtons, cleanButtonEdits, cleanQrButtons, cleanRule, cleanSizes, readStyle } from "./storage";
import {
  closestPageByY, computeFixedResize, computeFlowingWestResize, fixShapeInTemplate as fixShape, isCard, isCompactBox, marqueeSelect, moveBy, moveOptionSpot, optionRects, placed, reorderFieldOption, resolveGroupMovers, resolveQrButtons, selectAllOnPage, selKey, shouldShowLabelSplitHandle, type BtnTarget, type OptionRect, type Sel, type SelItem,
} from "./editor-math";
import { groupOf, ROW_STEP } from "./repeat";
import { attachable, attachOf, readAttach } from "./attach";
import { convertToFreeform, whyNotConvert, autoTidy } from "./convert";
import { styleProfile, PRESET_NAMES, PROFILE_RANGE, PROFILE_SCOPE, type RGB as ProfRGB } from "./layout";
import { readProfile } from "./storage";
import { h, NS } from "./dom";
import * as blk from "./blocks";
import { codePane, markLine, showCode, formFile, formFileName, readFormFile } from "./form-file";
import {
  applySet, conditionPopup, copyRuleSet, ruleTip, rulesTab, ruleSentences, closeRuleEditor, whyNotDecide, review, type Effect, type RulesCtx, type Issue,
} from "./rules-ui";
import { drawVersions, type VersionsDeps, countryNames, HEADER_MAX, SECTION_MAX, canRecord, sectionKey, type Control, type Target } from "./countries";

// ===== from src/resizer.ts ======================================================================================

// ONE DRAGGABLE DIVIDER for every resizable column (the canvas's side panels and code pane, the Fill / Extract panes).
// A separator you can drag (pointer capture), step with the arrow keys (16 px, Shift 48 px), send to its ends with Home / End,
// and reset by double-clicking. The width you chose is remembered (localStorage, if it works); when the window is too small the
// column is shown narrower without forgetting what you chose.

export const STEP = 16, BIG_STEP = 48;

/** `w` held between `min` and `max` (whole pixels). `min` wins when there is not even room for it. */
export const clampWidth = (w: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, w)));

/** How wide a column may be: its own `max`, and what is left once the others and the canvas's own minimum are served. */
export const roomFor = (max: number, total: number, others: number, keep: number) => Math.min(max, total - others - keep);

/** The width a key press asks for, or undefined when the key does nothing. `grow` is 1 when the column is before the bar (Right widens it), -1 after it (Left widens it). */
export function keyWidth(key: string, shift: boolean, w: number, min: number, max: number, grow: 1 | -1): number | undefined {
  const d = shift ? BIG_STEP : STEP;
  if (key === "ArrowRight") return clampWidth(w + grow * d, min, max);
  if (key === "ArrowLeft") return clampWidth(w - grow * d, min, max);
  if (key === "Home") return min;
  if (key === "End") return clampWidth(max, min, max);
  return undefined;
}

export interface ResizerOptions {
  label: string;
  min: number;
  def: number;
  /** The largest width right now (changes with the window and with the other columns). */
  max: () => number;
  grow: 1 | -1;
  /** The column's width now, in pixels. */
  get: () => number;
  /** Makes the column this wide. */
  set: (w: number) => void;
  /** Called after the width changed (the pages refit). */
  onChange?: () => void;
  /** The localStorage key that remembers the width; none: not remembered. */
  store?: string;
  /** An existing element to use (otherwise a div is made). */
  bar?: HTMLElement;
  className?: string;
  /** False while the divider should do nothing (a neighbouring pane is collapsed). */
  active?: () => boolean;
  /** Fit again when the window changes size (default). Off for layouts the browser already keeps inside the window. */
  refit?: boolean;
  /** Leave the width as the stylesheet has it until the person changes it (no width is set when the divider is made). */
  lazy?: boolean;
}

const refits = new Set<() => void>();
let listening = false;
/** Fits every divider's column to the window again (their widths as chosen are kept). */
export const refitAll = () => refits.forEach(f => f());

export function resizer(o: ResizerOptions): HTMLElement {
  const bar = o.bar ?? document.createElement("div");
  if (o.className) bar.className = o.className;
  bar.setAttribute("role", "separator");
  bar.setAttribute("aria-orientation", "vertical");
  bar.setAttribute("aria-label", o.label);
  bar.title = "Drag to resize. Arrow keys resize (Shift for bigger steps), Home and End go to the limits. Double-click to reset.";
  bar.tabIndex = 0;

  const read = () => { try { const v = o.store ? Number(localStorage.getItem(o.store)) : 0; return v > 0 ? v : undefined; } catch { return undefined; } };
  const write = (w: number | undefined) => { if (!o.store) return; try { if (w === undefined) localStorage.removeItem(o.store); else localStorage.setItem(o.store, String(w)); } catch { /* not remembered */ } };

  let chosen = read(); // what the person chose (none: the default, which follows the window); what is shown may be narrower
  const show = () => {
    const max = Math.max(o.min, o.max()), w = clampWidth(chosen ?? o.def, o.min, max);
    o.set(w);
    bar.setAttribute("aria-valuenow", String(w));
    bar.setAttribute("aria-valuemin", String(o.min));
    bar.setAttribute("aria-valuemax", String(max));
    o.onChange?.();
  };
  const choose = (w: number) => { chosen = clampWidth(w, o.min, Math.max(o.min, o.max())); write(chosen); show(); refitAll(); };
  const on = () => o.active?.() ?? true;

  bar.addEventListener("pointerdown", e => {
    if (!on()) return;
    e.preventDefault();
    const x0 = e.clientX, w0 = o.get();
    bar.setPointerCapture(e.pointerId);
    document.body.classList.add("resizing");
    const move = (ev: PointerEvent) => choose(w0 + o.grow * (ev.clientX - x0));
    const up = () => {
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", up);
      bar.removeEventListener("pointercancel", up);
      document.body.classList.remove("resizing");
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", up);
    bar.addEventListener("pointercancel", up);
  });
  bar.addEventListener("keydown", e => {
    if (!on() || e.ctrlKey || e.metaKey || e.altKey) return;
    const w = keyWidth(e.key, e.shiftKey, o.get(), o.min, Math.max(o.min, o.max()), o.grow);
    if (w === undefined) return;
    e.preventDefault();
    e.stopPropagation(); // not a key for the canvas behind it
    choose(w);
  });
  bar.addEventListener("dblclick", () => { if (!on()) return; chosen = undefined; write(undefined); show(); refitAll(); });

  if (o.refit !== false) {
    refits.add(show);
    if (!listening) { listening = true; addEventListener("resize", refitAll); }
  }
  if (!o.lazy) show();
  return bar;
}


// ===== from src/canvas/guides.ts ================================================================================

// ALIGNMENT GUIDES (canvas.ts): while a box is dragged or resized, its edge is compared with the edges of the other boxes
// on the page and the section's own edges and centre. Pure functions, so tests/canvas-guides.test.ts can check them.

/** Close enough to count as lined up, in PDF points. */
export const ALIGNED = 0.6;
/** How near (PDF points) an edge must be to a guide to be pulled onto it. */
export const SNAP = 5;

/** The x positions other boxes could line up with (their left, centre and right edges), and the y positions (bottom and top). */
export function targets(boxes: Box[], sections: Box[]): { xs: number[]; ys: number[] } {
  const xs: number[] = [], ys: number[] = [];
  for (const b of boxes) { xs.push(b.x, b.x + b.w / 2, b.x + b.w); ys.push(b.y, b.y + b.h); }
  for (const s of sections) { xs.push(s.x, s.x + PAD, s.x + s.w / 2, s.x + s.w - PAD, s.x + s.w); ys.push(s.y, s.y + s.h); }
  return { xs, ys };
}

/** The guide `v` lines up with (within ALIGNED), or undefined. */
export const alignedWith = (v: number, guides: number[]) => guides.find(g => Math.abs(g - v) <= ALIGNED);

/** `v` pulled onto the nearest guide within `tol`, else unchanged. */
export function snap(v: number, guides: number[], tol = SNAP): number {
  let best = v, d = tol;
  for (const g of guides) if (Math.abs(g - v) <= d) { best = g; d = Math.abs(g - v); }
  return best;
}

/** A box being moved or resized, lined up with the guides: how far each axis shifts to put an edge on a guide (the nearest one within `tol`, else 0), and the guides its edges are then on (for the dotted lines).
 *  `how`: which edges count: x "l" left, "c" centre, "r" right; y "b" bottom, "c" centre, "t" top (a move looks at all of them, a resize only at the edges it drags). y is the box's bottom edge. */
export function snapBox(b: { x: number; y: number; w: number; h: number }, g: { xs: number[]; ys: number[] }, how: { x: string; y: string } = { x: "lcr", y: "bct" }, tol = SNAP) {
  const edge = (k: string, lo: number, size: number, [a, m, z]: string) => [...(k.includes(a) ? [lo] : []), ...(k.includes(m) ? [lo + size / 2] : []), ...(k.includes(z) ? [lo + size] : [])];
  const xe = edge(how.x, b.x, b.w, "lcr"), ye = edge(how.y, b.y, b.h, "bct");
  const near = (cands: number[], guides: number[]) => { let best = 0, d = tol; for (const c of cands) for (const t of guides) if (Math.abs(t - c) <= d) { d = Math.abs(t - c); best = t - c; } return best; };
  const dx = near(xe, g.xs), dy = near(ye, g.ys);
  const on = (cands: number[], d: number, guides: number[]) => [...new Set(cands.map(v => alignedWith(v + d, guides)).filter((v): v is number => v !== undefined))];
  return { dx, dy, xs: on(xe, dx, g.xs), ys: on(ye, dy, g.ys) };
}

/** Which of several candidate edge positions to take for a pointer at `raw`: the nearest, but one that lines up with a guide
 *  wins when it is within SNAP of the nearest. Returns the index. */
export function pickEdge(candidates: number[], raw: number, guides: number[]): number {
  let best = 0, score = Infinity;
  candidates.forEach((c, i) => {
    const s = Math.abs(c - raw) - (alignedWith(c, guides) !== undefined ? SNAP : 0);
    if (s < score) { score = s; best = i; }
  });
  return best;
}


// ===== from src/canvas/render.ts ================================================================================

// DRAWING A LAID-OUT FORM AS SVG: one <svg> per page, in PDF points, looking like the PDF lc-form builds
// (the same shapes, plus each field's box as pdf_writer.py draws it). Text is Helvetica/Arial, which share widths.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const col = (c: RGB) => `rgb(${c.map(v => Math.round(v * 255)).join(",")})`;
const n = (v: number) => +v.toFixed(2);
const Y = (y: number) => n(H - y);

function widget(w: Widget, type: string, value: unknown, on: boolean, multiline?: boolean, size = 8.5): string {
  if (w.hidden || ((w.flags ?? 0) & 2)) return ""; // F has the Hidden bit: hidden at open (a copied form's alternative blocks: they show when their rule holds)
  const [x1, y1, x2, y2] = w.rect, bw = w.border ? w.bw ?? 0 : 0;
  const x = x1 + bw / 2, y = y1 + bw / 2, ww = x2 - x1 - bw, hh = y2 - y1 - bw;
  const stroke = w.border ? ` stroke="${col(w.border)}" stroke-width="${bw}"` : "";
  const fill = w.bg ? col(w.bg) : "none";
  if (type === "radio") {
    const r = ww / 2 - bw / 2;
    return `<circle cx="${n(x + ww / 2)}" cy="${Y(y + hh / 2)}" r="${n(r)}" fill="${fill}"${stroke}/>` +
      (on ? `<circle cx="${n(x + ww / 2)}" cy="${Y(y + hh / 2)}" r="${n(ww * 0.21)}"/>` : "");
  }
  let s = w.under && w.border
    ? `<line x1="${n(x)}" y1="${Y(y + bw / 2)}" x2="${n(x + ww)}" y2="${Y(y + bw / 2)}"${stroke}/>` // a line to write on: only the bottom edge
    : `<rect x="${n(x)}" y="${Y(y + hh)}" width="${n(ww)}" height="${n(hh)}"${w.r ? ` rx="${n(w.r)}"` : ""} fill="${fill}"${stroke}/>`;
  if (type === "check" && on) s += `<path d="M${n(x + ww * 0.2)} ${Y(y + hh * 0.5)}l${n(ww * 0.22)} ${n(hh * 0.25)} ${n(ww * 0.38)} ${n(-hh * 0.55)}" fill="none" stroke="#000" stroke-width="1.2"/>`;
  if (w.caption && w.bg === null) s = `<text x="${n(x + ww / 2)}" y="${Y(y + (hh - size * 0.72) / 2)}" font-size="${n(size)}" fill="${col(w.ink ?? SOFT_INK)}" text-anchor="middle">${esc(w.caption)}</text>`; // a small/rounded button: its rounded background is a page shape
  else if (w.caption) s = `<rect x="${n(x)}" y="${Y(y + hh)}" width="${n(ww)}" height="${n(hh)}"${w.r ? ` rx="${n(w.r)}"` : ""} fill="${w.bg ? col(w.bg) : "#000"}"${w.border && bw ? ` stroke="${col(w.border)}" stroke-width="${bw}"` : ""}/><text x="${n(x + ww / 2)}" y="${Y(y + (hh - size * 0.72) / 2)}" font-size="${n(size)}" fill="${w.ink ? col(w.ink) : "#fff"}" text-anchor="middle">${esc(w.caption)}</text>`;
  if (typeof value === "string" && value && (type === "text" || type === "choice")) {
    const lines = multiline ? value.split("\n") : [value];
    s += lines.map((l, i) => `<text x="${n(x + 2)}" y="${Y(multiline ? y + hh - 2 - size - i * size * 1.2 : y + (hh - size * 0.72) / 2)}" font-size="${n(size)}">${esc(l)}</text>`).join("");
  }
  return s;
}

/** The little drop-down arrow at the right end of a list box. */
function arrowSvg(w: Widget): string {
  const [, y1, x2, y2] = w.rect, cx = x2 - 7, cy = (y1 + y2) / 2;
  return `<path d="M${n(cx - 2.5)} ${Y(cy + 1.2)}l2.5 3.2 2.5 -3.2z" fill="#000"/>`;
}

/** The pages as SVG elements (strings), widths in points; the caller scales them with CSS. `boxes: false` leaves out the
 *  answer boxes and buttons (the fill page puts live ones on top). */
export function pagesSvg(laid: Laid, boxes = true): string[] {
  const buttons = boxes ? headerButtons(laid.pages.length, laid.buttons, laid.headerShift).filter(b => !b.hidden) : [];
  return laid.pages.map((shapes, p) => {
    let body = "";
    for (const s of shapes) {
      if (s.t === "text") { if (!s.hint) body += `<text x="${n(s.x)}" y="${Y(s.y)}" font-size="${n(s.size)}"${s.ls ? ` letter-spacing="${n(s.ls)}"` : ""}${s.bold ? ' font-weight="bold"' : ""}${s.color.some(Boolean) ? ` fill="${col(s.color)}"` : ""} xml:space="preserve">${esc(s.s)}</text>`; }
      else if (s.t === "image") {
        const url = imageUrl(s.ref);
        body += url
          ? `<image href="${esc(url)}" x="${n(s.x)}" y="${Y(s.y + s.h)}" width="${n(s.w)}" height="${n(s.h)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(s.alt ?? "").replace(/"/g, "&quot;")}"/>`
          : `<rect x="${n(s.x)}" y="${Y(s.y + s.h)}" width="${n(s.w)}" height="${n(s.h)}" fill="rgb(217,217,217)" role="img" aria-label="Image not found"/><text x="${n(s.x + s.w / 2)}" y="${Y(s.y + s.h / 2 - 3)}" font-size="7" fill="rgb(89,89,89)" text-anchor="middle">Image not found</text>`;
      } else if (s.t === "line") body += `<line x1="${n(s.x1)}" y1="${Y(s.y1)}" x2="${n(s.x2)}" y2="${Y(s.y2)}" stroke="${col(s.color)}" stroke-width="${s.w}"/>`;
      else if (s.t === "ellipse") body += `<ellipse cx="${n(s.x + s.w / 2)}" cy="${Y(s.y + s.h / 2)}" rx="${n(s.w / 2)}" ry="${n(s.h / 2)}" fill="${s.fill ? col(s.fill) : "none"}"${s.border ? ` stroke="${col(s.border)}" stroke-width="${s.bw}"` : ""}/>`;
      else body += `<rect x="${n(s.x)}" y="${Y(s.y + s.h)}" width="${n(s.w)}" height="${n(s.h)}"${s.r ? ` rx="${n(s.r)}"` : ""} fill="${s.fill ? col(s.fill) : "none"}"${s.border ? ` stroke="${col(s.border)}" stroke-width="${s.bw}"` : ""}${s.dash ? ' stroke-dasharray="2 2"' : ""}/>`;
    }
    for (const f of boxes ? laid.fields : [])
      for (const w of f.widgets) {
        if (w.page !== p) continue;
        const on = f.type === "radio" ? String(f.value) === w.state : f.value === true;
        body += widget(w, f.type, f.shown ?? f.value, on, f.multiline, f.size) + (f.type === "choice" && !w.hidden && !((w.flags ?? 0) & 2) ? arrowSvg(w) : "");
      }
    for (const s of shapes) if (s.t === "text" && s.hint) body += `<text x="${n(s.x)}" y="${Y(s.y)}" font-size="${n(s.size)}" fill="${col(s.color)}">${esc(s.s)}</text>`; // the pale words of an empty "please specify" box
    if (boxes) for (const rb of resolveQrButtons(laid.qr, laid.qrButtons)) if (!rb.hidden && p === rb.page) {
      body += widget({ page: p, rect: [rb.x, rb.y, rb.x + rb.w, rb.y + rb.h], caption: rb.caption, bg: rb.bg, border: rb.border, bw: rb.bw, ...(rb.ink && { ink: rb.ink }), ...(rb.r !== undefined && { r: rb.r }) }, "button", "", false, undefined, rb.size);
    }
    for (const b of buttons.filter(b => b.page === p)) {
      const bb = b as typeof b & { bg?: string; border?: string; color?: string; r?: number };
      const hasSoft = !!bb.size || (bb.r !== undefined && bb.r > 0);
      const bg = bb.bg ? hexRGB(bb.bg) : undefined, border = bb.border ? hexRGB(bb.border) : undefined, ink = bb.color ? hexRGB(bb.color) : undefined;
      body += widget({
        page: p, rect: [bb.x, bb.y, bb.x + bb.w, bb.y + bb.h], caption: bb.caption,
        ...(hasSoft
          ? { bg: null, ink: ink ?? (bb.size ? SOFT_INK : WHITE) }
          : { bg: bg ?? ACCENT, border: border ?? bg ?? ACCENT, bw: border ? 0.75 : 0, ...(ink && { ink }), ...(bb.r !== undefined && { r: bb.r }) }),
      }, "button", "", false, undefined, bb.size ?? 8);
    }
    return `<svg class="cv-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Arial, Helvetica, 'Noto Sans SC', 'Noto Sans TC', 'Microsoft YaHei', 'Microsoft JhengHei', 'PingFang SC', 'PingFang TC', sans-serif" role="img" aria-label="Page ${p + 1}">${body}</svg>`;
  });
}


// ===== from src/canvas/edit.ts =================================================================================

// (the edits that need no drawing code - locate, allFields, moveField, removeField, cloneFields ... - moved to model.ts; only this one needs PAGE_ROOM)

/** A section's min_height after dragging its bottom edge to `wanted` points tall: snapped to 5 pt, at most a page, and
 *  undefined (no setting, fit the content) when that is no taller than the content. */
export function minHeightFor(wanted: number, content: number): number | undefined {
  const snapped = Math.min(Math.round(wanted / 5) * 5, Math.floor(PAGE_ROOM / 5) * 5);
  return snapped > content ? snapped : undefined;
}



// ===== from src/canvas/canvas.ts ================================================================================

// THE CANVAS (studio, Design step, for every form drawn in the smart-form layout)
//   left    Add: drag a kind of question (or a section) onto the page, or click it to add after the selection.
//           Outline: the sections, to jump to one.
//   middle  The pages, drawn exactly as lc-form builds them (layout.ts). Click a question or a section heading to
//           select it; drag to move it. Click the label or the answer box of the selected question (or Alt+click) to select
//           just that part. A dependent question has a small "if 2.1" tag; links to the questions it depends on show for the
//           selection and the one the pointer is over (or all of them: Show all conditions).
//           The selection gets handles: drag a question's right edge to set its width (it snaps to the 12-column
//           grid), a section's right edge for half or full width. The answer box part: its right edge sets its length (box),
//           a paragraph box's bottom edge its height. The label part: its right edge sets a box beside it (beside).
//           Its small toolbar adds an "if" by clicking, on the page, the question that decides it (conditions.ts).
//   code    "Code" opens the form file beside the pages (code-pane.ts): each follows the other.
//   right   Properties of the selection (wording, position and size, data binding, and the rules for when it must be answered), or of the
//           form when nothing is selected. Review: what lc-form would refuse, and tips, most with a fix.
//           The code and the right-hand panel are resized by dragging their edge.
// The layout keeps to the smart forms' grid: a question's width is a share of 12 columns, a section is auto, full
// or half width, and may start a new page. That is all that can be changed, so every form stays in the house style.
// Keys: Delete removes, Esc deselects, Alt+Up/Down moves, Alt+Right adds a question beside the selected one and Alt+Enter one below it, Ctrl/Cmd+C copies, Ctrl/Cmd+V pastes, Ctrl/Cmd+D duplicates, Ctrl/Cmd+Z undoes (Shift: redoes).
//   Forms placed by hand: Shift+click adds to / removes from the selection, a drag on bare page selects what it touches; then drag, arrows (1 pt, Shift: 8), Delete, Duplicate and Lock act on all of it.
//   Right-click (or Shift+F10 / the menu key) opens a menu: Copy, Paste, Duplicate, Lock, Delete; on empty page space, Paste here.
//   The Pages tab: each thumbnail has a "..." menu (duplicate the page, move it, delete it).
// Page items: the Design group also adds a Rectangle, Ellipse, Line or Text box (page items, Template.shapes): drag or click to add, 8 handles (2 end points for a line), arrow keys, Lock, Hide, in front of / behind the form,
//   order, and a Layers list in the Layout tab (see "page items" below).
// Design: the Add tab's Design group adds an Image, Heading, Divider, Spacer or the header Logo. A picture can also be dropped on a page or pasted
//   (Ctrl/Cmd+V); every picture goes through image-store's putImage. A block is selected on the page or in the Layout tab and has its own
//   properties; Alt+Up/Down moves it, and it copies, pastes, duplicates and deletes like a question. In Base and country versions blocks, the logo
//   and a label beside its box are recorded in the changes file (countries/merge.ts; only each picture's hash, never the picture).
const LIST_NAMES: Record<string, string> = { CURRENCIES: "Currencies", COUNTRIES: "Countries", ISO_COUNTRIES: "Country codes (2 letters)" };

export interface CanvasHost {
  form(): Template;
  /** The form's starting answers (the form file's DEFAULTS). */
  values(): Values;
  setValues(v: Values): void;
  /** The form changed (save it). */
  changed(): void;
  /** With a country version selected (not Base): its code, the questions it changed or added in this form, those it hid, and its changes that no longer fit the base. */
  country?(): { code: string; also: string[]; base: boolean; changed: Set<string>; added: Set<string>; hidden: { id: string; label: string }[]; stale: string[]; changedSections: Set<number>; newSections: Set<number> } | undefined;
  /** With several countries selected: those (of them) whose version of this question is not the first one's. */
  differs?(id: string): string[];
  /** With several countries selected: those (of them) whose logo, design block ("block:<id>") or header text ("head:title|note|issuer|code") is not the first one's; "logo" is the logo. */
  differsDesign?(part: string): string[];
  /** Whether a selected country has its own entry for that design part (Back to All drops it). */
  hasOverride?(part: string): boolean;
  /** Drops every selected country's own entry for that design part; the form is changed in place. */
  backDesign?(part: string): void;
  /** Drops the country's changes to one section's width and minimum height. */
  backSection?(si: number): void;
  /** Drops the country's changes to one question (its wording, its hiding, its adding); the form is changed in place. */
  backToBase?(id: string): void;
  /** The Versions tab (versions-panel.ts): what a version of the open form is and how it is loaded. */
  versions?: VersionsDeps;
  /** Says something under the top bar (a picture refused, pictures kept only for this tab). */
  notify?(message: string, error?: boolean): void;
}

type Drop = { si: number; qi: number; page: number; x: number; y: number; h: number; vertical: boolean; free?: { w: number; h: number }; at?: { x: number; y: number; w: number; h?: number } } | undefined; // free: a new question dropped on bare page (a form placed by hand): it gets a section of its own, this size, top-left at x, y+h; at: (a form placed by hand) a new question dropped inside section si: its `at`, top-left at the pointer
type Dragged = { kind: "field"; id: string } | { kind: "new"; make: () => Field | Section } | { kind: "section"; si: number } | { kind: "text"; ti: number } | { kind: "button" } | { kind: "block"; make: () => Block } | { kind: "shape"; id: string } | { kind: "newshape"; make: () => PageShape } | { kind: "qr" } | { kind: "newqr" } | { kind: "newblock"; make: (at: blk.Pt) => blk.Made };

const WIDTHS: [string, number | undefined][] = [["Auto", undefined], ["1/4", 3], ["1/3", 4], ["1/2", 6], ["2/3", 8], ["3/4", 9], ["Full", 12]];
const pct = (v: number, of: number) => `${(v / of) * 100}%`;

let host: CanvasHost, root: HTMLElement, laid: Laid | undefined, sel: Sel, zoom = 1, tab: "props" | "review" = "props", showAllLogic = false, showCols = false, colDrag: { page: number; card?: Box } | undefined, preview = false;
type HeadPart = "issuer" | "title" | "code" | "note" | "check" | "reset" | "rule";
/** The header parts that are not text: the two buttons and the rule (selected, moved, shown or hidden; the buttons are renamed in the panel). */
const isMovable = (p: HeadPart): p is "check" | "reset" | "rule" => p === "check" || p === "reset" || p === "rule";
let headSel: HeadPart | undefined; // a part of the page header is selected (the issuer, title, form code, note, or the Check form / Reset form buttons); no question or section then
let part: "label" | "box" | undefined; // a part of the selected question is selected (its label, or its answer box): the handles are that part's
let more: SelItem[] = [], moreFor: Sel; // a group selection (Shift+click, marquee; forms placed by hand): `sel` is the first member, `more` the rest. They count only while `sel` is the very object `moreFor` was set with, so any code that picks something else drops them
const extra = () => (sel && moreFor === sel ? more : []);
const members = (): SelItem[] => (sel ? [sel, ...extra()] : []);
/** Does this member still exist (after an undo)? A question comes back with its section's current number. */
function alive(s: NonNullable<Sel>): NonNullable<Sel> | undefined {
  if (s.btn) {
    const b0 = s.btn;
    if (b0.kind === "qr") return laid && resolveQrButtons(laid.qr, t().qrButtons).some(b => b.which === b0.which) ? s : undefined;
    return t().sections[s.si]?.buttons?.includes(b0.name) ? s : undefined;
  }
  if (s.shape) return shapeOf(s.shape) ? s : undefined;
  if (s.qr) return t().qrBlock ? s : undefined;
  if (s.text !== undefined) return t().texts?.[s.text] ? s : undefined;
  if (s.id) { const at = locate(t(), s.id); return at ? { si: at.si, id: s.id } : undefined; }
  return t().sections[s.si] ? s : undefined;
}
let hoverId: string | undefined; // the question the pointer is over: its links show (drawLogic only, never a full render)
let inline: (() => void) | undefined; // sizes the open in-place editor again (the page was zoomed)
const undo: string[] = [], redo: string[] = [];
let typing = false; // an inspector box is being typed in: one undo step for the whole edit
const autoKey = new WeakSet<Field>(); // new questions whose key follows their wording until the key is edited
let picking: string | undefined; // choosing the question that decides this one: waiting for a click on it
let qTab: "field" | "rules" = "field"; // the selected question's panel: its own look and wording, or its rules and checks
let answersShown: Values = {}, previewKey: string | undefined; // "Show on the page" of a rule: the answer the canvas draws the form with (none = the blank page; hidden blocks stay hidden)
let ruleNote: { id: string; text: string } | undefined; // what the rule pickers refused
const remembered = (key: string) => { try { return localStorage.getItem(`${NS}cv-${key}`); } catch { return null; } };
const remember = (key: string, v: string) => { try { localStorage.setItem(`${NS}cv-${key}`, v); } catch { /* not remembered */ } };
let codeOpen = remembered("code") === "1";
const LEFT_TABS = ["add", "layout", "pages", "versions"] as const;
type LeftTab = typeof LEFT_TABS[number];
let leftTab: LeftTab = LEFT_TABS.find(k => k === remembered("left-tab")) ?? "add";
let outlineQ = ""; // the outline's search box
const shortcuts = new Map<string, () => void>(); // single-letter keys of the Add tiles

const t = () => host.form();
/** In Base or a country version the edits go into a changes file, which cannot hold everything: what it cannot hold is switched off, with the reason, instead of offered and then undone. */
/** The height of a section's heading band (the design's 18 pt, taller for a larger heading size). */
const headBand = () => Math.max(BAND, styleOf(t()).section + 10.5);
const recorded = () => !!host.country?.();
const whyNot = () => `This can't be changed here (${host.country?.()?.code}): change it in lc-form's form file.`;
/** Whether a control is switched off: in Base or a country, when canRecord (countries/merge.ts, the one list the record path is tested against) says the file cannot hold the edit. */
const off = (c: Control, to: Target = {}) => recorded() && !canRecord(c, to);
const no = (c: Control, to: Target = {}) => (off(c, to) ? { disabled: true, title: whyNot() } : {});
/** What a question is, for canRecord: one this version added itself carries its whole definition in the file. */
const qTarget = (id: string): Target => ({ added: !!host.country?.()?.added.has(id) });
const num = (id: string) => { const at = locate(t(), id); return at ? `${at.si + 1}.${at.qi + 1}` : "?"; };

// ---- history
function snapshot() {
  undo.push(JSON.stringify(t()));
  if (undo.length > 100) undo.shift();
  redo.length = 0;
}
/** Every change goes through here: remember the form for Undo, change it, redraw. */
function edit(change: (f: Template) => void, keepPanel = false, show = false) {
  if (!typing) snapshot();
  ruleNote = undefined;
  const fixed = isFixed(t());
  change(t());
  pruneRepeat(t());
  if (fixed) placeNew(t()); // a form placed by hand stays so: whatever was added gets its frame
  host.changed();
  render(keepPanel);
  if (show) reveal();
}
/** Takes the user to what was just added: scrolls it into view when it is not fully shown, and outlines it for a second (the selection is the new thing). */
function reveal() {
  const el = sel && (sel.id ? document.querySelector(`.cv-q[data-id="${CSS.escape(sel.id)}"]`) : sel.block ? undefined : document.querySelector(`.cv-sec[data-si="${sel.si}"]`));
  if (!el) return;
  const sc = document.getElementById("cvScroll")!, v = sc.getBoundingClientRect(), r = el.getBoundingClientRect();
  const top = r.top < v.top + 50 || r.bottom > v.bottom - 20 ? r.top + r.height / 2 - (v.top + v.height / 2) : 0; // (out of view or cut off: its middle to the middle of the view)
  const left = r.left < v.left + 8 || r.left > v.right - 40 ? r.left - (v.left + 40) : 0; // (a wide box only needs its left edge in view)
  if (top || left) sc.scrollBy({ top, left, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  el.classList.remove("pulse");
  void (el as HTMLElement).offsetWidth; // (restarts the animation when it is added again)
  el.classList.add("pulse");
  setTimeout(() => el.classList.remove("pulse"), 1000);
}
/** What a section is called in a message: its title, else the printed words at the top of its card (a form placed by hand: "01 APPLICANT"), else its number. */
function sectionLabel(si: number, page: number) {
  const s = t().sections[si], c = laid?.sections.find(x => x.si === si && x.page === page);
  if (s?.title) return `${si + 1}. ${s.title}`;
  const top = c ? c.y + c.h : 0;
  const band = c ? [...(t().texts ?? []).map(x => ({ text: x.text, frame: x.frame, bold: !!x.frame.bold })), ...(t().shapes ?? []).flatMap(x => (x.kind === "text" && x.text ? [{ text: x.text, frame: x.frame, bold: !!x.bold }] : []))]
    .filter(x => x.frame.page === page && x.frame.x >= c.x - 2 && x.frame.x < c.x + c.w && x.frame.y <= top + 4 && x.frame.y >= top - 18).sort((a, b) => b.frame.y - a.frame.y || a.frame.x - b.frame.x) : [];
  const num = band.find(x => /^\d{1,2}$/.test(x.text.trim())), head = band.find(x => x !== num && x.bold && x.text.trim()); // (the number and the heading printed at the top of the card)
  const words = [num, head].filter(Boolean).map(x => x!.text.trim()).join(" ");
  return words ? (words.length > 40 ? `${words.slice(0, 38)}…` : words) : `section ${si + 1}`;
}
/** Says where the question `id` went. */
function said(id: string, alone = false) {
  const q = laid?.questions.find(x => x.id === id);
  const grew = document.getElementById("cvToast")?.classList.contains("show") && document.getElementById("cvToast")!.textContent!.startsWith("There was no room") ? ` ${document.getElementById("cvToast")!.textContent}` : ""; // (a card that had to grow said so just now: keep that)
  if (q) toast((alone ? `Added on page ${q.page + 1}, in a section of its own.` : `Added to ${sectionLabel(q.si, q.page)}, page ${q.page + 1}.`) + grew);
}
/** A free spot (page, x, top y) for a box w x hh on a form placed by hand: the free place nearest the selection on its page, else a new page at the end. Bounded: at most (page width / 10) x (page height / 10) tries. */
function freeSpot(f: Template, w: number, hh: number, fallbackPage: number, pin = false) {
  const STEP = 10, MINX = M, MAXX = W - M, MINY = 30, MAXY = H - 30;
  const pages = Math.max(f.pages ?? 1, ...f.sections.map(s => (s.frame?.page ?? 0) + 1), ...(f.texts ?? []).map(x => x.frame.page + 1), qrFrame(f.qrBlock) ? f.qrBlock!.page + 1 : 0);
  const near = pin ? undefined : sel?.id ? laid?.questions.find(q => q.id === sel!.id) : sel && sel.text === undefined && !sel.shape && !sel.block && !sel.logo && !sel.qr ? laid?.sections.find(s => s.si === sel!.si) : undefined;
  const from = near ? { page: near.page, x: near.x, y: near.y } : { page: Math.min(pages - 1, fallbackPage), x: MINX, y: MAXY };
  const used = [...f.sections.flatMap(o => (o.frame ? [{ ...o.frame, h: o.frame.h || 40 }] : [])), ...(f.texts ?? []).map(o => ({ ...o.frame, h: o.frame.h || 12 })), ...(qrFrame(f.qrBlock) ? [qrFrame(f.qrBlock)!] : [])].filter(o => o.page === from.page);
  let best: { x: number; y: number; d: number } | undefined;
  for (let y = MAXY; y - hh >= MINY; y -= STEP) for (let x = MINX; x + w <= MAXX; x += STEP) {
    const d = Math.hypot(x - from.x, y - from.y);
    if ((!best || d < best.d) && !used.some(o => x < o.x + o.w + 2 && x + w > o.x - 2 && y > o.y - o.h - 2 && y - hh < o.y + 2)) best = { x, y, d };
  }
  if (!best) toast("There was no free room on that page: it is on a new page at the end.");
  return best ? { page: from.page, x: best.x, y: best.y } : { page: pages, x: MINX, y: MAXY };
}
/** On a form placed by hand every section has a `frame` and every question an `at`; without them the form would flow (and lose its look). A new section gets a frame in free space on the
 *  selected question's page, else a new page; a new question gets an `at` under the lowest one of its section. */
const widthOf = (k: Kind) => ({ text: 180, long: 260, date: 110, select: 160, radio: 220, checks: 240, check: 170 }[k]);
const heightOf = (q: Field) => (q.kind === "long" ? 50 : q.kind === "radio" || q.kind === "checks" ? 22 : 12);
/** A section grown (a hand-placed form) so its frame reaches `bottom` points below its top; a toast when that crosses a neighbouring section. */
function growSection(f: Template, s: Section, bottom: number) {
  const a = s.frame;
  if (!a || a.h <= 0 || bottom <= a.h) return;
  a.h = Math.ceil(bottom);
  const o = f.sections.find(x => x !== s && x.frame && x.frame.page === a.page && x.frame.x < a.x + a.w && a.x < x.frame.x + x.frame.w && x.frame.y - x.frame.h < a.y && a.y - a.h < x.frame.y);
  if (o) toast(`There was no room: the section grew into “${o.title || "the one below"}”. Move or resize one of them.`); // (a card cannot grow without crossing its neighbour)
}
/** A copy of a question (or of a box with lines: all of it) sits under the section's lowest question, clear of every box, and its section grows to hold it. */
function setBelow(f: Template, s: Section, copies: Field[]) {
  const ats = copies.flatMap(x => (x.at ? [x.at] : []));
  if (!ats.length) return;
  const low = Math.max(0, ...s.fields.filter(x => !copies.includes(x)).map(x => (x.at ? x.at.y + (x.at.h ?? 10) : 0))), dy = Math.max(14, low + 4 - ats[0].y); // (under the lowest question of the section, so it never lands on another box)
  for (const a of ats) a.y += dy;
  growSection(f, s, Math.max(...ats.map(a => a.y + (a.h ?? 10))) + 4);
}
/** "Customer can add more rows" saved (or taken off, `g` undefined) on section `si`: a section placed by hand makes room first for the rows under row 1 (what is under the line moves down and the card grows;
 *  taking the rule off pulls it back up), a flowing one needs none. The old group's room is given back before the new one's is made, so a change of the most rows is just the difference. */
function setRepeat(f: Template, si: number, g: Repeat | undefined, another = false) {
  const s = f.sections[si], old = s.repeat;
  const oldBtn = f.shapes?.find(x => x.id === old?.addBtn && x.kind === "addbtn"); // (an edit of the rule keeps the "+" where the designer put it)
  if (old?.addBtn && f.shapes) { f.shapes = f.shapes.filter(x => x.id !== old.addBtn); if (!f.shapes.length) delete f.shapes; } // ("Add another" taken off or changed: its "+" item goes; a new one is made below)
  const move = (r: Repeat, sign: 1 | -1) => {
    const cols = s.fields.filter(q => r.cols.includes(q.id) && q.at), a = s.frame, dy = sign * (r.max - 1) * (r.step ?? ROW_STEP);
    if (!a || !cols.length || !dy) return;
    const top = Math.min(...cols.map(q => q.at!.y));
    for (const q of s.fields) if (q.at && !r.cols.includes(q.id) && q.at.y > top + 6) q.at.y = half(q.at.y + dy);
    for (const x of f.texts ?? []) if (x.frame.page === a.page && x.frame.x >= a.x - 1 && x.frame.x < a.x + a.w && a.y - x.frame.y > top + 6 && x.frame.y > a.y - a.h) x.frame.y -= dy; // (printed words under the line move too)
    if (dy > 0) growSection(f, s, a.h + dy);
    else if (a.h > 0) a.h = Math.max(a.h + dy, Math.ceil(Math.max(0, ...s.fields.map(q => (q.at ? q.at.y + (q.at.h ?? 10) + 4 : 0)))));
  };
  if (old) move(old, -1);
  if (g) { s.repeat = g; move(g, 1); } else delete s.repeat;
  const q = g && s.fields.find(x => x.id === g.cols[0]);
  if (g && another) { g.another = true; g.add = "+"; g.remove = "-"; } // (a flowing section draws the buttons itself, at the right of the rows)
  if (g && another && s.frame && q?.at) { // "Add another": the "+" is a page item just right of the question (the question gives up width if the card has no room), the "-" of each copy follows it
    const a = q.at, w = 18, gap = 4, room = s.frame.w - 2 - (a.x + a.w) - gap - w;
    if (!oldBtn && room < 0) a.w = Math.max(30, half(a.w + room));
    const id = freeShapeId(f.shapes ?? [], "addbtn"), page = s.frame.page;
    (f.shapes ??= []).push({ id, kind: "addbtn", frame: oldBtn?.frame ?? { page, x: half(s.frame.x + a.x + a.w + gap), y: half(s.frame.y - a.y - 6), w, h: 14 } });
    g.addBtn = id; g.add = "+"; g.remove = "-";
  }
}
function placeNew(f: Template) {
  f.sections.forEach((s, si) => {
    if (s.frame) return;
    const w = Math.min(280, W - 2 * M), hh = 18 + s.fields.reduce((a, q) => a + heightOf(q) + 8, 0);
    s.frame = { ...freeSpot(f, w, hh, f.sections.at(si - 1)?.frame?.page ?? 0), w, h: hh };
  });
  f.sections.forEach(s => s.fields.forEach(q => {
    if (q.at) return;
    const low = s.fields.reduce((a, o) => (o.at ? Math.max(a, o.at.y + (o.at.h ?? 10) + 4) : a), 16), hh = q.kind === "long" ? 50 : heightOf(q);
    q.at = { x: 4, y: low, w: Math.min(widthOf(q.kind), Math.max(40, (s.frame?.w ?? 260) - 8)), ...(q.kind === "long" ? { h: 50 } : {}) };
    growSection(f, s, low + hh + 4);
  }));
}
function restore(from: string[], to: string[]) {
  const prev = from.pop();
  if (!prev) return;
  ruleNote = undefined;
  to.push(JSON.stringify(t()));
  const form = t() as unknown as Record<string, unknown>; // changed in place: the studio holds this object
  for (const k of Object.keys(form)) delete form[k];
  Object.assign(form, JSON.parse(prev));
  if (sel) sel = alive(sel);
  more = []; moreFor = undefined; hoverId = undefined; picking = undefined;
  host.changed();
  render();
}

// ---- new things
const SAMPLE_OPTIONS = ["Yes", "No"];
function newField(kind: Kind): Field {
  const label = { text: "New question", long: "Details", date: "Date", radio: "Choose one", checks: "Tick all that apply", check: "Tick if it applies", select: "Choose from the list" }[kind];
  const f: Field = { id: uniqueId(t(), label), label, kind };
  if (kind === "text") Object.assign(f, { half: true, max: 35 });
  if (hasOptions(kind)) f.options = [...SAMPLE_OPTIONS];
  autoKey.add(f);
  return f;
}
const NEW_SECTIONS: [string, () => Section][] = [
  ["Section", () => ({ title: "New section", fields: [newField("text")] })],
  ["Bank use section", () => ({ title: "For Bank Use Only", bankOnly: true, fields: [{ id: uniqueId(t(), "bank_reference"), label: "Bank reference", kind: "text", half: true, max: 35 }] })],
  ["Signature section", () => ({ title: "Authorised Signature(s)", signoff: true, fields: [{ id: uniqueId(t(), "signatory_name"), label: "Name of authorised signatory", kind: "text", half: true, max: 35 }] })],
];
let lastClick: { page: number; x: number; y: number } | undefined; // the last point clicked on a page (PDF points): where a clicked-to-add question goes when nothing is selected
/** A box w x hh in card `c` clear of every question and printed text on its page, nearest to (tx, tt: the top edge) and preferring below it; none when the card has no room. */
function freeIn(c: Box, w: number, hh: number, tx: number, tt: number) {
  const used = [...laid!.questions, ...laid!.texts, ...laid!.deco.filter(d => !d.hidden && d.w * d.h < 0.6 * c.w * c.h)].filter(b => b.page === c.page); // (page items too, but not one as big as the card: a backdrop)
  let best: { x: number; top: number; d: number } | undefined;
  for (let top = c.y + c.h - 1; top - hh >= c.y + 1; top -= 2) for (let x = c.x + 1; x + w <= c.x + c.w - 1; x += 2) {
    const dy = top - tt, d = Math.hypot(x - tx, dy > 0 ? dy * 3 : dy);
    if ((!best || d < best.d) && !used.some(b => x < b.x + b.w + 1 && x + w > b.x - 1 && top > b.y - 1 && top - hh < b.y + b.h + 1)) best = { x, top, d }; // ponytail: a 2-point grid scan, a few ms for a page of boxes
  }
  return best;
}
/** Where a question clicked in from the Add panel goes on a form placed by hand: under the selected question, else at the selected card's last click, else at the last click on a page,
 *  else in the card nearest the middle of what is in view on the current page. Always clear of other boxes; a card with no room grows. */
type Card = Box & { si: number };
function spotFor(f: Pick<Field, "kind">, size?: { w: number; h: number }) {
  const L = laid!, hh = size?.h ?? (f.kind === "long" ? 50 : heightOf(f as Field)), dist = (c: Box, x: number, y: number) => Math.hypot(Math.max(c.x - x, 0, x - c.x - c.w), Math.max(c.y - y, 0, y - c.y - c.h));
  const inCard = (c: Box, p: { x: number; y: number }) => dist(c, p.x, p.y) === 0;
  let page: number, px: number, py: number, only: Card | undefined;
  const q = sel?.id ? L.questions.find(x => x.id === sel!.id) : undefined, card = !q && sel && sel.text === undefined && !sel.shape && !sel.block && !sel.logo && !sel.qr ? L.sections.filter(x => x.si === sel!.si) : [];
  if (q) { // right under it (under the whole box when it has lines)
    const low = Math.min(...boxGroup(t(), q.id).flatMap(g => L.questions.filter(x => x.id === g.id).map(x => x.y)));
    only = L.sections.find(x => x.si === q.si && x.page === q.page); page = q.page; px = q.x; py = low - 3;
  } else if (card.length) { // a click inside the selected card, else its top
    const c = card.find(x => lastClick?.page === x.page && inCard(x, lastClick)) ?? card[0];
    only = c; page = c.page;
    [px, py] = lastClick && inCard(c, lastClick) && lastClick.page === c.page ? [lastClick.x, lastClick.y] : [c.x + 4, c.y + c.h - 16];
  } else if (lastClick && L.sections.some(x => x.page === lastClick!.page)) { page = lastClick.page; px = lastClick.x; py = lastClick.y; }
  else { // the middle of what is in view, on the page that is
    page = currentPage();
    const sc = document.getElementById("cvScroll")!.getBoundingClientRect(), el = document.querySelector<HTMLElement>(`.cv-page[data-page="${page}"]`)!.getBoundingClientRect();
    px = Math.max(0, Math.min(W, ((sc.left + sc.width / 2 - el.left) / el.width) * W)); py = Math.max(0, Math.min(H, H - ((sc.top + sc.height / 2 - el.top) / el.height) * H));
  }
  let cards = only ? [only] : L.sections.filter(x => x.page === page).sort((a, b) => dist(a, px, py) - dist(b, px, py));
  if (!cards.length) cards = L.sections.filter(x => x.page !== page).sort((a, b) => Math.abs(a.page - page) - Math.abs(b.page - page));
  if (!cards.length) return undefined;
  const w0 = size?.w ?? widthOf(f.kind);
  const fit = (c: Card) => { const w = Math.min(w0, Math.max(40, c.w - 8)); return { c, w, at: freeIn(c, w, hh, Math.max(c.x, Math.min(px, c.x + c.w - w)), py) }; };
  const got = cards.map(fit).find(r => r.at) ?? fit(cards[0]);
  const { c, w } = got;
  let x: number, top: number;
  if (got.at) ({ x, top } = got.at);
  else { // no room in the card: under its lowest question (it grows to hold it)
    const low = Math.min(c.y + c.h - 16, ...L.questions.filter(b => b.si === c.si && b.page === c.page).map(b => b.y));
    x = Math.max(c.x + 2, Math.min(px, c.x + c.w - w - 2)); top = low - 3;
  }
  return { si: c.si, page: c.page, at: { x: half(x - c.x), y: half(c.y + c.h - top), w, ...(f.kind === "long" ? { h: 50 } : {}) }, hh };
}
/** Where an added question goes: on a form placed by hand, near where the user is (see spotFor); on one that flows, after the selected question, else at the end of the selected section, else of the last section on the page in view. Then the user is taken there. */
function addField(f: Field) {
  const spot = isFixed(t()) && laid ? spotFor(f) : undefined;
  edit(form => {
    if (!form.sections.length) form.sections.push({ title: "Details", fields: [] });
    if (spot) {
      const s = form.sections[spot.si], a = spot.at;
      f.at = a;
      const ix = s.fields.findIndex(o => o.at && (o.at.y > a.y + 3 || (o.at.y > a.y - 3 && o.at.x > a.x))); // (reading order: down the card, then across)
      s.fields.splice(outsideLines(s.fields, ix < 0 ? s.fields.length : ix), 0, f);
      growSection(form, s, a.y + spot.hh + 4);
      sel = { si: spot.si, id: f.id };
      return;
    }
    const at = sel?.id ? locate(form, sel.id) : undefined;
    const last = laid ? lastSectionOn(currentPage()) : -1;
    const si = at?.si ?? sel?.si ?? (last >= 0 ? last : form.sections.length - 1);
    const fs = form.sections[si].fields;
    fs.splice(at ? outsideLines(fs, at.qi + 1) : fs.length, 0, f); // (after the selected question, and after the lines of its box when it heads one)
    sel = { si, id: f.id };
  }, false, true);
  said(f.id);
  focusLabel();
}
/** The quick actions of a selected question: "beside" adds a new text question on the same line right after it, "below" one on a new line under it (under the whole box when it has lines).
 *  Placed by hand: beside takes the free room to its right in the card (else both share the room, 60 points each at least, else a message); below moves what is under it down and grows the card.
 *  Flowing: beside takes the rest of its row (else half of the widest question in it), below is a row of its own. Then the user is taken there (see reveal). */
function quickAdd(dir: "beside" | "below") {
  const s = sel, lead = s?.id ? locate(t(), laid?.leaders[s.id] ?? s.id) : undefined; // (a later line of a box with lines acts as its first line)
  if (!s || !lead || preview || picking) return;
  const group = t().sections[lead.si].fields.filter(g => g.id === lead.field.id || laid?.leaders[g.id] === lead.field.id), last = group[group.length - 1], lastAt = locate(t(), last.id)!, name = lead.field.label.length > 30 ? `${lead.field.label.slice(0, 28)}…` : lead.field.label || "the question";
  const nf = newField("text");
  nf.label = "New field"; nf.id = uniqueId(t(), nf.label); // (short: it fits beside its box even in a narrow one)
  const GAP = dir === "beside" ? 8 : 4, MIN = 60, fixedForm = isFixed(t()) && laid;
  const L = laid;
  let apply: ((f: Template) => void) | undefined;
  if (fixedForm && L) {
    const c0 = L.sections.find(x => x.si === s.si && L.questions.some(q => q.id === lead.field.id && q.page === x.page)), q = L.questions.find(x => x.id === lead.field.id), a = lead.field.at;
    if (!c0 || !q || !a) return toast("That question is not on a page yet.");
    const c = c0, top = c.y + c.h, ids = new Set(group.map(g => g.id)), mine = L.questions.filter(x => ids.has(x.id) && x.page === c.page);
    const lowY = Math.min(q.y, ...mine.map(x => x.y)), hh = heightOf(nf), likeText = ["text", "date", "select", "long"].includes(lead.field.kind);
    const others = [...L.questions.filter(x => !ids.has(x.id) && x.page === c.page), ...L.texts.filter(x => x.page === c.page)];
    if (dir === "beside") {
      const band = others.filter(b => b.y < q.y + q.h && b.y + b.h > q.y + q.h - hh && b.x + b.w > q.x + q.w + 0.5); // (what is in the new box's line, at its right)
      const limit = Math.min(c.x + c.w - 4, ...band.map(b => b.x - GAP)), x0 = q.x + q.w + GAP;
      let nx = x0, nw = Math.min(widthOf("text"), limit - x0), selW = a.w;
      if (nw < MIN) { // no room at its right: the two share the room from its left edge to the limit
        const total = limit - q.x;
        if (!likeText || total < 2 * MIN + GAP) return toast(`There is no room beside ${name}: make it narrower or use + Row below.`);
        nw = Math.floor(((total - GAP) / 2) * 2) / 2; selW = Math.floor((total - GAP - nw) * 2) / 2; nx = q.x + selW + GAP;
        if (group.some(g => g.at && width(safe(g.label), 7) + 10 + 24 > selW)) return toast(`There is no room beside ${name}: its label would not fit. Make the box narrower first or use + Row below.`);
      }
      nf.at = { x: half(nx - c.x), y: a.y, w: nw };
      apply = f => { if (selW !== a.w) for (const g of f.sections[s.si].fields) if (group.some(x => x.id === g.id) && g.at && g.at.w === a.w) { g.at.w = selW; if (g.at.lab) g.at.lab = Math.min(g.at.lab, Math.ceil(width(safe(g.label), 7)) + 10); } }; // (a label column wider than its words shrinks to them, so the narrowed box keeps its room)
    } else {
      const gBot = top - lowY, ny = gBot + GAP, dy = hh + GAP, nw = Math.min(likeText ? a.w : widthOf("text"), c.x + c.w - 4 - (c.x + a.x));
      nf.at = { x: a.x, y: half(ny), w: Math.max(MIN, nw) };
      const nr = { l: c.x + a.x, r: c.x + a.x + nf.at.w }, sec = t().sections[s.si];
      const rect = (id: string) => L.questions.find(x => x.id === id && x.page === c.page);
      const moving = sec.fields.filter(g => { // (under the group, or reaching down into the new line where it is)
        const r = g.at && !ids.has(g.id) ? rect(g.id) : undefined;
        return !!r && (top - (r.y + r.h) >= gBot - 1 || (top - r.y > ny && r.x < nr.r && r.x + r.w > nr.l));
      }), texts = L.texts.filter(x => x.page === c.page && x.x >= c.x - 1 && x.x < c.x + c.w && x.y >= c.y - 1 && top - (x.y + x.h) >= gBot - 1);
      const need = Math.max(ny + hh, ...moving.map(g => top - rect(g.id)!.y + dy), ...texts.map(x => top - x.y + dy)) + 4;
      const movingIds = new Set(moving.map(g => g.id)), tis = new Set(texts.map(x => x.ti));
      apply = f => {
        const sc = f.sections[s.si];
        for (const g of sc.fields) if (movingIds.has(g.id) && g.at) g.at.y = half(g.at.y + dy);
        (f.texts ?? []).forEach((x, ti) => { if (tis.has(ti)) x.frame.y -= dy; });
        growSection(f, sc, need);
      };
    }
  } else if (dir === "beside") { // flowing: the rest of its row, else half of the widest question in it (all the row's questions keep their widths in columns)
    const row = laid?.rows.find(r => r.ids.includes(gridOf(lead.field).id));
    if (!row) return toast(`There is no room beside ${name}: use + Row below.`);
    const cells = row.ids.map((id, i) => ({ f: locate(t(), id)?.field, n: row.cols[i] })), rem = row.of - cells.reduce((a, x) => a + x.n, 0);
    const donor = cells.reduce((b, x) => (x.n > b.n ? x : b), cells.find(x => x.f?.id === gridOf(lead.field).id) ?? cells[0]);
    if (rem < 3 && donor.n < 6) return toast(`There is no room beside ${name}: the row is full. Use + Row below.`);
    const give = rem >= 3 ? Math.min(rem, 6) : Math.floor(donor.n / 2);
    nf.cols = give;
    apply = () => { for (const x of cells) if (x.f) x.f.cols = x === donor && rem < 3 ? x.n - give : x.n; };
  } else nf.cols = 12; // flowing: a row of its own
  let ix = outsideLines(t().sections[s.si].fields, lastAt.qi + 1);
  if (!fixedForm && dir === "below") { // after the last of the row it is in, never in the middle of it
    const row = laid?.rows.find(r => r.ids.includes(gridOf(lead.field).id)), end = row && locate(t(), row.ids[row.ids.length - 1]);
    if (end && end.si === s.si) { const fs = t().sections[s.si].fields; let k = end.qi + 1; while (fs[k] && laid?.leaders[fs[k].id] === end.field.id) k++; ix = outsideLines(fs, k); }
  }
  edit(f => {
    apply?.(f);
    f.sections[s.si].fields.splice(ix, 0, nf);
    if (nf.at) growSection(f, f.sections[s.si], nf.at.y + heightOf(nf) + 4);
    sel = { si: s.si, id: nf.id };
  }, false, true);
  const grew = document.getElementById("cvToast")?.classList.contains("show") && document.getElementById("cvToast")!.textContent!.startsWith("There was no room") ? ` ${document.getElementById("cvToast")!.textContent}` : "";
  const at = laid?.questions.find(x => x.id === nf.id), lows = laid?.questions.filter(x => group.some(g => g.id === x.id) && x.page === at?.page).map(x => x.y) ?? [];
  const beside = dir === "below" && !fixedForm && at && lows.length && at.y + at.h > Math.min(...lows) + 1; // (the layout sets a short question beside a box with lines, or beside an address, instead of under it)
  toast(beside ? `Added after ${name}: on a flowing form a short question next to a box with lines sits beside it. Use Width to make it a row of its own.` : `Added ${dir} ${name}${grew ? `.${grew}` : ""}`);
  focusLabel();
}
function addSection(s: Section, at = sel ? sel.si + 1 : t().sections.length) {
  edit(form => { form.sections.splice(at, 0, s); sel = { si: at }; }, false, true);
}
/** Adds the first button the section doesn't have yet (Check form, then Reset form, ...). */
function addButton(si = sel?.si ?? t().sections.length - 1) {
  const s = t().sections[si];
  const next = (Object.keys(BUTTONS) as ButtonName[]).find(b => !s?.buttons?.includes(b));
  if (!s) return;
  if (!next) return toast("This card has every button already.");
  edit(() => { (s.buttons ??= []).push(next); sel = { si }; });
}

// ---- design blocks: images, headings, dividers, spacers, and the header logo
const KIND_NAME = { image: "Image", heading: "Heading", divider: "Divider", spacer: "Spacer" } as const;
const blockName = (b: Block) => (b.type === "image" ? `Image: ${b.alt || "no description"}` : b.type === "heading" ? `Heading: ${b.text}` : KIND_NAME[b.type]);
/** Where a block is: its section and its place among that section's blocks. */
function blockAt(id: string) {
  for (let si = 0; si < t().sections.length; si++) {
    const bi = t().sections[si].blocks?.findIndex(b => b.id === id) ?? -1;
    if (bi >= 0) return { si, bi, block: t().sections[si].blocks![bi] };
  }
  return undefined;
}
/** A section's questions and blocks in the order the page shows them (a block sits above the question named by its `before`, or after the last one). */
type Item = { block: Block } | { field: Field };
function seqOf(s: Section): Item[] {
  const at = (id?: string) => (s.blocks ?? []).filter(b => b.before === id || (id === undefined && !(b.before && s.fields.some(q => q.id === b.before))));
  return [...s.fields.flatMap((q): Item[] => [...at(q.id).map(block => ({ block })), { field: q }]), ...at(undefined).map(block => ({ block }))];
}
/** Writes an order back: each block's `before` is the question that follows it, and the section's blocks are in that order. */
function setSeq(s: Section, seq: Item[]) {
  const blocks: Block[] = [];
  seq.forEach((it, i) => {
    if (!("block" in it)) return;
    const next = seq.slice(i + 1).find((x): x is { field: Field } => "field" in x);
    if (next) it.block.before = next.field.id; else delete it.block.before;
    blocks.push(it.block);
  });
  if (blocks.length) s.blocks = blocks; else delete s.blocks;
}
/** Adds a block: at `at` (a section and the question it goes above; none: the end), else after the selected block or question, else at the end of the selected (or last) section. */
function addBlock(b: Block, at?: { si: number; before?: string }) {
  if (isFixed(t())) { // placed by hand: a heading is printed text; the other blocks (a divider, a spacer, a picture) have no place in the form's pages
    if (b.type !== "heading") return toast(`${KIND_NAME[b.type]} blocks are for forms that flow down the page; on a form placed by hand add printed text or a section.`);
    return edit(f => { const spot = freeSpot(f, 200, 20, 0); (f.texts ??= []).push({ text: b.text, frame: { ...spot, w: 200, h: 20, size: 14, bold: true } }); sel = { si: 0, text: f.texts.length - 1 }; });
  }
  edit(f => {
    if (!f.sections.length) f.sections.push({ title: "Details", fields: [] });
    const cur = sel?.block ? blockAt(sel.block) : undefined, q = sel?.id ? locate(f, sel.id) : undefined;
    const si = Math.min(at?.si ?? cur?.si ?? q?.si ?? (sel && !sel.logo && !sel.shape && sel.text === undefined ? sel.si : f.sections.length - 1), f.sections.length - 1), sec = f.sections[si], seq = seqOf(sec);
    const ix = at ? (at.before ? seq.findIndex(x => "field" in x && x.field.id === at.before) : -1)
      : cur ? seq.findIndex(x => "block" in x && x.block.id === cur.block.id) + 1 : q ? seq.findIndex(x => "field" in x && x.field.id === q.field.id) + 1 : -1;
    seq.splice(ix < 0 ? seq.length : ix, 0, { block: b });
    setSeq(sec, seq);
    sel = { si, block: b.id };
  });
}
const newBlock = (type: "heading" | "divider" | "spacer"): Block => ({ id: uniqueBlockId(t(), type), ...(type === "heading" ? { type, text: "Heading", size: 14 as const } : type === "spacer" ? { type, h: 20 } : { type }) });
const imageBlock = (p: { img: string; mime: "image/png" | "image/jpeg"; pw: number; ph: number }): Block => ({ id: uniqueBlockId(t(), "image"), type: "image", img: p.img, mime: p.mime, pw: p.pw, ph: p.ph, cols: 6, alt: "" });

/** Pictures the person gave, through putImage (the one intake: checked, shrunk, stored). A refusal is said in its own plain words and adds nothing;
 *  whenever the browser cannot keep pictures after the tab closes, that is said too. */
async function takeImages(files: File[]) {
  const got: Awaited<ReturnType<typeof putImage>>[] = [], said: string[] = [];
  for (const file of files) {
    try { got.push(await putImage(file)); } catch (e) { said.push((e as Error).message); }
  }
  if (got.length && storeStatus().sessionOnly) said.push("Images are kept only until this tab closes");
  if (said.length) host.notify?.(said.join(" "), got.length < files.length);
  return got;
}
async function addPictures(files: File[], at?: { si: number; before?: string }) {
  for (const p of await takeImages(files)) addBlock(imageBlock(p), at);
}
async function setLogo(file?: File) {
  const [p] = file ? await takeImages([file]) : [];
  if (p) edit(f => { f.logo = { alt: "", ...f.logo, img: p.img, mime: p.mime, pw: p.pw, ph: p.ph }; sel = { si: 0, logo: true }; });
}
async function replaceImage(id: string, file?: File) {
  const [p] = file ? await takeImages([file]) : [];
  const b = p && blockAt(id)?.block;
  if (b && b.type === "image") edit(() => { Object.assign(b, { img: p.img, mime: p.mime, pw: p.pw, ph: p.ph }); });
}
let imageIn: HTMLInputElement | undefined, imageDone: ((files: File[]) => void) | undefined;
/** Opens the file picker (PNG or JPG); `done` gets the files chosen. */
function chooseImages(multiple: boolean, done: (files: File[]) => void) {
  if (!imageIn) return;
  imageIn.multiple = multiple;
  imageDone = done;
  imageIn.value = "";
  imageIn.click();
}
/** Pictures dropped on a page go into the nearest section, above the question under the pointer. */
function dropPictures(e: DragEvent) {
  const files = [...(e.dataTransfer?.files ?? [])];
  if (!files.length || preview || !laid) return;
  const at = pointAt(e), si = at && sectionAt(at.page, at.y);
  if (!at || si === undefined) return void addPictures(files);
  const mine = laid.questions.filter(q => q.si === si), under = mine.find(q => q.page === at.page && at.x >= q.x && at.x <= q.x + q.w && at.y >= q.y && at.y <= q.y + q.h); // (else the first question the pointer is above)
  const before = (under ?? mine.find(q => q.page > at.page || (q.page === at.page && at.y > q.y)))?.id;
  void addPictures(files, { si, before });
}
let pasteTimer: ReturnType<typeof setTimeout> | undefined;
/** The browser's paste: files from the clipboard are pictures to add; anything else is the app's own clipboard. Not while typing in a box. */
function onPaste(e: ClipboardEvent) {
  if (root.hidden || !root.isConnected || preview || (e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
  clearTimeout(pasteTimer);
  e.preventDefault();
  const files = [...(e.clipboardData?.files ?? [])];
  if (files.length) void addPictures(files); else paste();
}

// ---- mount
export function mountCanvas(el: HTMLElement, h_: CanvasHost) {
  host = h_;
  root = el;
  addEventListener("keydown", keys);
  addEventListener("paste", onPaste);
  addEventListener("keyup", e => { if (e.key === " ") { spaceDown = false; root.classList.remove("space"); } });
  addEventListener("blur", () => { spaceDown = false; root.classList.remove("space"); });
  new ResizeObserver(() => sizePages()).observe(el);
  // Alt held: the label and the answer box of any question can be clicked on their own (the parts are inert otherwise, until the question is selected)
  addEventListener("keydown", e => { if (e.key === "Alt") root.classList.add("alt"); });
  addEventListener("keyup", e => { if (e.key === "Alt") root.classList.remove("alt"); });
  addEventListener("blur", () => root.classList.remove("alt"));
  // the controls that live in the top bar (index.html)
  const $ = (id: string) => document.getElementById(id)!;
  $("cvUndo").onclick = () => restore(undo, redo);
  $("cvRedo").onclick = () => restore(redo, undo);
  $("cvZoomOut").onclick = () => setZoom(zoom / 1.2);
  $("cvZoomIn").onclick = () => setZoom(zoom * 1.2);
  $("cvZoom").onclick = $("cvFit").onclick = () => setZoom(1);
  $("cvCodeBtn").onclick = () => toggleCode();
  $("mDesign").onclick = () => setPreview(false);
  $("mPrev").onclick = () => setPreview(true);
}

/** Preview: the form as it will look, without handles, links or a selection (and without the panels). */
function setPreview(on: boolean) {
  preview = on;
  root.classList.toggle("preview", on);
  document.getElementById("modeSeg")!.dataset.m = on ? "p" : "d";
  document.getElementById("mDesign")!.setAttribute("aria-pressed", String(!on));
  document.getElementById("mPrev")!.setAttribute("aria-pressed", String(on));
  if (picking) stopPick();
  if (on) select(undefined);
  else drawLogic();
  sizePages(); // the pages have the whole width in Preview
}

/** Makes `next` the form (a saved version): one undo step. The studio records it in the changes files like any edit. */
export function applyForm(next: Template) {
  edit(f => { const o = f as unknown as Record<string, unknown>; for (const k of Object.keys(o)) delete o[k]; Object.assign(o, structuredClone(next)); sel = headSel = undefined; });
}
/** Sets the form code (the version in it, from Make default): one undo step, recorded like any edit. */
export function setFormCode(code: string) { edit(f => { f.formCode = code; }); }
/** Selects nothing (a different form was opened). */
export function resetCanvas() { answersShown = {}; previewKey = undefined; sel = headSel = undefined; ruleNote = undefined; closeRuleEditor(); undo.length = redo.length = 0; }

export function render(keepPanel = false) {
  if (sel?.block && !blockAt(sel.block)) sel = t().sections[sel.si] ? { si: sel.si } : undefined; // a block that is gone (undone, or deleted)
  if (sel?.logo && !t().logo) sel = undefined;
  if (sel?.shape && !shapeOf(sel.shape)) sel = undefined; // a page item that is gone (undone, or deleted)
  if (sel?.text !== undefined && !t().texts?.[sel.text]) sel = undefined; // words that are gone (undone, or deleted)
  if (sel?.qr && !t().qrBlock) sel = undefined; // a QR code section that is gone (undone, or deleted)
  if (sel?.btn) {
    if (sel.btn.kind === "sec" && !t().sections[sel.si]?.buttons?.includes(sel.btn.name)) sel = t().sections[sel.si] ? { si: sel.si } : undefined;
    if (sel?.btn?.kind === "qr" && !t().qrBlock && isFixed(t())) sel = undefined;
  }
  if (extra().length) more = more.flatMap(m => alive(m) ?? []);
  laid = layout(t(), answersShown);
  const issues = review(t(), laid);
  if (!root.firstChild) build();
  drawPages();
  drawOutline();
  drawVersionsTab();
  document.querySelectorAll<HTMLButtonElement>(".cv-kind[data-needs-file]").forEach(b => { // what a changes file cannot hold (section buttons) is switched off in Base and a country
    if (b.dataset.was === undefined) b.dataset.was = b.title;
    b.disabled = off((b.dataset.needsFile || "section-new") as Control);
    b.title = b.disabled ? whyNot() : b.dataset.was;
  });
  const qrBtn = document.getElementById("cvQrBlock") as HTMLButtonElement | null; // (a form that flows has its own QR code page)
  if (qrBtn) { qrBtn.dataset.was ??= qrBtn.title; qrBtn.disabled = !isFixed(t()) || !!t().qrBlock; qrBtn.title = !isFixed(t()) ? "The QR code is for forms placed by hand; this form has its own QR code page." : t().qrBlock ? "This form already has its QR code (one per form): select it on the page to move or delete it." : qrBtn.dataset.was; }
  if (!keepPanel) drawPanel(issues);
  else updateReviewCount(issues);
  if (codeOpen) { showCode(codeText()); markSelection(); }
}

const codeText = () => formFile(t(), host.values(), t().pdfName, t().file ?? formFileName(t()));
/** The code was edited and reads: it becomes the form (changed in place: the studio holds this object). */
function applyCode(code: string) {
  const read = readFormFile(code);
  snapshot();
  const form = t() as unknown as Record<string, unknown>, keep = { file: t().file };
  for (const k of Object.keys(form)) delete form[k];
  Object.assign(form, read.template, keep, read.pdfName ? { pdfName: read.pdfName } : {});
  host.setValues(read.defaults);
  if (sel) sel = alive(sel);
  more = []; moreFor = undefined; hoverId = undefined; picking = undefined;
  host.changed();
  render();
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function markSelection() {
  if (!codeOpen) return;
  if (sel?.id) markLine(new RegExp(`^\\s*\\w+\\(${escapeRe(JSON.stringify(sel.id))}`));
  else if (sel) markLine(new RegExp(`^\\s*section\\(${escapeRe(JSON.stringify(t().sections[sel.si]?.title ?? ""))}`));
  else markLine();
}
function toggleCode(open = !codeOpen) {
  codeOpen = open;
  remember("code", open ? "1" : "0");
  root.classList.toggle("code-open", open);
  document.getElementById("cvCodeBtn")!.setAttribute("aria-pressed", String(open));
  if (open) { showCode(codeText()); markSelection(); }
  refitAll(); // the form file takes its room (the panels give way), then the pages fit what is left
  sizePages();
}

/** The canvas keeps at least this much width, whatever the panels ask for. */
const STAGE_MIN = 420, CV_PAD = 20;
/** A divider between a panel and the pages (src/resizer.ts): sets the CSS width `--name` on the canvas, within its own limits and the room the window leaves. */
const fluid = (lo: number, vw: number, hi: number) => Math.min(hi, Math.max(lo, innerWidth * vw)); // CSS clamp(lo, vw, hi): a panel's default width follows the window
function divider(name: string, pane: HTMLElement, label: string, min: number, max: number | (() => number), def: number | (() => number), grow: 1 | -1) {
  const num = (v: number | (() => number)) => typeof v === "function" ? v() : v;
  const others = () => [...root.children].filter(c => c !== pane && !c.classList.contains("cv-stage")).reduce((n, c) => n + (c as HTMLElement).offsetWidth, 0); // the other panels and the dividers showing
  return resizer({
    label, min, get def() { return num(def); }, grow, className: `cv-split ${name}`, store: `${NS}cv-${name}`,
    max: () => roomFor(num(max), root.clientWidth - CV_PAD, others(), STAGE_MIN),
    get: () => pane.getBoundingClientRect().width,
    set: w => root.style.setProperty(`--${name}`, `${w}px`),
    onChange: sizePages,
  });
}

let zoomPill: HTMLElement | undefined;
function build() {
  const add = h("div", { className: "cv-pane", id: "cvAddPane", role: "tabpanel", "aria-labelledby": "cvTabAdd" },
    h("p", { className: "cv-intro" }, "Add to the page."),
    ...palette(),
    h("input", { type: "file", id: "cvImageIn", accept: "image/png,image/jpeg", hidden: true, "aria-label": "Choose a picture", onchange: () => {
      const files = [...(imageIn!.files ?? [])], done = imageDone;
      imageDone = undefined;
      imageIn!.value = "";
      if (files.length) done?.(files);
    } }),
    h("p", { className: "cv-hint" }, "Drag onto a page, or click to add where you are (in the selected card, after the selected question)."),
  );
  imageIn = add.querySelector<HTMLInputElement>("#cvImageIn")!;
  const layout = h("div", { className: "cv-pane", id: "cvLayoutPane", role: "tabpanel", "aria-labelledby": "cvTabLayout" },
    h("div", { className: "cv-sbox" }, searchIcon(), h("input", { id: "cvSearch", type: "search", "aria-label": "Search questions", placeholder: "Search questions", autocomplete: "off", oninput: (e: Event) => { outlineQ = (e.target as HTMLInputElement).value; drawOutline(); } }), h("kbd", {}, "/")),
    h("div", { className: "cv-convert", id: "cvLayoutConvert" }),
    h("ol", { className: "cv-outline", id: "cvOutline" }),
    h("div", { className: "cv-emp", id: "cvOutlineEmpty", hidden: true }),
  );
  const pages = h("div", { className: "cv-pane", id: "cvPagesPane", role: "tabpanel", "aria-labelledby": "cvTabPages" }, h("div", { className: "cv-thumbs", id: "cvThumbs" }), h("button", { type: "button", className: "cv-small cv-addpg", id: "cvAddPage", title: BLANK_WHY, disabled: true }, "Add blank page"));
  const versions = h("div", { className: "cv-pane", id: "cvVersionsPane", role: "tabpanel", "aria-labelledby": "cvTabVersions" });
  const tabBtn = (k: LeftTab, name: string, d: string, ...extra: Node[]) => h("button", { type: "button", role: "tab", id: `cvTab${name}`, className: "cv-ltab", "aria-label": name, "aria-controls": `cv${name}Pane`, onclick: () => setLeftTab(k) }, icon(d), h("span", { className: "cv-tx" }, name), ...extra);
  const ltabs = h("div", { className: "cv-ltabs", role: "tablist", "aria-label": "Left panel sections", onkeydown: (e: KeyboardEvent) => {
    const i = LEFT_TABS.indexOf(leftTab), to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? LEFT_TABS.length - 1 : undefined;
    if (to === undefined) return;
    e.preventDefault();
    setLeftTab(LEFT_TABS[(to + LEFT_TABS.length) % LEFT_TABS.length], true);
  } },
    tabBtn("add", "Add", "M12 5v14M5 12h14"),
    tabBtn("layout", "Layout", "M12 3 3 8l9 5 9-5-9-5zM3 13l9 5 9-5"),
    tabBtn("pages", "Pages", "M7 3h8l4 4v14H7zM15 3v4h4", h("span", { className: "cv-count", id: "cvPageCount" })),
    tabBtn("versions", "Versions", "M12 7v5l3 2M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4"),
  );
  root.classList.toggle("code-open", codeOpen);
  document.getElementById("cvCodeBtn")!.setAttribute("aria-pressed", String(codeOpen));
  const left = h("aside", { className: "cv-left", "aria-label": "Add, layout, pages and versions" }, ltabs, add, layout, pages, versions);
  const code = h("div", { className: "cv-code" }, codePane({
    apply: applyCode,
    pick: ({ id, title }) => {
      const at = id ? locate(t(), id) : undefined, si = at?.si ?? t().sections.findIndex(s => s.title === title);
      if (si < 0) return;
      select(at ? { si, id } : { si });
      scrollTo(si, at ? id : undefined);
    },
  }));
  const right = h("aside", { className: "cv-right", "aria-label": "Properties and review" },
    h("div", { className: "cv-tabs", role: "tablist" },
      h("button", { type: "button", role: "tab", id: "cvTabProps", onclick: () => { tab = "props"; render(); } }, "Properties"),
      h("button", { type: "button", role: "tab", id: "cvTabReview", onclick: () => { tab = "review"; render(); } }, "Review ", h("span", { className: "cv-count", id: "cvCount" })),
    ),
    h("div", { className: "cv-panel", id: "cvPanel", role: "tabpanel" }),
  );
  root.replaceChildren(
    left,
    divider("left-w", left, "Resize the left panel", 160, () => Math.max(420, innerWidth * .3), () => fluid(232, .17, 440), 1),
    code,
    divider("code-w", code, "Resize the form file", 280, 900, 420, 1),
    h("div", { className: "cv-stage" },
      h("div", { className: "cv-view" },
        // floats over the pages (an overlay, never in the flow: picking moves nothing)
        h("div", { className: "cv-pickbar", id: "cvPickBar", role: "status", hidden: true }),
        // the selection's numbers and tools: a glass toolbar floating over the top of the pages (the pages start below it), shown only with a selection
        h("div", { className: "cv-over", hidden: true }, h("span", { id: "cvStat", className: "cv-stat-bar" }), h("div", { className: "cv-selbar", id: "cvSelBar" })),
        h("div", { className: "cv-topband" }),
        h("span", { id: "cvPages", className: "sr" }),
        h("div", { className: "cv-scroll", id: "cvScroll", onpointerover: (e: PointerEvent) => { const id = (e.target as HTMLElement).closest<HTMLElement>(".cv-q")?.dataset.id; if (id !== hoverId) { hoverId = id; drawLogic(); } }, oncontextmenu: contextMenu,
          ondragover: (e: DragEvent) => { if (!e.dataTransfer?.types.includes("Files")) return; e.preventDefault(); (e.currentTarget as HTMLElement).classList.add("dropping"); },
          ondragleave: (e: DragEvent) => (e.currentTarget as HTMLElement).classList.remove("dropping"),
          ondrop: (e: DragEvent) => { (e.currentTarget as HTMLElement).classList.remove("dropping"); if (!e.dataTransfer?.files.length) return; e.preventDefault(); e.stopPropagation(); dropPictures(e); },
          onpointerleave: () => { if (hoverId) { hoverId = undefined; drawLogic(); } }, onpointerdown: (e: PointerEvent) => { if ((e.target as HTMLElement).closest(".cv-hit, .cv-pop, .cv-float, .cv-inline-edit")) return; if (picking) return stopPick(); if (isFixed(t()) && e.button === 0 && !spaceDown) return marquee(e); select(undefined); } }),
        // floats over the pages' top right corner: showing it moves nothing
        h("div", { className: "cv-toast", id: "cvToast", role: "status", "aria-live": "polite" }),
        h("div", { className: "cv-tools" },
          h("span", { className: "cv-page-pill", id: "cvPagePill", title: "Live A4 page count in Design mode" }, "1 page (A4)"),
          h("label", { className: "cv-tool", id: "cvColsTool", title: "Faint guides for the page's 12 columns (and a card's own 12 inside it); editor only, never in the PDF" }, h("input", { type: "checkbox", id: "cvShowCols", checked: showCols, onchange: (e: Event) => { showCols = (e.target as HTMLInputElement).checked; drawColumns(); } }), "Show columns"),
          h("label", { className: "cv-tool" }, h("input", { type: "checkbox", id: "cvShowAll", checked: showAllLogic, onchange: (e: Event) => { showAllLogic = (e.target as HTMLInputElement).checked; drawLogic(); } }), "Show all conditions")),
      ),
    ),
    divider("panel-w", right, "Resize the properties panel", 220, () => Math.max(480, innerWidth * .3), () => fluid(260, .19, 540), -1),
    right,
  );
  zoomPill ??= document.querySelector<HTMLElement>(".zg") ?? undefined; // the zoom buttons float top left of the page area (they keep their ids and handlers); kept in a variable, so a rebuilt view gets the same pill back instead of finding it gone
  if (zoomPill) { zoomPill.classList.add("cv-zoom"); root.querySelector(".cv-view")!.append(zoomPill); }
  refitAll(); // now the panels are in place, the room each may take is known
  setLeftTab(leftTab);
  zoomAndPan(document.getElementById("cvScroll")!);
}

/** Ctrl/Cmd + wheel zooms; Space + drag or a middle-button drag pans. */
let spaceDown = false;
function zoomAndPan(scroll: HTMLElement) {
  scroll.addEventListener("wheel", e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
  scroll.addEventListener("pointerdown", e => { if (e.button === 0) lastClick = pointAt(e); }, true); // (where the last click on a page was: a question added from the panel goes there)
  scroll.addEventListener("pointerdown", e => {
    if (!(e.button === 1 || (e.button === 0 && spaceDown))) return;
    e.preventDefault();
    e.stopPropagation(); // not a click on a box
    const x0 = e.clientX, y0 = e.clientY, left = scroll.scrollLeft, top = scroll.scrollTop;
    scroll.setPointerCapture(e.pointerId);
    scroll.classList.add("panning");
    const move = (ev: PointerEvent) => { scroll.scrollLeft = left - (ev.clientX - x0); scroll.scrollTop = top - (ev.clientY - y0); };
    const up = () => { scroll.classList.remove("panning"); scroll.removeEventListener("pointermove", move); scroll.removeEventListener("pointerup", up); scroll.removeEventListener("pointercancel", up); };
    scroll.addEventListener("pointermove", move);
    scroll.addEventListener("pointerup", up);
    scroll.addEventListener("pointercancel", up);
  }, true);
}

const svgEl = (d: string, size: number) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", String(size)); svg.setAttribute("height", String(size)); svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  return svg;
};
const icon = (d: string) => svgEl(d, 16);
const searchIcon = () => svgEl("M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4-4", 16);

/** The top bar's save icon: show the Versions tab (the left panel cannot be collapsed, only resized). */
export const showVersions = () => setLeftTab("versions", true);
function setLeftTab(k: LeftTab, focus = false) {
  leftTab = k;
  remember("left-tab", k);
  LEFT_TABS.forEach(x => {
    const b = document.getElementById(`cvTab${x[0].toUpperCase()}${x.slice(1)}`) as HTMLButtonElement, on = x === k;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
    (document.getElementById(b.getAttribute("aria-controls")!) as HTMLElement).hidden = !on;
  });
  drawVersionsTab();
}
/** The Versions tab is drawn only while it is showing (every edit redraws it then: what Reset to default would do depends on the form). */
function drawVersionsTab() {
  const pane = document.getElementById("cvVersionsPane");
  if (leftTab === "versions" && pane && host.versions) drawVersions(pane, host.versions);
}

// ---- the Pages tab: small copies of the pages. Redrawn 150ms after the last edit, and only the pages whose drawing changed.
let thumbTimer: ReturnType<typeof setTimeout> | undefined, thumbSrc: string[] = [], thumbShown: string[] = [], thumbRenders = 0;
function drawThumbs(svgs: string[]) {
  thumbSrc = svgs;
  document.getElementById("cvPageCount")!.textContent = String(svgs.length);
  document.getElementById("cvTabPages")!.setAttribute("aria-label", `Pages, ${svgs.length}`);
  clearTimeout(thumbTimer);
  if (!thumbShown.length) flushThumbs(); else thumbTimer = setTimeout(flushThumbs, 150);
}
function flushThumbs() {
  const box = document.getElementById("cvThumbs");
  if (!box) return;
  thumbSrc.forEach((svg, p) => {
    let w = box.children[p] as HTMLElement | undefined;
    if (!w) { w = thumb(p); box.append(w); }
    const th = w.firstElementChild!;
    if (thumbShown[p] !== svg) { th.firstElementChild!.innerHTML = svg; thumbShown[p] = svg; box.dataset.renders = String(++thumbRenders); }
  });
  while (box.children.length > thumbSrc.length) box.lastElementChild!.remove();
  thumbShown.length = thumbSrc.length;
}

// ---- page operations (the thumbnails' menu). The layout flows sections down the pages (a section may start a page: new_page); it does not read
// Section.frame or Template.pages, so the page a section is on is what laid says, and "hand-placed" pages (every section framed) are the only ones that can move.
const FLOW_WHY = "This page flows automatically; use the section's 'Start on a new page' option.";
const BLANK_WHY = "A blank page can't be added here: pages are drawn only for the sections on them (give a section 'Start on a new page' instead).";
const pageSecs = (p: number) => [...new Set(laid!.sections.filter(s => s.page === p).map(s => s.si))];
/** The sections that begin on page p (not the ones continuing from the page before). */
const startsOn = (p: number) => pageSecs(p).filter(si => laid!.sections.find(s => s.si === si)!.page === p);
const isQrPage = (p: number) => p > laid!.lastQuestionPage;
const handPlaced = (p: number) => { const sis = pageSecs(p); return sis.length > 0 && sis.every(si => !!t().sections[si].frame); };
const pageWhy = (p: number) => off("section-page") ? whyNot() : isQrPage(p) ? "The QR code pages are made by the form." : undefined;
function dupPageWhy(p: number) {
  const starts = startsOn(p);
  return pageWhy(p) ?? (!starts.length ? "No section starts on this page." : starts.some(si => laid!.sections.some(s => s.si === si && s.page !== p)) ? "A section on this page runs on to the next page." : undefined);
}
function movePageWhy(from: number, to: number) {
  if (to === from) return undefined;
  const bad = pageWhy(from) ?? (to < 0 ? "This is the first page." : isQrPage(to) ? "This is the last page." : undefined);
  if (bad) return bad;
  for (let p = Math.min(from, to); p <= Math.max(from, to); p++) if (!handPlaced(p)) return FLOW_WHY;
  return undefined;
}
function deletePageWhy(p: number) {
  return pageWhy(p) ?? (p === 0 ? "The first page can't be deleted." : t().sections[startsOn(p)[0]]?.new_page ? undefined : "This page starts only because the one before it is full: move or delete its sections instead.");
}
/** One page to another place (the pages between shift by one): only when every page involved is hand-placed. */
function movePage(from: number, to: number) {
  const why = movePageWhy(from, to);
  if (why) return toast(why);
  if (to === from) return;
  edit(f => { for (const s of f.sections) if (s.frame) { const k = s.frame.page; s.frame.page = k === from ? to : from < to && k > from && k <= to ? k - 1 : from > to && k >= to && k < from ? k + 1 : k; } });
  toast(`Moved page ${from + 1} to ${to + 1}`);
}
/** A copy of the sections that begin on page p, right after them; it starts a page of its own, and the page after it keeps starting where it did. */
function duplicatePage(p: number) {
  const why = dupPageWhy(p);
  if (why) return toast(why);
  const starts = startsOn(p), last = starts[starts.length - 1];
  edit(f => {
    const copies = cloneSections(f, starts.map(si => f.sections[si]));
    copies[0].new_page = true;
    f.sections.splice(last + 1, 0, ...copies);
    const next = f.sections[last + 1 + copies.length];
    if (next && laid!.sections.find(s => s.si === last + 1)?.page === p + 1) next.new_page = true;
    sel = { si: last + 1 };
  });
  toast(`Duplicated page ${p + 1}`);
}
/** Page p's sections join the page before: the first one stops starting a page. (If the page before is full they flow on, and the page stays.) */
function deletePage(p: number) {
  const why = deletePageWhy(p), first = startsOn(p)[0], before = laid!.pages.length;
  if (why) return toast(why);
  edit(f => { delete f.sections[first].new_page; sel = { si: first }; });
  toast(laid!.pages.length < before ? `Page ${p + 1} removed` : `Page ${p + 1} is still needed: the page before it is full`);
}
function pageMenu(p: number, at: HTMLElement | { x: number; y: number }) {
  const r = at instanceof HTMLElement ? at.getBoundingClientRect() : undefined, x = r ? r.left : (at as { x: number }).x, y = r ? r.bottom + 4 : (at as { y: number }).y;
  openMenu(x, y, [
    { label: "Duplicate page", run: () => duplicatePage(p), off: dupPageWhy(p) },
    { label: "Move up", kbd: "Alt+↑", run: () => movePage(p, p - 1), off: movePageWhy(p, p - 1) },
    { label: "Move down", kbd: "Alt+↓", run: () => movePage(p, p + 1), off: movePageWhy(p, p + 1) },
    { label: "Add blank page", run: () => {}, off: off("section-page") ? whyNot() : BLANK_WHY },
    { label: "Delete page…", danger: true, off: deletePageWhy(p), run: () => openMenu(x, y, [
      { label: "Move its sections to the previous page", run: () => deletePage(p) },
      { label: "Cancel", run: () => {} },
    ], `Delete page ${p + 1}? Its ${startsOn(p).length === 1 ? "section" : "sections"} will join page ${p}.`) },
  ]);
}
let dragged = false; // a thumbnail was just dragged: the click that follows the release does not scroll
/** A page thumbnail (the button) and its "..." menu button. Drag the thumbnail to reorder (the same rules as Move up / down). */
function thumb(p: number) {
  const th = h("button", { type: "button", className: "cv-th", "aria-label": `Page ${p + 1}`, title: `Go to page ${p + 1}`,
    onclick: () => { if (!dragged) document.querySelector(`.cv-page[data-page="${p}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" }); },
    onkeydown: (e: KeyboardEvent) => { if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); e.stopPropagation(); movePage(p, p + (e.key === "ArrowUp" ? -1 : 1)); } },
    onpointerdown: (e: PointerEvent) => dragThumb(e, th, p),
  }, h("div", { className: "cv-tp" }), h("span", { className: "cv-cap" }, `Page ${p + 1}`));
  const more = h("button", { type: "button", className: "cv-thmore", "aria-label": `Page ${p + 1} actions`, "aria-haspopup": "menu", title: "Page actions", onclick: () => pageMenu(p, more) }, "⋯");
  return h("div", { className: "cv-thw", "data-p": String(p), oncontextmenu: (e: MouseEvent) => { e.preventDefault(); if (e.button === 2) pageMenu(p, { x: e.clientX, y: e.clientY }); } }, th, more);
}
function dragThumb(e: PointerEvent, th: HTMLElement, from: number) {
  if (e.button !== 0) return;
  const x0 = e.clientX, y0 = e.clientY;
  let ghost: HTMLElement | undefined, to = from;
  const clear = () => document.querySelectorAll(".cv-thw.drop-before, .cv-thw.drop-after").forEach(x => x.classList.remove("drop-before", "drop-after"));
  track(e, th, ev => {
    if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
    ghost ??= document.body.appendChild(h("div", { className: "cv-ghost" }, `Page ${from + 1}`));
    Object.assign(ghost.style, { left: `${ev.clientX + 12}px`, top: `${ev.clientY + 10}px` });
    clear();
    const w = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>(".cv-thw");
    to = w ? +w.dataset.p! : from;
    if (w && to !== from) w.classList.add(to > from ? "drop-after" : "drop-before");
  }, ok => {
    ghost?.remove();
    clear();
    if (!ghost) return;
    dragged = true;
    setTimeout(() => { dragged = false; });
    if (ok) movePage(from, to);
  });
}

// ---- clipboard, duplicate, and the context menu
type Clip = { kind: "field"; data: Field; more?: Field[] } | { kind: "section"; data: Section } | { kind: "block"; data: Block } | { kind: "shape"; data: PageShape };
let clip: Clip | undefined; // the app's own clipboard: what ⌘C took, copied again (fresh keys) at every paste
const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(msg: string) {
  const el = document.getElementById("cvToast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}
/** Pasting a section adds a section, which Base and a country cannot hold; one question is held (it is added with its whole definition). */
const pasteWhy = () => !clip ? "Nothing copied yet." : clip.kind === "section" && off("section-new") ? whyNot() : undefined;
const dupWhy = (s: NonNullable<Sel>) => (!s.id && !s.block && !s.logo && !s.shape && s.text === undefined && !s.qr && !s.btn && off("section-new") ? whyNot() : undefined);
function copySel() {
  if (!sel) return toast("Select a question or a section to copy.");
  if (extra().length) return toast("Copy works on one item at a time: select one.");
  if (sel.logo) return toast("The logo can't be copied: there is one logo.");
  if (sel.qr) return toast("There is one QR code section: it can't be copied.");
  if (sel.text !== undefined) return toast("Printed text can't be copied.");
  if (sel.shape) {
    const it = shapeOf(sel.shape)!;
    clip = { kind: "shape", data: structuredClone(it) };
    try { void navigator.clipboard?.writeText(JSON.stringify(clip)).catch(() => {}); } catch { /* the app's own clipboard still holds it */ }
    return toast(`Copied ${shapeName(it)}`);
  }
  if (sel.block) {
    const b = blockAt(sel.block)!.block;
    clip = { kind: "block", data: structuredClone(b) };
    try { void navigator.clipboard?.writeText(JSON.stringify(clip)).catch(() => {}); } catch { /* the app's own clipboard still holds it */ }
    return toast(`Copied ${blockName(b)}`);
  }
  const f = sel.id ? locate(t(), sel.id)?.field : undefined, s = t().sections[sel.si];
  clip = f ? { kind: "field", data: structuredClone(f), more: boxGroup(t(), f.id).slice(1).map(x => structuredClone(x)) } : { kind: "section", data: structuredClone(s) };
  try { void navigator.clipboard?.writeText(JSON.stringify(clip)).catch(() => {}); } catch { /* the app's own clipboard still holds it; the system one is never read */ }
  toast(f ? `Copied ${num(f.id)} ${f.label}` : `Copied section ${sel.si + 1} ${s.title}`);
}
/** The page showing in the middle of the canvas (a question page). */
function currentPage() {
  const sc = document.getElementById("cvScroll")!, mid = sc.getBoundingClientRect().top + sc.clientHeight / 2;
  const i = [...sc.querySelectorAll<HTMLElement>(".cv-page")].findIndex(pg => pg.getBoundingClientRect().bottom > mid);
  return Math.min(Math.max(i, 0), laid!.lastQuestionPage);
}
const lastSectionOn = (p: number) => Math.max(-1, ...laid!.sections.filter(s => s.page === p).map(s => s.si));
/** Pastes after the selected question, into the selected section, or (nothing selected) at the end of the current page's last section; `to` says where instead. One undo step. */
function paste(to?: { si?: number; id?: string; page?: number }) {
  const why = pasteWhy();
  if (why) return toast(why === "Nothing copied yet." ? `Nothing copied yet. Select a question or a section and press ${MOD}C.` : why);
  const c = clip!;
  if (c.kind === "shape") { addShape({ ...structuredClone(c.data), id: "" }, { page: sel?.shape ? shapeOf(sel.shape)?.frame.page ?? currentPage() : to?.page ?? currentPage(), x: c.data.frame.x + c.data.frame.w / 2 + 10, y: c.data.frame.y - c.data.frame.h / 2 - 10 }); return toast(`Pasted ${shapeName(c.data)}`); } // a copy a little down and right of the first
  const ref = to ?? (sel ? { si: sel.si, id: sel.id } : { page: currentPage() });
  const si = ref.si ?? lastSectionOn(ref.page ?? 0);
  if (c.kind === "block") { // a copy with a fresh id, after the selected question (or block), or in the section asked for
    const q = ref.id ? locate(t(), ref.id) : undefined, secs = t().sections;
    addBlock({ ...structuredClone(c.data), id: uniqueBlockId(t(), c.data.id) } as Block, to || !sel?.block ? (q ? { si: q.si, before: secs[q.si].fields[q.qi + 1]?.id } : { si: Math.max(0, Math.min(si, secs.length - 1)) }) : undefined);
    return toast(`Pasted ${blockName(c.data)}`);
  }
  edit(f => {
    if (c.kind === "section") {
      const at = f.sections.length ? Math.min(si, f.sections.length - 1) + 1 : 0;
      f.sections.splice(at, 0, cloneSections(f, [c.data])[0]);
      sel = { si: at };
      return;
    }
    if (!f.sections.length) f.sections.push({ title: "Details", fields: [] });
    const [copy, ...rest] = cloneFields(f, [c.data, ...(c.more ?? [])]).fields, at = ref.id ? locate(f, ref.id) : undefined, to_ = at?.si ?? Math.max(0, Math.min(si, f.sections.length - 1));
    const afterGroup = at ? at.qi + boxGroup(f, at.field.id).length : f.sections[to_].fields.length; // (a copy of a box with lines goes after the whole box)
    f.sections[to_].fields.splice(afterGroup, 0, copy, ...rest);
    if (isFixed(f)) setBelow(f, f.sections[to_], [copy, ...rest]);
    sel = { si: to_, id: copy.id };
  }, false, true);
  toast(sel!.id ? `Pasted as ${num(sel!.id)}` : `Pasted section as ${sel!.si + 1}`);
}

type MenuItem = { label: string; run: () => void; kbd?: string; off?: string; danger?: boolean };
let closeMenu: (() => void) | undefined;
/** A glass menu over the page at (x, y), kept inside the window (fixed: it moves nothing). Arrows move, Enter chooses, Esc or a click outside closes. An item that is off says why in its tooltip. */
function openMenu(x: number, y: number, items: MenuItem[], note?: string) {
  closeMenu?.();
  const back = document.activeElement as HTMLElement | null;
  const btns = items.map(it => h("button", { type: "button", role: "menuitem", tabIndex: -1, className: it.danger ? "danger" : "", title: it.off ?? "", "aria-disabled": String(!!it.off),
    onclick: () => { if (it.off) return; close(false); it.run(); } }, it.label, it.kbd ? h("kbd", {}, it.kbd) : null));
  const menu = h("div", { className: "cv-menu", role: "menu" }, ...(note ? [h("p", { className: "cv-menu-note" }, note)] : []), ...btns);
  const away = (e: Event) => { if (!menu.contains(e.target as Node)) close(false); };
  const shut = () => close(false);
  function close(refocus = true) {
    menu.remove();
    closeMenu = undefined;
    removeEventListener("pointerdown", away, true); removeEventListener("scroll", shut, true); removeEventListener("blur", shut); removeEventListener("resize", shut);
    if (refocus && back?.isConnected) back.focus();
  }
  menu.onkeydown = e => {
    e.stopPropagation(); // the canvas's own keys (Delete, arrows) must not act while a menu is open
    const i = btns.indexOf(document.activeElement as HTMLButtonElement), n = btns.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); btns[(i + (e.key === "ArrowDown" ? 1 : -1) + n) % n].focus(); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); btns[e.key === "Home" ? 0 : n - 1].focus(); }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); close(); }
  };
  addEventListener("pointerdown", away, true); addEventListener("scroll", shut, true); addEventListener("blur", shut); addEventListener("resize", shut);
  closeMenu = close;
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  Object.assign(menu.style, { left: `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`, top: `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px` });
  (btns.find(b => b.getAttribute("aria-disabled") === "false") ?? btns[0]).focus();
}
/** "Combine into one box with lines" / "Split into separate questions" for a question: what it would do (undefined: it cannot). A later line of a combined box splits its box. */
function linesAct(id: string): { label: string; short: string; combined: boolean; run: () => void } | undefined {
  const at = locate(t(), id);
  if (!at) return undefined;
  const fields = t().sections[at.si].fields, lead = fields.find(q => q.lines?.includes(id) || (q.id === id && q.lines?.length));
  if (lead) return { label: "Split into separate questions", short: "Split", combined: true, run: () => edit(() => { delete lead.lines; }) };
  const run = lineRun(fields, at.qi);
  if (run.length === 1 && joinWith(fields, id, "below")) return undefined; // (one more line: "Join with the box below" does it)
  return run.length ? { label: "Combine into one box with lines", short: "Combine", combined: false, run: () => edit(() => { at.field.lines = run; }) } : undefined;
}
/** "Join with the box below / above": the neighbouring box becomes more lines of this one (nothing when it is not next to it, or the lines would be more than 8). */
function joinActs(id: string): { label: string; short: string; run: () => void }[] {
  const at = locate(t(), id);
  if (!at) return [];
  const fields = t().sections[at.si].fields;
  return (["below", "above"] as const).flatMap(dir => {
    return joinWith(fields, id, dir)
      ? [{ label: `Join with the box ${dir}`, short: `Join ${dir}`, run: () => {
        const g = t().sections[at.si].fields, k = joinWith(g, id, dir), U = k && g[k.upper], L = k && g[k.lower];
        if (U && L && U.label.trim() !== L.label.trim() && !confirm(`Join “${U.label}” and “${L.label}” into one box? ${L.label}'s label will be hidden.`)) return;
        edit(f => { const h = f.sections[at.si].fields, k = joinWith(h, id, dir); if (k) joinBoxes(h, k.upper, k.lower); });
      } }] : [];
  });
}
/** Copy, Paste, Duplicate, Lock and Delete for a question or a section. */
function itemsFor(s: NonNullable<Sel>): MenuItem[] {
  if (s.shape) return [
    { label: "Copy", kbd: `${MOD}C`, run: copySel },
    { label: "Paste", kbd: `${MOD}V`, run: () => paste(), off: pasteWhy() },
    { label: "Duplicate", kbd: `${MOD}D`, run: duplicate },
    { label: isLocked(s) ? "Unlock" : "Lock", run: () => toggleLock(s) },
    { label: shapeOf(s.shape)?.hidden ? "Show" : "Hide", run: () => shapeSet(s.shape!, { hidden: shapeOf(s.shape!)?.hidden ? undefined : true }) },
    { label: "Delete", kbd: "Del", danger: true, run: deleteSelection },
  ];
  if (s.btn) return [{ label: s.btn.kind === "qr" ? "Hide button" : "Remove button", danger: true, kbd: "Del", run: deleteSelection }];
  if (s.qr) return [{ label: "Delete", danger: true, kbd: "Del", run: deleteSelection }];
  if (s.text !== undefined) return [{ label: "Duplicate", kbd: `${MOD}D`, run: duplicate }, { label: "Delete", danger: true, kbd: "Del", run: deleteSelection }];
  if (s.logo) return [{ label: "Replace logo", run: () => chooseImages(false, files => void setLogo(files[0])) }, { label: "Remove logo", danger: true, kbd: "Del", run: deleteSelection }];
  if (s.block) return [
    { label: "Copy", kbd: `${MOD}C`, run: copySel },
    { label: "Paste", kbd: `${MOD}V`, run: () => paste(), off: pasteWhy() },
    { label: "Duplicate", kbd: `${MOD}D`, run: duplicate },
    { label: "Delete", kbd: "Del", danger: true, run: deleteSelection },
  ];
  return [
    { label: "Copy", kbd: `${MOD}C`, run: copySel },
    { label: "Paste", kbd: `${MOD}V`, run: () => paste(), off: pasteWhy() },
    { label: "Duplicate", kbd: `${MOD}D`, run: duplicate, off: dupWhy(s) },
    ...(s.id ? [{ label: "Add field beside", kbd: "Alt+→", run: () => quickAdd("beside") }, { label: "Add row below", kbd: "Alt+Enter", run: () => quickAdd("below") }] : []),
    ...(s.id && linesAct(s.id) ? [{ label: linesAct(s.id)!.label, run: linesAct(s.id)!.run, off: off("question-lines") ? whyNot() : undefined }] : []),
    ...(s.id ? joinActs(s.id).map(j => ({ label: j.label, run: j.run, off: off("question-lines") ? whyNot() : undefined })) : []),
    { label: isLocked(s) ? "Unlock" : "Lock", run: () => toggleLock(s) },
    { label: "Delete", kbd: "Del", danger: true, run: deleteSelection, off: !s.id && off("section-delete") ? whyNot() : undefined },
  ];
}
/** The section a point of a page is in, or the nearest one on it. */
function sectionAt(p: number, y: number) {
  const on = laid!.sections.filter(s => s.page === p), gap = (s: (typeof on)[number]) => (y > s.y + s.h ? y - s.y - s.h : y < s.y ? s.y - y : 0);
  return on.reduce<(typeof on)[number] | undefined>((b, s) => (!b || gap(s) < gap(b) ? s : b), undefined)?.si;
}
function contextMenu(e: MouseEvent) {
  e.preventDefault();
  if (e.button === 2) menuAt(e.target as HTMLElement, e.clientX, e.clientY); // (the menu key is handled in keys())
}
function menuAt(el: HTMLElement, x: number, y: number) {
  if (preview || picking) return;
  if (sel && el.closest(".cv-handle")) return openMenu(x, y, itemsFor(sel)); // a handle belongs to the selection
  const head = el.closest<HTMLElement>(".cv-head")?.dataset.part as HeadPart | undefined;
  if (head && isMovable(head)) { selectHead(head); return openMenu(x, y, [{ label: "Delete", kbd: "Del", danger: true, run: () => deleteHead(head), off: off("form-header") ? whyNot() : undefined }]); }
  const shp = el.closest<HTMLElement>(".cv-shp");
  if (shp) { select({ si: 0, shape: shp.dataset.shape }); return openMenu(x, y, itemsFor(sel!)); }
  if (el.closest(".cv-qr")) { select({ si: 0, qr: true }); return openMenu(x, y, itemsFor(sel!)); }
  const design = el.closest<HTMLElement>(".cv-blk, .cv-logo");
  if (design) { select(design.classList.contains("cv-logo") ? { si: 0, logo: true } : { si: +design.dataset.si!, block: design.dataset.id }); return openMenu(x, y, itemsFor(sel!)); }
  const q = el.closest<HTMLElement>(".cv-q"), sec = el.closest<HTMLElement>(".cv-sec, .cv-band");
  if (q) { const id = q.dataset.id!, at = locate(t(), id); if (at) select({ si: at.si, id }); }
  else if (sec) select({ si: +sec.dataset.si! });
  if (q || sec) return sel && openMenu(x, y, itemsFor(sel));
  const pg = el.closest<HTMLElement>(".cv-page");
  if (!pg) return;
  const p = +pg.dataset.page!, r = pg.getBoundingClientRect(), pt = H - ((y - r.top) / r.height) * H, si = sectionAt(p, pt);
  openMenu(x, y, [{ label: "Paste here", kbd: `${MOD}V`, run: () => paste(si === undefined ? { page: p } : { si }), off: pasteWhy() }]);
}

/** A Design tile: click adds it; a draggable one (`make`) can also be dragged onto the page. */
function designTile(name: string, title: string, click: () => void, make?: () => Block, label = name) {
  const b = h("button", { type: "button", className: "cv-kind", id: `cvDesign${name}`, title }, glyph(name), h("span", { className: "cv-cl" }, label));
  if (make) b.onpointerdown = e => startDrag(e, b, { kind: "block", make }, name, click);
  else b.onclick = click;
  return h("div", { className: "cv-ct" }, b);
}

/** The Button item: drop it on a section (or click it) to add a button row to that section. */
function buttonItem() {
  const b = h("button", { type: "button", className: "cv-kind", id: "cvBtnTile", title: "Add an action button (Check form, Reset form, Generate QR Code or Print Form: the first one the card lacks) to a card. Drag it onto a card, or click it to add it to the selected one." }, glyph("Button"), h("span", { className: "cv-cl" }, "Action button"));
  b.setAttribute("data-needs-file", "section-buttons");
  b.onpointerdown = e => { if (!(b as HTMLButtonElement).disabled) startDrag(e, b, { kind: "button" }, "Button", () => addButton()); };
  return h("div", { className: "cv-ct" }, b);
}

/** The QR code section tile (a form placed by hand): click adds it on the last page (or a new page), a drop puts it at the pointer. One per form: adding again moves it. */
function qrTile() {
  const b = h("button", { type: "button", className: "cv-kind", id: "cvQrBlock", title: "Add the QR code (with its Save and Print button), at a standard, large size. Or drag it onto the page. A form has one." }, glyph("QR code section"), h("span", { className: "cv-cl" }, "QR code"));
  b.onpointerdown = e => startDrag(e, b, { kind: "newqr" }, "QR code section", () => addQrBlock());
  return h("div", { className: "cv-ct" }, b);
}
/** Puts the QR code section at the standard size: top left at `at` (a drop, kept on the page), else a free spot on the last page, else a new page at the end. One edit. */
function addQrBlock(at?: { page: number; x: number; y: number }) {
  if (!isFixed(t())) return toast("The QR code section is for forms placed by hand; the other forms have their own QR code page.");
  const { w, h: hh } = QR_BLOCK;
  const frame = at
    ? { page: at.page, x: half(Math.max(0, Math.min(W - w, at.x))), y: half(Math.max(hh, Math.min(H, at.y))) }
    : freeSpot({ ...t(), qrBlock: undefined }, w, hh, 1e6, true);
  warnQrOver(frame);
  edit(f => { f.qrBlock = { ...frame, w, h: hh }; sel = { si: 0, qr: true }; });
}
/** A toast when the QR code section at `fr` (top left) covers part of a section: allowed, but its box would sit over it. */
function warnQrOver(fr: { page: number; x: number; y: number; w?: number; h?: number }) {
  const w = fr.w ?? QR_BLOCK.w, hh = fr.h ?? QR_BLOCK.h;
  if (laid?.sections.some(s => s.page === fr.page && fr.x < s.x + s.w && fr.x + w > s.x && fr.y > s.y && fr.y - hh < s.y + s.h)) toast("The QR code section covers part of a section: move it to free space.");
}
// ---- soft-cards blocks (src/blocks.ts): a block lands at the pointer (a drop), else where the user is (a click, as an added question does); the card grows to hold it
let blockText: HTMLInputElement, blockReq: HTMLInputElement;
const blockOpts = (): blk.Opts => ({ ...blk.parseLabel(blockText.value), required: blockReq.checked });
/** Adds a block made by `make` at `over` (a drop), else at a place found like a clicked-in question's (see spotFor; a card, or the free room on the page). */
function addPiece(make: (at: blk.Pt) => blk.Made, over?: blk.Pt) {
  if (!laid) return;
  if (!isFixed(t())) return addFlowing(make, over);
  let at = over;
  if (!at) {
    const probe = make({ page: 0, x: 0, y: 0 }), fr = probe.sections[0]?.frame!, row = !probe.card, size = { w: row ? fr.w - 15 : fr.w, h: row ? fr.h - 8 : fr.h }; // (a made-up point only tells the size: a row is wrapped in a card of its own off a card)
    const sp = row ? spotFor({ kind: "text" }, size) : undefined, c = sp && laid.sections.find(x => x.si === sp.si && x.page === sp.page);
    if (sp && c) at = { page: sp.page, x: c.x + sp.at.x, y: c.y + c.h - sp.at.y };
    else { const fs = freeSpot(t(), size.w, size.h + (row ? 8 : 0), currentPage()); at = { page: fs.page, x: fs.x, y: fs.y }; }
  }
  const m = make(at);
  edit(form => {
    blk.apply(form, m);
    if (m.into) growSection(form, form.sections[m.into.si], m.into.need);
    if (m.repeat) setRepeat(form, m.select.si, m.repeat); // (a repeating table: makes the room under row 1)
    for (const f of m.auto) autoKey.add(f);
    sel = m.select;
  }, false, true);
  if (m.select.id) { said(m.select.id); focusLabel(); }
}
/** A block on a flowing form: made at a made-up point (only its questions and rules count), then the questions go after the selected question (else after the one above the drop point, else at the end of the section under it, the selected one, or the last one); a card is a new section after that section. */
function addFlowing(make: (at: blk.Pt) => blk.Made, over?: blk.Pt) {
  const m = make({ page: 0, x: 0, y: 0 }), { section, fields } = blk.flowing(m);
  const dropSi = over ? sectionAt(over.page, over.y) : undefined;
  edit(form => {
    if (!form.sections.length) form.sections.push({ title: "Details", fields: [] });
    const at = !over && sel?.id ? locate(form, sel.id) : undefined, last = lastSectionOn(currentPage());
    const si = dropSi ?? at?.si ?? sel?.si ?? (last >= 0 ? last : form.sections.length - 1);
    if (section) { form.sections.splice(si + 1, 0, section); sel = { si: si + 1 }; return; }
    const fs = form.sections[si].fields;
    const above = over ? laid!.questions.filter(x => x.page === over.page && locate(form, x.id)?.si === si && x.y + x.h / 2 > over.y).map(x => locate(form, x.id)!.qi) : [];
    const qi = at ? at.qi + 1 : above.length ? Math.max(...above) + 1 : fs.length;
    fs.splice(outsideLines(fs, qi), 0, ...fields);
    for (const f of m.auto) autoKey.add(fields.find(x => x.id === f.id) ?? f);
    sel = { si, id: fields[0]?.id };
  }, false, true);
  const id = sel?.id;
  if (id) { said(id); focusLabel(); }
}
/** The Add panel (#57): the label box, then 13 items in 3 groups. The old Soft-cards tiles (rows, line boxes, strips, sentence, document row, declaration) and the Bank use / Signature section tiles are
 *  not shown; their makers stay in src/blocks.ts and several are reused behind these items. */
function palette(): HTMLElement[] {
  blockText = h("input", { type: "text", id: "cvBlkText", placeholder: "Label, or Label: option, option", "aria-label": "Label for the next item (a radio group: the options after a colon)" }) as HTMLInputElement;
  blockReq = h("input", { type: "checkbox", id: "cvBlkReq" }) as HTMLInputElement;
  const tile = (name: string, icon: string, title: string, make: (at: blk.Pt) => blk.Made, key?: string) => {
    const b = h("button", { type: "button", className: "cv-kind", id: `cvBlk${name.replace(/\W+/g, "")}`, title: `${title} Click to add where you are, or drag it onto the page.` }, glyph(icon), h("span", { className: "cv-cl" }, name), key ? h("kbd", {}, key.toUpperCase()) : null);
    b.onpointerdown = e => startDrag(e, b, { kind: "newblock", make }, name, () => addPiece(make));
    if (key) shortcuts.set(key, () => addPiece(make));
    return h("div", { className: "cv-ct" }, b);
  };
  const lineTile = () => { // a line on a page placed by hand; a divider across the section on a form that flows
    const b = h("button", { type: "button", className: "cv-kind", id: "cvDesignLineDivider", title: "A line on the page (a form placed by hand), or a divider across the section (a form that flows). Or drag it onto the page." }, glyph("Line"), h("span", { className: "cv-cl" }, "Line / Divider"));
    b.onpointerdown = e => isFixed(t())
      ? startDrag(e, b, { kind: "newshape", make: () => newShape("line") }, "Line", () => addShape(newShape("line")))
      : startDrag(e, b, { kind: "block", make: () => newBlock("divider") }, "Divider", () => addBlock(newBlock("divider")));
    return h("div", { className: "cv-ct" }, b);
  };
  const imageTile = () => { // a picture block on a form that flows (Shift: the header logo); on a form placed by hand the tile places the bank logo as a page item (the header logo stays in Properties)
    const b = h("button", { type: "button", className: "cv-kind", id: "cvDesignImage", title: "A picture (PNG or JPG) after the selected question on a form that flows (Shift-click: use it as the header logo). On a form placed by hand: places the bank logo on the page (click, or drag it onto the page)." }, glyph("Image"), h("span", { className: "cv-cl" }, "Image / Logo"));
    let pic: Awaited<ReturnType<typeof bankLogo>> | undefined;
    b.onpointerenter = () => { if (isFixed(t()) && !pic) void bankLogo().then(p => { pic = p; }); }; // (ready for a drag; a quick press places it where the page shows)
    const add = () => void bankLogo().then(p => addShape(newLogo(p)));
    b.onpointerdown = e => { if (isFixed(t()) && pic) startDrag(e, b, { kind: "newshape", make: () => newLogo(pic!) }, "Logo", add); };
    b.onclick = e => { if (!isFixed(t())) chooseImages(false, files => void (e.shiftKey ? setLogo(files[0]) : addPictures(files))); else if (e.detail === 0 || !pic) add(); }; // (a pointer press on a fixed form with the logo ready was handled by startDrag)
    return h("div", { className: "cv-ct" }, b);
  };
  const group = (id: string, name: string, ...tiles: HTMLElement[]) => [h("div", { className: "cv-gname", id: `${id}Name` }, name), h("div", { className: "cv-kinds", id, role: "group", "aria-labelledby": `${id}Name` }, ...tiles)];
  const row = (name: string, k: blk.RowKind, title: string, key?: string) => tile(name, k, title, at => blk.makeRow(t(), at, k, blockOpts()), key);
  return [
    h("div", { className: "cv-blkin" }, blockText, h("label", {}, blockReq, " Mandatory *")),
    ...group("cvPalContainers", "Containers",
      tile("Soft card", "Section", "A numbered half-width card (NN TITLE); Properties makes it Half or Full.", at => blk.makeCard(t(), at)),
      tile("Repeating table", "table", "A card with two columns and rows the customer can add (1 to 5, \"+ Add row\" and \"-\").", at => blk.makeTable(t(), at, blockOpts()))),
    h("hr", { className: "cv-dvd" }),
    ...group("cvPalFields", "Form fields",
      row("Text input", "text", "A label with a rounded box.", "t"), row("Dropdown", "select", "A label with a drop-down (options after a colon in the label box)."), row("Date picker", "date", "A label with a date box."),
      tile("Checkbox", "check", "One tick box with its name.", at => blk.makeCheck(t(), at, blockOpts()), "c"),
      tile("Radio group", "radio", "A label with pick-one options in a line (options after a colon in the label box).", at => blk.makeStrip(t(), at, false, blockOpts())),
      buttonItem()),
    h("hr", { className: "cv-dvd" }),
    ...group("cvPalLayout", "Layout & elements",
      designTile("Heading", "Text or a heading: printed text on a form placed by hand, a heading line in a section on a form that flows. Or drag it onto the page.", () => { addBlock(newBlock("heading")); focusLabel(); }, () => newBlock("heading"), "Text / Heading"),
      lineTile(), shapeTile("Rectangle", "rect", "Shape"),
      imageTile(), qrTile()),
  ];
}

/** Small pictures of each kind, drawn like the form itself. */
function glyph(kind: string): SVGElement {
  const paths: Record<string, string> = {
    text: '<rect x="1.5" y="6" width="17" height="8"/>',
    long: '<rect x="1.5" y="2.5" width="17" height="15"/><path d="M4 7h10M4 10h12M4 13h7"/>',
    date: '<rect x="1.5" y="4" width="17" height="13"/><path d="M1.5 8h17M6 2v4M14 2v4"/>',
    radio: '<circle cx="5" cy="10" r="3.5"/><circle cx="5" cy="10" r="1.2" fill="currentColor"/><circle cx="14" cy="10" r="3.5"/>',
    checks: '<rect x="1.5" y="6.5" width="7" height="7"/><path d="M3 10l1.6 1.6L7.5 8"/><rect x="11.5" y="6.5" width="7" height="7"/>',
    check: '<rect x="5.5" y="5.5" width="9" height="9"/><path d="M7.5 10l2 2 3.5-4"/>',
    select: '<rect x="1.5" y="6" width="17" height="8"/><path d="M12.5 9l2 2 2-2"/>',
    Section: '<rect x="1.5" y="3" width="17" height="14"/><path d="M1.5 6.5h17" stroke-width="2.5"/>',
    "Bank use section": '<rect x="1.5" y="3" width="17" height="14" fill="#e6e6e6"/><path d="M1.5 6.5h17" stroke-width="2.5"/>',
    Button: '<rect x="1.5" y="6" width="17" height="8" rx="1" fill="currentColor"/><path d="M6 10h8" stroke="#fff"/>',
    Image: '<rect x="1.5" y="3.5" width="17" height="13"/><circle cx="6.5" cy="8" r="1.6"/><path d="M2 15l5-4.5 3.5 3 3-2.5 4.5 4"/>',
    Heading: '<path d="M4 4v12M16 4v12M4 10h12"/>',
    Divider: '<path d="M2 10h16"/>',
    Spacer: '<path d="M2 4h16M2 16h16M10 6v8M7.5 8.5L10 6l2.5 2.5M7.5 11.5L10 14l2.5-2.5"/>',
    Rectangle: '<rect x="2.5" y="4.5" width="15" height="11"/>',
    "Rounded rectangle": '<rect x="2.5" y="4.5" width="15" height="11" rx="3.5"/>',
    Ellipse: '<ellipse cx="10" cy="10" rx="7.5" ry="5.5"/>',
    Line: '<path d="M3 16L17 4"/>',
    "Text box": '<rect x="1.5" y="3.5" width="17" height="13" stroke-dasharray="2 1.5"/><path d="M6 7.5h8M10 7.5v6.5"/>',
    table: '<rect x="1.5" y="3" width="17" height="14"/><path d="M1.5 7h17M1.5 11h17M1.5 14h17M9 7v10"/>',
    "QR code section": '<rect x="2" y="2" width="6" height="6"/><rect x="12" y="2" width="6" height="6"/><rect x="2" y="12" width="6" height="6"/><path d="M12 12h2v2h-2zM16 12h2v2M12 16h2v2h4v-2"/>',
    Logo: '<rect x="1.5" y="3" width="17" height="14"/><rect x="3.5" y="5" width="5" height="3" fill="currentColor"/><path d="M11 6h5M11 8h3"/>',
    "Signature section": '<path d="M2 14c2-5 3-5 4 0s2 0 3-2 2 2 3 2M2 16.5h9"/><rect x="13" y="9" width="5.5" height="8" stroke-dasharray="1.5 1.2"/>',
  };
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<g fill="none" stroke="currentColor" stroke-width="1.3">${paths[kind] ?? ""}</g>`;
  return svg;
}

// ---- the pages
function drawPages() {
  endDrag?.(); // a drag holds boxes this replaces: it ends here, cleaned up, not left half-drawn
  const scroll = document.getElementById("cvScroll")!;
  const svgs = pagesSvg(laid!);
  scroll.replaceChildren(...svgs.flatMap((svg, p) => {
    const page = h("div", { className: "cv-page", "data-page": String(p) });
    page.innerHTML = svg;
    const ov = h("div", { className: "cv-ov" });
    for (const s of laid!.sections.filter(s => s.page === p)) {
      const box = hit("cv-sec", s.x, s.y, s.w, s.h, { "data-si": String(s.si), "aria-label": t().sections[s.si]?.title ?? "" });
      const band = hit("cv-band", s.x, s.y + s.h - headBand(), s.w, headBand(), { "data-si": String(s.si), "aria-label": `Section ${s.si + 1}: drag to move, double-click to rename` });
      if (locked.has(sLock(s.si))) { box.classList.add("locked"); band.classList.add("locked"); }
      box.onpointerdown = e => { if (e.target === box) { e.stopPropagation(); if (isFixed(t())) startDrag(e, box, { kind: "section", si: s.si }, t().sections[s.si].title, () => select({ si: s.si })); else select({ si: s.si }); } };
      band.ondblclick = () => !off("section-title") && inlineEdit(ov, { x: s.x, top: s.y + s.h, right: s.x + s.w, section: s.si }, t().sections[s.si]?.title ?? "", v => { const sec = t().sections[s.si]; if (sec && v !== sec.title) renameSection(sec, v); });
      band.onpointerdown = e => startDrag(e, band, { kind: "section", si: s.si }, t().sections[s.si].title, () => select({ si: s.si }));
      if (isFixed(t())) ov.append(box); else ov.append(box, band); // (placed by hand: the section is dragged by its own box, and a band would cover the questions at its top)
    }
    for (const x of laid!.texts.filter(x => x.page === p)) { // a fixed copy's printed words: click selects (and edits in the panel), drag moves, double-click edits in place
      const box = hit("cv-sec cv-text", x.x, x.y, x.w, x.h, { "data-ti": String(x.ti), "aria-label": `Printed text ${x.ti + 1}` });
      if (locked.has(`t:${x.ti}`)) box.classList.add("locked");
      box.onpointerdown = e => { if (e.target === box) { e.stopPropagation(); startDrag(e, box, { kind: "text", ti: x.ti }, "Printed text", () => select({ si: 0, text: x.ti })); } };
      box.ondblclick = e => { e.stopPropagation(); editTextItem(x.ti); };
      ov.append(box);
    }
    if (laid!.qrBox?.page === p) { // the QR code section: click selects, drag moves, handles resize (>= QR_BLOCK)
      const q = laid!.qrBox, box = hit("cv-sec cv-qr", q.x, q.y, q.w, q.h, { "aria-label": "QR code section" });
      if (locked.has("qr")) box.classList.add("locked");
      box.onpointerdown = e => { if (e.target === box) { e.stopPropagation(); startDrag(e, box, { kind: "qr" }, "QR code section", () => select({ si: 0, qr: true })); } };
      ov.append(box);
    }
    for (const d of laid!.deco.filter(d => d.page === p)) { // page items: click selects, drag moves (a locked one only selects); a hidden one shows as a dashed outline here and nowhere else
      const it = shapeOf(d.id);
      if (!it) continue;
      const bw = Math.max(d.w, 8), bh = Math.max(d.h, 8), box = hit(`cv-shp kind-${it.kind}${it.behind ? "" : " front"}${it.hidden ? " gone" : ""}${it.locked ? " locked" : ""}`, d.x - (bw - d.w) / 2, d.y - (bh - d.h) / 2, bw, bh,
        { "data-shape": d.id, "aria-label": `${shapeName(it)}${it.hidden ? " (hidden)" : ""}${it.locked ? " (locked)" : ""}. Click to select.` });
      box.onpointerdown = e => { if (picking || e.button !== 0) return; startDrag(e, box, { kind: "shape", id: d.id }, shapeName(it), () => select({ si: 0, shape: d.id })); };
      ov.append(box);
    }
    for (const q of laid!.questions.filter(q => q.page === p)) {
      const f = locate(t(), q.id)?.field;
      const box = hit("cv-q", q.x - 2, q.y - 1, q.w + 4, q.h + 2, { "data-id": q.id, "aria-label": `${num(q.id)} ${f?.label ?? ""}` });
      if (isFixed(t()) && f && (f.kind === "radio" || f.kind === "checks")) box.classList.add("is-group");
      if (f && rulesOf(f).length) box.classList.add("cond");
      if (f?.optionsBy) { const by = f.optionsBy, n = Object.keys(by.lists).length; box.append(h("span", { className: "cv-cpill", "aria-hidden": "true" }, `depends on ${locate(t(), by.field)?.field.label.trim() || by.field} · ${n} list${n === 1 ? "" : "s"}`)); }
      const rg = f ? groupOf(t(), f.id) : undefined;
      if (f && rg && rg.g.cols[0] === f.id) box.append(h("span", { className: "cv-cpill", "aria-hidden": "true" }, `repeats · up to ${rg.g.max}`)); // (the line's first question says so)
      const says = f ? ruleSentences(f, rulesCtx(f)) : [];
      if (f && says.length) { // the rule dot: this question has rules (the editor only, never the PDF); drawn on the selected question, on the one under the pointer, and on all with "Show all conditions" (CSS); hover reads the rules, a click opens the Rules & checks tab
        // anchored to the answer box's top-right corner (else the question's area), kept inside the page: a radio row's area runs past the page's right edge, which put the old badges outside it
        const { box: bx } = partRects(q, f), rx = Math.min((bx ? bx.x + bx.w : q.x + q.w), W - 8), ry = bx ? bx.y + bx.h : q.y + q.h;
        const dot = h("button", { type: "button", className: "cv-rbadge", title: says.join("\n"), "aria-label": `${says.length} rule${says.length === 1 ? "" : "s"} on ${num(q.id)}: ${says.join("; ")}. Open Rules and checks.`,
          onpointerdown: (e: Event) => e.stopPropagation(), onclick: (e: Event) => { e.stopPropagation(); if (picking) return; qTab = "rules"; select({ si: q.si, id: q.id }); } });
        Object.assign(dot.style, { left: pct(rx - (q.x - 2), q.w + 4), top: pct(q.y + q.h + 1 - ry, q.h + 2) });
        box.append(dot);
      }
      if (locked.has(qLock(q.id))) box.classList.add("locked");
      if (f) { // its two parts: the wording and the answer box (inert until the question is selected, or Alt is held)
        const { lb, box: bx } = partRects(q, f);
        for (const [kind, r] of [["label", f.label.trim() ? lb : undefined], ["box", bx]] as const) {
          if (!r) continue;
          const el = h("i", { className: "cv-part", "data-part": kind, "aria-label": kind === "label" ? "The wording: click to edit it" : "The answer box: click to select it, then drag its edges" });
          Object.assign(el.style, { left: pct(r.x - (q.x - 2), q.w + 4), top: pct(q.y + q.h + 1 - (r.y + r.h), q.h + 2), width: pct(r.w, q.w + 4), height: pct(r.h, q.h + 2) });
          el.onpointerdown = e => {
            if (picking) return; // the click falls to the question
            const was = part, alt = e.altKey, selected = sel?.id === q.id;
            startDrag(e, el, { kind: "field", id: q.id }, f.label, () => {
              select({ si: q.si, id: q.id }, kind);
              if (kind === "label" && selected && (was === "label" || !alt)) editLabel(q.id);
            });
          };
          box.append(el);
        }
      }
      box.onpointerdown = e => {
        if (picking) { e.stopPropagation(); return pickTrigger(q.id); }
        startDrag(e, box, { kind: "field", id: q.id }, f?.label ?? q.id, () => select({ si: q.si, id: q.id }));
      };
      box.ondblclick = () => editLabel(q.id);
      ov.append(box);
    }
    for (const b of laid!.blocks.filter(b => b.page === p)) { // design blocks: click to select (a spacer or divider gets a hit area you can find)
      const blk = blockAt(b.id)?.block;
      if (!blk) continue;
      const hh = Math.max(b.h, 8), box = hit(`cv-blk ${blk.type}`, b.x, b.y + b.h - hh, b.w, hh, { "data-id": b.id, "data-si": String(b.si), "aria-label": `${blockName(blk)} (${KIND_NAME[blk.type].toLowerCase()} block). Click to select.` });
      box.onpointerdown = e => { if (picking || e.button !== 0) return; e.stopPropagation(); select({ si: b.si, block: b.id }); };
      ov.append(box);
    }
    if (laid!.logo?.page === p && t().logo) {
      const l = laid!.logo, box = hit("cv-logo", l.x, l.y, l.w, l.h, { "aria-label": "The header logo. Click to select." });
      box.onpointerdown = e => { if (picking || e.button !== 0) return; e.stopPropagation(); select({ si: 0, logo: true }); };
      ov.append(box);
    }
    for (const r of headRects(p)) { // the page header (page 1) and the running header and footer (later pages): click selects, a second click (or a double-click) edits in place; every copy is the same template field
      const box = hit(`cv-head h-${r.part}${r.gone ? " gone" : ""}`, r.x, r.y, r.w, r.h, { "data-part": r.part, "aria-label": r.tip }); // h-: the bare class names (.code, .title, .note) are global styles
      const part = r.part;
      let was = false; // it was already selected when the pointer went down: the click that follows edits it (not on press: the editor would lose focus at once)
      box.onpointerdown = e => {
        if (picking || e.button !== 0) return;
        e.stopPropagation();
        was = headSel === part;
        if (!was) selectHead(part);
      };
      if (!isMovable(part)) {
        box.onclick = () => { if (was && !off("form-header")) editHead(part, p); was = false; };
        box.ondblclick = () => !off("form-header") && editHead(part, p);
      } else {
        const prev = box.onpointerdown!;
        box.onpointerdown = e => { prev.call(box, e); if (e.button === 0 && !picking && !off("form-header")) dragHead(e, box, part); };
      }
      ov.append(box);
    }
    for (const f of laid!.fields.filter(f => f.type === "button" && f.name.startsWith("__s"))) { // a section's buttons: click selects, drag moves
      const rest = f.name.slice(3), under = rest.indexOf("_"), si = parseInt(rest.slice(0, under), 10) - 1;
      const name = rest.slice(under + 1).replace(/_/g, "-") as ButtonName;
      for (const w of f.widgets.filter(w => w.page === p && !((w.flags ?? 0) & 2))) {
        const bw = w.border ? w.bw ?? 0 : 0, [x1, y1, x2, y2] = w.rect;
        const b = hit("cv-btn", x1 + bw / 2, y1 + bw / 2, x2 - x1 - bw, y2 - y1 - bw, { "data-btn": `sec:${si}:${name}`, title: `${w.caption}: section ${si + 1} button. Click to select, drag to move.` });
        b.onpointerdown = e => { e.stopPropagation(); dragButton(e, b, { kind: "sec", name }, si, () => select({ si, btn: { kind: "sec", name } })); };
        ov.append(b);
      }
    }
    for (const rb of resolveQrButtons(laid!.qr, laid!.qrButtons).filter(rb => !rb.hidden && rb.page === p)) {
      const b = hit("cv-btn", rb.x, rb.y, rb.w, rb.h, { "data-btn": `qr:${rb.which}`, title: `${rb.caption}. Click to select, drag to move.` });
      b.onpointerdown = e => { e.stopPropagation(); dragButton(e, b, { kind: "qr", which: rb.which }, 0, () => select({ si: 0, btn: { kind: "qr", which: rb.which } })); };
      ov.append(b);
    }
    if (p >= laid!.lastQuestionPage + 1) page.classList.add("cv-qr");
    page.append(ov);
    if (p < svgs.length - 1) {
      const brk = h("div", { className: "cv-page-break", "aria-hidden": "true" }, h("span", {}, `A4 Page ${p + 1} / Page ${p + 2}`));
      return [page, brk];
    }
    return [page];
  }));
  document.getElementById("cvPages")!.textContent = `${laid!.pages.length} pages, the last for the QR code`;
  const pill = document.getElementById("cvPagePill");
  if (pill) pill.textContent = `${svgs.length} ${svgs.length === 1 ? "page" : "pages"} (A4)`;
  drawThumbs(svgs);
  root.classList.toggle("picking", !!picking);
  markPick();
  sizePages();
  paintSelection();
}

/** The page header's parts on page 1 (PDF points, y up), read from what layout() drew (layout.ts is not changed): the issuer, title, form code and note, and the two buttons.
 *  A part the form does not have yet (no issuer, no code) gets a small box where it would go, so it can be added. */
type HeadRect = { part: HeadPart; x: number; y: number; w: number; h: number; size: number; bold: boolean; base: number; tip: string; lines?: number; lead?: number; gone?: boolean };
function headRects(p = 0): HeadRect[] {
  const f = t();
  if (isFixed(f)) return moveRects(p); // fixed forms draw their own header via texts/logo/shapes, not drawTitle()
  const texts = laid!.pages[p].flatMap(x => (x.t === "text" && !x.d ? [x] : []));
  const logo = laid!.logo, gap = logo && logo.x <= M + 1 ? logo.w + 8 : 0;
  const out: HeadRect[] = [];
  const one = (part: Exclude<HeadPart, "note" | "check" | "reset" | "rule">, s: { s: string; x: number; y: number; size: number; bold: boolean } | undefined, dflt: { x: number; y: number; size: number; bold: boolean; w: number }, tip: string) => {
    const size = s?.size ?? dflt.size, bold = s?.bold ?? dflt.bold, x = s?.x ?? dflt.x, base = s?.y ?? dflt.y, w = s ? width(s.s, size, bold) : dflt.w;
    out.push({ part, x, y: base - 0.25 * size, w: Math.min(Math.max(w, 24), W - M - x), h: 1.25 * size, size, bold, base, tip });
  };
  if (p > 0) { // later pages: the running header (issuer, title) and the footer's code (or the title, when there is no code); no placeholders
    const top = texts.filter(x => x.y === H - 22), iss = f.issuer ? top.find(x => x.bold) : undefined, ttl = top.find(x => !x.bold), foot = texts.find(x => x.y === 24 && x.x === M && x.size === 7);
    out.push(...moveRects(p));
    if (iss) one("issuer", iss, { x: 0, y: 0, size: 7, bold: true, w: 0 }, "The issuer, repeated on every page. Click to select it, click again to edit.");
    if (ttl) one("title", ttl, { x: 0, y: 0, size: 7, bold: false, w: 0 }, "The form's title, repeated on every page. Click to select it, click again to edit.");
    if (foot) one(f.formCode ? "code" : "title", foot, { x: 0, y: 0, size: 7, bold: false, w: 0 }, f.formCode ? "The form code, repeated on every page. Click to select it, click again to edit." : "The form's title, repeated on every page. Click to select it, click again to edit.");
    return out;
  }
  const z = headerSizes(f.sizes); // the page-1 sizes (edited or lc-form's); the parts are found by size and place
  one("issuer", texts.find(x => x.size === z.issuer && x.bold && x.y === H - 22), { x: M + gap, y: H - 22, size: z.issuer, bold: true, w: 120 }, f.issuer ? "The issuer. Click to select it, click again to edit." : "No issuer yet. Click to add one.");
  const tl = texts.filter(x => x.size === z.title && x.bold && x.y < H - 40), lead = titleLead(z.title); // a long title wraps onto more lines (layout.ts drawTitle)
  one("title", tl[0], { x: M, y: H - 48 - titleDrop(z.title), size: z.title, bold: true, w: 200 }, "The form's title. Click to select it, click again to edit.");
  const extra = titleDrop(z.title) + lead * Math.max(tl.length - 1, 0);
  if (tl.length > 1) { const r = out[out.length - 1]; r.w = Math.max(...tl.map(x => width(x.s, z.title, true))); r.y -= lead * (tl.length - 1); r.h += lead * (tl.length - 1); r.lines = tl.length; r.lead = lead; }
  const code = texts.find(x => x.size === z.code && x.y === H - 47 && !x.bold);
  one("code", code && { ...code, x: code.x }, { x: W - M - 90, y: H - 47, size: z.code, bold: false, w: 90 }, f.formCode ? "The form code. Click to select it, click again to edit." : "No form code yet. Click to add one.");
  const lines = wrap(`${safe(f.note ?? "")}  * Mandatory. Boxes outlined in red must be completed; a red note under a question says when it becomes mandatory.`, z.note, W - 2 * M).length;
  const nl = noteLead(z.note), first = H - 54 - extra - (z.note + 0.5), bottom = first - nl * (lines - 1) - 2;
  out.push({ part: "note", x: M, y: bottom, w: W - 2 * M, h: H - 54 - extra + 1 - bottom, size: z.note, bold: false, base: first, lines, lead: nl, tip: "The instructions under the title. Click to select them, click again to edit." });
  out.unshift(...moveRects(0)); // first in the list: the box under the others where they overlap
  return out;
}
/** The two buttons and the rule on page `p` as header hit boxes (a deleted one has none). */
function moveRects(p: number): HeadRect[] {
  const f = t(), out: HeadRect[] = [];
  const y = ruleY(f.rule);
  if (!isFixed(f) && !f.rule?.hide) out.push({ part: "rule", x: M, y: y - 3, w: W - 2 * M, h: 6, size: 7, bold: false, base: y, tip: "The line under the header. Click to select it; drag it up or down. Delete removes it." });
  for (const b of headerButtons(laid!.pages.length, laid!.buttons, laid!.headerShift).filter(b => b.page === p && !b.hidden)) // a deleted part has no box; Reset header or the Layout tab brings it back
    out.push({ part: b.which, x: b.x, y: b.y, w: b.w, h: b.h, size: 7, bold: false, base: b.y, tip: `${b.caption}. Click to select it; drag it to move it. Delete removes it.` });
  return out;
}
/** Where a header part sits with no edit (PDF points), so a drag turns into the move from there. */
const homeOf = (part: "check" | "reset" | "rule") => {
  if (part === "rule") return { x: 0, y: H - 29, w: W - 2 * M, h: 6 };
  const bs = t().buttons, zero = (b?: ButtonEdit) => (b ? { ...b, dx: 0, dy: 0 } : undefined);
  return headerButtons(1, { check: zero(bs?.check), reset: zero(bs?.reset) }, laid?.headerShift).find(b => b.which === part)!;
};
/** Sets a button's edit (a patch: caption "", dx 0, dy 0 or hide false put it back), through the cleaner so a clean form stays clean. One undo step. */
function setButton(which: "check" | "reset", patch: Record<string, unknown>) {
  edit(f => { const b = cleanButtons({ ...f.buttons, [which]: { ...f.buttons?.[which], ...patch } }); if (b) f.buttons = b; else delete f.buttons; });
}
function setRule(patch: Record<string, unknown>) {
  edit(f => { const r = cleanRule({ ...f.rule, ...patch }); if (r) f.rule = r; else delete f.rule; });
}
const DELETED_NAMES = { check: "Check form", reset: "Reset form", rule: "Header rule" } as const;
/** Header parts that are deleted (the hide flag), in header order. */
const deletedHead = () => (["check", "reset", "rule"] as const).filter(p => (p === "rule" ? t().rule?.hide : t().buttons?.[p]?.hide));
/** Delete on a button or the rule: the hide flag, so nothing new in the changes file. Undo, Reset header and the Layout tab bring it back. */
function deleteHead(part: "check" | "reset" | "rule") {
  if (off("form-header")) return toast(whyNot());
  headSel = undefined;
  if (part === "rule") setRule({ hide: true }); else setButton(part, { hide: true });
}
function restoreHead(part: "check" | "reset" | "rule") { if (part === "rule") setRule({ hide: false }); else setButton(part, { hide: false }); }
/** Brings back deleted buttons and the rule and clears their edits (caption, move, thickness) in this version. One undo step. */
const resetHeader = () => edit(f => { delete f.buttons; delete f.rule; });
/** Moves a header part to a place (PDF points of its lower-left corner; the rule only up or down), kept on the page. */
function moveHead(part: "check" | "reset" | "rule", x: number, y: number) {
  const home = homeOf(part);
  if (part === "rule") return setRule({ dy: Math.round(Math.min(H - 4, Math.max(4, y)) - home.y) });
  const r = moveRects(0).find(b => b.part === part) ?? home;
  setButton(part, { dx: Math.round(Math.min(W - r.w, Math.max(0, x)) - home.x), dy: Math.round(Math.min(H - r.h, Math.max(0, y)) - home.y) });
}
/** Dragging a button or the rule: the box follows the pointer, and the move is made when it is let go (Esc drops it). A click that did not move changes nothing. */
function dragHead(e: PointerEvent, box: HTMLElement, part: "check" | "reset" | "rule") {
  const page = box.closest<HTMLElement>(".cv-page")!, k = () => page.getBoundingClientRect().width / W;
  const r = moveRects(+page.dataset.page!).find(x => x.part === part)!, x0 = e.clientX, y0 = e.clientY;
  let dx = 0, dy = 0, moved = false;
  track(e, box, ev => {
    dx = (ev.clientX - x0) / k(); dy = -(ev.clientY - y0) / k();
    if (part === "rule") dx = 0;
    if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 3) moved = true;
    if (moved) box.style.transform = `translate(${dx * k()}px, ${-dy * k()}px)`;
  }, ok => {
    box.style.transform = "";
    if (ok && moved) moveHead(part, r.x + dx, r.y + dy + (part === "rule" ? 3 : 0));
  });
}
/** Arrow keys on a selected button or the rule: one point (Shift: ten), up / down for the rule. */
function arrowHead(e: KeyboardEvent, part: "check" | "reset" | "rule") {
  const by = e.shiftKey ? 10 : 1, r = moveRects(0).find(x => x.part === part)!, up = e.key === "ArrowUp" ? by : e.key === "ArrowDown" ? -by : 0, right = e.key === "ArrowRight" ? by : e.key === "ArrowLeft" ? -by : 0;
  if (off("form-header") || (part === "rule" && !up)) return;
  moveHead(part, r.x + right, r.y + up + (part === "rule" ? 3 : 0));
}
function selectHead(part: HeadPart) {
  select(undefined);
  headSel = part;
  tab = "props";
  paintSelection();
  drawPanel(review(t(), laid));
}
/** Types a header part in place over its text (the note in a box of the same font size and line height). Undo works like any edit. */
function editHead(part: Exclude<HeadPart, "check" | "reset" | "rule">, p = 0) {
  const r = headRects(p).find(x => x.part === part), ov = document.querySelector<HTMLElement>(`.cv-page[data-page="${p}"] .cv-ov`);
  if (!r || !ov || ov.querySelector(".cv-inline-edit")) return;
  const f = t(), value = part === "title" ? f.title : part === "note" ? f.note ?? "" : part === "issuer" ? f.issuer ?? "" : f.formCode ?? "";
  const code = headRects(p).find(x => x.part === "code" && p === 0);
  const x = part === "code" && p === 0 ? Math.min(r.x, W - M - 160) : r.x;
  // the box is as wide as the text plus room to type, and stops short of the form code (the title) or the page label (the footer): it never covers them
  const right = p > 0 ? (r.y < 40 ? W / 2 - 100 : W - M) : part === "issuer" ? Math.min(W - M - 140, x + 240) : part === "title" && code ? code.x - 6 : W - M;
  inlineEdit(ov, { x, top: r.y + r.h, right: part === "title" || part === "issuer" ? Math.min(right, Math.max(x + r.w + 60, x + 120)) : right, fixed: { size: r.size, bold: r.bold, base: H - r.base, lines: r.lines, lead: r.lead, max: HEADER_MAX[part] } }, value, v => {
    if (part === "title" && !v.trim()) return; // a form always has a title
    edit(g => { if (part === "title") g.title = v; else if (part === "note") g.note = v; else if (part === "issuer") g.issuer = v || undefined; else g.formCode = v || undefined; });
  });
}

const hit = (cls: string, x: number, y: number, w: number, hh: number, props: Record<string, string>) => {
  const el = h("div", { className: `cv-hit ${cls}`, ...props });
  Object.assign(el.style, { left: pct(x, W), top: pct(H - y - hh, H), width: pct(w, W), height: pct(hh, H) });
  return el;
};

/** A question's two parts (PDF points): its wording (a strip at the left of the answer box, or over it) and its answer box, if it has one. */
function partRects(q: { id: string; page: number; x: number; y: number; w: number; h: number }, f: Field) {
  const a = hasBox(f) ? answerRect(f.id, q.page) : undefined, top = q.y + q.h;
  const label = safe(f.label), numberW = width(num(f.id), styleOf(t()).label, true) + 4;
  if (a && top - (a.y + a.h) < 5) return { lb: { x: q.x, y: a.y, w: Math.max(8, a.x - 2 - q.x), h: a.h }, box: a }; // the wording is beside the box
  const text = f.kind === "check" ? 14 + numberW + width(label, TEXT) : numberW + width(`${label}:`, styleOf(t()).label) + (f.required ? 8 : 0);
  return { lb: { x: q.x, y: top - 11, w: Math.max(8, Math.min(q.w, text + 4)), h: 11 }, box: a };
}

function sizePages() {
  const scroll = document.getElementById("cvScroll");
  if (!scroll) return;
  const fit = Math.min(900, scroll.clientWidth - 48);
  scroll.style.setProperty("--page-w", `${Math.max(240, fit * zoom)}px`);
  document.getElementById("cvZoom")!.textContent = `${Math.round(zoom * 100)}%`;
  drawLogic();
  inline?.();
}
const setZoom = (z: number) => { zoom = Math.min(2, Math.max(0.5, Math.round(z * 100) / 100)); sizePages(); }; // 50% to 200% of the fit-to-width size

/** Selecting changes no layout: only the highlights, the outline and the panel. */
function select(s: Sel, p?: typeof part) {
  sel = s;
  more = [];
  selected(p);
}
/** Shift+click: adds the item to the selection, or takes it out. (Only forms placed by hand select several; on a block or the logo it just selects.) */
function toggleSel(s: NonNullable<Sel>) {
  if (!sel || sel.block || sel.logo || sel.btn) return select(s);
  const k = selKey(s), all = members(), rest = all.filter(m => selKey(m) !== k);
  if (rest.length === all.length) rest.push(s);
  setGroup(rest);
}
/** Makes these the selection (the first is `sel`). */
function setGroup(all: NonNullable<Sel>[]) {
  sel = all[0];
  more = all.slice(1);
  moreFor = sel;
  selected();
}
function selected(p?: typeof part) {
  const s = sel;
  headSel = undefined;
  part = s?.id ? p : undefined;
  ruleNote = undefined;
  if (s) tab = "props";
  paintSelection();
  drawOutline();
  drawPanel(review(t(), laid));
  markSelection();
}

function paintSelection() {
  document.querySelectorAll(".cv-hit.sel, .cv-hit.parted, .cv-part.on").forEach(el => el.classList.remove("sel", "parted", "on"));
  if (!sel?.id) part = undefined;
  if (headSel) document.querySelectorAll(`.cv-head[data-part="${headSel}"]`).forEach(el => el.classList.add("sel"));
  for (const m of members()) {
    if (m.btn) { const k = m.btn.kind === "qr" ? `qr:${m.btn.which}` : `sec:${m.si}:${m.btn.name}`; document.querySelectorAll(`.cv-btn[data-btn="${CSS.escape(k)}"]`).forEach(el => el.classList.add("sel")); }
    else if (m.block) document.querySelectorAll(`.cv-blk[data-id="${CSS.escape(m.block)}"]`).forEach(el => el.classList.add("sel"));
    else if (m.logo) document.querySelectorAll(".cv-logo").forEach(el => el.classList.add("sel"));
    else if (m.shape) document.querySelectorAll(`.cv-shp[data-shape="${CSS.escape(m.shape)}"]`).forEach(el => el.classList.add("sel"));
    else if (m.qr) document.querySelectorAll(".cv-qr").forEach(el => el.classList.add("sel"));
    else if (m.text !== undefined) document.querySelectorAll(`.cv-text[data-ti="${m.text}"]`).forEach(el => el.classList.add("sel"));
    else if (m.id) {
      document.querySelectorAll(`.cv-q[data-id="${CSS.escape(m.id)}"]`).forEach(el => {
        el.classList.add("sel");
        const p = m === sel && part && el.querySelector(`.cv-part[data-part="${part}"]`);
        if (p) { el.classList.add("parted"); p.classList.add("on"); } else if (m === sel) part = undefined;
      });
    } else document.querySelectorAll(`.cv-sec[data-si="${m.si}"]`).forEach(el => el.classList.add("sel"));
  }
  drawLogic();
  drawHandles();
}

/** Condition highlights, no lines: for the selected question and the one the pointer is over, a red outline + "IF" tag on the questions that decide it and a red outline + "THEN" tag on those it decides; "Show all conditions" adds calm dashed outlines for every rule. The tag sits just outside the box, wherever it covers no wording and no other box. */
function drawLogic() {
  document.querySelectorAll(".cv-chip, .cv-arrows").forEach(el => el.remove());
  drawColumns();
  document.getElementById("cvScroll")?.classList.toggle("show-all", showAllLogic); // (the rule dots: all of them, quietly)
  document.querySelectorAll(".cv-cas").forEach(el => el.classList.remove("cv-cas"));
  document.querySelectorAll(".cv-tr, .cv-de, .cv-atr, .cv-ade").forEach(el => el.classList.remove("cv-tr", "cv-de", "cv-atr", "cv-ade"));
  if (!laid || preview) return;
  const mark = new Map<string, { cls: string; chips: string[] }>(), put = (id: string, cls: string, chip?: string) => {
    const m = mark.get(id) ?? mark.set(id, { cls, chips: [] }).get(id)!;
    if (chip && !m.chips.includes(chip)) m.chips.push(chip);
  };
  const yesNo: Record<string, string> = { true: "Yes", false: "No" };
  const links = new Set<string>(); // "if-question>then-question": one arrow each
  for (const fid of [sel?.id, hoverId]) {
    const f = fid ? locate(t(), fid)?.field : undefined;
    if (!f) continue;
    for (const d of dependents(t(), f.id)) links.add(`${f.id}>${d.id}`);
    for (const src of new Set(rulesOf(f).map(r => r.field))) {
      links.add(`${src}>${f.id}`);
      const rs = rulesOf(f).filter(r => r.field === src), r0 = rs[0], v0 = String(r0.values[0] ?? "");
      const say = rs.length !== 1 || r0.values.length !== 1 ? "" : v0 === "" ? (r0.not ? " filled" : " empty") : ` ${r0.not ? "≠" : "="} ${yesNo[v0] ?? v0}`;
      put(src, "cv-tr", say && say.length <= 15 ? `IF${say}` : "IF");
    }
    for (const d of dependents(t(), f.id)) put(d.id, "cv-de", (d.requiredIf ?? []).some(r => r.field === f.id) ? "THEN required" : "THEN shown");
  }
  const me = sel?.id ? locate(t(), sel.id)?.field : undefined; // the selected question says what it is too (it keeps its own selection outline)
  if (me) {
    const deps = dependents(t(), me.id);
    if (deps.length) put(me.id, "", deps.length === 1 ? `IF → ${num(deps[0].id)}` : `IF → ${deps.length} questions`);
    if (rulesOf(me).length) put(me.id, "", (me.requiredIf ?? []).length ? "THEN required" : "THEN shown");
  }
  if (showAllLogic) for (const f of allFields(t())) {
    if (!rulesOf(f).length) continue;
    put(f.id, "cv-ade");
    for (const r of rulesOf(f)) { put(r.field, "cv-atr"); links.add(`${r.field}>${f.id}`); }
  }
  const tags: [HTMLElement, HTMLElement, HTMLElement, string][] = [];
  for (const [id, m] of mark) document.querySelectorAll<HTMLElement>(`.cv-q[data-id="${CSS.escape(id)}"]`).forEach(q => {
    const el = q.querySelector<HTMLElement>('.cv-part[data-part="box"]') ?? q; // the answer box; a question without one is outlined whole
    if (m.cls) el.classList.add(m.cls);
    for (const text of m.chips) {
      const c = h("span", { className: "cv-chip", "aria-hidden": "true" }, text);
      el.append(c);
      tags.push([el, c, q, id]);
    }
  });
  const placed: DOMRect[] = [], ifChip = new Map<string, DOMRect>(); // where each IF chip landed: the arrows start there
  for (const [el, c, q, id] of tags) {
    const r = el.getBoundingClientRect(), w = c.offsetWidth, ht = c.offsetHeight, page = el.closest(".cv-page");
    if (!page) continue;
    const words = [...page.querySelectorAll("svg text")].map(x => x.getBoundingClientRect()).filter(b => b.width);
    const avoid = words
      .concat([...page.querySelectorAll<HTMLElement>('.cv-part[data-part="box"]')].filter(x => x !== el && !x.contains(el)).map(x => x.getBoundingClientRect()), placed);
    const pg = page.getBoundingClientRect(), pane = document.getElementById("cvScroll")?.getBoundingClientRect(); // a tag stays inside the page, and in the visible pane
    const inside = (x: number, y: number) => x >= pg.left && x + w <= pg.right && y >= pg.top && y + ht <= pg.bottom && (!pane || (x >= pane.left && x + w <= pane.right));
    const hit = (x: number, y: number) => !inside(x, y) || avoid.some(b => x < b.right && x + w > b.left && y < b.bottom && y + ht > b.top);
    const slide = (y: number): [number, number][] => { const o: [number, number][] = []; for (let x = Math.min(r.right - w + 60, pg.right - w); x >= Math.max(r.left - 60, pg.left); x -= 6) o.push([x, y]); return o; }; // along the edge, right end first
    const qr = q.getBoundingClientRect(), isIf = c.textContent!.startsWith("IF"); // an IF chip sits at the left edge of its question, above the label's start
    const edge: [number, number][] = []; // an IF chip: at the question's left edge, else as near it as the wording allows
    if (isIf) for (let dx = 0; dx <= 140; dx += 6) edge.push([qr.left + dx, qr.top - ht + 1], [qr.left + dx, qr.top - ht - 3]);
    const spots: [number, number][] = [...edge, ...slide(r.top - ht + 1), [r.right + 3, r.top], [r.left - w - 3, r.top], ...slide(r.bottom - 1), ...slide(r.top - ht - 2), ...slide(r.bottom + 2)];
    const cost = ([x, y]: [number, number]) => avoid.reduce((n, b) => n + (words.includes(b) ? 50 : 1) * Math.max(0, Math.min(x + w, b.right) - Math.max(x, b.left)) * Math.max(0, Math.min(y + ht, b.bottom) - Math.max(y, b.top)), 0);
    const inPage = spots.filter(([x, y]) => inside(x, y)); // none free (a tight stack of boxes): the place that covers the least, still inside the page
    const [x, y] = spots.find(([x, y]) => !hit(x, y)) ?? (inPage.length ? inPage.reduce((a, b) => (cost(b) < cost(a) ? b : a)) : spots[0]);
    c.style.left = `${x - r.left}px`;
    c.style.top = `${y - r.top}px`;
    placed.push(new DOMRect(x, y, w, ht));
    if (isIf && !ifChip.has(id)) ifChip.set(id, placed[placed.length - 1]);
  }
  drawArrows(links, ifChip);
  drawCascade();
}

/** The drop-downs whose choices depend on another: a thin dashed line from the parent's box to each child's box (the editor only, never the PDF), and a soft highlight on the family of the selection. */
function drawCascade() {
  const scroll = document.getElementById("cvScroll"), pairs = allFields(t()).flatMap(c => (c.optionsBy ? [[c.optionsBy.field, c.id] as const] : []));
  if (!scroll || !pairs.length) return;
  const sr = scroll.getBoundingClientRect(), NSV = "http://www.w3.org/2000/svg";
  const X = (x: number) => x - sr.left + scroll.scrollLeft, Y = (y: number) => y - sr.top + scroll.scrollTop;
  const svg = document.createElementNS(NSV, "svg");
  svg.setAttribute("class", "cv-arrows cv-casc"); svg.setAttribute("aria-hidden", "true");
  svg.style.width = `${scroll.scrollWidth}px`; svg.style.height = `${scroll.scrollHeight}px`;
  const q = (id: string) => document.querySelector<HTMLElement>(`.cv-q[data-id="${CSS.escape(id)}"]`);
  for (const [from, to] of pairs) {
    const fq = q(from), tq = q(to);
    if (!fq || !tq) continue;
    if (sel?.id === from || sel?.id === to) { fq.classList.add("cv-cas"); tq.classList.add("cv-cas"); }
    const a = (fq.querySelector<HTMLElement>('.cv-part[data-part="box"]') ?? fq).getBoundingClientRect(), b = (tq.querySelector<HTMLElement>('.cv-part[data-part="box"]') ?? tq).getBoundingClientRect();
    const below = b.top >= a.bottom - 2, sx = X(below ? a.left + a.width / 2 : a.right), sy = Y(below ? a.bottom : a.top + a.height / 2), tx = X(below ? b.left + b.width / 2 : b.left), ty = Y(below ? b.top : b.top + b.height / 2);
    const path = document.createElementNS(NSV, "path");
    path.setAttribute("d", below ? `M${sx} ${sy}C${sx} ${(sy + ty) / 2},${tx} ${(sy + ty) / 2},${tx} ${ty}` : `M${sx} ${sy}C${sx + 24} ${sy},${tx - 24} ${ty},${tx} ${ty}`);
    path.setAttribute("class", "cv-cpath");
    svg.append(path);
  }
  scroll.append(svg);
}

/** Thin arrows (an SVG over the scrolling pages, so they follow zoom and scroll) from each IF question's chip to the top of every question it decides. */
function drawArrows(links: Set<string>, ifChip: Map<string, DOMRect>) {
  const scroll = document.getElementById("cvScroll");
  if (!scroll || !links.size) return;
  const sr = scroll.getBoundingClientRect(), NS = "http://www.w3.org/2000/svg";
  const X = (x: number) => x - sr.left + scroll.scrollLeft, Y = (y: number) => y - sr.top + scroll.scrollTop;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "cv-arrows");
  svg.setAttribute("aria-hidden", "true");
  svg.style.width = `${scroll.scrollWidth}px`;
  svg.style.height = `${scroll.scrollHeight}px`;
  svg.innerHTML = '<defs><marker id="cvArr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="rgb(204,0,0)"/></marker></defs>';
  for (const link of links) {
    const [from, to] = link.split(">"), q = (id: string) => document.querySelector<HTMLElement>(`.cv-q[data-id="${CSS.escape(id)}"]`);
    const fq = q(from), tq = q(to);
    if (!fq || !tq) continue;
    const a = fq.getBoundingClientRect(), b = (tq.querySelector<HTMLElement>('.cv-part[data-part="box"]') ?? tq).getBoundingClientRect(), chip = ifChip.get(from);
    const sx = X(chip ? chip.right : a.left), sy = Y(chip ? chip.top + chip.height / 2 : a.top - 7), tx = X(b.left + Math.min(b.width / 2, 40)), ty = Y(b.top);
    const lift = Math.abs(ty - sy) < 40 ? 22 : 0; // same row: arch over it; other rows: swing out and drop in from above
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", `M${sx} ${sy}C${sx + (tx - sx) * 0.4 + 20} ${sy - lift},${tx} ${ty - 14 - lift},${tx} ${ty - 1}`);
    path.setAttribute("class", "cv-arrow");
    path.setAttribute("marker-end", "url(#cvArr)");
    svg.append(path);
  }
  scroll.append(svg);
}

// ---- the selection's handles and toolbar
/** The box (PDF points) of a selected item, on the first page it is on. */
function buttonBox(btn: BtnTarget, si: number): Box | undefined {
  if (!laid) return undefined;
  if (btn.kind === "qr") {
    const rb = resolveQrButtons(laid.qr, laid.qrButtons).find(b => b.which === btn.which && !b.hidden);
    return rb ? { page: rb.page, x: rb.x, y: rb.y, w: rb.w, h: rb.h } : undefined;
  }
  const f = laid.fields.find(x => x.name === `__s${si + 1}_${btn.name.replace(/-/g, "_")}`), w = f?.widgets[0];
  if (!w) return undefined;
  const bw = w.border ? w.bw ?? 0 : 0;
  return { page: w.page, x: w.rect[0] + bw / 2, y: w.rect[1] + bw / 2, w: w.rect[2] - w.rect[0] - bw, h: w.rect[3] - w.rect[1] - bw };
}
const boxOf = (s: NonNullable<Sel>): Box | undefined => s.btn ? buttonBox(s.btn, s.si) : s.shape ? laid?.deco.find(x => x.id === s.shape) : s.block ? laid?.blocks.find(b => b.id === s.block) : s.logo ? laid?.logo : s.qr ? laid?.qrBox : s.text !== undefined ? laid?.texts.find(x => x.ti === s.text) : s.id ? laid?.questions.find(q => q.id === s.id) : laid?.sections.find(x => x.si === s.si);
/** The page overlay and box (PDF points) of the selection, on the first page it is on. */
function selectionBox() {
  if (!laid || !sel) return undefined;
  const box = boxOf(sel);
  const ov = box && document.querySelector<HTMLElement>(`.cv-page[data-page="${box.page}"] .cv-ov`);
  return box && ov ? { box, ov } : undefined;
}

type Edge = "e" | "w" | "s" | "n" | "ne" | "nw" | "se" | "sw" | "b" | "bs" | "l"; // right, left, bottom edge of the question; "b", "bs": the right end and the bottom of the answer box (its own length, its height); "l": the right edge of the label (the box beside it)
const BESIDE_GAP = 14.7; // layout.ts's gap between a label and a box set beside it
const GRID = (cw: number, k: number) => k * cw + (k - 1) * COLUMN_GAP; // width of k grid columns of width cw

// Studio-only lock (never exported): a locked question or section cannot be moved or resized here. Keyed by id / title.
// A question is locked by its key; a section by its title and, for the second section of a title, "Title #2" (the country files' section key), so
// sections with the same title do not share a lock and moving other sections does not lose it. Renaming a section here carries its lock.
const locked = new Set<string>();
const qLock = (id: string) => `q:${id}`;
const sLock = (si: number) => `s:${sectionKey(t(), si) ?? ""}`;
const lockKey = (s: NonNullable<Sel>) => (s.id ? qLock(s.id) : s.qr ? "qr" : s.text !== undefined ? `t:${s.text}` : sLock(s.si));
const isLocked = (s: Sel) => !!s && (s.shape ? !!shapeOf(s.shape)?.locked : locked.has(lockKey(s)));
function toggleLock(s: NonNullable<Sel>) {
  if (s.shape) return shapeSet(s.shape, { locked: shapeOf(s.shape)?.locked ? undefined : true }); // a page item's lock is part of the form (saved with it)
  const k = lockKey(s);
  if (!locked.delete(k)) locked.add(k);
  drawOutline();
  drawPages();
  refreshPanel(); // its "Locked" note
}

/** The answer box of the selected question (PDF points), if it has a box of its own. */
function answerRect(id: string, page: number) {
  const names = new Set(boxGroup(t(), id).map(g => g.id)), ws = (laid?.fields ?? []).filter(x => names.has(x.name)).flatMap(x => x.widgets.filter(w => w.page === page)); // (a box with lines: all its lines)
  if (!ws.length) return undefined;
  const x1 = Math.min(...ws.map(w => w.rect[0])), y1 = Math.min(...ws.map(w => w.rect[1])), x2 = Math.max(...ws.map(w => w.rect[2])), y2 = Math.max(...ws.map(w => w.rect[3]));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
/** The question that owns a question's width: a later line of a combined box ("lines") shares its first line's cols and box. */
const gridOf = (f: Field) => { const l = laid?.leaders[f.id]; return (l && locate(t(), l)?.field) || f; };
const hasBox = (f: Field) => f.kind === "text" || f.kind === "long" || f.kind === "date" || f.kind === "select";

// Plain words for the numbers the canvas shows (the toolbar at rest, and the label while dragging).
const widthSay = (n: number | string, of: number) => {
  const k = Number(n), name = k === of ? "whole row " : k * 2 === of ? "half the row " : k * 3 === of ? "a third of the row " : k * 4 === of ? "a quarter of the row " : "";
  return name ? `Width: ${name}(${n} of ${of} columns)` : `Width: ${n} of ${of} columns`;
};
const boxSay = (m: number, n: number | string, fills: boolean) => (fills ? "Answer box: full width" : `Answer box: ${m} of ${n} columns`);
const charsSay = (f: Field) => (f.max ? `Up to ${f.max} characters` : "No limit on characters");
const sectionWidthSay = (w: Section["width"], span?: number) => (span ? `Width: ${span} of 12 columns` : w === "half" ? "Width: half the page" : w === "full" ? "Width: the whole page" : "Width: automatic");
const SPANS: [string, number][] = [["Auto", 0], ["1/4", 3], ["1/3", 4], ["1/2", 6], ["2/3", 8], ["3/4", 9], ["Full", 12]];
/** A section's width as one choice: columns out of 12 (0: automatic). "half" is 6 and "full" 12. */
const secSpan = (s: Section) => s.span ?? (s.width === "half" ? 6 : s.width === "full" ? 12 : 0);
/** Set it: 6 and 12 keep the old words (so old forms and files read the same), the rest is a span; 0 is automatic. */
const setSecSpan = (s: Section, n: number) => { delete s.span; if (!n) delete s.width; else if (n === 6) s.width = "half"; else if (n === 12) s.width = "full"; else { delete s.width; s.span = n; } };
const heightSay = (min: number | undefined) => (min ? `Minimum height ${min} points` : "Height: fits its questions");

/** What the selection is now, as numbers in plain words. */
function statText(): string {
  if (!sel || sel.text !== undefined || sel.shape) return "";
  if (sel.btn) { const b = buttonBox(sel.btn, sel.si); return b ? `${Math.round(b.w)} × ${Math.round(b.h)} pt` : ""; }
  if (sel.qr) return "QR code section";
  const s = t().sections[sel.si];
  if (!sel.id) return `${sectionWidthSay(s.width, s.span)} · ${heightSay(s.min_height)}`;
  const f0 = locate(t(), sel.id)?.field, f = f0 && gridOf(f0), row = f && laid?.rows.find(r => r.ids.includes(f.id));
  if (!f) return "";
  const n = row?.cols[row.ids.indexOf(f.id)], of = row?.of ?? 12;
  return [widthSay(n ?? "?", of), ...(hasBox(f) ? [boxSay(f.box ?? 0, n ?? "?", !(f.box && n && f.box < n))] : []), ...(f.kind === "long" ? [`Height: ${f.height ?? 50} points`] : []), ...(f.beside ? [`Label beside a box ${Math.round(f.beside)} points wide`] : []), ...(f.kind === "text" || f.kind === "long" ? [charsSay(f)] : [])].join(" · ");
}

function drawHandles() {
  document.querySelectorAll(".cv-handle, .cv-float, .cv-quick, .cv-opt").forEach(el => el.remove());
  const dock = document.getElementById("cvSelBar")!;
  const over = dock.parentElement!;
  dock.replaceChildren();
  document.getElementById("cvStat")!.textContent = "";
  over.hidden = true;
  if (picking || preview) return;
  if (!sel && (headSel === "check" || headSel === "reset") && !off("form-header")) {
    const r = moveRects(0).find(x => x.part === headSel);
    const ov = r && document.querySelector<HTMLElement>('.cv-page[data-page="0"] .cv-ov');
    if (r && ov) {
      const compact = isCompactBox(r) ? " compact" : "", mx = r.x + r.w / 2, my = r.y + r.h / 2, rt = r.x + r.w, top = r.y + r.h;
      const addH = (edge: Edge, x: number, y: number, say: string) => { const el = hit(`cv-handle ${edge}${compact}`, x, y, 0, 0, { title: say, "aria-label": say }); el.onpointerdown = e => resizeHead(e, el, headSel as "check" | "reset", edge); ov.append(el); };
      addH("w", r.x, my, "Drag the left edge to set width"); addH("e", rt, my, "Drag the right edge to set width");
      addH("n", mx, top, "Drag the top edge to set height"); addH("s", mx, r.y, "Drag the bottom edge to set height");
      addH("nw", r.x, top, "Drag corner to resize"); addH("ne", rt, top, "Drag corner to resize");
      addH("sw", r.x, r.y, "Drag corner to resize"); addH("se", rt, r.y, "Drag corner to resize");
    }
    return;
  }
  const at = selectionBox();
  if (!at) return;
  const { box, ov } = at;
  if (extra().length) { document.getElementById("cvStat")!.textContent = `${members().length} items selected`; dock.replaceChildren(multiBar()); over.hidden = false; return; } // a group: no handles, one toolbar
  if (sel!.btn) {
    const b = sel!.btn, compact = isCompactBox(box) ? " compact" : "", mx = box.x + box.w / 2, my = box.y + box.h / 2, rt = box.x + box.w, top = box.y + box.h;
    const addH = (edge: Edge, x: number, y: number, say: string) => { const el = hit(`cv-handle ${edge}${compact}`, x, y, 0, 0, { title: say, "aria-label": say }); el.onpointerdown = e => resizeButton(e, el, b, sel!.si, edge); ov.append(el); };
    addH("w", box.x, my, "Drag the left edge to set width"); addH("e", rt, my, "Drag the right edge to set width");
    addH("n", mx, top, "Drag the top edge to set height"); addH("s", mx, box.y, "Drag the bottom edge to set height");
    addH("nw", box.x, top, "Drag corner to resize"); addH("ne", rt, top, "Drag corner to resize");
    addH("sw", box.x, box.y, "Drag corner to resize"); addH("se", rt, box.y, "Drag corner to resize");
    dock.replaceChildren(toolbar()); over.hidden = false; return;
  }
  if (sel!.block || sel!.logo) { dock.replaceChildren(designBar()); over.hidden = false; return; } // a block or the logo has a toolbar, no handles
  if (sel!.qr) {
    if (!isLocked(sel)) {
      const mx = box.x + box.w / 2, my = box.y + box.h / 2, r = box.x + box.w, top = box.y + box.h;
      const at = (edge: Edge, x: number, y: number, say: string) => { const el = hit(`cv-handle ${edge}`, x, y, 0, 0, { title: say, "aria-label": say }); el.onpointerdown = e => resize(e, el, edge); ov.append(el); };
      at("w", box.x, my, "Drag the left edge to set width"); at("e", r, my, "Drag the right edge to set width");
      at("n", mx, top, "Drag the top edge to set height"); at("s", mx, box.y, "Drag the bottom edge to set height");
      at("nw", box.x, top, "Drag the corner to set the width and height"); at("ne", r, top, "Drag the corner to set the width and height");
      at("sw", box.x, box.y, "Drag the corner to set the width and height"); at("se", r, box.y, "Drag the corner to set the width and height");
    }
    dock.replaceChildren(toolbar()); over.hidden = false; return;
  }
  if (sel!.shape) { shapeHandles(box, ov); dock.replaceChildren(shapeBar()); over.hidden = false; return; } // a page item: 8 handles (2 end points for a line) unless locked
  const f = sel!.id ? locate(t(), sel!.id)?.field : undefined;
  const free = !isLocked(sel); // a locked item shows its box but no handles
  const cardCls = isCard(sel!) ? " sec-handle" : "";
  const compactCls = !isCard(sel!) && isCompactBox(box) ? " compact" : "";
  const handle = (edge: Edge, label: string) => {
    const a = edge === "b" || edge === "bs" ? answerRect(sel!.id!, box.page) : undefined, lb = edge === "l" ? partRects(box as never, f!).lb : undefined;
    const x = edge === "e" ? box.x + box.w : edge === "w" ? box.x : edge === "b" ? (a?.x ?? 0) + (a?.w ?? 0) : edge === "bs" ? (a?.x ?? 0) + (a?.w ?? 0) / 2 : edge === "l" ? (lb?.x ?? 0) + (lb?.w ?? 0) : box.x + box.w / 2;
    const y = edge === "e" || edge === "w" ? box.y + box.h / 2 : edge === "b" ? (a ? a.y + a.h * (part === "box" ? 0.5 : 0.2) : box.y) : edge === "bs" ? a?.y ?? box.y : edge === "l" ? (lb?.y ?? 0) + (lb?.h ?? 0) / 2 : box.y;
    const el = hit(`cv-handle ${edge}${cardCls}${compactCls}`, x, y, 0, 0, { title: label, "aria-label": label }); // sized in CSS: the same at any zoom
    el.onpointerdown = e => resize(e, el, edge);
    if (edge === "b" && part !== "box") el.classList.add("lo"); // beside the question's own right-edge handle: low and a little inside, so the two can be told apart
    ov.append(el);
  };
  if (isFixed(t())) { // placed by hand: every side and corner of a paragraph box, a text item or a section; the sides of a one-line question (its height is fixed); the label / box split of a question with its label beside its box
    if (free) {
      const tall = !f || f.kind === "long" || hasBox(f), at = (edge: Edge, x: number, y: number, say: string) => { const el = hit(`cv-handle ${edge}${cardCls}${compactCls}`, x, y, 0, 0, { title: say, "aria-label": say }); el.onpointerdown = e => resize(e, el, edge); ov.append(el); };
      const mx = box.x + box.w / 2, my = box.y + box.h / 2, r = box.x + box.w, top = box.y + box.h;
      at("w", box.x, my, "Drag the left edge to set the width"); at("e", r, my, "Drag the right edge to set the width");
      if (tall) {
        at("n", mx, top, "Drag the top edge to set the height"); at("s", mx, box.y, "Drag the bottom edge to set the height");
        at("nw", box.x, top, "Drag the corner to set the width and height"); at("ne", r, top, "Drag the corner to set the width and height");
        at("sw", box.x, box.y, "Drag the corner to set the width and height"); at("se", r, box.y, "Drag the corner to set the width and height");
      }
      const a = f && hasBox(f) && !f.at?.after && !f.at?.below ? answerRect(f.id, box.page) : undefined;
      if (a && shouldShowLabelSplitHandle(f!, box.x, a.x)) at("l", a.x, a.y + a.h / 2, "Drag to set how wide the label is (the answer box keeps its right end)");
      if (f && (f.kind === "radio" || f.kind === "checks")) {
        for (const opt of optionRects(t(), laid!, f, sel!.si)) {
          const opEl = hit("cv-opt", opt.x, opt.y, opt.w, opt.h, { "data-opt": String(opt.index), title: `Choice ${opt.index + 1} (${opt.label}): drag to move independently`, "aria-label": `Move choice ${opt.index + 1}: ${opt.label}` });
          opEl.onpointerdown = e => dragOption(e, opEl, f.id, opt);
          ov.append(opEl);
        }
      }
    }
  } else if (f) {
    if (!laid!.rows.some(r => r.ids.includes(gridOf(f).id))) { /* not in a row of the grid (the header's date): its size is the form's, no handles */ }
    else if (free && part === "box") {
      if (answerRect(f.id, box.page)) handle("b", "Drag the right edge to set how long the answer box is (the question keeps its width)");
      if (f.kind === "long" && answerRect(f.id, box.page)) handle("bs", "Drag the bottom edge to set the box's height");
    } else if (free && part === "label") {
      if (f.label.trim().length > 0 && (f.kind === "text" || f.kind === "date" || f.kind === "select") && answerRect(f.id, box.page) && !off("beside")) handle("l", "Drag to put the label beside an answer box of 1 to 12 columns (snaps to the 12-column grid)");
    } else if (free) {
      handle("w", "Drag the left edge to set the question's width (snaps to the 12-column grid)");
      handle("e", "Drag the right edge to set the question's width (snaps to the 12-column grid)");
      if (f.kind === "long") handle("s", "Drag to set the box's height");
      if (hasBox(f) && answerRect(f.id, box.page)) handle("b", "Drag to set how long the answer box is (the question keeps its width)"); // also here, so the box length is found without selecting the box first
    }
  } else if (free) {
    if (!t().sections[sel!.si]?.signoff) { // signature blocks stay full width
      handle("w", "Drag the left edge to set the section width (snaps to the 12-column grid)");
      handle("e", "Drag the right edge to set the section width (snaps to the 12-column grid)");
    }
    if (laid!.sections.filter(x => x.si === sel!.si).length === 1) handle("s", "Drag to make the section taller (blank space at the bottom)"); // a section split over pages has no one bottom edge
  }
  if (f) { // the quick actions, soft and small, at the outline's lower right corner (never in the PDF: they are in the page overlay)
    const q = hit("cv-quick", box.x + box.w, box.y, 0, 0, {}), b = (label: string, title: string, dir: "beside" | "below") => h("button", { type: "button", title, onclick: () => quickAdd(dir) }, label);
    q.onpointerdown = e => e.stopPropagation();
    q.append(b("+ Field beside", "Add a question on the same line, right after this one (Alt+Right)", "beside"), b("+ Row below", "Add a question on a new line under this one (Alt+Enter)", "below"));
    ov.append(q);
  }
  dock.replaceChildren(toolbar());
  over.hidden = false;
}

/** The toolbar of a selected block or of the logo. */
function designBar() {
  const b = sel!.block ? blockAt(sel!.block)?.block : undefined;
  document.getElementById("cvStat")!.textContent = sel!.logo ? "Header logo" : b ? blockName(b) : "";
  const btn = (label: string, title: string, onclick: () => void, extra: Record<string, unknown> = {}) => h("button", { type: "button", title, onclick, ...extra }, label);
  const bar = h("div", { className: "cv-float" }, ...(sel!.logo
    ? [btn("Replace", "Choose another picture", () => chooseImages(false, files => void setLogo(files[0]))), btn("Remove", "Remove the logo", deleteSelection, { className: "danger" })]
    : [btn("Duplicate", "Duplicate (Ctrl/Cmd+D)", duplicate), btn("Up", "Move earlier (Alt+Up)", () => nudge(-1)), btn("Down", "Move later (Alt+Down)", () => nudge(1)), btn("Delete", "Delete (Delete key)", deleteSelection, { className: "danger" })]));
  bar.onpointerdown = e => e.stopPropagation();
  return bar;
}

/** The selection's toolbar (docked above the pages). */
function toolbar() {
  const f = sel!.id ? locate(t(), sel!.id)?.field : undefined, s = t().sections[sel!.si], free = !isLocked(sel);
  document.getElementById("cvStat")!.textContent = statText(); // beside the zoom, so the dock keeps to one line
  const btn = (label: string, title: string, onclick: () => void, extra: Record<string, unknown> = {}) => h("button", { type: "button", title, onclick, ...extra }, label);
  const lockBtn = btn(free ? "Lock" : "Unlock", free ? "Lock: stop it being moved or resized in the Studio (not saved in the form)" : "Unlock it", () => toggleLock(sel!), { "aria-pressed": String(!free) });
  const num = (label: string, value: string, placeholder: string, set: (n: number) => void, extra: Record<string, string> = {}, shown = label) =>
    h("label", { className: "cv-tf" }, shown, h("input", { type: "number", value, placeholder, "aria-label": label, ...extra, onchange: (e: Event) => set(parseInt((e.target as HTMLInputElement).value, 10)) }));
  const parts: Node[] = [], fixed = isFixed(t()); // placed by hand: the grid's Width / Box (and a section's Width / Min height) do nothing, so they are not offered
  if (sel!.btn) {
    parts.push(btn(sel!.btn.kind === "qr" ? "Hide" : "Remove", sel!.btn.kind === "qr" ? "Hide button" : "Remove button", deleteSelection, { className: "danger" }));
  } else if (sel!.qr || sel!.text !== undefined) { // printed words, the QR code section
    parts.push(...(sel!.text !== undefined ? [btn("Duplicate", "Duplicate (Ctrl/Cmd+D)", duplicate)] : []), lockBtn, btn("Delete", "Delete (Delete key)", deleteSelection, { className: "danger" }));
  } else if (f) {
    const g = gridOf(f), row = laid?.rows.find(r => r.ids.includes(g.id)), of = row?.of ?? 12, n = row?.cols[row.ids.indexOf(g.id)] ?? of;
    parts.push(
      ...(fixed ? [] : [h("label", { className: "cv-tf" }, "Width", h("select", { "aria-label": "Width", disabled: !free, onchange: (e: Event) => { const v = parseInt((e.target as HTMLSelectElement).value, 10); edit(() => { if (v) g.cols = v; else delete g.cols; }); } },
        h("option", { value: "0", selected: !g.cols }, "Auto"), ...Array.from({ length: of }, (_, i) => h("option", { value: String(i + 1), selected: g.cols === i + 1 }, `${i + 1} of ${of}`))))]),
      ...(hasBox(f) && !fixed ? [h("label", { className: "cv-tf" }, "Box", h("select", { "aria-label": "Answer box length", disabled: !free, onchange: (e: Event) => { const v = parseInt((e.target as HTMLSelectElement).value, 10); edit(() => { if (v) g.box = v; else delete g.box; }); } },
        h("option", { value: "0", selected: !g.box }, "Full width"), ...Array.from({ length: Math.max(0, n - 1) }, (_, i) => h("option", { value: String(i + 1), selected: g.box === i + 1 }, `${i + 1} of ${n} columns`))))] : []),
      ...(f.kind === "text" || f.kind === "long" ? [num("Most characters", f.max ? String(f.max) : "", "no limit", v => edit(() => { if (v > 0) f.max = v; else delete f.max; }), { min: "1" }, "Max chars")] : []),
      btn("Condition", "Click, on the page, the question that decides this", () => startPick(f.id)),
      btn("Required", "Required: always", () => edit(() => { if (f.required) delete f.required; else { f.required = true; delete f.requiredIf; } }), { "aria-pressed": String(!!f.required), className: "req" }),
      btn("Duplicate", "Duplicate (Ctrl/Cmd+D)", duplicate), lockBtn,
      ...(linesAct(f.id) ? [btn(linesAct(f.id)!.short, linesAct(f.id)!.label, linesAct(f.id)!.run, no("question-lines"))] : []),
      ...joinActs(f.id).map(j => btn(j.short, j.label, j.run, no("question-lines"))),
      btn("Up", "Move earlier (Alt+Up)", () => free && nudge(-1)), btn("Down", "Move later (Alt+Down)", () => free && nudge(1)),
      btn("Delete", "Delete (Delete key)", deleteSelection, { className: "danger" }));
  } else {
    parts.push(
      ...(fixed ? [] : [h("label", { className: "cv-tf" }, "Width", h("select", { "aria-label": "Section width", disabled: !free || !!s.signoff, onchange: (e: Event) => { const v = Number((e.target as HTMLSelectElement).value); edit(() => setSecSpan(s, v)); } },
        ...Array.from({ length: 11 }, (_, i) => i + 2).map(n => h("option", { value: String(n === 2 ? 0 : n), selected: secSpan(s) === (n === 2 ? 0 : n) }, n === 2 ? "Auto" : n === 12 ? "Full" : `${n} of 12`)))),
      num("Minimum height", s.min_height ? String(s.min_height) : "", "fits", v => edit(() => { const m = minHeightFor(v, contentHeight(sel!.si) ?? 0); if (m) s.min_height = m; else delete s.min_height; }), { step: "5", min: "0" }, "Min height")]),
      h("label", { className: "cv-tf" }, "Title", h("input", { type: "text", value: s.title, "aria-label": "Section title", maxLength: SECTION_MAX.title, ...no("section-title"), onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (v !== s.title) renameSection(s, v); } })),
      btn("Duplicate", "Duplicate (Ctrl/Cmd+D)", duplicate, no("section-new")), lockBtn,
      btn("Up", "Move earlier (Alt+Up)", () => free && nudge(-1), no("section-order")), btn("Down", "Move later (Alt+Down)", () => free && nudge(1), no("section-order")),
      btn("Delete", "Delete section", deleteSelection, { className: "danger", ...no("section-delete") }));
  }
  const bar = h("div", { className: "cv-float" }, ...parts);
  bar.onpointerdown = e => e.stopPropagation();
  return bar;
}

/** A new title for a section (carries its lock). */
function renameSection(s: Section, title: string) {
  const si = t().sections.indexOf(s), lockedBefore = locked.delete(sLock(si));
  edit(() => { s.title = title; });
  if (lockedBefore) { locked.add(sLock(si)); drawOutline(); drawPages(); }
}

/** A section's height with its min_height taken away (what its questions need), or undefined if it is not on the page. */
function contentHeight(si: number) {
  const { min_height: _, ...bare } = t().sections[si];
  const copy = { ...t(), sections: t().sections.map((x, i) => (i === si ? bare : x)) };
  return layout(copy).sections.find(x => x.si === si)?.h;
}

/** Dragging a handle: a question's width in grid columns, its answer box's length, a paragraph box's height, a section's half / full width and height. */
function resize(e: PointerEvent, el: HTMLElement, edge: Edge) {
  e.preventDefault();
  e.stopPropagation();
  if (isFixed(t()) || sel!.shape) return fixedResize(e, el, edge);
  const at = selectionBox()!, { box, ov } = at, page = ov.parentElement!;
  const f = sel!.id ? gridOf(locate(t(), sel!.id)!.field) : undefined, s = t().sections[sel!.si];
  const scale = () => page.getBoundingClientRect().width / W;
  const first = (edge === "b" || edge === "bs" || edge === "l") && f ? answerRect(f.id, box.page) ?? box : box; // the part being dragged
  const ghost = hit("cv-ghostbox", first.x, first.y, first.w, first.h, {}), tag = h("span", { className: "cv-tag" });
  ghost.append(tag);
  ov.append(ghost);
  const place = (x: number, y: number, w: number, hh: number, say: string) => {
    Object.assign(ghost.style, { left: pct(x, W), top: pct(H - y - hh, H), width: pct(w, W), height: pct(hh, H) });
    tag.textContent = say;
  };
  // what other boxes on this page line up with (the dragged question itself is left out)
  const others = laid!.questions.filter(q => q.page === box.page && q.id !== sel!.id), secs = laid!.sections.filter(x => x.page === box.page);
  const guide = targets(others, secs);
  const lines = (xs: number[], ys: number[]) => showGuides(box.page, xs, ys);

  // the grid of the question's row: columns from the section's inner left edge to the section's inner right edge
  const row = f && laid!.rows.find(r => r.ids.includes(f.id));
  const sec = laid!.sections.find(x => x.si === sel!.si && x.page === box.page)!;
  const secPad = styleOf(t(), t().sections[sel!.si]).pad;
  const innerLeft = sec.x + secPad, of = row?.of ?? 12;
  const colW = (sec.x + sec.w - secPad - innerLeft - (of - 1) * COLUMN_GAP) / of;
  const rowLeft = innerLeft;
  if (f && (edge === "e" || edge === "w")) ov.append(...Array.from({ length: of }, (_, i) => hit("cv-col", rowLeft + i * (colW + COLUMN_GAP), sec.y, colW, sec.h, {})));
  const contentH = () => contentHeight(sel!.si) ?? box.h;
  const rowIdx = row ? row.ids.indexOf(f!.id) : -1;
  const cellN = row ? row.cols[rowIdx] : of;
  const curStart = row?.starts ? row.starts[rowIdx] : Math.max(0, Math.min(of - cellN, Math.round((box.x - innerLeft) / (colW + COLUMN_GAP))));
  const prevEnd = row && rowIdx > 0 ? (row.starts ? row.starts[rowIdx - 1] : 0) + row.cols[rowIdx - 1] - 1 : -1;
  const minStart = rowIdx > 0 ? (row?.starts ? prevEnd + 1 : curStart - (f?.colsOffset ?? 0)) : 0;
  const maxSay = f && (f.kind === "text" || f.kind === "long") ? ` · ${charsSay(f)}` : "";

  let result: () => void = () => {};
  const x0 = e.clientX, y0 = e.clientY;
  track(e, el, ev => {
    const dx = (ev.clientX - x0) / scale(), dy = (ev.clientY - y0) / scale();
    if (f && edge === "w") {
      const leftEdges = Array.from({ length: of }, (_, i) => innerLeft + i * (colW + COLUMN_GAP));
      const wantedCol = pickEdge(leftEdges, box.x + dx, guide.xs);
      const res = computeFlowingWestResize({ curStart, cellN, minStart, wantedStart: wantedCol, rowBaseOffset: f.colsOffset ?? 0 });
      const newX = innerLeft + res.newStart * (colW + COLUMN_GAP), newW = GRID(colW, res.newCols);
      place(newX, box.y, newW, box.h, `${widthSay(res.newCols, of)}${maxSay}`);
      lines([newX].filter(x => alignedWith(x, guide.xs) !== undefined), []);
      result = () => edit(() => {
        f.cols = res.newCols;
        if (res.newOffset > 0) f.colsOffset = res.newOffset; else delete f.colsOffset;
        delete f.align;
      });
    } else if (f && edge === "e") {
      const edges = Array.from({ length: of }, (_, i) => box.x + GRID(colW, i + 1)); // where the right edge would be for 1..of columns
      const wanted = pickEdge(edges, box.x + box.w + dx, guide.xs) + 1;
      const free = row?.max?.[rowIdx] ?? cellN; // the most columns the neighbours leave it
      const n = Math.max(1, Math.min(wanted, Math.max(free, cellN)));
      const wide = row && row.ids.filter(i => i !== f.id).sort((a, b) => row.cols[row.ids.indexOf(b)] - row.cols[row.ids.indexOf(a)])[0], next = wide ? locate(t(), wide)?.field : undefined;
      place(box.x, box.y, GRID(colW, n), box.h, wanted > n ? `Row is full: make ${next ? `"${next.label}"` : "the other question"} narrower first (${n} of ${of} columns)` : `${widthSay(n, of)}${maxSay}`);
      lines([box.x + GRID(colW, n)].filter(x => alignedWith(x, guide.xs) !== undefined), []);
      result = () => edit(() => { f.cols = n; });
    } else if (f && edge === "l") { // the label with the box beside it: `beside` is the box's width in points, one of 1..N columns of the question's cell
      const a = answerRect(f.id, box.page)!, cw = (box.w - (cellN - 1) * COLUMN_GAP) / cellN, left = a.x + (f.beside ? 0 : BESIDE_GAP), room = box.x + box.w - left;
      const lens = Array.from({ length: cellN }, (_, i) => Math.min(GRID(cw, i + 1), room));
      const m = pickEdge(lens.map(l => left + l), a.x + a.w + dx, guide.xs) + 1, wide = Math.round(lens[m - 1] * 10) / 10;
      place(left, a.y, lens[m - 1], a.h, `Label beside a box: ${m} of ${cellN} columns`);
      lines([left + lens[m - 1]].filter(x => alignedWith(x, guide.xs) !== undefined), []);
      result = () => edit(() => { f.beside = wide; });
    } else if (f && edge === "b") {
      const a = answerRect(f.id, box.page)!, cw = (box.w - (cellN - 1) * COLUMN_GAP) / cellN, room = box.x + box.w - a.x; // how long the box may be
      const lens = Array.from({ length: cellN }, (_, i) => Math.min(GRID(cw, i + 1), room));
      const m = pickEdge(lens.map(l => a.x + l), a.x + a.w + dx, guide.xs) + 1, fills = GRID(cw, m) >= room - 0.01;
      place(a.x, a.y, lens[m - 1], a.h, `${boxSay(m, cellN, fills)}${maxSay}`);
      lines([a.x + lens[m - 1]].filter(x => alignedWith(x, guide.xs) !== undefined), []);
      result = () => edit(() => { if (fills) delete f.box; else f.box = m; });
    } else if (!f && edge === "s") {
      const wanted = snap(Math.max(box.h + dy, BAND + 5) + box.y, guide.ys.filter(y => y < box.y), SNAP) - box.y, min = minHeightFor(wanted, contentH());
      place(box.x, box.y + box.h - (min ?? contentH()), box.w, min ?? contentH(), heightSay(min));
      lines([], [box.y + box.h - (min ?? contentH())].filter(y => alignedWith(y, guide.ys) !== undefined));
      result = () => edit(() => { if (min) s.min_height = min; else delete s.min_height; });
    } else if (f && (edge === "s" || edge === "bs")) {
      const base = f.height || 50, hh = Math.round(Math.max(20, Math.min(600, base + dy))), a = edge === "bs" ? answerRect(f.id, box.page)! : box;
      const tall = a.h - base + hh; // the top stays; the box (and any extra room the layout gave it) grows from it
      place(a.x, a.y + a.h - tall, a.w, tall, `Height: ${hh} points`);
      result = () => edit(() => { if (hh === 50) delete f.height; else f.height = hh; });
    } else {
      // a section: its edge snaps to the 12-column grid of the page (a signature block stays full width)
      const pitch = (W - 2 * M + styleOf(t()).gap) / 12, sign = edge === "e" ? 1 : -1;
      const n = s.signoff ? 12 : Math.max(3, Math.min(12, Math.round((box.w + sign * dx + styleOf(t()).gap) / pitch)));
      const left = edge === "e" ? box.x : box.x + box.w - (n * pitch - styleOf(t()).gap);
      place(n === 12 ? M : left, box.y, n * pitch - styleOf(t()).gap, box.h, n === 12 ? sectionWidthSay("full") : sectionWidthSay(undefined, n));
      lines(Array.from({ length: 13 }, (_, i) => M + i * pitch - (i ? styleOf(t()).gap : 0)), []);
      result = () => edit(() => setSecSpan(s, n));
    }
  }, ok => {
    ov.querySelectorAll(".cv-ghostbox, .cv-col").forEach(x => x.remove());
    showGuides(box.page, [], []);
    if (ok) result();
  });
}

// ---- a form placed by hand (every section has a frame): moving and resizing write the frame / the spot and the page is laid out again.
const half = (v: number) => Math.round(v * 2) / 2;
/** What a moved or resized item on `page` can line up with (any form): every other question, printed text, page item and section on the page, the QR code section, and the page margins and middle. `skip`: the item itself
 *  (a section: its own questions too, which move with it). */
function pageTargets(page: number, skip: { id?: string; si?: number; ti?: number; shape?: string; qr?: boolean }, group: NonNullable<Sel>[] = []) {
  const L = laid!, ids = new Set([skip.id, ...group.map(m => m.id)]), sis = new Set([skip.si, ...group.filter(isCard).map(m => m.si)]), tis = new Set([skip.ti, ...group.map(m => m.text)]), shapes = new Set([skip.shape, ...group.map(m => m.shape)]), qr = skip.qr || group.some(m => m.qr);
  const boxes: Box[] = [...L.questions.filter(q => q.page === page && !ids.has(q.id) && !sis.has(q.si)), ...L.texts.filter(x => x.page === page && !tis.has(x.ti)),
    ...L.deco.filter(d => d.page === page && !d.hidden && !shapes.has(d.id)), ...(L.qrBox && L.qrBox.page === page && !qr ? [L.qrBox] : [])];
  const g = targets(boxes, L.sections.filter(x => x.page === page && !sis.has(x.si)));
  g.xs.push(M, W / 2, W - M); g.ys.push(M, H / 2, H - M);
  return g;
}
const skipOf = (w: { kind: string; id?: string; si?: number; ti?: number }) => (w.kind === "field" ? { id: w.id } : w.kind === "section" ? { si: w.si } : w.kind === "text" ? { ti: w.ti } : w.kind === "shape" ? { shape: w.id } : { qr: true });
const selOf = (w: Dragged): NonNullable<Sel> => (w.kind === "field" ? { si: locate(t(), w.id)?.si ?? 0, id: w.id } : w.kind === "section" ? { si: w.si } : w.kind === "text" ? { si: 0, text: w.ti } : w.kind === "shape" ? { si: 0, shape: w.id } : { si: 0, qr: true });
/** What a group move or nudge moves: the placeable members that are not locked. A question whose card is moving too is left out (it goes with the card). */
const movers = () => resolveGroupMovers(members(), isLocked, isCard).movers;
/** Moves a question inside its section, or a section on the page (also onto another page). A click without a drag only selects. When it is one of a group selection, the whole group moves by the same amount (on the page it was dragged on). */
function fixedDrag(e: PointerEvent, el: HTMLElement, what: { kind: "field"; id: string } | { kind: "section"; si: number } | { kind: "text"; ti: number } | { kind: "shape"; id: string } | { kind: "qr" }, click: () => void) {
  e.preventDefault();
  e.stopPropagation();
  const q = what.kind === "field" ? locate(t(), what.id) : undefined, si = q ? q.si : what.kind === "text" || what.kind === "shape" || what.kind === "qr" ? 0 : (what as { si: number }).si;
  const box: Box | undefined = what.kind === "qr" ? laid!.qrBox : what.kind === "shape" ? laid!.deco.find(x => x.id === what.id) : what.kind === "field" ? laid!.questions.find(x => x.id === what.id) : what.kind === "text" ? laid!.texts.find(x => x.ti === what.ti) : laid!.sections.find(x => x.si === si);
  const ov = box && document.querySelector<HTMLElement>(`.cv-page[data-page="${box.page}"] .cv-ov`);
  if (!box || !ov) return click();
  const stuck = what.kind === "qr" ? locked.has("qr") : what.kind === "shape" ? !!shapeOf(what.id)?.locked : what.kind === "field" ? locked.has(qLock(what.id)) : what.kind === "text" ? locked.has(`t:${what.ti}`) : locked.has(sLock(si));
  const inGroup = extra().length > 0 && members().some(m => selKey(m) === selKey(selOf(what)));
  const grp = inGroup ? movers() : undefined; // a group is dragged by any one of its members
  const here = (grp ?? []).flatMap(m => boxOf(m) ?? []).filter(b => b.page === box.page);
  const xs = grp && here.length ? here : [box];
  const x1 = Math.min(...xs.map(b => b.x)), y1 = Math.min(...xs.map(b => b.y));
  const gb: Box = grp ? { ...box, x: x1, y: y1, w: Math.max(...xs.map(b => b.x + b.w)) - x1, h: Math.max(...xs.map(b => b.y + b.h)) - y1 } : box; // (the box the snapping and the ghost use: the group's)
  const start = pointAt(e) ?? { page: box.page, x: box.x, y: box.y + box.h }, gx = start.x - gb.x, gy = gb.y + gb.h - start.y; // where inside the box it was grabbed
  let ghost: HTMLElement | undefined, end = start, moved = false, blockedDrag = false;
  const card = q ? laid!.sections.find(x => x.si === si && x.page === box.page) : undefined; // (a question's own card: its 12 inner columns show and snap too)
  track(e, el, ev => {
    if (grp) {
      if (!grp.length) {
        if (!blockedDrag && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) >= 5) {
          blockedDrag = true;
          toast("All selected items are locked. Unlock them to move.");
        }
        return;
      }
    } else if (stuck) return;
    if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
    moved = true;
    const at = pointAt(ev);
    if (at && (!grp || at.page === box.page)) end = at;
    const cardHere = end.page === box.page ? card : undefined;
    setCols({ page: end.page, card: cardHere });
    if (ev.altKey || ev.metaKey) showGuides(0, [], []); // Alt or Cmd held: no snapping
    else { // pulled onto the edges and centres of the other items on the page; dotted lines show what it lines up with
      const g = pageTargets(end.page, grp && stuck ? {} : skipOf(what), grp);
      g.xs.push(...columnEdges(styleOf(t()).gap, cardHere)); // (column edges too, besides the neighbours')
      const r = snapBox({ x: end.x - gx, y: end.y + gy - gb.h, w: gb.w, h: gb.h }, g);
      end = { ...end, x: end.x + r.dx, y: end.y + r.dy };
      showGuides(end.page, r.xs, r.ys);
    }
    const there = document.querySelector<HTMLElement>(`.cv-page[data-page="${end.page}"] .cv-ov`) ?? ov;
    if (ghost?.parentElement !== there) { ghost?.remove(); ghost = there.appendChild(hit("cv-ghostbox", 0, 0, gb.w, gb.h, {})); }
    Object.assign(ghost.style, { left: pct(end.x - gx, W), top: pct(H - (end.y + gy), H) });
    autoScroll(ev);
  }, ok => {
    ghost?.remove();
    showGuides(0, [], []);
    setCols(undefined);
    if (!ok || blockedDrag) return;
    if (!moved) return click();
    if (!grp && stuck) return;
    if (grp) { if (!grp.length) return; const dx = half(end.x - gx - gb.x), dyUp = half(end.y + gy - (gb.y + gb.h)); return edit(f => { for (const m of grp) moveBy(f, m, dx, dyUp, true); }); }
    edit(f => {
      if (what.kind === "shape") { const it = f.shapes!.find(x => x.id === what.id)!; Object.assign(it.frame, { page: end.page, x: half(Math.max(0, Math.min(W - it.frame.w, end.x - gx))), y: half(Math.max(it.frame.h, Math.min(H, end.y + gy))) }); fixShape(f, it.id); return; }
      if (what.kind === "qr") { const fr = f.qrBlock!, q = qrFrame(fr)!, to = { page: end.page, x: half(Math.max(0, Math.min(W - q.w, end.x - gx))), y: half(Math.max(q.h, Math.min(H, end.y + gy))), w: q.w, h: q.h }; warnQrOver(to); Object.assign(fr, to); return; }
      if (what.kind === "text") { Object.assign(f.texts![what.ti].frame, { page: end.page, x: half(end.x - gx), y: half(end.y + gy) }); return; }
      if (what.kind === "section") { const fr = f.sections[si].frame!; Object.assign(fr, { page: end.page, x: half(end.x - gx), y: half(end.y + gy) }); return; }
      const fr = f.sections[si].frame!, at = locate(f, what.id)!.field.at!, ox = at.x, oy = at.y;
      if (end.page === box.page) { at.x = half(at.x + end.x - start.x); at.y = half(at.y - (end.y - start.y)); }
      else { at.x = half(end.x - gx - fr.x); at.y = half(fr.y - (end.y + gy)); } // dropped on another page: the question stays in its section, so only a section on that page can hold it there
      for (const g of boxGroup(f, what.id).slice(1)) if (g.at) { g.at.x += at.x - ox; g.at.y += at.y - oy; } // (the lines of its box move with it)
    });
  });
}
/** The right / left / top / bottom edge, a corner, or the label's split from the answer box, dragged on a form placed by hand. Writes the frame (points, half-point steps). */
function fixedResize(e: PointerEvent, el: HTMLElement, edge: Edge) {
  const { box, ov } = selectionBox()!, page = ov.parentElement!, scale = () => page.getBoundingClientRect().width / W;
  const q = sel!.id ? locate(t(), sel!.id)?.field : undefined, sized = !q || hasBox(q), oneLine = !!q && q.kind !== "long" && hasBox(q), cur = q?.at?.h ?? (q?.kind === "long" ? 50 : 10); // sized: has a height of its own; a one-line box is 10 pt unless set, 9 at least (7 pt text + 2)
  const a = edge === "l" && q ? answerRect(q.id, box.page) : undefined; // the answer box beside its label
  const first = a ?? box, ghost = hit("cv-ghostbox", first.x, first.y, first.w, first.h, {}), tag = h("span", { className: "cv-tag" });
  ghost.append(tag);
  ov.append(ghost);
  const L = edge.includes("w"), R = edge.includes("e"), T = edge.includes("n"), B = edge.includes("s"), MINW = sel!.shape ? 1 : sel!.qr ? QR_BLOCK.w : 12, MINH = sel!.shape ? 1 : sel!.qr ? QR_BLOCK.h : oneLine ? box.h - (cur - 9) : 8;
  let x = box.x, w = box.w, bottom = box.y, hh = box.h, lab = 0;
  const logoShape = !!sel!.shape && shapeOf(sel!.shape)?.kind === "logo";
  const x0 = e.clientX, y0 = e.clientY, card = q ? laid!.sections.find(c => c.si === sel!.si && c.page === box.page) : undefined; // (a question stays inside its card; the card's 12 columns show and snap)
  const bounds = sel!.qr ? { x: 0, y: 0, w: W, h: H } : q && card ? card : undefined;
  if (!(edge === "l" && a)) setCols({ page: box.page, card });
  track(e, el, ev => {
    const dx = (ev.clientX - x0) / scale(), dyUp = -(ev.clientY - y0) / scale();
    if (edge === "l" && a) {
      const was = a.x - box.x; lab = Math.round(Math.max(8, Math.min(box.w - 24, was + dx)));
      Object.assign(ghost.style, { left: pct(box.x + lab, W), width: pct(a.x + a.w - (box.x + lab), W) });
      tag.textContent = `Label ${lab} points, answer box ${Math.round(box.w - lab)} points`;
      return;
    }
    const raw = computeFixedResize(box, edge, dx, dyUp, { minW: MINW, minH: MINH, bounds, aspectRatio: logoShape ? box.w / box.h : undefined });
    let snapDx = 0, snapDy = 0;
    if (ev.altKey || ev.metaKey) showGuides(0, [], []);
    else { // the dragged edges are pulled onto other items' edges; dotted lines show them
      const g = pageTargets(box.page, skipOf(sel!.shape ? { kind: "shape", id: sel!.shape } : sel!.qr ? { kind: "qr" } : sel!.text !== undefined ? { kind: "text", ti: sel!.text } : sel!.id ? { kind: "field", id: sel!.id } : { kind: "section", si: sel!.si }));
      g.xs.push(...columnEdges(styleOf(t()).gap, card));
      const r = snapBox({ x: raw.x, y: raw.y, w: raw.w, h: raw.h }, g, { x: (L ? "l" : "") + (R ? "r" : ""), y: (B ? "b" : "") + (T ? "t" : "") });
      snapDx = L && !R ? r.dx : R && !L ? r.dx : 0;
      snapDy = B && !T ? r.dy : T && !B ? r.dy : 0;
      showGuides(box.page, r.xs, r.ys);
    }
    const fin = computeFixedResize(box, edge, dx, dyUp, { minW: MINW, minH: MINH, bounds, aspectRatio: logoShape ? box.w / box.h : undefined, snapDx, snapDy });
    x = fin.x; w = fin.w; bottom = fin.y; hh = fin.h;
    Object.assign(ghost.style, { left: pct(x, W), top: pct(H - bottom - hh, H), width: pct(w, W), height: pct(hh, H) });
    tag.textContent = T || B ? `${Math.round(w)} × ${Math.round(hh)} points` : `Width: ${Math.round(w)} points`;
  }, ok => {
    ghost.remove();
    showGuides(0, [], []);
    setCols(undefined);
    if (!ok) return;
    edit(f => {
      const p = placed(f, sel!);
      if (!p) return;
      const { o, rel } = p, oldX = o.x, oldY = o.y, oldW = o.w;
      if (edge === "l") { if (lab) locate(f, sel!.id!)!.field.at!.lab = lab; return; }
      if ((L || R) && rel && sel!.id) {
        for (const g of boxGroup(f, sel!.id).slice(1)) if (g.at) {
          if (L && !R) { const r0 = g.at.x + g.at.w, nx = half(g.at.x + (x - box.x)); g.at.x = nx; g.at.w = Math.max(MINW, Math.round((r0 - nx) * 100) / 100); }
          else { g.at.x = half(g.at.x + (x - box.x)); g.at.w = half(g.at.w + (w - box.w)); }
        }
      }
      if (L && !R) {
        const right0 = oldX + oldW;
        o.x = half(oldX + (x - box.x));
        o.w = Math.max(MINW, Math.round((right0 - o.x) * 100) / 100);
      } else if (L || R) {
        o.x = half(oldX + (x - box.x));
        o.w = half(rel ? oldW + (w - box.w) : w);
      }
      if (T || B) {
        const dTop = bottom + hh - (box.y + box.h);
        if (rel) { o.y = half(o.y - dTop); if (sized) o.h = half((o.h ?? cur) + (hh - box.h)); }
        else { o.y = half(o.y + dTop); o.h = half(hh); }
      }
      if (!q && isCard(sel!)) { // resizing a card's left/top edge keeps its questions at their page coordinates
        const dxCard = o.x - oldX, dyCard = o.y - oldY;
        if (dxCard || dyCard) for (const cf of f.sections[sel!.si].fields) if (cf.at) { cf.at.x = half(cf.at.x - dxCard); cf.at.y = half(cf.at.y + dyCard); }
      }
      if (sel!.shape) fixShape(f, sel!.shape);
    });
  });
}
/** Drags an individual choice of a radio or checks question on a hand-placed form, updating only q.spots[i] with snapping to siblings and columns. */
function dragOption(e: PointerEvent, el: HTMLElement, id: string, opt: OptionRect) {
  e.preventDefault();
  e.stopPropagation();
  const page = el.closest<HTMLElement>(".cv-page")!, ov = page.querySelector<HTMLElement>(".cv-ov")!, scale = () => page.getBoundingClientRect().width / W;
  const f = locate(t(), id)?.field, si = locate(t(), id)?.si ?? 0;
  if (!f || isLocked(sel)) return;
  const card = laid!.sections.find(c => c.si === si && c.page === opt.page);
  const siblings = optionRects(t(), laid!, f, si).filter(o => o.index !== opt.index);
  let ghost: HTMLElement | undefined, tag: HTMLElement | undefined, dx = 0, dyUp = 0, moved = false;
  setCols({ page: opt.page, card });
  track(e, el, ev => {
    const rdx = (ev.clientX - e.clientX) / scale(), rdyUp = -(ev.clientY - e.clientY) / scale();
    if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
    moved = true;
    dx = rdx; dyUp = rdyUp;
    if (ev.altKey || ev.metaKey) showGuides(0, [], []);
    else {
      const g = pageTargets(opt.page, { id });
      for (const s of siblings) { g.xs.push(s.x, s.x + s.w / 2, s.x + s.w); g.ys.push(s.y, s.y + s.h / 2, s.y + s.h); }
      g.xs.push(...columnEdges(styleOf(t()).gap, card));
      const r = snapBox({ x: opt.x + dx, y: opt.y + dyUp, w: opt.w, h: opt.h }, g);
      dx += r.dx; dyUp += r.dy;
      showGuides(opt.page, r.xs, r.ys);
    }
    if (!ghost) { ghost = ov.appendChild(hit("cv-ghostbox", opt.x, opt.y, opt.w, opt.h, {})); tag = ghost.appendChild(h("span", { className: "cv-tag" })); }
    Object.assign(ghost.style, { left: pct(opt.x + dx, W), top: pct(H - (opt.y + dyUp) - opt.h, H) });
    if (tag) tag.textContent = `${opt.label}: ${Math.round(opt.dx + dx)}, ${Math.round(opt.dy - dyUp)}`;
    autoScroll(ev);
  }, ok => {
    ghost?.remove();
    showGuides(0, [], []);
    setCols(undefined);
    if (!ok || !moved) return;
    edit(form => { moveOptionSpot(form, laid!, id, opt.index, dx, dyUp); });
  });
}
/** Drags a QR or section action button on the canvas, updating dx/dy in its ButtonEdit. */
function dragButton(e: PointerEvent, el: HTMLElement, btn: BtnTarget, si: number, click: () => void) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const box = buttonBox(btn, si);
  const ov = box && document.querySelector<HTMLElement>(`.cv-page[data-page="${box.page}"] .cv-ov`);
  if (!box || !ov) return click();
  const page = ov.parentElement!, scale = () => page.getBoundingClientRect().width / W;
  let ghost: HTMLElement | undefined, dx = 0, dyUp = 0, moved = false;
  track(e, el, ev => {
    const rdx = (ev.clientX - e.clientX) / scale(), rdyUp = -(ev.clientY - e.clientY) / scale();
    if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
    moved = true;
    dx = Math.max(-box.x, Math.min(W - box.w - box.x, rdx));
    dyUp = Math.max(-box.y, Math.min(H - box.h - box.y, rdyUp));
    if (!(ev.altKey || ev.metaKey)) {
      const g = pageTargets(box.page, {});
      const r = snapBox({ x: box.x + dx, y: box.y + dyUp, w: box.w, h: box.h }, g);
      dx += r.dx; dyUp += r.dy;
      showGuides(box.page, r.xs, r.ys);
    } else showGuides(0, [], []);
    ghost ??= ov.appendChild(hit("cv-ghostbox", box.x, box.y, box.w, box.h, {}));
    Object.assign(ghost.style, { left: pct(box.x + dx, W), top: pct(H - (box.y + dyUp) - box.h, H) });
  }, ok => {
    ghost?.remove();
    showGuides(0, [], []);
    if (!ok) return;
    if (!moved) return click();
    patchBtnEdit(btn, si, cur => ({ dx: Math.round((cur?.dx ?? 0) + dx), dy: Math.round((cur?.dy ?? 0) + dyUp) }));
  });
}
/** Resizes a QR or section action button via its 8 handles. */
function resizeButton(e: PointerEvent, el: HTMLElement, btn: BtnTarget, si: number, edge: Edge) {
  e.preventDefault(); e.stopPropagation();
  const box = buttonBox(btn, si), ov = box && document.querySelector<HTMLElement>(`.cv-page[data-page="${box.page}"] .cv-ov`);
  if (!box || !ov) return;
  const page = ov.parentElement!, scale = () => page.getBoundingClientRect().width / W;
  const ghost = hit("cv-ghostbox", box.x, box.y, box.w, box.h, {}), tag = h("span", { className: "cv-tag" });
  ghost.append(tag); ov.append(ghost);
  let fin = { x: box.x, y: box.y, w: box.w, h: box.h };
  track(e, el, ev => {
    const dx = (ev.clientX - e.clientX) / scale(), dyUp = -(ev.clientY - e.clientY) / scale();
    fin = computeFixedResize(box, edge, dx, dyUp, { minW: 20, minH: 10 });
    Object.assign(ghost.style, { left: pct(fin.x, W), top: pct(H - fin.y - fin.h, H), width: pct(fin.w, W), height: pct(fin.h, H) });
    tag.textContent = `${Math.round(fin.w)} × ${Math.round(fin.h)} pt`;
  }, ok => {
    ghost.remove();
    if (!ok) return;
    patchBtnEdit(btn, si, cur => ({
      dx: Math.round((cur?.dx ?? 0) + (fin.x - box.x)),
      dy: Math.round((cur?.dy ?? 0) + (fin.y - box.y)),
      w: Math.round(fin.w * 2) / 2,
      h: Math.round(fin.h * 2) / 2,
    }));
  });
}
/** Resizes a header button (Check form / Reset form) via its 8 handles. */
function resizeHead(e: PointerEvent, el: HTMLElement, which: "check" | "reset", edge: Edge) {
  e.preventDefault(); e.stopPropagation();
  const r = moveRects(0).find(x => x.part === which), ov = r && document.querySelector<HTMLElement>('.cv-page[data-page="0"] .cv-ov');
  if (!r || !ov) return;
  const page = ov.parentElement!, scale = () => page.getBoundingClientRect().width / W;
  const box = { x: r.x, y: r.y, w: r.w, h: r.h };
  const ghost = hit("cv-ghostbox", box.x, box.y, box.w, box.h, {}), tag = h("span", { className: "cv-tag" });
  ghost.append(tag); ov.append(ghost);
  let fin = { ...box };
  track(e, el, ev => {
    const dx = (ev.clientX - e.clientX) / scale(), dyUp = -(ev.clientY - e.clientY) / scale();
    fin = computeFixedResize(box, edge, dx, dyUp, { minW: 20, minH: 10 });
    Object.assign(ghost.style, { left: pct(fin.x, W), top: pct(H - fin.y - fin.h, H), width: pct(fin.w, W), height: pct(fin.h, H) });
    tag.textContent = `${Math.round(fin.w)} × ${Math.round(fin.h)} pt`;
  }, ok => {
    ghost.remove();
    if (!ok) return;
    const home = homeOf(which);
    setButton(which, { dx: Math.round(fin.x - home.x), dy: Math.round(fin.y - home.y), w: Math.round(fin.w * 2) / 2, h: Math.round(fin.h * 2) / 2 });
  });
}
function patchBtnEdit(btn: BtnTarget, si: number, make: (cur: ButtonEdit | undefined) => Record<string, unknown>) {
  edit(f => {
    if (btn.kind === "qr") {
      const next = cleanQrButtons({ ...f.qrButtons, [btn.which]: { ...f.qrButtons?.[btn.which], ...make(f.qrButtons?.[btn.which]) } });
      if (next) f.qrButtons = next; else delete f.qrButtons;
    } else {
      const s = f.sections[si];
      if (!s) return;
      const next = cleanButtonEdits({ ...s.buttonEdits, [btn.name]: { ...s.buttonEdits?.[btn.name], ...make(s.buttonEdits?.[btn.name]) } });
      if (next) s.buttonEdits = next; else delete s.buttonEdits;
    }
  });
}
/** Arrow keys on a form placed by hand: every selected question, text item, section or page item moves 1 point (Shift: 8). */
function fixedNudge(e: KeyboardEvent) {
  const by = e.shiftKey ? 8 : 1, dx = e.key === "ArrowRight" ? by : e.key === "ArrowLeft" ? -by : 0, up = e.key === "ArrowUp" ? by : e.key === "ArrowDown" ? -by : 0;
  const { movers: ms, lockedCount } = resolveGroupMovers(members(), isLocked, isCard);
  if (ms.length) edit(f => { for (const m of ms) moveBy(f, m, dx, up); });
  else if (lockedCount > 0) toast("All selected items are locked. Unlock them to move.");
}
/** Position and size of the selection on a form placed by hand, in points: X and Y (a question: from its section's top left; the others: from the page's top left), Width, Height. */
function placeGroup(title = "Position and size", dragHint = ""): Node {
  const s = sel!, p = placed(t(), s), free = !isLocked(s), box = selectionBox()?.box, q = s.id ? locate(t(), s.id)?.field : undefined;
  if (!p) return document.createDocumentFragment();
  const num = (label: string, key: "x" | "y" | "w" | "h", v: number | undefined, hint?: string) => h("label", { className: "cv-field" }, h("span", {}, label),
    h("input", { type: "number", step: "0.5", value: v === undefined ? "" : String(Math.round(v * 2) / 2), disabled: !free, "aria-label": label, onchange: (ev: Event) => {
      const n = parseFloat((ev.target as HTMLInputElement).value);
      if (!Number.isFinite(n)) return;
      edit(f => { const g = placed(f, s)!, o = g.o; if (key === "x") o.x = half(n); else if (key === "y") o.y = half(g.rel ? n : H - n); else if (key === "w") o.w = half(Math.max(s.qr ? QR_BLOCK.w : 12, Math.min(s.qr ? W : 1e6, n))); else o.h = half(Math.max(s.qr ? QR_BLOCK.h : 8, Math.min(s.qr ? H : 1e6, n))); });
    } }), hint ? h("small", {}, hint) : "");
  const where = s.id ? "from its section's top left" : "from the page's top left";
  return group(title,
    ...(dragHint ? [h("p", { className: "cv-lead" }, dragHint)] : []),
    ...(!free ? [h("p", { className: "cv-locknote" }, "Locked: unlock it (outline or toolbar) to change its width, height or place.")] : []),
    num("X (points)", "x", p.o.x, `Across, ${where}. Arrow keys move the selection 1 point (Shift: 8). Dragging snaps to the edges of other items (dotted lines); hold Alt or Cmd to drag freely.`),
    num("Y (points)", "y", p.rel ? p.o.y : H - p.o.y, `Down, ${where}.`),
    num("Width (points)", "w", p.o.w),
    ...(!q || hasBox(q) ? [num("Height (points)", "h", p.o.h && p.o.h > 0 ? p.o.h : q && q.kind !== "long" ? 10 : box?.h)] : []));
}

/** Pointer down on bare page (or grey surround) of a form placed by hand: a plain click selects nothing; a drag draws a rectangle and selects what it touches (Shift: adds to the selection). Touched sections are selected as cards (moving their fields with them). */
function marquee(e: PointerEvent) {
  const sc = e.currentTarget as HTMLElement;
  if (e.target === sc) {
    const rSc = sc.getBoundingClientRect();
    if (e.clientX >= rSc.left + sc.clientLeft + sc.clientWidth || e.clientY >= rSc.top + sc.clientTop + sc.clientHeight) return;
  }
  let pg = (e.target as HTMLElement).closest<HTMLElement>(".cv-page") ?? undefined;
  if (!pg) {
    const pages = [...sc.querySelectorAll<HTMLElement>(".cv-page")].map(el => { const r = el.getBoundingClientRect(); return { page: +el.dataset.page!, top: r.top, bottom: r.bottom, el }; });
    const best = closestPageByY(pages, e.clientY);
    pg = pages.find(p => p.page === best)?.el;
  }
  const ov = pg?.querySelector<HTMLElement>(".cv-ov"), page = pg ? +pg.dataset.page! : -1;
  const keep = e.shiftKey ? members() : [];
  if (!keep.length) select(undefined);
  if (!pg || !ov || !laid) return;
  const pageEl = pg;
  const at = (ev: { clientX: number; clientY: number }) => { const r = pageEl.getBoundingClientRect(); return { x: Math.max(0, Math.min(W, ((ev.clientX - r.left) / r.width) * W)), y: Math.max(0, Math.min(H, H - ((ev.clientY - r.top) / r.height) * H)) }; };
  const a = at(e);
  let b = a, ghost: HTMLElement | undefined;
  const rect = () => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  track(e, sc, ev => {
    b = at(ev);
    getSelection()?.removeAllRanges(); // (no blue text highlight while dragging over the page)
    if (!ghost && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
    const r = rect();
    ghost ??= ov.appendChild(hit("cv-ghostbox", 0, 0, 0, 0, {}));
    Object.assign(ghost.style, { left: pct(r.x, W), top: pct(H - r.y - r.h, H), width: pct(r.w, W), height: pct(r.h, H) });
    autoScroll(ev);
  }, ok => {
    ghost?.remove();
    if (!ok || !ghost) return;
    setGroup(marqueeSelect(laid!, page, rect(), keep));
  });
}

/** One drag, from its pointerdown to exactly one end. It ends on a release anywhere (the window listens, not the element: a re-render can replace the element),
 *  on a cancel, on the capture being lost, on Esc (which also drops the change), when the window loses focus or is hidden, and when the pages are redrawn. `finish(true)`
 *  applies the drag; `finish(false)` only cleans up. */
function track(e: PointerEvent, el: HTMLElement, move: (ev: PointerEvent) => void, finish: (ok: boolean) => void) {
  endDrag?.();
  let done = false;
  try { el.setPointerCapture(e.pointerId); } catch { /* the window listeners still end it */ }
  const mine = (ev: PointerEvent) => ev.pointerId === e.pointerId;
  const onMove = (ev: PointerEvent) => { if (mine(ev)) move(ev); };
  const onUp = (ev: PointerEvent) => { if (mine(ev)) stop(true); };
  const onCancel = (ev: PointerEvent) => { if (mine(ev)) stop(false); };
  const onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); stop(false); } };
  const onHide = () => { if (document.hidden) stop(false); };
  const onBlur = () => stop(false);
  const onLost = () => stop(false);
  function stop(ok: boolean) {
    if (done) return;
    done = true;
    endDrag = undefined;
    removeEventListener("pointermove", onMove); removeEventListener("pointerup", onUp); removeEventListener("pointercancel", onCancel);
    removeEventListener("keydown", onKey, true); removeEventListener("blur", onBlur); document.removeEventListener("visibilitychange", onHide);
    el.removeEventListener("lostpointercapture", onLost);
    finish(ok);
  }
  addEventListener("pointermove", onMove); addEventListener("pointerup", onUp); addEventListener("pointercancel", onCancel);
  addEventListener("keydown", onKey, true); addEventListener("blur", onBlur); document.addEventListener("visibilitychange", onHide);
  el.addEventListener("lostpointercapture", onLost);
  endDrag = () => stop(false);
}
let endDrag: (() => void) | undefined; // ends the drag in progress without applying it

/** The x positions of the column edges a box can snap to on a form placed by hand: the page's 12 columns (the grid sections span: M to W - M, SECTION_GAP between) and, inside `card`, its own 12 (the flowing grid's column width and COLUMN_GAP). */
export function columnEdges(gap: number, card?: { x: number; w: number }): number[] {
  const xs: number[] = [], pitch = (W - 2 * M + gap) / 12, cw = card ? (card.w - 2 * PAD - 11 * COLUMN_GAP) / 12 : 0;
  for (let k = 0; k < 12; k++) {
    xs.push(M + k * pitch, M + (k + 1) * pitch - gap);
    if (card) xs.push(card.x + PAD + k * (cw + COLUMN_GAP), card.x + PAD + k * (cw + COLUMN_GAP) + cw);
  }
  return xs;
}
/** The faint column bands: on every page with "Show columns", and on the page being dragged on (the card's own columns inside the card being worked in). Editor only (never in the PDF). */
function drawColumns() {
  document.querySelectorAll(".cv-colg").forEach(el => el.remove());
  const tool = document.getElementById("cvColsTool");
  if (tool) tool.hidden = !isFixed(t());
  if (!laid || preview || !isFixed(t())) return;
  const band = (x: number, w: number, y: number, hh: number, cls: string) => Object.assign(h("div", { className: `cv-colg ${cls}` }), { style: `left:${pct(x, W)};width:${pct(w, W)};top:${pct(H - (y + hh), H)};height:${pct(hh, H)}` }), gap = styleOf(t()).gap, pitch = (W - 2 * M + gap) / 12;
  for (const pg of document.querySelectorAll<HTMLElement>(".cv-page")) {
    const no = +pg.dataset.page!, ov = pg.querySelector(".cv-ov"), drag = colDrag?.page === no ? colDrag : undefined;
    if (!ov || !(showCols || drag)) continue;
    for (let k = 0; k < 12; k++) ov.append(band(M + k * pitch, pitch - gap, 0, H, "page"));
    if (drag?.card) { const c = drag.card, cw = (c.w - 2 * PAD - 11 * COLUMN_GAP) / 12; for (let k = 0; k < 12; k++) ov.append(band(c.x + PAD + k * (cw + COLUMN_GAP), cw, c.y, c.h, "card")); }
  }
}
/** Shows the column bands for a drag or a resize in progress (undefined: back to what "Show columns" says). */
function setCols(c?: { page: number; card?: Box }) {
  if (JSON.stringify(c) === JSON.stringify(colDrag)) return;
  colDrag = c;
  drawColumns();
}

/** Alignment lines across a page (replaces the ones showing). */
function showGuides(pageNo: number, xs: number[], ys: number[]) {
  document.querySelectorAll(".cv-guide").forEach(el => el.remove());
  const ov = document.querySelector(`.cv-page[data-page="${pageNo}"] .cv-ov`);
  for (const x of xs) ov?.append(Object.assign(h("div", { className: "cv-guide v" }), { style: `left:${pct(x, W)}` }));
  for (const y of ys) ov?.append(Object.assign(h("div", { className: "cv-guide h" }), { style: `top:${pct(H - y, H)}` }));
}

/** The rendered text a box edits, read from the page drawing itself: its size in points, weight, left edge and baseline (y down, as the SVG has it). */
function drawnText(ov: HTMLElement, from: number, to: number, ok: (s: string, bold: boolean) => boolean) {
  for (const el of ov.parentElement!.querySelectorAll<SVGTextElement>(".cv-svg text")) {
    const y = +el.getAttribute("y")!, s = el.textContent ?? "", bold = el.getAttribute("font-weight") === "bold";
    if (y >= from && y <= to && ok(s, bold)) return { size: +el.getAttribute("font-size")!, bold, x: +el.getAttribute("x")!, base: y };
  }
  return undefined;
}

/** A box typed in on the page, over a label or a title: Enter (or clicking away) saves, Esc cancels. Changes go through edit(), so Undo works.
 *  `at` is the question's or the section's box (PDF points, `top` the edge nearest the page top); the editor takes the size, weight and place of the text it covers,
 *  at the page's scale now (it follows the zoom), so the words do not change size while they are edited. */
function inlineEdit(ov: HTMLElement, at: { x: number; top: number; right: number; section?: number; align?: "left" | "center" | "right"; fixed?: { size: number; bold: boolean; base: number; lines?: number; lead?: number; max?: number } }, value: string, save: (v: string) => void) {
  inline = undefined;
  ov.querySelectorAll(".cv-inline-edit").forEach(el => el.remove());
  const page = ov.parentElement!, top = H - at.top; // the box's top edge, y down
  const section = at.section;
  const fx = at.fixed; // the page header: its size and place are known (a note has lines: a text box with the note's line height)
  const look = fx ? { size: fx.size, bold: fx.bold, x: at.x, base: fx.base } : section !== undefined
    ? drawnText(ov, top, top + headBand(), (s, bold) => bold && /\D/.test(s)) // the heading's words (the chip beside them holds only the number)
    : drawnText(ov, top - 1, top + 14, (s, bold) => !bold && !!s.replace(/:$/, "").trim() && safe(value).startsWith(s.replace(/:$/, "")));
  const size = look?.size ?? 7.5, base = look?.base ?? top + 8;
  const x = look?.x ?? at.x;
  const lead = fx?.lead ?? 1.25 * size, rows = fx?.lines ?? 0;
  const input = h(rows ? "textarea" : "input", { className: "cv-inline-edit", value, "aria-label": "Edit in place", ...(fx?.max ? { maxLength: fx.max } : {}) }) as HTMLInputElement;
  Object.assign(input.style, {
    left: pct(x, W), top: pct(base - 0.9715 * size - (lead - 1.25 * size) / 2, H), width: pct(Math.max(Math.min(W, at.right) - x, 20), W), height: pct(rows ? lead * rows + 2 : 1.25 * size, H),
    fontWeight: look?.bold ? "700" : "400", textTransform: section !== undefined ? "uppercase" : "none",
    ...(at.align ? { textAlign: at.align } : {}),
  });
  const place = () => { const k = page.getBoundingClientRect().width / W; input.style.fontSize = `${size * k}px`; if (rows) input.style.lineHeight = `${lead * k}px`; };
  inline = place;
  place();
  let done = false;
  const finish = (ok: boolean) => { if (done) return; done = true; inline = undefined; input.remove(); if (ok && input.value !== value) save(input.value); };
  input.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter" && (!rows || !e.shiftKey)) { e.preventDefault(); finish(true); } else if (e.key === "Escape") finish(false); };
  input.onblur = () => finish(true);
  input.onpointerdown = e => e.stopPropagation();
  ov.append(input);
  input.focus();
  input.select();
}
/** Types a printed TextItem in place on double-click. */
function editTextItem(ti: number) {
  const it = t().texts?.[ti], box = laid?.texts.find(x => x.ti === ti);
  const ov = box && document.querySelector<HTMLElement>(`.cv-page[data-page="${box.page}"] .cv-ov`);
  if (!it || !box || !ov || ov.querySelector(".cv-inline-edit")) return;
  const size = it.frame.size ?? 7, bold = !!it.frame.bold, lead = size * 1.25;
  const lines = Math.max(1, noteLines(it.frame, it.text).length);
  const x = it.align === "center" || it.align === "right" ? it.frame.x : it.frame.x + 2;
  const right = Math.min(W - M, Math.max(it.frame.x + it.frame.w, x + (lines === 1 ? width(it.text, size, bold) + 8 : 60)));
  inlineEdit(ov, { x, top: it.frame.y, right, align: it.align, fixed: { size, bold, base: H - (it.frame.y - 1 - size), lines, lead } }, it.text, v => {
    edit(f => { if (f.texts?.[ti]) f.texts[ti].text = v; });
  });
}
/** Types the wording of a question in place over its label (a second call while the editor is open does nothing). */
function editLabel(id: string) {
  const q = laid?.questions.find(x => x.id === id), ov = document.querySelector<HTMLElement>(`.cv-q[data-id="${CSS.escape(id)}"]`)?.closest<HTMLElement>(".cv-ov");
  if (!q || !ov || ov.querySelector(".cv-inline-edit")) return;
  const label = locate(t(), id)?.field.label ?? "";
  // a label that wraps (layout.ts draws its lines 9 pt apart) opens as a box of that many lines, so no line shows through
  const shapes = laid!.pages[q.page].flatMap(x => (x.t === "text" && !x.d && x.size === styleOf(t()).label && !x.bold && x.y >= q.y && x.y <= q.y + q.h ? [x] : []));
  const first = shapes.find(x => safe(label).startsWith(x.s.replace(/:$/, "")));
  const lines = first ? shapes.filter(x => x.x === first.x && x.y <= first.y && (first.y - x.y) % 9 === 0 && x.y > q.y).length : 0;
  inlineEdit(ov, { x: first && lines > 1 ? first.x : q.x, top: q.y + q.h, right: q.x + q.w, ...(first && lines > 1 && { fixed: { size: styleOf(t()).label, bold: false, base: H - first.y, lines, lead: 9 } }) }, label, v => setLabel(id, v));
}
const labelAtOf = (f: Field) => (!isFixed(t()) ? (styleProfile(t(), locate(t(), f.id) && t().sections[locate(t(), f.id)!.si], f).labelBeside ? "left" : "above") : f.at?.below ? "below" : f.at?.after ? "right" : f.at?.above ? "above" : f.at?.lab || f.at?.left ? "left" : "auto");
const SPOT_LABEL = ["lab", "after", "below", "above", "left"] as const;
/** Show label off: the words go (the exact wording and the spot's label flags are kept in `was`; `ask` keeps the name for Check form and the QR code), and the box takes the room. */
function hideWords(f: Field) {
  if (!f.label.trim()) return;
  if (f.was?.on) { delete f.was; if (!f.ask) f.ask = f.label; f.label = ""; return; } // it was on only because of "On": the spot stays as the old form had it
  if (f.was) return;
  const at = f.at, keep: Partial<Spot> = {};
  for (const k of SPOT_LABEL) if (at && at[k] !== undefined) { (keep as Record<string, unknown>)[k] = at[k]; delete at[k]; }
  f.was = { label: f.label, ...(!f.ask && { made: true }), ...(Object.keys(keep).length && { at: keep }) };
  if (!f.ask) f.ask = f.label;
  f.label = "";
}
/** Show label on (or wording typed again): the hidden wording and the spot's label flags come back; an `ask` the hiding made goes, one that was there stays.
 *  A question that had no wording of its own (an old form's, with the label room kept) notes that, so Off puts it back as it was. */
function showWords(f: Field, label?: string) {
  const w = f.was && !f.was.on && typeof f.was.label === "string" ? f.was : undefined;
  f.label = label ?? w?.label ?? f.ask ?? "New question";
  if (!w) { if (f.at && SPOT_LABEL.some(k => f.at![k] !== undefined)) f.was = { label: "", on: true }; return; }
  if (w.made) delete f.ask;
  if (w.at && f.at) for (const k of SPOT_LABEL) if (w.at[k] !== undefined) (f.at as unknown as Record<string, unknown>)[k] = w.at[k];
  delete f.was;
}
/** A question's new wording (its key follows while it is still the automatic one; its lock goes with it). */
function setLabel(id: string, label: string) {
  const f = locate(t(), id)?.field;
  if (!f) return;
  const was = f.id;
  edit(() => {
    f.label = label;
    if (autoKey.has(f)) { renameField(t(), f, uniqueId(t(), label || "question", f)); }
    sel = { si: locate(t(), f.id)!.si, id: f.id };
  });
  if (f.id !== was && locked.delete(qLock(was))) { locked.add(qLock(f.id)); drawOutline(); }
}

// ---- choosing the question that decides another, by clicking it on the page (the toolbar's Condition button)
function startPick(id: string) {
  picking = id;
  const bar = document.getElementById("cvPickBar")!;
  bar.replaceChildren(h("span", {}, "Click the question that decides this. Esc cancels."), h("button", { type: "button", onclick: stopPick }, "Cancel"));
  bar.hidden = false;
  root.classList.add("picking");
  markPick();
  drawHandles();
}
/** While picking, the questions that cannot decide the one being edited (itself, or one that already depends on it) get the not-allowed cursor. */
function markPick() {
  document.querySelectorAll(".cv-q.nopick").forEach(el => el.classList.remove("nopick"));
  if (!picking) return;
  const me = picking;
  document.querySelectorAll<HTMLElement>(".cv-q").forEach(el => el.classList.toggle("nopick", el.dataset.id === me || wouldCycle(t(), me, el.dataset.id!)));
}
function stopPick() {
  picking = undefined;
  document.getElementById("cvPickBar")!.hidden = true;
  document.querySelectorAll(".cv-pop").forEach(el => el.remove());
  root.classList.remove("picking");
  markPick();
  drawHandles();
}
function pickTrigger(triggerId: string) {
  const target = picking && locate(t(), picking)?.field, trigger = locate(t(), triggerId)?.field;
  const box = laid?.questions.find(q => q.id === triggerId);
  if (!target || !trigger || !box) return;
  document.querySelectorAll(".cv-pop").forEach(el => el.remove());
  const pop = conditionPopup(trigger, target, num(triggerId), (rule: Rule, effect: Effect) => {
    const id = target.id;
    stopPick();
    edit(() => {
      if (effect === "required") { delete target.required; (target.requiredIf ??= []).push(rule); }
      else (target.activeIf ??= []).push(rule);
      sel = { si: locate(t(), id)!.si, id };
    });
    qTab = "rules"; refreshPanel();
  }, stopPick, whyNotDecide(t(), target.id, triggerId, num));
  // beside the clicked question, kept inside the canvas (fixed, so no pane cuts it off); scrolling closes it
  const r = document.querySelector(`.cv-q[data-id="${CSS.escape(triggerId)}"]`)!.getBoundingClientRect();
  const stage = document.getElementById("cvScroll")!.getBoundingClientRect();
  pop.onpointerdown = e => e.stopPropagation();
  document.body.append(pop);
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  const left = r.right + 8 + pw <= stage.right ? r.right + 8 : Math.max(stage.left + 8, r.left - 8 - pw);
  Object.assign(pop.style, { left: `${left}px`, top: `${Math.max(stage.top + 8, Math.min(r.top, innerHeight - ph - 8))}px` });
  document.getElementById("cvScroll")!.addEventListener("scroll", () => pop.remove(), { once: true });
  pop.querySelector<HTMLButtonElement>(".primary")?.focus();
}

// ---- dragging (questions, sections, and new things from the palette)
function startDrag(e: PointerEvent, el: HTMLElement, what: Dragged, name: string, click: () => void) {
  if (e.button !== 0) return;
  if (e.shiftKey && isFixed(t()) && (what.kind === "field" || what.kind === "section" || what.kind === "text" || what.kind === "shape" || what.kind === "qr")) { e.preventDefault(); e.stopPropagation(); return toggleSel(selOf(what)); } // Shift+click: add to, or take out of, the selection
  if (what.kind === "shape" || (isFixed(t()) && (what.kind === "field" || what.kind === "section" || what.kind === "text" || what.kind === "qr"))) return fixedDrag(e, el, what, click);
  e.preventDefault();
  e.stopPropagation();
  const x0 = e.clientX, y0 = e.clientY;
  let ghost: HTMLElement | undefined, drop: Drop | number | undefined, over: { page: number; x: number; y: number } | undefined;
  const stuck = (what.kind === "field" && locked.has(qLock(what.id))) || (what.kind === "section" && (off("section-order") || locked.has(sLock(what.si))));
  track(e, el, ev => {
    if (stuck) return; // locked: a click selects, a drag does nothing
    if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
    ghost ??= document.body.appendChild(h("div", { className: "cv-ghost" }, name.length > 40 ? `${name.slice(0, 38)}…` : name));
    Object.assign(ghost.style, { left: `${ev.clientX + 12}px`, top: `${ev.clientY + 10}px` });
    if (what.kind === "newshape" || what.kind === "newqr" || what.kind === "newblock") { over = pointAt(ev); autoScroll(ev); return; } // a new page item: dropped where the pointer is
    if (what.kind === "button") { // onto a section: outline the section it would go to
      const at = pointAt(ev), s = at && laid!.sections.find(x => x.page === at.page && at.x >= x.x && at.x <= x.x + x.w && at.y >= x.y && at.y <= x.y + x.h);
      document.querySelectorAll(".cv-sec.target").forEach(x => x.classList.remove("target"));
      if (s) document.querySelectorAll(`.cv-sec[data-si="${s.si}"]`).forEach(x => x.classList.add("target"));
      drop = s ? { si: s.si, qi: 0, page: s.page, x: 0, y: 0, h: 0, vertical: false } : undefined;
      autoScroll(ev);
      return;
    }
    const section = what.kind === "section" || (what.kind === "new" && isSectionMaker(what.make));
    drop = section ? sectionDropAt(ev, what) : fieldDropAt(ev, what);
    showDrop(drop);
    dragGuides(drop, what.kind === "field" ? what.id : undefined);
    autoScroll(ev);
  }, ok => {
    ghost?.remove();
    showDrop(undefined);
    document.querySelectorAll(".cv-guide").forEach(x => x.remove());
    document.querySelectorAll(".cv-sec.target").forEach(x => x.classList.remove("target"));
    if (!ok) return;
    if (!ghost) return click();
    if (what.kind === "newshape") { if (over) addShape(what.make(), over); return; }
    if (what.kind === "newqr") { if (over) addQrBlock(over); return; }
    if (what.kind === "newblock") { if (over) addPiece(what.make, over); return; }
    if (drop === undefined) return;
    finishDrop(what, drop);
  });
}
const isSectionMaker = (make: () => unknown) => NEW_SECTIONS.some(([, m]) => m === make);

/** The page and point (PDF points) under the pointer. */
function pointAt(ev: { clientX: number; clientY: number }) {
  const page = (document.elementsFromPoint(ev.clientX, ev.clientY).find(el => el.classList.contains("cv-page")) as HTMLElement | undefined);
  if (!page) return undefined;
  const r = page.getBoundingClientRect();
  return { page: +page.dataset.page!, x: ((ev.clientX - r.left) / r.width) * W, y: H - ((ev.clientY - r.top) / r.height) * H };
}

/** Where a question would land: before or after the nearest question in reading order, or at a section's end. */
const GAP = 6; // ponytail: bigger than sectionDropAt's 3 so a click in the 1-5 pt gap between sections or just off an edge counts as that section, not bare page
function fieldDropAt(ev: PointerEvent, what?: Dragged): Drop {
  const at = pointAt(ev);
  if (!at || !laid) return undefined;
  if (what?.kind === "new" && isFixed(t()) && !off("section-new") && !laid.sections.some(s => s.page === at.page && at.x >= s.x - GAP && at.x <= s.x + s.w + GAP && at.y >= s.y - GAP && at.y <= s.y + s.h + GAP)) {
    const q = what.make() as Field; // (a throwaway: only its kind sets the size; ids are made again on drop)
    const hh = q.kind === "long" ? 50 : heightOf(q), d = freeBox({ page: at.page, x: at.x - 4, y: at.y + 4 }, widthOf(q.kind) + 8, hh + 8, 48); // (a card 4 points wider all round: the box's top left is at the pointer)
    if (!d || ev.altKey || ev.metaKey) return d;
    const r = snapBox({ x: d.x + 4, y: d.y + 4, w: d.free!.w - 8, h: hh }, pageTargets(at.page, {}));
    return { ...d, x: d.x + r.dx, y: d.y + r.dy };
  }
  const d = fieldSlot(at);
  const s = what?.kind === "new" && isFixed(t()) ? laid.sections.find(s => s.page === at.page && at.x >= s.x - GAP && at.x <= s.x + s.w + GAP && at.y >= s.y - GAP && at.y <= s.y + s.h + GAP) : undefined;
  if (!s) return d;
  // a form placed by hand: the new question lands at the pointer inside the section it was dropped on (qi only sets reading order)
  const q = (what as { make: () => Field }).make(), hh = q.kind === "long" ? 50 : heightOf(q), w0 = Math.min(widthOf(q.kind), Math.max(40, s.w - 8)), w = Math.max(Math.min(w0, 60), Math.min(w0, s.w - Math.max(0, at.x - s.x))); // (near the card's right edge the box is narrower, so its top left stays at the pointer)
  let x = Math.max(0, Math.min(at.x - s.x, s.w - w)), y = Math.max(0, s.y + s.h - at.y);
  if (!ev.altKey && !ev.metaKey) { // pulled onto the edges and centres of other items (the dotted guide shows it); Alt or Cmd: placed freely
    const r = snapBox({ x: s.x + x, y: s.y + s.h - y - hh, w, h: hh }, pageTargets(at.page, {}));
    x = Math.max(0, Math.min(x + r.dx, s.w - w)); y = Math.max(0, y - r.dy);
  }
  return { si: s.si, qi: d && d.si === s.si ? d.qi : t().sections[s.si].fields.length, page: at.page, x: s.x + x, y: s.y + s.h - y - hh, h: hh, vertical: false, free: { w, h: hh }, at: { x: half(x), y: half(y), w, ...(q.kind === "long" ? { h: 50 } : {}) } };
}
/** A dashed box w x hh on bare page, top-left at the pointer, kept on the page and clear of a section to its right (not narrower than minW). */
function freeBox(at: { page: number; x: number; y: number }, w: number, hh: number, minW: number): Drop {
  const x = Math.max(M, Math.min(at.x, W - M - w)), top = Math.max(30 + hh, Math.min(at.y, H - 30));
  for (const o of laid!.sections) if (o.page === at.page && o.x >= x && o.y < top && o.y + o.h > top - hh) w = Math.max(minW, Math.min(w, o.x - x - 2));
  return { si: -1, qi: 0, page: at.page, x, y: top - hh, h: hh, vertical: false, free: { w, h: hh } };
}
/** The slot for a question dropped at a point: before or after the nearest question in reading order, or at a section's end. */
function fieldSlot(at: { page: number; x: number; y: number }): Drop {
  if (!laid) return undefined;
  const qs = laid.questions.filter(q => q.page === at.page);
  const inRow = qs.filter(q => at.y >= q.y - 2 && at.y <= q.y + q.h + 2);
  const near = (inRow.length ? inRow : qs).reduce<(typeof qs)[number] | undefined>((best, q) => {
    const d = (q2: typeof q) => Math.hypot(Math.max(q2.x - at.x, 0, at.x - q2.x - q2.w), Math.max(q2.y - at.y, 0, at.y - q2.y - q2.h));
    return !best || d(q) < d(best) ? q : best;
  }, undefined);
  if (!near) {
    const s = laid.sections.find(s => s.page === at.page && at.x >= s.x && at.x <= s.x + s.w && at.y >= s.y && at.y <= s.y + s.h);
    return s ? { si: s.si, qi: t().sections[s.si].fields.length, page: at.page, x: s.x + 6, y: s.y + 4, h: 12, vertical: false } : undefined;
  }
  const where = locate(t(), near.id)!;
  const after = inRow.length ? at.x > near.x + near.w / 2 : at.y < near.y + near.h / 2;
  if (inRow.length) return { si: where.si, qi: where.qi + (after ? 1 : 0), page: at.page, x: after ? near.x + near.w + 1 : near.x - 2, y: near.y, h: near.h, vertical: true };
  const row = laid.rows.find(r => r.ids.includes(gridOf(where.field).id)), edge = row && locate(t(), row.ids[after ? row.ids.length - 1 : 0]); // a line between rows: the place is the row's edge, so the question lands under or over the whole row
  return { si: where.si, qi: (edge && edge.si === where.si ? edge.qi : where.qi) + (after ? 1 : 0), page: at.page, x: near.x, y: after ? near.y - 2 : near.y + near.h + 1, h: near.w, vertical: false };
}

/** Where a section would land: before or after the section under the pointer. */
function sectionDropAt(ev: PointerEvent, what?: Dragged): Drop | number | undefined {
  const at = pointAt(ev);
  if (!at || !laid) return undefined;
  if (what?.kind === "new" && isFixed(t()) && !off("section-new")) { // a form placed by hand: a new section is framed at the pointer, on the page under it
    const sec = what.make() as Section;
    return freeBox(at, Math.min(280, W - 2 * M), 18 + sec.fields.reduce((a, q) => a + heightOf(q) + 8, 0), 100);
  }
  const s = laid.sections.find(s => s.page === at.page && at.x >= s.x && at.x <= s.x + s.w && at.y >= s.y - 3 && at.y <= s.y + s.h + 3);
  if (!s) return undefined;
  return s.si + (at.y < s.y + s.h / 2 ? 1 : 0);
}

/** While a question is dragged: a guide where the drop place lines up with another box's edge or the section's centre or edge. */
function dragGuides(drop: Drop | number | undefined, id?: string) {
  showGuides(0, [], []);
  if (!laid || typeof drop !== "object") return;
  const { xs } = targets(laid.questions.filter(q => q.page === drop.page && q.id !== id), laid.sections.filter(x => x.page === drop.page));
  const g = xs.find(x => Math.abs(x - (drop.vertical ? drop.x + 1 : drop.x)) <= 2.5);
  if (g !== undefined) showGuides(drop.page, [g], []);
}

function showDrop(drop: Drop | number | undefined) {
  document.querySelectorAll(".cv-drop").forEach(el => el.remove());
  if (drop === undefined || !laid) return;
  let page: number, x: number, y: number, w: number, hh: number;
  if (typeof drop === "number") { // a section: a line above the section now at that place (or under the last)
    const s = laid.sections.find(s => s.si === drop) ?? laid.sections.filter(s => s.si === drop - 1).at(-1);
    if (!s) return;
    page = s.page; x = s.x; w = s.w; hh = 2.5;
    y = s.si === drop ? s.y + s.h + 1.5 : s.y - 4;
  } else if (drop.free) { page = drop.page; [x, y, w, hh] = [drop.x, drop.y, drop.free.w, drop.free.h];
  } else {
    page = drop.page;
    [x, y, w, hh] = drop.vertical ? [drop.x - 1, drop.y, 2.5, drop.h] : [drop.x, drop.y, drop.h, 2.5];
  }
  const box = hit("cv-drop", x, y, w, hh, {});
  if (typeof drop === "object" && drop.free) Object.assign(box.style, { background: "transparent", outline: "1.5px dashed var(--proof)" }); // an outline: the page stays readable under it
  document.querySelector(`.cv-page[data-page="${page}"] .cv-ov`)?.append(box);
}

function finishDrop(what: Dragged, drop: Drop | number) {
  if (what.kind === "button") { if (typeof drop === "object") addButton(drop.si); return; }
  if (what.kind === "block") { if (typeof drop === "object") addBlock(what.make(), { si: drop.si, before: t().sections[drop.si].fields[drop.qi]?.id }); return; }
  if (what.kind === "section" && typeof drop === "number") {
    if (drop === what.si || drop === what.si + 1) return;
    edit(f => { const [s] = f.sections.splice(what.si, 1); const to = drop > what.si ? drop - 1 : drop; f.sections.splice(to, 0, s); sel = { si: to }; });
  } else if (what.kind === "new" && typeof drop === "number") addSection(what.make() as Section, drop);
  else if (typeof drop === "object") {
    if (what.kind === "field") edit(f => {
      moveGroup(f, what.id, drop.si, outsideLines(f.sections[drop.si].fields, drop.qi));
      if (!isFixed(f)) { // flowing: a line between rows starts a row of its own (the next question keeps its own row); beside a question joins the row
        const at = locate(f, what.id)!, fs = f.sections[at.si].fields, next = fs[at.qi + boxGroup(f, what.id).length];
        if (drop.vertical) delete at.field.newRow; else { at.field.newRow = true; if (next) next.newRow = true; }
      }
      sel = { si: locate(f, what.id)!.si, id: what.id }; });
    else if (what.kind === "new") {
      if (isSectionMaker(what.make)) { // a form placed by hand: the section's frame has its top-left at the drop point
        if (!drop.free) return;
        const sec = what.make() as Section, fr = drop.free, si = t().sections.length;
        edit(form => { form.sections.push({ ...sec, frame: { page: drop.page, x: drop.x, y: drop.y + fr.h, w: fr.w, h: fr.h } }); sel = { si }; }, false, true);
        toast(`Added section ${si + 1}, page ${drop.page + 1}`);
        return;
      }
      const f = what.make() as Field;
      if (drop.at) { // inside a section of a form placed by hand: at the pointer; the section grows if the box would pass its foot
        const at = drop.at;
        edit(form => { const s = form.sections[drop.si]; f.at = at; s.fields.splice(outsideLines(s.fields, drop.qi), 0, f); if (s.frame && s.frame.h > 0 && at.y + (at.h ?? heightOf(f)) + 4 > s.frame.h) s.frame.h = Math.ceil(at.y + (at.h ?? heightOf(f)) + 4); sel = { si: drop.si, id: f.id }; }, false, true);
      } else if (drop.free) { // bare page: a section of its own, its frame's top-left 4 points up and left of the box, which is at the drop point
        const fr = drop.free, si = t().sections.length;
        f.at = { x: 4, y: 4, w: Math.max(40, fr.w - 8), ...(f.kind === "long" ? { h: 50 } : {}) };
        edit(form => { form.sections.push({ title: "", fields: [f], frame: { page: drop.page, x: drop.x, y: drop.y + fr.h, w: fr.w, h: fr.h } }); sel = { si, id: f.id }; }, false, true);
      } else edit(form => { const fs = form.sections[drop.si].fields; fs.splice(outsideLines(fs, drop.qi), 0, f); sel = { si: drop.si, id: f.id }; }, false, true);
      said(f.id, !!drop.free && !drop.at);
      focusLabel();
    }
  }
}

function autoScroll(ev: PointerEvent) {
  const scroll = document.getElementById("cvScroll")!, r = scroll.getBoundingClientRect();
  if (ev.clientY < r.top + 40) scroll.scrollTop -= 14;
  else if (ev.clientY > r.bottom - 40) scroll.scrollTop += 14;
}

// ---- outline: pages > sections > questions. Click selects (and shows it on the page); drag reorders by the same rules as on the page;
// Lock keeps one from being moved or resized in the Studio.
function drawOutline() {
  const q = outlineQ.trim().toLowerCase(), hit = (...x: string[]) => !q || x.join(" ").toLowerCase().includes(q);
  const selectedKeys = new Set(members().map(selKey));
  const byPage = new Map<number, number[]>();
  t().sections.forEach((_, si) => { const p = laid?.sections.find(x => x.si === si)?.page ?? 0; (byPage.get(p) ?? byPage.set(p, []).get(p)!).push(si); });
  const pages = [...byPage].sort(([a], [b]) => a - b).map(([p, sis]) => {
    const rows = sis.map(si => outlineSection(si, hit, selectedKeys)).filter((r): r is HTMLLIElement => !!r);
    return rows.length ? h("li", { className: "cv-pg" }, h("div", { className: "cv-pgname" }, `Page ${p + 1}`), h("ol", {}, ...rows)) : undefined;
  }).filter((r): r is HTMLLIElement => !!r);
  const logo = t().logo && !/^if:/i.test(q) && hit("header logo") ? [h("li", { className: "cv-pg" }, h("div", { className: "cv-pgname" }, "Header"),
    h("div", { className: `cv-row item logo${selectedKeys.has("logo") ? " on" : ""}`, id: "cvLogoRow" }, h("button", { type: "button", className: "cv-rowbtn", title: "Click to select", onclick: () => { select({ si: 0, logo: true }); document.querySelector(".cv-logo")?.scrollIntoView({ block: "center", behavior: "smooth" }); } }, glyph("Logo"), h("span", { className: "cv-name" }, "Header logo"))))] : [];
  const gone = deletedHead().filter(p => !/^if:/i.test(q) && hit(DELETED_NAMES[p], "deleted", "header"));
  const deleted = gone.length ? [h("li", { className: "cv-pg" }, ...(logo.length ? [] : [h("div", { className: "cv-pgname" }, "Header")]),
    ...gone.map(p => h("div", { className: "cv-row item deleted", "data-part": p }, h("span", { className: "cv-name" }, `${DELETED_NAMES[p]} (deleted) — `), h("button", { type: "button", className: "cv-small", disabled: off("form-header"), "aria-label": `Restore ${DELETED_NAMES[p]}`, onclick: () => restoreHead(p) }, "Restore"))))] : [];
  const layers = layersList(q, selectedKeys);
  document.getElementById("cvOutline")!.replaceChildren(...logo, ...deleted, ...pages, ...layers);
  document.getElementById("cvLayoutConvert")?.replaceChildren(convertButton(true));
  const none = document.getElementById("cvOutlineEmpty")!;
  none.hidden = !q || pages.length > 0 || logo.length > 0 || deleted.length > 0 || layers.length > 0;
  none.replaceChildren(h("b", {}, `No questions match “${outlineQ.trim()}”`), "Search by wording, key or number, for example 3.1, or type if: for the questions with a rule.");
}
function outlineRow(cls: string, selected: boolean, attrs: Record<string, string>, label: Node[], what: Dragged, name: string, target: NonNullable<Sel>, show: () => void) {
  const on = isLocked(target);
  const main = h("button", { type: "button", className: "cv-rowbtn", title: on ? "Locked: click to select (Shift+click to multi-select). Drag does nothing until you unlock it" : "Click to select (Shift+click to multi-select), drag to move" }, ...label);
  main.onpointerdown = e => treeDrag(e, main, what, name, () => { select(target); show(); });
  const lock = h("button", { type: "button", className: "cv-lock", "aria-pressed": String(on), title: on ? "Unlock: allow moving and resizing" : "Lock: stop it being moved or resized in the Studio (not saved in the form)", "aria-label": `${on ? "Unlock" : "Lock"} ${name}`, onclick: (e: Event) => { e.stopPropagation(); toggleLock(target); } }, on ? "Locked" : "Lock");
  return h("div", { className: `cv-row ${cls}${selected ? " on" : ""}${on ? " is-locked" : ""}`, ...attrs }, main, lock);
}
function outlineSection(si: number, hit: (...x: string[]) => boolean, selectedKeys: Set<string>) {
  const ifq = /^if:\s*(.*)$/i.exec(outlineQ.trim()); // "if:" lists every question with a rule; "if: date" narrows it
  const s = t().sections[si], whole = !ifq && hit(String(si + 1), s.title);
  const word = (...x: string[]) => !ifq?.[1] || x.join(" ").toLowerCase().includes(ifq[1].toLowerCase());
  const items = seqOf(s).map((it): { b: Block } | { f: Field; qi: number } => ("field" in it ? { f: it.field, qi: s.fields.indexOf(it.field) } : { b: it.block })).filter(it => "b" in it ? !ifq && (whole || hit(blockName(it.b), "block")) : ifq ? rulesOf(it.f).length > 0 && word(`${si + 1}.${it.qi + 1}`, it.f.label, it.f.id) : whole || hit(`${si + 1}.${it.qi + 1}`, it.f.label, it.f.id));
  if (!items.length && !whole) return undefined;
  return h("li", { className: "cv-sec-li" },
    outlineRow("sec", selectedKeys.has(selKey({ si })), { "data-si": String(si) },
      [h("span", { className: "cv-no" }, String(si + 1)), glyph(s.bankOnly ? "Bank use section" : s.signoff ? "Signature section" : "Section"), h("span", { className: "cv-name" }, s.title || "Untitled"), h("span", { className: "cv-n" }, String(s.fields.length))],
      { kind: "section", si }, s.title || "Untitled", { si }, () => scrollTo(si)),
    h("ol", {}, ...items.map(it => "b" in it ? h("li", {}, h("div", { className: `cv-row item blk${selectedKeys.has(selKey({ si, block: it.b.id })) ? " on" : ""}`, "data-si": String(si), "data-block": it.b.id },
      ((b, main) => { main.onpointerdown = e => blockDrag(e, main, b.id, si, () => { select({ si, block: b.id }); document.querySelector(`.cv-blk[data-id="${CSS.escape(b.id)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }); }); return main; })(it.b,
        h("button", { type: "button", className: "cv-rowbtn", title: "Click to select, drag to reorder in its section (Alt+Up or Down moves the selected one)" },
          h("span", { className: "cv-no" }, "·"), glyph(KIND_NAME[it.b.type]), h("span", { className: "cv-name" }, blockName(it.b))))))
      : ((f, qi) => h("li", {}, outlineRow("item", selectedKeys.has(selKey({ si, id: f.id })), { "data-si": String(si), "data-id": f.id },
      [h("span", { className: "cv-no" }, `${si + 1}.${qi + 1}`), glyph(f.kind), h("span", { className: "cv-name" }, f.label || f.id), f.required === true ? h("i", { className: "cv-req", title: "Required" }) : null, ruleTip(f, num) ? h("span", { className: "cv-if", role: "img", title: ruleTip(f, num)!, "aria-label": ruleTip(f, num)! }, "if") : null].filter((x): x is HTMLElement | SVGElement => !!x),
      { kind: "field", id: f.id }, f.label || f.id, { si, id: f.id }, () => scrollTo(si, f.id))))(it.f, it.qi))));
}
/** Dragging a row of the outline: the same moves as on the page (a question before or after another, or into a section; a section before or after another). */
function treeDrag(e: PointerEvent, btn: HTMLElement, what: Dragged, name: string, click: () => void) {
  if (e.button !== 0) return;
  if (e.shiftKey && isFixed(t()) && (what.kind === "field" || what.kind === "section")) {
    e.preventDefault();
    e.stopPropagation();
    return toggleSel(selOf(what));
  }
  e.preventDefault();
  const x0 = e.clientX, y0 = e.clientY, stuck = what.kind === "field" ? locked.has(qLock(what.id)) : what.kind === "section" && (off("section-order") || locked.has(sLock(what.si)));
  let ghost: HTMLElement | undefined, drop: Drop | number | undefined;
  const clear = () => document.querySelectorAll(".cv-row.drop-before, .cv-row.drop-after").forEach(r => r.classList.remove("drop-before", "drop-after"));
  track(e, btn, ev => {
    if (stuck || (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5)) return;
    ghost ??= document.body.appendChild(h("div", { className: "cv-ghost" }, name.length > 40 ? `${name.slice(0, 38)}…` : name));
    Object.assign(ghost.style, { left: `${ev.clientX + 12}px`, top: `${ev.clientY + 10}px` });
    clear();
    drop = undefined;
    const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("#cvOutline .cv-row");
    if (!row || row.classList.contains("blk") || row.classList.contains("logo")) return;
    const r = row.getBoundingClientRect(), after = ev.clientY > r.top + r.height / 2, si = +row.dataset.si!, id = row.dataset.id;
    const at = (qi: number): Drop => ({ si, qi, page: 0, x: 0, y: 0, h: 0, vertical: false });
    drop = what.kind === "section" ? si + (after ? 1 : 0) : id ? at(locate(t(), id)!.qi + (after ? 1 : 0)) : at(after ? t().sections[si].fields.length : 0);
    row.classList.add(after ? "drop-after" : "drop-before");
  }, ok => {
    ghost?.remove();
    clear();
    if (!ok) return;
    if (!ghost) return click();
    if (drop === undefined) return;
    finishDrop(what, drop);
  });
}
/** Dragging a block row of the outline: before or after another row of the same section (a block is recorded as its place among the questions: `before`). */
function blockDrag(e: PointerEvent, btn: HTMLElement, id: string, si: number, click: () => void) {
  if (e.button !== 0) return;
  e.preventDefault();
  const x0 = e.clientX, y0 = e.clientY, stuck = off("design-block") || isLocked({ si, block: id }); // (canRecord refuses: no drag, only select)
  let ghost: HTMLElement | undefined, drop: { to: string; after: boolean } | undefined;
  const clear = () => document.querySelectorAll(".cv-row.drop-before, .cv-row.drop-after").forEach(r => r.classList.remove("drop-before", "drop-after"));
  track(e, btn, ev => {
    if (stuck || (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5)) return;
    ghost ??= document.body.appendChild(h("div", { className: "cv-ghost" }, blockName(blockAt(id)!.block)));
    Object.assign(ghost.style, { left: `${ev.clientX + 12}px`, top: `${ev.clientY + 10}px` });
    clear();
    drop = undefined;
    const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("#cvOutline .cv-row.item:not(.logo)"), to = row?.dataset.block ?? row?.dataset.id;
    if (!row || row.dataset.si !== String(si) || !to || to === id) return;
    const r = row.getBoundingClientRect(), after = ev.clientY > r.top + r.height / 2;
    drop = { to, after };
    row.classList.add(after ? "drop-after" : "drop-before");
  }, ok => {
    ghost?.remove();
    clear();
    if (!ok) return;
    if (!ghost) return click();
    if (drop) moveBlockTo(si, id, drop.to, drop.after);
  });
}
/** A block to just before or after another block or question of its section. */
function moveBlockTo(si: number, id: string, to: string, after: boolean) {
  edit(f => {
    const sec = f.sections[si], seq = seqOf(sec), from = seq.findIndex(x => "block" in x && x.block.id === id), [item] = seq.splice(from, 1);
    const at = seq.findIndex(x => ("block" in x ? x.block.id : x.field.id) === to);
    if (at < 0) return;
    seq.splice(at + (after ? 1 : 0), 0, item);
    setSeq(sec, seq);
    sel = { si, block: id };
  });
}
function scrollTo(si: number, id?: string) {
  const el = document.querySelector(id ? `.cv-q[data-id="${CSS.escape(id)}"]` : `.cv-sec[data-si="${si}"]`);
  el?.scrollIntoView({ block: "center", behavior: "smooth" });
}

// ---- the right-hand panel
function updateReviewCount(issues: Issue[]) {
  const n = issues.filter(i => i.level === "problem").length, tips = issues.length - n;
  const count = document.getElementById("cvCount")!;
  const stale = host.country?.()?.stale.length ?? 0;
  count.textContent = String(issues.length + stale || "");
  count.classList.toggle("bad", n > 0);
  count.title = `${n} problem${n === 1 ? "" : "s"}, ${tips} tip${tips === 1 ? "" : "s"}`;
}

function refreshPanel() { drawPanel(review(t(), laid)); }
/** The page's highlight for the question the pointer is over in the inspector (a card's "if", an "Answers here affect" chip). */
function hover(ids: string[]) {
  document.querySelectorAll(".cv-q.hl").forEach(el => el.classList.remove("hl"));
  for (const id of ids) document.querySelectorAll(`.cv-q[data-id="${CSS.escape(id)}"]`).forEach(el => el.classList.add("hl"));
}

function drawPanel(issues: Issue[]) {
  hover([]);
  document.getElementById("cvTabProps")!.setAttribute("aria-selected", String(tab === "props"));
  document.getElementById("cvTabReview")!.setAttribute("aria-selected", String(tab === "review"));
  updateReviewCount(issues);
  const panel = document.getElementById("cvPanel")!;
  const scrollTop = panel.scrollTop;
  const f = sel?.id ? locate(t(), sel.id)?.field : undefined;
  const blk = sel?.block ? blockAt(sel.block) : undefined;
  panel.replaceChildren(...(tab === "review" ? reviewPanel(issues) : extra().length ? multiPanel() : sel?.btn ? buttonPanel(sel.btn, sel.si) : sel?.logo ? logoPanel() : sel?.shape ? shapePanel(sel.shape) : sel?.qr ? qrPanel() : sel?.text !== undefined ? textPanel(sel.text) : blk ? blockPanel(blk.block, blk.si) : f ? questionPanel(f) : sel ? sectionPanel(t().sections[sel.si], sel.si) : headSel ? headPanel(headSel) : formPanel()));
  panel.scrollTop = scrollTop;
}

/** A labelled box that edits a value as it is typed (one undo step per edit). */
function textBox(label: string, value: string, set: (v: string) => void, opts: { long?: boolean; hint?: string; id?: string; mono?: boolean; settle?: () => string; off?: boolean; max?: number } = {}) {
  const input = h(opts.long ? "textarea" : "input", {
    value, id: opts.id ?? "", className: opts.mono ? "mono" : "", spellcheck: !opts.mono, disabled: !!opts.off, ...(opts.max ? { maxLength: opts.max } : {}), ...(opts.long ? { rows: 3 } : {}),
    onfocus: () => { typing = false; },
    oninput: (e: Event) => { if (!typing) { snapshot(); typing = true; } set((e.target as HTMLInputElement).value); host.changed(); render(true); },
    onblur: () => { typing = false; if (opts.settle) input.value = opts.settle(); },
  });
  return h("label", { className: "cv-field", ...(opts.off ? { title: whyNot() } : {}) }, h("span", {}, label), input, opts.hint ? h("small", {}, opts.hint) : "");
}
/** A row of buttons, one pressed: picks one of a few values. */
function segmented<V>(label: string, choices: [string, V][], value: V, set: (v: V) => void, hint?: string, off: boolean | ((v: V) => boolean) = false) {
  return h("div", { className: "cv-field" }, h("span", {}, label),
    h("div", { className: "cv-seg", role: "radiogroup", "aria-label": label }, ...choices.map(([name, v]) =>
      { const no = typeof off === "function" ? off(v) : off; // a disabled choice says why
        return h("button", { type: "button", role: "radio", "aria-checked": String(v === value), disabled: no, ...(no ? { title: recorded() ? whyNot() : "Locked: unlock it first." } : {}), onclick: (e: Event) => (e.currentTarget as HTMLElement).getAttribute("aria-checked") !== "true" && set(v) }, name); })),
    hint ? h("small", {}, hint) : "");
}
const tickBox = (label: string, on: boolean, set: (v: boolean) => void, hint?: string, off = false) =>
  h("label", { className: "cv-tick", ...(off ? { title: whyNot() } : {}) }, h("input", { type: "checkbox", checked: on, disabled: off, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), h("span", {}, label, hint ? h("small", {}, hint) : ""));
/** The inspector's groups are collapsible; each is remembered per viewer (only the first tab's Advanced starts shut). */
const SHUT = new Set(["Advanced", "Colours and borders", "Size and place"]); // (the last two are a question's own headings; other panels' Look / Position and size keep their defaults)
const groupStates = (): Record<string, boolean> => { try { return JSON.parse(remembered("groups") ?? "{}") ?? {}; } catch { return {}; } };
const chevron = () => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", "16"); s.setAttribute("height", "16"); s.setAttribute("aria-hidden", "true"); s.innerHTML = '<path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'; return s; };
/** "Lines in one box": how many lines the box has (each its own question: name, name_2, ...), and joining or splitting it. */
function linesGroup(f: Field) {
  const fields = t().sections[locate(t(), f.id)!.si].fields, i = leadOf(fields, f.id), n = 1 + validLines(fields, i).length, lead = fields[i];
  const step = (to: number) => () => {
    if (to < n) { const lost = lineLoss(t(), lead.id); if (lost.length && !confirm(`The last line has ${lost.join(", ")}. Remove the line anyway?`)) return; }
    edit(g => { setLineCount(g, lead.id, to, growSection); if (sel?.id && !locate(g, sel.id)) sel = { si: sel.si }; });
    document.getElementById(to < n && to > 1 ? "cvLinesLess" : "cvLinesMore")?.focus(); // (the panel was redrawn: the keyboard stays on the stepper)
  };
  const acts = [linesAct(f.id), ...joinActs(f.id)].filter((a): a is NonNullable<typeof a> => !!a);
  return group("Lines in one box",
    h("div", { className: "cv-inline" }, h("span", {}, "Lines:"),
      h("button", { type: "button", className: "cv-small", id: "cvLinesLess", "aria-label": "One line fewer", ...(n <= 1 || off("question-lines") ? { disabled: true, title: off("question-lines") ? whyNot() : undefined } : {}), onclick: step(n - 1) }, "-"),
      h("b", { id: "cvLinesN", "aria-live": "polite" }, String(n)),
      h("button", { type: "button", className: "cv-small", id: "cvLinesMore", "aria-label": "One line more", ...(n >= LINES_MAX || off("question-lines") ? { disabled: true, title: off("question-lines") ? whyNot() : undefined } : {}), onclick: step(n + 1) }, "+")),
    h("p", { className: "cv-lead" }, "Each line is its own answer in the data (name, name_2, ...)."),
    ...acts.map((a, k) => h("button", { type: "button", className: "cv-small", id: k === 0 && linesAct(f.id) ? "cvLines" : undefined, ...no("question-lines"), onclick: a.run }, a.label)));
}
function group(title: string, ...kids: (Node | string)[]) {
  const name = title.replace(/ \(\d+\)$/, ""); // "Problems (3)" is remembered as "Problems"
  const d = h("details", { className: "cv-group", "data-group": name, open: groupStates()[name] ?? !SHUT.has(name) }, h("summary", {}, h("span", {}, title), chevron()), h("div", { className: "cv-gb" }, ...kids));
  d.addEventListener("toggle", () => remember("groups", JSON.stringify({ ...groupStates(), [name]: d.open })));
  return d;
}
/** "Section 3: Title", or "Section 3" when the title is empty. */
const secName = (si: number) => `Section ${si + 1}${t().sections[si].title.trim() ? ": " + t().sections[si].title : ""}`;
/** The note about which countries an edit goes to ("All"): a group with no step number, so Basics is step 1. */
const scopeGroup = (title: string, ...kids: (Node | string)[]) => { const d = group(title, ...kids); d.classList.add("cv-scope"); return d; };
/** The top of the inspector: the kind's picture, the name, and where it is ("3.1 · page 1 · Text"). */
const headCard = (icon: SVGElement, name: string, meta: string) => h("div", { className: "cv-ih" }, h("span", { className: "cv-tb" }, icon), h("div", {}, h("div", { className: "cv-it", title: name }, name), h("div", { className: "cv-isub" }, meta)));

/** The form's own texts: the title, the instructions under it, the issuer and the form code (what the page header shows). */
/** "Reset header": deleted buttons and rule come back, their edits are cleared (for this version; Undo works). */
const resetHeaderButton = () => h("button", { type: "button", className: "cv-small", id: "cvResetHeader", disabled: off("form-header") || !(t().buttons || t().rule), title: "Brings back the Check form and Reset form buttons and the header rule if they were deleted, and clears their caption, move and thickness edits.", onclick: resetHeader }, "Reset header");
function formGroup(): Node {
  const f = t();
  return group("Form",
    textBox("Title", f.title, v => { f.title = v; }, { off: off("form-header"), max: HEADER_MAX.title }),
    textBox("Instructions under the title", f.note ?? "", v => { f.note = v; }, { long: true, off: off("form-header"), max: HEADER_MAX.note }),
    textBox("Issuer, at the top of every page", f.issuer ?? "", v => { f.issuer = v || undefined; }, { off: off("form-header"), max: HEADER_MAX.issuer }),
    textBox("Form code, in the header and footer", f.formCode ?? "", v => { f.formCode = v || undefined; }, { hint: `e.g. Form LC-01 · v1.0 · Nov 2026. The code and version also go into the QR code.${host.country?.() ? ` Saved in the ${host.country()!.base ? "All" : host.country()!.code} changes file, not in lc-form's form file.` : ""}${host.country?.()?.base === false ? ` ${host.country()!.code}'s mark (-${host.country()!.code}) is added after the version for you${host.country()!.also.length > 1 ? ` (showing ${host.country()!.code}, the first selected country in the order of the buttons; each country gets its own mark)` : ""}.` : ""}`, off: off("form-header"), max: HEADER_MAX.code }),
    textBox("Form code in QR (sf_code)", f.sfCode ?? "", v => { f.sfCode = /^[A-Za-z0-9-]{1,20}$/.test(v) ? v : undefined; }, { hint: "Identifies the form in the QR code: the first entry of its data. Letters, digits and hyphens, up to 20.", max: 20 }),
    resetHeaderButton(),
    convertButton(),
  );
}
/** "Supplementary form": a second smart form (the Bill of Exchange) that comes in below this one when the customer presses Add, filled from this form's answers by a table. One row of the table = the same fields as `attach.map` (pdfbuild/attach.js reads it; no row is code). */
const ATTACH_CASE_MAX = 100;
function attachGroup(): Node {
  const f = t(), a = f.attach, lock = off("form-attach"), mine = allFields(f), forms = attachable(), ok = attachOf(f);
  const pick = (aria: string, items: [string, string][], now: string, set: (v: string) => void, empty?: string) =>
    h("select", { "aria-label": aria, disabled: lock, onchange: (e: Event) => set((e.target as HTMLSelectElement).value) },
      ...(empty !== undefined ? [h("option", { value: "" }, empty)] : []), ...items.map(([v, text]) => h("option", { value: v, selected: v === now }, text)));
  const label = (text: string, ...kids: (Node | string)[]) => h("label", { className: "cv-field" }, h("span", {}, text), ...kids);
  const mineItems = mine.map(q => [q.id, `${num(q.id)} ${q.label || q.id}`] as [string, string]);
  const choose = pick("Supplementary form", forms.map(x => [x.file, x.form.title] as [string, string]), a?.form ?? "", file => {
    if (!file) return edit(g => { delete g.attach; });
    const other = forms.find(x => x.file === file)!, from = mine[0]?.id, to = other.form.sections.flatMap(s => s.fields)[0]?.id;
    if (!from || !to) return toast("Add a question to this form first.");
    edit(g => { g.attach = { form: file, code: "BE", label: "Bill of Exchange", map: [{ to: [to], from }] }; }); // (one starter row: the table may not be empty)
  }, "None");
  if (!a) return group("Supplementary form", h("p", { className: "cv-lead" }, "A second form that comes in below this one when the customer presses Add (in the PDF and in the Fill step), filled from this form's answers."), label("Form to add", choose));
  const theirs = ok ? ok.other.form.sections.flatMap(s => s.fields).map(q => [q.id, q.label || q.id] as [string, string]) : [];
  const text = (aria: string, value: string, set: (v: string) => void, max: number, placeholder = "") =>
    h("input", { type: "text", "aria-label": aria, value, maxLength: max, placeholder, disabled: lock, onchange: (e: Event) => set((e.target as HTMLInputElement).value) });
  const plain = (v: string) => v.replace(/[^A-Za-z0-9 ()-]/g, "").trim().slice(0, 40); // (readAttach: plain words only)
  const row = (i: number, change: (r: AttachRow) => void) => edit(g => change(g.attach!.map[i]));
  const rows = a.map.map((r, i) => {
    const list = (title: string, keys: string[], items: [string, string][], set: (k: string[]) => void, min: number) => h("div", { className: "cv-field" }, h("span", {}, title),
      ...keys.map((k, n) => h("div", { className: "cv-inline" }, pick(`${title} ${n + 1}`, items, k, v => set(keys.map((x, m) => (m === n ? v : x)))),
        h("button", { type: "button", className: "cv-x", disabled: lock || keys.length <= min, title: "Remove", "aria-label": `Remove ${title} ${n + 1}`, onclick: () => set(keys.filter((_, m) => m !== n)) }, "×"))),
      h("button", { type: "button", className: "cv-small", disabled: lock || keys.length >= 10, onclick: () => { const spare = items.find(([v]) => !keys.includes(v)); if (spare) set([...keys, spare[0]]); } }, "+ another"));
    const cases = Object.entries(r.cases ?? {}), putCases = (next: [string, string][]) => row(i, x => { if (next.length) x.cases = Object.fromEntries(next); else delete x.cases; });
    const dec = r.decimals;
    return h("div", { className: "cv-rule" }, h("div", {},
      h("strong", {}, `Row ${i + 1}`),
      list("Fills (box of the supplementary form)", r.to, theirs, to => row(i, x => { x.to = to; }), 1),
      label("From this form's question", pick("From this form's question", mineItems, r.from, v => row(i, x => { x.from = v; }))),
      list("Only when also answered", r.need ?? [], mineItems, need => row(i, x => { if (need.length) x.need = need; else delete x.need; }), 0),
      tickBox("Read-only while it has a value", !!r.lock, v => row(i, x => { if (v) x.lock = true; else delete x.lock; }), "The customer can type over it only when this is off.", lock),
      tickBox("It is an amount (decimals follow a currency question)", !!dec, v => row(i, x => { if (v) x.decimals = { of: mine.find(q => q.id !== r.from)?.id ?? r.from, zero: ["JPY"] }; else delete x.decimals; }), undefined, lock),
      ...(dec ? [label("Currency question", pick("Currency question", mineItems, dec.of, v => row(i, x => { x.decimals!.of = v; }))),
        label("Currencies with no decimals", text("Currencies with no decimals", dec.zero.join(", "), v => row(i, x => { const z = v.toUpperCase().split(/[\s,]+/).filter(c => /^[A-Z]{3}$/.test(c)); if (z.length) x.decimals!.zero = z; }), 60, "JPY, THB, TRY"))] : []),
      h("div", { className: "cv-field" }, h("span", {}, "Pick a text by the answer (optional)"),
        ...cases.map(([pickAns, to], n) => h("div", { className: "cv-inline" },
          text(`Answer ${n + 1}`, pickAns, v => putCases(cases.map((c, m) => (m === n ? [v, c[1]] : c))), 60, "answer"),
          text(`Text ${n + 1}`, to, v => putCases(cases.map((c, m) => (m === n ? [c[0], v] : c))), ATTACH_CASE_MAX, "text, {key} = another answer"),
          pick(`Insert an answer into text ${n + 1}`, mineItems, "", v => v && putCases(cases.map((c, m) => (m === n ? [c[0], `${c[1]}{${v}}`] : c))), "{answer}"),
          h("button", { type: "button", className: "cv-x", disabled: lock, title: "Remove", "aria-label": `Remove text ${n + 1}`, onclick: () => putCases(cases.filter((_, m) => m !== n)) }, "×"))),
        h("button", { type: "button", className: "cv-small", disabled: lock, onclick: () => putCases([...cases, [`answer ${cases.length + 1}`, ""]]) }, "+ text for an answer"),
        h("small", {}, "With texts, the answer to the question above picks one (no match: the box stays blank and open). {key} is another answer of this form.")),
      h("button", { type: "button", className: "cv-small danger", disabled: lock || a.map.length <= 1, title: a.map.length <= 1 ? "The table needs a row: choose None above to remove the supplementary form." : undefined,
        onclick: () => edit(g => { g.attach!.map.splice(i, 1); }) }, "Remove this row")));
  });
  return group("Supplementary form",
    label("Form to add", choose),
    label("Name in messages", text("Name in messages", a.label, v => edit(g => { g.attach!.label = plain(v) || "Bill of Exchange"; }), 40)),
    label("Add button says", text("Add button says", a.button ?? "", v => edit(g => { const c = plain(v); if (c) g.attach!.button = c; else delete g.attach!.button; }), 40, `Add ${a.label}`)),
    label("Remove button says", text("Remove button says", a.removeButton ?? "", v => edit(g => { const c = plain(v); if (c) g.attach!.removeButton = c; else delete g.attach!.removeButton; }), 40, `Remove ${a.label}`)),
    h("p", { className: "cv-lead" }, "The two buttons sit under the last page of questions. The table fills the supplementary form's boxes from this form's answers when it is added and when those answers change; a box the customer typed over stays."),
    ...rows,
    h("button", { type: "button", className: "cv-small", id: "cvAttachRow", disabled: lock || a.map.length >= 50, onclick: () => { const from = mine[0]?.id, to = theirs.find(([k]) => !a.map.some(r => r.to.includes(k)))?.[0] ?? theirs[0]?.[0]; if (from && to) edit(g => { g.attach!.map.push({ to: [to], from }); }); } }, "+ Add a row"),
    ...(ok ? [] : [h("p", { className: "error", role: "alert" }, (() => { try { readAttach(f); return ""; } catch (e) { return (e as Error).message; } })())]));
}

/** "Convert to freeform" (src/convert.ts): a laid-out design form becomes a hand-placed one, boxes where they are now. One way (Undo works); not for the stock smart forms or a country version. */
function convertButton(inLayout = false): Node {
  const f = t(), why = host.country?.() ? "Not in a country version: change lc-form's form file." : whyNotConvert(f);
  if (isFixed(f)) return inLayout ? h("span", {}) : h("p", { className: "cv-lead" }, "This form is placed by hand.");
  return h("div", { className: "cv-field" },
    h("button", { type: "button", className: "cv-small", id: inLayout ? "cvConvertLayout" : "cvConvert", ...(why ? { disabled: true } : {}), title: why ?? "Fix every section and question where it is now, so each can be dragged and resized.", onclick: () => {
      if (!confirm("Convert to freeform?\n\nEvery card and box is fixed where it is now, so you can drag and resize each one. The form no longer re-flows when you add or change questions, and there is no way back except Undo. Questions, rules and the QR code are not changed.")) return;
      try { const c = convertToFreeform(t()); edit(form => { const o = form as unknown as Record<string, unknown>; for (const k of Object.keys(o)) delete o[k]; Object.assign(o, c); }); sel = undefined; toast("Converted: every card and box can now be dragged. Undo puts the flowing layout back."); }
      catch (e) { toast((e as Error).message); }
    } }, "Convert to freeform"),
    h("small", {}, why ?? "One way: afterwards the form is placed by hand (Undo works)."));
}
const HEAD_NAMES: Record<HeadPart, string> = { issuer: "Issuer", title: "Form title", code: "Form code", note: "Instructions under the title", check: "Check form button", reset: "Reset form button", rule: "Header rule" };
const moveNumber = (label: string, value: number | undefined, set: (n: number) => void, hint?: string) =>
  h("label", { className: "cv-field" }, h("span", {}, label), h("input", { type: "number", min: String(-W), max: String(W), step: "1", value: value ?? "", placeholder: "0", "aria-label": label,
    onchange: (e: Event) => { const n = Number((e.target as HTMLInputElement).value); set(Number.isFinite(n) ? Math.round(n) : 0); } }), hint ? h("small", {}, hint) : "");
/** The panel of a selected header part: the form's texts, or the settings of a button or the rule. */
function headPanel(part: HeadPart): Node[] {
  if (isMovable(part)) return movablePanel(part);
  const card = headCard(glyph("Heading"), HEAD_NAMES[part], "page header · page 1");
  return [card, ...designCountry(`head:${part}`, HEAD_NAMES[part].toLowerCase()), ...designCountry("head:sizes", "header font sizes"), h("p", { className: "cv-lead" }, "Click the text on the page again, or double-click it, to type over it."), sizeGroup(part), formGroup(), styleGroup()];
}
/** Sets the font size of a page-1 header text (kept in its range; the default size is stored as nothing). */
function setSize(part: keyof HeaderSizes, n: number) {
  edit(f => { const s = cleanSizes({ ...f.sizes, [part]: n }); if (s) f.sizes = s; else delete f.sizes; });
}
/** "Font size": presets and a number box (pt) for the selected header text; the default is the size lc-form draws it at. */
function sizeGroup(part: keyof HeaderSizes): Node {
  const { dflt, min, max } = HEADER_SIZE[part], now = headerSizes(t().sizes)[part], lock = off("form-header");
  const presets = (part === "title" ? [12, 14, 16, 18, 20, 24] : [7, 8, 9, 10, 12, 14]).filter(n => n >= min && n <= max);
  return group("Font size",
    segmented("Size (points)", presets.map(n => [n === dflt ? `${n} (default)` : String(n), n] as [string, number]), now, n => setSize(part, n), undefined, lock),
    h("label", { className: "cv-field" }, h("span", {}, `Or type a size (${min} to ${max})`), h("input", { type: "number", id: "cvHeadSize", min: String(min), max: String(max), step: "0.5", value: String(now), disabled: lock, "aria-label": "Font size in points",
      onchange: (e: Event) => { const n = (e.target as HTMLInputElement).value.trim() === "" ? dflt : Number((e.target as HTMLInputElement).value); setSize(part, Number.isFinite(n) ? n : dflt); } }),
      h("small", {}, `The default is ${dflt}. A long title wraps and the instructions and the form move down.`)));
}

function btnColorField(label: string, now: string | undefined, dflt: string, set: (v: string | undefined) => void) {
  const hex = h("input", { type: "text", value: now ?? "", placeholder: dflt, maxLength: 7, spellcheck: false, "aria-label": `${label} as #RRGGBB`, className: "mono", onchange: (e: Event) => {
    const v = (e.target as HTMLInputElement).value.trim();
    if (!v) return set(undefined);
    if (!hexRGB(v)) { toast(`${label} must be #RRGGBB.`); return refreshPanel(); }
    if (tooRed(v)) { toast(`${label} ${v} is too close to the red that means mandatory, so it was ignored.`); return refreshPanel(); }
    set(v.toLowerCase());
  } });
  const pick = h("input", { type: "color", value: now ?? dflt, "aria-label": `${label}: pick a colour`, onchange: (e: Event) => {
    const v = (e.target as HTMLInputElement).value;
    if (tooRed(v)) { toast(`${label} ${v} is too close to the red that means mandatory, so it was ignored.`); return refreshPanel(); }
    set(v.toLowerCase());
  } });
  return h("label", { className: "cv-field" }, h("span", {}, label), h("div", { className: "cv-inline" }, pick, hex, ...(now ? [h("button", { type: "button", className: "cv-small", onclick: () => set(undefined) }, "Reset")] : [])));
}
/** A button's or the rule's settings: caption, shown or hidden, position, size, colours, corner radius. */
function movablePanel(part: "check" | "reset" | "rule"): Node[] {
  const lock = off("form-header"), f = t(), isRule = part === "rule";
  const card = headCard(glyph(isRule ? "Divider" : "Button"), HEAD_NAMES[part], "page header · every page");
  const e = isRule ? f.rule : f.buttons?.[part], hidden = !!e?.hide, home = headerButtons(1, undefined, laid?.headerShift).find(b => b.which === part)?.caption;
  const go = (patch: Record<string, unknown>) => (isRule ? setRule(patch) : setButton(part as "check" | "reset", patch));
  const dy = e?.dy, dx = (e as { dx?: number } | undefined)?.dx;
  const be = isRule ? undefined : (e as ButtonEdit | undefined);
  const keys = isRule ? "Drag it, or press Up / Down to move it a point (Shift: ten)." : "Drag it on the page, drag any corner/edge handle to resize, or press the arrow keys to move a point (Shift: ten).";
  return [card, ...designCountry(isRule ? "head:rule" : "head:buttons", isRule ? "header rule" : "header buttons"),
    group(isRule ? "Rule" : "Button",
      ...(isRule ? [] : [textBox(`Caption (blank: ${home})`, be?.caption ?? "", v => { const b = cleanButtons({ ...f.buttons, [part]: { ...f.buttons?.[part as "check" | "reset"], caption: v } }); if (b) f.buttons = b; else delete f.buttons; }, { off: lock, max: CAPTION_MAX, hint: "Up to 30 characters." })]),
      ...(isRule ? [segmented("Thickness", [["Thin", 0.5], ["Normal", 1], ["Medium", 1.5], ["Thick", 3]] as [string, number][], f.rule?.w ?? 1.5, v => go({ w: v }), "The same on every page.", lock)] : []),
      tickBox(isRule ? "Show the rule" : "Show this button", !hidden, v => go({ hide: !v }), undefined, lock),
      ...(isRule ? [] : [
        moveNumber("Move right (points)", dx, n => go({ dx: n })),
        moveNumber("Move up (points)", dy, n => go({ dy: n }), keys),
        numberBox("Width (points, 20 to 595)", be?.w, be?.size ? "auto" : "64", 20, Math.round(W), v => go({ w: v })),
        numberBox("Height (points, 10 to 120)", be?.h, be?.size ? String(be.size * 2) : "13", 10, 120, v => go({ h: v })),
        numberField("Font size (points, 6 to 18)", be?.size ?? 8, 6, 18, v => go({ size: v })),
        numberField("Corner radius (points, 0 to 20)", be?.r ?? (be?.size ? 3 : 0), 0, 20, v => go({ r: v })),
        btnColorField("Fill colour", be?.bg, be?.size ? "#f4f5f7" : "#000000", v => go({ bg: v })),
        btnColorField("Border colour", be?.border, be?.size ? "#c9cdd2" : "#000000", v => go({ border: v })),
        btnColorField("Text colour", be?.color, be?.size ? "#333333" : "#ffffff", v => go({ color: v })),
      ]),
      ...(isRule ? [moveNumber("Move up (points)", dy, n => go({ dy: n }), keys)] : []),
      h("button", { type: "button", className: "cv-small", id: "cvHeadHome", disabled: lock || !e, onclick: () => edit(g => { if (isRule) delete g.rule; else { const bs = cleanButtons({ ...g.buttons, [part]: undefined }); if (bs) g.buttons = bs; else delete g.buttons; } }) }, "Put back as it was"),
      h("button", { type: "button", className: "cv-small danger", id: "cvHeadDelete", disabled: lock || hidden, onclick: () => deleteHead(part) }, "Delete"),
      resetHeaderButton()),
  ];
}
function buttonPanel(btn: BtnTarget, si: number): Node[] {
  const isQr = btn.kind === "qr";
  const box = buttonBox(btn, si);
  const ed = isQr ? t().qrButtons?.[btn.which] : t().sections[si]?.buttonEdits?.[btn.name];
  const defCaption = isQr ? (btn.which === "save" ? "Save and Print" : btn.which === "generate" ? "Generate QR Code" : "Print Form") : BUTTONS[btn.name];
  const defW = isQr ? (btn.which === "save" ? 300 : 150) : 110, defH = isQr ? 22 : 18, defSize = isQr ? 10 : 8;
  const go = (patch: Record<string, unknown>) => patchBtnEdit(btn, si, () => patch);
  return [
    headCard(glyph("Button"), ed?.caption || defCaption, `${isQr ? "QR button" : `Section ${si + 1} button`}${box ? ` · page ${box.page + 1}` : ""}`),
    group("Button",
      textBox(`Caption (blank: ${defCaption})`, ed?.caption ?? "", v => go({ caption: v }), { max: CAPTION_MAX }),
      moveNumber("Move right (points)", ed?.dx, n => go({ dx: n })),
      moveNumber("Move up (points)", ed?.dy, n => go({ dy: n }), "Drag on the page, drag handles to resize, or use arrow keys (Shift: 8)."),
      numberBox("Width (points, 20 to 595)", ed?.w, String(defW), 20, Math.round(W), v => go({ w: v })),
      numberBox("Height (points, 10 to 120)", ed?.h, String(defH), 10, 120, v => go({ h: v })),
      numberField("Font size (points, 6 to 18)", ed?.size ?? defSize, 6, 18, v => go({ size: v })),
      numberField("Corner radius (points, 0 to 20)", ed?.r ?? 0, 0, 20, v => go({ r: v })),
      btnColorField("Fill colour", ed?.bg, "#000000", v => go({ bg: v })),
      btnColorField("Border colour", ed?.border, "#000000", v => go({ border: v })),
      btnColorField("Text colour", ed?.color, "#ffffff", v => go({ color: v })),
      h("div", { className: "cv-actions" },
        h("button", { type: "button", className: "cv-small", disabled: !ed, onclick: () => edit(f => {
          if (btn.kind === "qr" && f.qrButtons) { delete f.qrButtons[btn.which]; if (!Object.keys(f.qrButtons).length) delete f.qrButtons; }
          else if (btn.kind === "sec" && f.sections[si]?.buttonEdits) { delete f.sections[si].buttonEdits![btn.name]; if (!Object.keys(f.sections[si].buttonEdits!).length) delete f.sections[si].buttonEdits; }
        }) }, "Reset to default"),
        h("button", { type: "button", className: "cv-small danger", onclick: () => deleteSelection() }, isQr ? "Hide button" : "Remove button")),
    ),
  ];
}

/** "Country version: Singapore, Indonesia, Taiwan" (all the selected countries, in the order of the country buttons), or "All". */
const cvTitle = (cv: { base: boolean; code: string; also: string[] }) => (cv.base ? "All" : `Country version: ${countryNames(cv.also.length ? cv.also : [cv.code])}`);

function formPanel(): Node[] {
  const cv = host.country?.();
  const lockedShapes = (t().shapes ?? []).filter(s => s.locked).length;
  return [
    ...(cv ? [scopeGroup(cvTitle(cv),
      h("p", { className: "cv-lead" }, cv.base
        ? "Edits apply to All countries, on top of lc-form's forms, and every country gets them (unless it changed the same question). Here you can hide, move and add questions, change a question's wording, required, most characters, options, width, answer box length, label beside the box and paragraph height, set a question's rules (mandatory when, locked until), change a section's title, note, width and minimum height, add, duplicate, move and delete whole sections, and set the header logo and the design blocks."
        : `Edits are recorded ${cv.also.length > 1 ? `in each selected country's changes (${cv.also.join(", ")})` : `as ${cv.code}'s changes`}; All stays as it is. A country can do the same: hide, move and add questions, and change wording, required, most characters, options, widths, answer box length, label beside the box, paragraph height, set a question's rules (mandatory when, locked until), change a section's title, note, width and minimum height, add, duplicate, move and delete whole sections, and set the header logo and the design blocks.`),
      ...cv.hidden.map(q => h("div", { className: "cv-inline" }, h("small", {}, `Hidden: ${q.label}`), backButton(q.id, "Show again"))))] : []),
    h("p", { className: "cv-lead" }, "Nothing selected: these are the form's own settings. Click a question or a section heading on the page to change it."),
    ...(lockedShapes > 0 ? [group(`Locked page items (${lockedShapes})`, h("p", { className: "cv-lead" }, `${lockedShapes} page item${lockedShapes === 1 ? "" : "s"} (cards, lines, badges) ${lockedShapes === 1 ? "is" : "are"} locked. Unlock to move or resize them on the canvas.`),
      h("button", { type: "button", className: "cv-small", id: "cvUnlockAllProps", onclick: () => edit(f => { for (const s of f.shapes ?? []) delete s.locked; }) }, `Unlock all locked items (${lockedShapes})`))] : []),
    formGroup(),
    attachGroup(),
    styleGroup(),
    profileGroup({ scope: "form", o: t() }),
    group("Header logo", ...logoControls()),
    ...(off("form-settings") ? [] : [group("Checks across answers", ...checksEditor())]), // (checks are part of lc-form's form file)
  ];
}

function checksEditor(): Node[] {
  const f = t(), fields = allFields(f);
  const name = (id: string) => `${num(id)} ${fields.find(q => q.id === id)?.label ?? id}`;
  const ofB = (id: string) => (id === TODAY ? "today's date" : name(id));
  const say = (c: Check) => c.t === "order" ? `${name(c.a)} ${c.s ? "is after" : "is on or after"} ${name(c.b)}`
    : c.t === "cmp" ? `${name(c.a)} is ${DATE_OPS[c.op]} ${ofB(c.b)}`
    : c.t === "range" ? `${name(c.a)} is from ${c.lo} to ${c.hi}` : `${name(c.a)} has the length set for ${name(c.b)}`;
  const list = (f.checks ?? []).map((c, i) => h("div", { className: "cv-rule" },
    h("div", {}, h("strong", {}, say(c)), h("small", {}, `Otherwise: "${c.m}"`)),
    h("button", { type: "button", className: "cv-x", title: "Remove this check", "aria-label": "Remove this check", onclick: () => edit(x => { x.checks!.splice(i, 1); if (!x.checks!.length) delete x.checks; }) }, "×")));
  const dates = fields.filter(q => q.kind === "date"), numbers = fields.filter(q => q.kind === "text" && q.format && /amount|number/.test(q.format));
  const pick = (qs: Field[]) => h("select", {}, ...qs.map(q => h("option", { value: q.id }, `${num(q.id)} ${q.label}`)));
  const kind = h("select", { "aria-label": "Kind of check" }, ...(Object.keys(DATE_OPS) as DateOp[]).map(op => h("option", { value: op }, `Date is ${DATE_OPS[op]}`)), h("option", { value: "range" }, "Number is from … to …"));
  const pickB = () => h("select", { "aria-label": "Compared with" }, h("option", { value: TODAY }, "Today's date"), ...dates.map(q => h("option", { value: q.id }, `${num(q.id)} ${q.label}`)));
  const a = pick(dates), b = pickB(), lo = h("input", { type: "number", value: "0", "aria-label": "From" }), hi = h("input", { type: "number", value: "100", "aria-label": "To" });
  const msg = h("input", { placeholder: "Message when it fails", "aria-label": "Message" });
  const extra = h("div", { className: "cv-inline" }, b);
  kind.onchange = () => {
    const range = kind.value === "range";
    a.replaceChildren(...[...pick(range ? numbers : dates).children]);
    extra.replaceChildren(...(range ? [lo, h("span", {}, "to"), hi] : [b]));
  };
  const add = h("button", { type: "button", onclick: () => {
    if (!a.value) return;
    const op = kind.value as DateOp, m = msg.value.trim() || (kind.value === "range" ? "Please check this answer." : `must be ${DATE_OPS[op]} ${ofB(b.value)}`);
    const c: Check = kind.value === "range" ? { t: "range", a: a.value, lo: +lo.value, hi: +hi.value, m }
      : (op === "ge" || op === "gt") && b.value !== TODAY ? { t: "order", a: a.value, b: b.value, s: op === "gt" ? 1 : 0, m } // (the older kind: the form file has it)
      : { t: "cmp", a: a.value, b: b.value, op, m };
    edit(x => { (x.checks ??= []).push(c); });
  } }, "Add check");
  const none = h("p", { className: "cv-lead" }, "None. A check compares answers when the person presses Check form, e.g. an expiry date after the issue date.");
  return [...(list.length ? list : [none]), h("div", { className: "cv-new-rule" }, kind, a, extra, msg, add)];
}

/** A number box that sets (or, blank, removes) a value, kept between min and max. */
const numberBox = (label: string, value: number | undefined, placeholder: string, min: number, max: number, set: (n: number | undefined) => void, hint?: string) =>
  h("label", { className: "cv-field" }, h("span", {}, label), h("input", { type: "number", min: String(min), max: String(max), value: value ?? "", placeholder, "aria-label": label,
    onchange: (e: Event) => { const raw = (e.target as HTMLInputElement).value; set(raw === "" || !Number.isFinite(Number(raw)) ? undefined : Math.round(Math.min(max, Math.max(min, Number(raw))))); } }), hint ? h("small", {}, hint) : "");
const picture = (img: string, alt: string) => { const url = imageUrl(img); return url ? h("img", { className: "cv-thumbimg", src: url, alt }) : h("p", { className: "cv-lead cv-warn" }, "Image not found in this browser: replace or remove it."); };
const ALIGN3: [string, "left" | "center" | "right"][] = [["Left", "left"], ["Center", "center"], ["Right", "right"]];

// ---- Style: sizes, spacing and colours of the form (si undefined) or of one section (its header colours and spacing)
let styleNote: string | undefined; // what the last colour or number refused
const STYLE_NUM: Record<string, string> = { sectionSize: "Section heading size", labelSize: "Question label size", textSize: "Answer text size", sectionGap: "Between sections", questionGap: "Between questions", sectionPad: "Section padding" };
const STYLE_COL: Record<string, [string, string]> = { textColor: ["Text colour", "#000000"], bandColor: ["Section heading band", "#e0e0e0"], bandText: ["Section heading text", "#000000"], borderColor: ["Box borders", "#000000"] };
const styleOfWho = (si?: number) => (si === undefined ? t().style : t().sections[si]?.style) as Record<string, number | string> | undefined;
/** Sets (value) or clears (undefined) one style key of the form or a section, checked the way a file is (clamped, #RRGGBB only, not near the mandatory red); a refusal is said under the controls. */
function setStyle(si: number | undefined, key: string, value: number | string | undefined) {
  const cur = styleOfWho(si) ?? {}, merged: Record<string, unknown> = { ...cur };
  if (value === undefined) delete merged[key]; else merged[key] = value;
  const r = readStyle(merged, si !== undefined);
  styleNote = r.notes.join(" ") || undefined;
  if (JSON.stringify(r.style ?? {}) === JSON.stringify(cur)) { refreshPanel(); return; } // nothing to change (a refused colour)
  edit(f => { const o = si === undefined ? f : f.sections[si]; if (r.style) o.style = r.style; else delete o.style; });
}
function styleNum(si: number | undefined, key: string) {
  const [lo, hi] = STYLE_RANGE[key as keyof typeof STYLE_RANGE], now = styleOfWho(si)?.[key], lock = off("style");
  return h("label", { className: "cv-field" }, h("span", {}, `${STYLE_NUM[key]} (${lo} to ${hi} pt)`), h("input", { type: "number", min: String(lo), max: String(hi), step: "0.5", value: now ?? "", placeholder: `${STYLE_DEFAULT[key as keyof typeof STYLE_DEFAULT]}`, disabled: lock, "aria-label": STYLE_NUM[key],
    onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); setStyle(si, key, v === "" ? undefined : Number(v)); } }));
}
/** A section whose container is a card: its fill and border colours are edited with its other Colours. */
const cardColours = (s: Section) => styleProfile(t(), s).secCard || (isFixed(t()) && !!t().profile);
function styleCol(si: number | undefined, key: string) {
  const [label, dflt] = STYLE_COL[key], now = styleOfWho(si)?.[key] as string | undefined, lock = off("style");
  const hex = h("input", { type: "text", value: now ?? "", placeholder: "default", maxLength: 7, spellcheck: false, disabled: lock, "aria-label": `${label} as #RRGGBB`, className: "mono",
    onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); setStyle(si, key, v === "" ? undefined : v); } });
  const pick = h("input", { type: "color", value: now ?? dflt, disabled: lock, "aria-label": `${label}: pick a colour`, onchange: (e: Event) => setStyle(si, key, (e.target as HTMLInputElement).value) });
  return h("label", { className: "cv-field" }, h("span", {}, label), h("div", { className: "cv-inline" }, pick, hex));
}
/** The Style group: sizes, spacing and colours, each with its own reset. For a section (si): only its heading colours and spacing. */
function styleGroup(si?: number): Node {
  const own = si !== undefined, lock = off("style");
  const sec = own ? t().sections[si!] : undefined, card = !!sec && cardColours(sec), CARD: [string, string][] = [["secFill", "Card fill"], ["secBorder", "Card border"]];
  const part = (title: string, keys: string[], col: boolean, cardRows = false) => h("div", { className: "cv-sub", "data-style": title },
    h("p", { className: "cv-lead" }, title),
    ...keys.map(k => (col ? styleCol(si, k) : styleNum(si, k))),
    ...(cardRows ? CARD.map(([k, label]) => profileField({ scope: "section", o: sec! }, k, "c", label)) : []), // (the card's own colours sit with the heading colours: one place for a section's colours)
    h("button", { type: "button", className: "cv-small", disabled: lock || !(keys.some(k => styleOfWho(si)?.[k] !== undefined) || (cardRows && CARD.some(([k]) => sec!.look?.[k as "secFill"] !== undefined))), onclick: () => {
      styleNote = undefined;
      const next: Record<string, unknown> = { ...styleOfWho(si) }; keys.forEach(k => delete next[k]);
      const r = readStyle(next, own);
      edit(f => {
        const o = own ? f.sections[si!] : f; if (r.style) o.style = r.style; else delete o.style;
        if (cardRows && sec!.look) { for (const [k] of CARD) delete sec!.look[k as "secFill"]; if (!Object.keys(sec!.look).length) delete sec!.look; }
      });
    } }, `Reset ${title.toLowerCase()} to default`));
  return group("Style",
    ...(own ? [] : [segmented<string | undefined>("Theme", [["Soft Compact", "soft-compact"], ["Classic boxed", "classic"]], t().theme, v => edit(f => { f.theme = v as "soft-compact" | "classic"; delete f.profile; }), // (one undo step; the form's own profile tokens go, a section's or question's own look stays and wins)
      "Soft Compact: rounded light cards, pill answer boxes, labels beside their boxes. Classic boxed: sharp black-bordered cells. A question's own look (Colours and borders) still wins.", lock)]),
    ...(own ? [] : [h("p", { className: "cv-lead" }, "Sizes, spacing and colours for the whole form. Arial throughout. Blank = the design's own value. A text, border or heading band colour near the mandatory red is refused: red keeps its meaning."),
      part("Sizes", ["sectionSize", "labelSize", "textSize"], false),
      h("label", { className: "cv-field" }, h("span", {}, `Form title size (${HEADER_SIZE.title.min} to ${HEADER_SIZE.title.max} pt)`), h("input", { type: "number", id: "cvStyleTitle", min: String(HEADER_SIZE.title.min), max: String(HEADER_SIZE.title.max), step: "0.5", value: t().sizes?.title ?? "", placeholder: String(HEADER_SIZE.title.dflt), disabled: off("form-header"), "aria-label": "Form title size",
        onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); setSize("title", v === "" ? HEADER_SIZE.title.dflt : Number(v)); } }))]),
    part("Spacing", own ? ["questionGap", "sectionPad"] : ["sectionGap", "questionGap", "sectionPad"], false),
    part("Colours", own ? ["bandColor", "bandText"] : ["textColor", "bandColor", "bandText", "borderColor"], true, card),
    ...(styleNote ? [h("p", { className: "cv-lead cv-warn", role: "alert", id: "cvStyleNote" }, styleNote)] : []),
    ...(own ? [h("small", {}, "Only for this section; blank = the form's.")] : []));
}

// ---- Style profile: the form's design tokens (preset + keys), and a section's or question's overrides of them
type ProfTarget = { scope: "form"; o: Template } | { scope: "section"; o: Section } | { scope: "question"; o: Field; s?: Section };
const PROFILE_PARTS: [string, [string, "n" | "c" | "f", string][]][] = [
  ["Section container", [["secFill", "c", "Fill"], ["secBorder", "c", "Border colour"], ["secBorderW", "n", "Border width (pt)"], ["secRadius", "n", "Corner radius (pt)"], ["secShadow", "f", "Soft shadow"], ["secCard", "f", "Card (rounded light container drawn from the section's frame)"]]],
  ["Answer boxes", [["boxFill", "c", "Fill"], ["boxBorder", "c", "Border colour"], ["boxBorderW", "n", "Border thickness (pt)"], ["boxRadius", "n", "Corner radius (pt)"], ["boxHeight", "n", "Height (pt, 0 = by the text)"], ["textSize", "n", "Font size of the answer (pt)"], ["boxRule", "c", "Inner rules (lines of one box)"]]],
  ["Typography", [["headBold", "f", "Section heading bold"], ["labelBeside", "f", "Label beside its box (not above)"], ["labelColor", "c", "Label colour"]]],
  ["Tick boxes and pick-ones", [["tickSize", "n", "Size (pt)"], ["tickBorder", "c", "Border colour"]]],
];
const profHex = (c: ProfRGB | undefined, dflt: string) => (c ? `#${c.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}` : dflt);
let profileNote: string | undefined;
const ownLook = (g: ProfTarget) => (g.scope === "form" ? g.o.profile : g.o.look) as Record<string, unknown> | undefined;
/** Sets (value) or clears (undefined) one token of the form's profile or of a section's / question's own look, checked the way a file is; a refusal is said under the controls. */
function setProfile(g: ProfTarget, key: string, value: unknown) {
  const cur = ownLook(g) ?? {}, merged: Record<string, unknown> = { ...cur };
  if (value === undefined) delete merged[key]; else merged[key] = value;
  const r = readProfile(merged, g.scope);
  profileNote = r.notes.join(" ") || undefined;
  if (JSON.stringify(r.profile ?? {}) === JSON.stringify(cur)) { refreshPanel(); return; }
  edit(() => { const o = g.o as { profile?: unknown; look?: unknown }, k = g.scope === "form" ? "profile" : "look"; if (r.profile) o[k] = r.profile; else delete o[k]; if (g.scope === "question" && key === "boxRadius" && typeof value === "number" && value > 0 && isFixed(t()) && !t().profile) t().profile = { boxRadius: 0 }; }); // (a hand-placed form opts in to rounded boxes by having a profile)
}
function profileField(g: ProfTarget, key: string, kind: "n" | "c" | "f", label: string) {
  const own = ownLook(g)?.[key], sec = g.scope === "section" ? g.o : g.scope === "question" ? g.s : undefined, ques = g.scope === "question" ? g.o : undefined;
  const eff = styleProfile(t(), sec, ques) as unknown as Record<string, unknown>, lock = off("style"), mark = own === undefined ? "" : " (own)";
  if (kind === "f") return tickBox(label + mark, (own ?? eff[key]) === true, v => setProfile(g, key, v), undefined, lock);
  if (kind === "n") {
    const [lo, hi] = PROFILE_RANGE[key as keyof typeof PROFILE_RANGE];
    return h("label", { className: "cv-field" }, h("span", {}, `${label} (${lo} to ${hi})${mark}`), h("input", { type: "number", min: String(lo), max: String(hi), step: "0.25", value: own ?? "", placeholder: String(eff[key]), disabled: lock, "aria-label": label,
      onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); setProfile(g, key, v === "" ? undefined : Number(v)); } }));
  }
  const now = typeof own === "string" ? own : undefined, shown = profHex(eff[key] as ProfRGB | undefined, key.endsWith("Fill") ? "#ffffff" : "#000000");
  const hex = h("input", { type: "text", value: now ?? "", placeholder: eff[key] ? shown : "none", maxLength: 7, spellcheck: false, disabled: lock, "aria-label": `${label} as #RRGGBB`, className: "mono",
    onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); setProfile(g, key, v === "" ? undefined : v); } });
  const pick = h("input", { type: "color", value: now ?? shown, disabled: lock, "aria-label": `${label}: pick a colour`, onchange: (e: Event) => setProfile(g, key, (e.target as HTMLInputElement).value) });
  return h("label", { className: "cv-field" }, h("span", {}, label + mark), h("div", { className: "cv-inline" }, pick, hex));
}
/** The Style profile group of the form (preset and tokens), and the "Look" group of a section or a question (only the tokens it overrides; "Reset to profile" gives them all back). */
function profileGroup(g: ProfTarget): Node {
  const allowed = g.scope === "form" ? undefined : (PROFILE_SCOPE[g.scope] as readonly string[]), lock = off("style"), own = ownLook(g);
  const inColours = (k: string) => g.scope === "section" && cardColours(g.o) && (k === "secFill" || k === "secBorder"); // (a card's fill and border are in the section's Colours: not asked twice)
  const parts = PROFILE_PARTS.map(([title, keys]) => ({ title, keys: keys.filter(([k]) => (!allowed || allowed.includes(k)) && !inColours(k) && !(g.scope === "form" && k === "textSize") /* (the form's is in Style) */ && !(g.scope === "question" && k === "labelBeside") /* (the question's is its Label placement) */) })).filter(p => p.keys.length);
  const preset = (g.scope === "form" ? g.o.profile?.preset : undefined) ?? "classic";
  const boxed = g.scope === "question" && ["text", "long", "date", "select"].includes(g.o.kind), eff = g.scope === "question" ? styleProfile(t(), g.s, g.o) : undefined;
  const rounded = boxed ? tickBox("Rounded box (the box and its field are one thing: they move, resize, copy and delete together)", (eff?.boxRadius ?? 0) > 0, v => { if (v && isFixed(t()) && !t().profile) edit(() => { t().profile = { boxRadius: 0 }; }); /* a hand-placed form opts in to rounded boxes by having a profile */ setProfile(g, "boxRadius", v ? (eff && eff.boxRadius > 0 ? eff.boxRadius : 3) : 0); }, undefined, lock) : undefined;
  const d = group(g.scope === "form" ? "Style profile" : g.scope === "question" ? "Colours and borders" : boxed ? "Box" : "Look",
    ...(rounded ? [rounded] : []),
    h("p", { className: "cv-lead" }, g.scope === "form"
      ? "The design tokens every section and question of this form follows, so a new question, drop-down, tick group or section looks like the rest. Pick a preset, then change any token. Blank = the preset's value."
      : g.scope === "question" ? "Only for this question. Leave a box blank to use the form's look." : `Overrides for this ${g.scope} only; blank = the form's profile.`),
    ...(g.scope === "form" ? [segmented("Preset", (Object.keys(PRESET_NAMES) as (keyof typeof PRESET_NAMES)[]).map(k => [PRESET_NAMES[k], k] as [string, string]), preset, v => setProfile(g, "preset", v), "Classic grid: sharp black-bordered cells (the look before profiles). Soft cards: rounded light cards, soft boxes." + (t().theme ? " The form's Theme (Style) replaces the preset." : ""), lock)] : []),
    ...parts.map(p => h("div", { className: "cv-sub", "data-profile": p.title }, h("p", { className: "cv-lead" }, p.title), ...p.keys.map(([k, kind, label]) => profileField(g, k, kind, label)))),
    ...(profileNote ? [h("p", { className: "cv-lead cv-warn", role: "alert", id: "cvProfileNote" }, profileNote)] : []),
    h("button", { type: "button", className: "cv-small", id: "cvProfileReset", disabled: lock || !own || !Object.keys(own).length,
      onclick: () => { profileNote = undefined; edit(() => { const o = g.o as { profile?: unknown; look?: unknown }; delete o[g.scope === "form" ? "profile" : "look"]; }); } }, g.scope === "form" ? "Reset to Classic grid" : "Reset to profile"));
  if (profileNote) d.open = true; // the alert must not sit in a shut group
  return d;
}

/** The Header logo controls (the form's properties, and the panel of a selected logo). */
function logoControls(): Node[] {
  const l = t().logo, pick = () => chooseImages(false, files => void setLogo(files[0]));
  if (!l) return [h("p", { className: "cv-lead" }, "A small picture at the top of every page, beside the form's title. PNG or JPG."), h("button", { type: "button", id: "cvLogoUpload", onclick: pick }, "Upload logo")];
  return [
    picture(l.img, l.alt),
    h("div", { className: "cv-inline" }, h("button", { type: "button", id: "cvLogoUpload", onclick: pick }, "Replace logo"), h("button", { type: "button", className: "danger", id: "cvLogoRemove", onclick: deleteLogo }, "Remove logo")),
    numberBox("Height (points, 12 to 24)", l.h, "24", 12, 24, v => edit(f => { if (v) f.logo!.h = v; else delete f.logo!.h; })),
    segmented("Side", [["Left", "left"], ["Right", "right"]] as ["Left" | "Right", "left" | "right"][], l.align ?? "left", v => edit(f => { f.logo!.align = v; }), "Right puts it beside the Check form and Reset form buttons."),
    textBox("Description (alt text, required)", l.alt, v => { l.alt = v; }, { long: true, id: "cvAlt", hint: "Read aloud by screen readers; say what the logo shows. The Review tab flags an empty one." }),
  ];
}
const deleteLogo = () => edit(f => { delete f.logo; sel = undefined; });
/** A fixed copy's printed words: inline/panel text, font size, bold, colour, alignment, duplicate, and delete. */
function textPanel(ti: number): Node[] {
  const it = t().texts![ti];
  return [
    headCard(glyph("Heading"), `Printed text ${ti + 1}`, `page ${it.frame.page + 1}`),
    group("Text",
      textBox("Words", it.text, v => { it.text = v; }, { long: true, hint: "Printed on the page; double-click on the page to edit in place." }),
      numberField(`Font size (points, ${SHAPE_SIZE.min} to ${SHAPE_SIZE.max})`, it.frame.size ?? 7, SHAPE_SIZE.min, SHAPE_SIZE.max, v => edit(f => { f.texts![ti].frame.size = Math.min(SHAPE_SIZE.max, Math.max(SHAPE_SIZE.min, v)); })),
      tickBox("Bold", !!it.frame.bold, v => edit(f => { if (v) f.texts![ti].frame.bold = true; else delete f.texts![ti].frame.bold; })),
      btnColorField("Colour", it.color, "#000000", v => edit(f => { if (v) f.texts![ti].color = v; else delete f.texts![ti].color; })),
      segmented("Align", ALIGN3, it.align ?? "left", v => edit(f => { if (v === "left") delete f.texts![ti].align; else f.texts![ti].align = v; })),
    ),
    placeGroup(),
    h("div", { className: "cv-actions" },
      h("button", { type: "button", id: "cvTextDup", onclick: () => duplicate() }, "Duplicate"),
      h("button", { type: "button", className: "danger", onclick: () => deleteSelection() }, "Delete")),
  ];
}
function qrPanel(): Node[] {
  const b = t().qrBlock!, qb = qrFrame(b) ?? { ...QR_BLOCK, ...b };
  const w = Math.round(qb.w * 2) / 2, hh = Math.round(qb.h * 2) / 2;
  const sizeNote = w === QR_BLOCK.w && hh === QR_BLOCK.h ? `${w} × ${hh} points, the standard size` : `${w} × ${hh} points`;
  const hiddenBtns = (["save", "generate", "print"] as const).filter(k => t().qrButtons?.[k]?.hide);
  return [
    headCard(glyph("QR code section"), "QR code section", `page ${qb.page + 1} · ${sizeNote}`),
    group("QR code section",
      h("p", { className: "cv-lead" }, "The QR code and its Save and Print button. Click the button inside to move, resize or style it. Delete the QR section and the form gets a QR code page of its own."),
      ...(hiddenBtns.length ? [h("div", { className: "cv-inline" }, ...hiddenBtns.map(k => h("button", { type: "button", className: "cv-small", onclick: () => patchBtnEdit({ kind: "qr", which: k }, 0, () => ({ hide: undefined })) }, `Show ${k === "save" ? "Save and Print" : k === "generate" ? "Generate QR Code" : "Print Form"}`)))] : []),
    ),
    placeGroup(),
  ];
}
function logoPanel(): Node[] {
  return [headCard(glyph("Logo"), "Header logo", "page 1 · every page"), ...designCountry("logo", "logo"), group("Header logo", ...logoControls())];
}

/** The properties of a design block (the same groups as a question: Wording, Position and size). */
function blockPanel(b: Block, si: number): Node[] {
  const o = b as unknown as Record<string, unknown>, name = KIND_NAME[b.type];
  const put = (k: string, v: unknown) => edit(() => { if (v === undefined) delete o[k]; else o[k] = v; });
  const cols = () => numberBox("Width (columns, 1 to 12)", "cols" in b ? b.cols : undefined, "12", 1, 12, v => put("cols", v), "Out of the 12 columns of the section. Blank: the whole width.");
  const groups: Node[] = [];
  if (b.type === "image") groups.push(
    group("Image",
      picture(b.img, b.alt),
      h("button", { type: "button", id: "cvReplaceImage", onclick: () => chooseImages(false, files => void replaceImage(b.id, files[0])) }, "Replace image"),
      textBox("Description (alt text, required)", b.alt, v => { b.alt = v; }, { long: true, id: "cvAlt", hint: "Required. Read aloud by screen readers; say what the picture shows. The Review tab flags an empty one." })),
    group("Position and size", cols(),
      segmented("Align", ALIGN3, b.align ?? "center", v => put("align", v)),
      numberBox("Height (points, optional)", b.h, "from the picture", 1, 600, v => put("h", v), "Blank: the height that keeps the picture's shape.")));
  if (b.type === "heading") groups.push(
    group("Wording", textBox("Text", b.text, v => { b.text = v; }, { id: "cvLabel" })),
    group("Position and size",
      segmented("Size", [["10", 10], ["12", 12], ["14", 14], ["18", 18]] as [string, 10 | 12 | 14 | 18][], b.size ?? 12, v => put("size", v)),
      segmented("Align", ALIGN3, b.align ?? "left", v => put("align", v)), cols()));
  if (b.type === "divider") groups.push(
    group("Position and size",
      segmented("Weight", [["Thin", 0.5], ["Medium", 1], ["Thick", 2]] as [string, 0.5 | 1 | 2][], b.weight ?? 0.5, v => put("weight", v)), cols()));
  if (b.type === "spacer") groups.push(group("Position and size", numberBox("Height (points)", b.h, "20", 0, 200, v => put("h", v ?? 0))));
  return [
    headCard(glyph(name), blockName(b), `${name} · section ${si + 1}`),
    h("p", { className: "cv-crumb" }, h("button", { type: "button", className: "cv-link", onclick: () => select({ si }) }, secName(si)), ` / ${name.toLowerCase()}`),
    ...designCountry(`block:${b.id}`, name.toLowerCase()),
    ...groups,
    h("div", { className: "cv-actions" },
      h("button", { type: "button", onclick: () => nudge(-1) }, "Move up"), h("button", { type: "button", onclick: () => nudge(1) }, "Move down"),
      h("button", { type: "button", onclick: () => duplicate() }, "Duplicate"),
      h("button", { type: "button", className: "danger", onclick: () => deleteSelection() }, "Delete")),
  ];
}

/** A card placed by hand: Half or Full width (a half card sits at the left or right of the page; Full starts at the left; its printed title and number move with it). */
/** "Auto-tidy": the card's questions re-flowed into rows on its 12 columns, the card sized to fit (one Undo step). */
function tidyGroup(si: number): Node {
  return group("Tidy", h("button", { type: "button", className: "cv-small", id: "cvTidy", disabled: isLocked({ si }), title: "Lines this card's questions up in rows on its 12 columns, evenly spaced, and fits the card to them.",
    onclick: () => { const heights = Object.fromEntries((laid?.questions ?? []).map(q => [q.id, q.h])); let said: string | undefined; edit(f => { said = autoTidy(f, si, heights); }); if (said) toast(said); } }, "Auto-tidy"));
}
function cardSize(s: Section, si: number): Node {
  const full = s.frame!.w > 400;
  return group("Card size", segmented("Width", [["Half", 0], ["Full", 1]] as [string, number][], full ? 1 : 0, v => edit(f => {
    const fr = f.sections[si].frame!, to = v ? { x: 24, w: 547 } : { x: fr.x > W / 2 ? 298 : 24, w: fr.x > W / 2 ? 273 : 268 }, dx = to.x - fr.x;
    const inside = (g: { page: number; x: number; y: number; h: number }) => g.page === fr.page && g.x >= fr.x - 1 && g.x < fr.x + fr.w && g.y <= fr.y + 1 && g.y - g.h >= fr.y - fr.h - 1;
    if (dx) { for (const x of f.texts ?? []) if (inside(x.frame)) x.frame.x += dx; for (const x of f.shapes ?? []) if (inside(x.frame)) x.frame.x += dx; }
    fr.x = to.x; fr.w = to.w;
  }), "Half is 268 or 273 points wide, Full 547. Move other cards if they are in the way.", isLocked({ si })));
}

function sectionPanel(s: Section, si: number): Node[] {
  const kind = s.signoff ? "sign" : s.bankOnly ? "bank" : "plain";
  const onPage = laid?.sections.find(x => x.si === si)?.page;
  return [
    headCard(glyph("Section"), secName(si), `${onPage === undefined ? "" : `page ${onPage + 1} · `}${s.fields.length} question${s.fields.length === 1 ? "" : "s"}`),
    ...designCountry(`sec:${si}`, "section title and note"),
    group("Section",
      textBox("Title", s.title, v => { const had = locked.delete(sLock(si)); s.title = v; if (had) locked.add(sLock(si)); }, { off: off("section-title"), max: SECTION_MAX.title }),
      textBox("Note under the heading", s.note ?? "", v => { s.note = v || undefined; }, { long: true, hint: "A note makes the section full width.", off: off("section-note"), max: SECTION_MAX.note }),
      segmented("Kind", [["Questions", "plain"], ["Bank use only", "bank"], ["Signature block", "sign"]], kind, v => edit(() => {
        delete s.bankOnly; delete s.signoff;
        if (v === "bank") s.bankOnly = true;
        if (v === "sign") { s.signoff = true; if (s.width === "half") delete s.width; delete s.span; }
      }), undefined, off("section-kind", { added: !!host.country?.()?.newSections.has(si) })),
    ),
    ...(host.country?.()?.changedSections.has(si) ? [scopeGroup(cvTitle(host.country!()!), h("p", { className: "cv-lead" }, "This section's width or minimum height differs from the form it is built on."),
      h("button", { type: "button", className: "cv-small", onclick: () => backSection(si) }, host.country!()!.base ? "Back to lc-form" : "Back to All"))] : []),
    styleGroup(si),
    profileGroup({ scope: "section", o: s }),
    ...(isFixed(t()) && s.frame && !s.signoff && !s.ellipse ? [cardSize(s, si), tidyGroup(si)] : []),
    isFixed(t()) ? placeGroup() : group("Position and size",
      ...(isLocked({ si }) ? [h("p", { className: "cv-locknote" }, "Locked: unlock it (outline or toolbar) to change its width, height or place.")] : []),
      segmented("Width", SPANS, secSpan(s), v => edit(() => setSecSpan(s, v)),
        "Auto: two short sections of similar height sit side by side. Otherwise the width in twelfths of the page: sections after one another that add up to 12 or less share a row.", v => isLocked({ si }) || (v > 0 && v < 12 && off("section-half", { signoff: !!s.signoff }))),
      textBox("Columns of 12 (3 to 12, blank = Auto)", secSpan(s) ? String(secSpan(s)) : "", v => { const n = Math.round(Number(v)); if (!v.trim()) setSecSpan(s, 0); else if (n >= 3 && n <= 12) setSecSpan(s, n); }, { off: isLocked({ si }) || !!s.signoff, settle: () => (secSpan(s) ? String(secSpan(s)) : ""), hint: "Any of the twelve steps; the buttons above are the common ones." }),
      tickBox("Start on a new page", !!s.new_page, v => edit(() => { if (v) s.new_page = true; else delete s.new_page; }), undefined, off("section-page")),
      textBox("Minimum height (points)", s.min_height ? String(s.min_height) : "", v => {
        const n = minHeightFor(Number(v), contentHeight(si) ?? 0); // the same rule as the drag
        if (n) s.min_height = n; else delete s.min_height;
      }, { off: isLocked({ si }), settle: () => (s.min_height ? String(s.min_height) : ""), hint: "Blank = fit the questions. A taller box leaves blank space at its bottom; the questions win if they need more, and a value at or below their height is removed. Up to a page, in steps of 5. An auto-width section 300 pt tall or more goes full width instead of pairing. You can also drag the bottom edge of the selected section." }),
    ),
    Object.assign(group("Buttons",
      h("p", { className: "cv-lead" }, "A row at the bottom right of the section, on screen only. Each does what the form's own button of that name does."),
      ...(Object.entries(BUTTONS) as [ButtonName, string][]).map(([name, caption]) => tickBox(caption, !!s.buttons?.includes(name), on => edit(() => {
        const next = (Object.keys(BUTTONS) as ButtonName[]).filter(b => (b === name ? on : s.buttons?.includes(b)));
        if (next.length) s.buttons = next; else delete s.buttons;
      }), undefined, off("section-buttons")))), { id: "cvButtons" }),
    h("div", { className: "cv-actions" },
      h("button", { type: "button", onclick: () => addField(newField("text")) }, "Add a question"),
      h("button", { type: "button", disabled: si === 0 || isLocked({ si }), ...no("section-order"), onclick: () => edit(f => { [f.sections[si - 1], f.sections[si]] = [f.sections[si], f.sections[si - 1]]; sel = { si: si - 1 }; }) }, "Move up"),
      h("button", { type: "button", disabled: si === t().sections.length - 1 || isLocked({ si }), ...no("section-order"), onclick: () => edit(f => { [f.sections[si + 1], f.sections[si]] = [f.sections[si], f.sections[si + 1]]; sel = { si: si + 1 }; }) }, "Move down"),
      h("button", { type: "button", className: "danger", ...no("section-delete"), onclick: () => deleteSelection() }, "Delete section"),
    ),
  ];
}

// ---- Label placement (Left | Top | None) and the text input's Type: one choice each over the settings that were there before (the spot's label flags, `look.labelBeside`, `was`/`ask`; kind, `lines`, `format`, `currency`)
const placeOf = (f: Field) => { const a = labelAtOf(f); return !f.label.trim() ? "none" : a === "above" ? "top" : a; };
/** The choices: a hand-placed form's own Auto / Right / Below show too while a question has one (so nothing is lost); a flowing form's paragraph and the pick-ones have no "Left". */
function labelPlaces(f: Field): [string, string][] {
  if (f.kind === "radio" || f.kind === "checks") return [["Shown", "top"], ["None", "none"]];
  const own = placeOf(f), extra = (["auto", "right", "below"] as const).filter(k => k === own).map((k): [string, string] => [k[0].toUpperCase() + k.slice(1), k]);
  return [...(isFixed(t()) || f.kind !== "long" ? [["Left", "left"] as [string, string]] : []), ["Top", "top"], ...extra, ["None", "none"]];
}
function setPlace(f: Field, v: string) {
  if (v === "none") return hideWords(f);
  if (!f.label.trim()) showWords(f);
  if (f.kind === "radio" || f.kind === "checks") return;
  if (!isFixed(t())) { // flowing: this question's own `look.labelBeside` (dropped when it says what the form's profile does)
    const sec = t().sections[locate(t(), f.id)!.si], dflt = styleProfile(t(), sec).labelBeside, look = { ...f.look };
    if ((v === "left") === dflt) delete look.labelBeside; else look.labelBeside = v === "left";
    if (Object.keys(look).length) f.look = look; else delete f.look;
    return;
  }
  const at = f.at;
  if (!at) return;
  delete at.above; delete at.after; delete at.below; // an imported numeric `lab` (the old form's label room) is kept for Left and Right; Auto drops it
  if (v === "auto" || v === "top" || v === "below") { delete at.lab; delete at.left; }
  if (v === "top") at.above = true; else if (v === "below") at.below = true;
  else if (v === "left" || v === "right") { if (!at.lab) at.left = true; if (v === "right") at.after = true; } // the room is worked out when drawn (layout.ts), so it follows the wording and a * for mandatory
}

type InType = "text" | "stack" | "number" | "amount" | "long";
const IN_TYPES: [string, InType][] = [["Standard text", "text"], ["Stacked SWIFT lines", "stack"], ["Whole number", "number"], ["Currency amount", "amount"], ["Paragraph", "long"]];
const STACK_MAX = 4;
const typeOf = (f: Field): InType => { const fields = t().sections[locate(t(), f.id)!.si].fields; return f.kind === "long" ? "long" : validLines(fields, fields.indexOf(f)).length ? "stack" : f.currency !== undefined || f.format === "amount" ? "amount" : f.format === "number" ? "number" : "text"; };
/** The form's questions an amount can take its decimals from (a currency drop-down, as in Rules & checks). */
const currencyQs = (f: Field) => allFields(t()).filter(q => q !== f && (q.kind === "select" || q.kind === "radio" || q.kind === "text") && (/currenc/i.test(`${q.id} ${q.label}`) || (q.options ?? []).includes("USD")));
/** Changes what a text box takes. The key, wording, required and the rules that still apply stay; what no longer applies is listed and goes only after the person agrees. */
function changeType(f: Field, to: InType, o: { lines?: number; cur?: string | null } = {}) {
  const fields = t().sections[locate(t(), f.id)!.si].fields, i = fields.indexOf(f), from = typeOf(f), keep = to === "stack" ? o.lines ?? 2 : 1, have = validLines(fields, i), lost: string[] = [];
  const mine = from === "number" || from === "amount" ? f.format : undefined; // (the format the old type set itself is not a loss)
  if (f.format && f.format !== mine && (to === "long" || to === "number" || to === "amount")) lost.push(`the "${f.format}" answer format`);
  if (to === "long") { if (f.with) lost.push("the shared limit"); if (f.needs) lost.push("\"answer another first\""); }
  if (keep - 1 < have.length) {
    const gone = have.slice(keep - 1), typed = gone.filter(id => { const v = host.values()[id]; return v !== undefined && v !== "" && v !== false; });
    lost.push(`line${gone.length > 1 ? "s" : ""} ${gone.map(id => fields.findIndex(q => q.id === id) - i + 1).join(", ")} (${gone.join(", ")})`);
    if (typed.length) lost.push(`the answer${typed.length > 1 ? "s" : ""} typed in ${typed.join(", ")}`);
    lost.push(...lineLoss(t(), f.id));
  }
  if (lost.length && !confirm(`Changing to ${IN_TYPES.find(x => x[1] === to)![0]} removes:\n- ${lost.join("\n- ")}\nContinue?`)) { refreshPanel(); return; }
  edit(g => {
    if (keep - 1 < have.length) setLineCount(g, f.id, keep, growSection);
    f.kind = to === "long" ? "long" : "text";
    if (mine) delete f.format; // number, amount: the type's own settings go; any other format stays unless the new type cannot have it (listed above)
    delete f.currency; delete f.decimals;
    if (to === "long") { delete f.format; delete f.with; delete f.total; delete f.needs; }
    if (to === "number") f.format = "number";
    if (to === "amount") { f.format = "amount"; const c = o.cur === undefined ? currencyQs(f)[0]?.id : o.cur; if (c) f.currency = c; else f.decimals = 2; }
    if (to === "stack") { f.swiftSet = true; f.max ??= 35; setLineCount(g, f.id, keep, growSection); }
    if (sel?.id && !locate(g, sel.id)) sel = { si: sel.si };
  });
}
/** The "Type" of a text box or paragraph: Standard text, Stacked SWIFT lines (2 to 4, each its own answer: name, name_2, ...), Whole number, Currency amount, Paragraph. */
function typeControl(f: Field): Node | "" {
  if (f.kind !== "text" && f.kind !== "long") return "";
  const fields = t().sections[locate(t(), f.id)!.si].fields;
  if (leadOf(fields, f.id) !== fields.indexOf(f)) return ""; // a later line of a box: its box's first question has the type
  const cur = typeOf(f), lock = off("question-type", qTarget(f.id)), n = 1 + validLines(fields, fields.indexOf(f)).length;
  const pick = h("select", { id: "cvType", "aria-label": "Type", disabled: lock, ...(lock ? { title: whyNot() } : {}), onchange: (e: Event) => changeType(f, (e.target as HTMLSelectElement).value as InType) },
    ...IN_TYPES.map(([name, v]) => h("option", { value: v, selected: v === cur, ...((v === "stack" || v === "long") && cur !== v && groupOf(t(), f.id) ? { disabled: true, title: "A repeating row is one line" } : {}) }, name)));
  const lines = cur === "stack" ? h("label", { className: "cv-field" }, h("span", {}, "Lines"),
    h("select", { id: "cvTypeLines", "aria-label": "Lines in the box", disabled: lock, onchange: (e: Event) => { const v = Number((e.target as HTMLSelectElement).value); changeType(f, v === 1 ? "text" : "stack", { lines: v }); } },
      ...Array.from({ length: Math.max(STACK_MAX, n) }, (_, k) => h("option", { value: String(k + 1), selected: k + 1 === n }, k ? `${k + 1} lines` : "1 line (plain text)")))) : "";
  const cs = cur === "amount" ? currencyQs(f) : [], link = cur === "amount" ? h("label", { className: "cv-field" }, h("span", {}, "Decimals follow"),
    h("select", { id: "cvTypeCurrency", "aria-label": "Currency question", disabled: lock, onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; edit(() => { if (v) { f.currency = v; delete f.decimals; } else { delete f.currency; f.decimals = 2; } }); } },
      h("option", { value: "", selected: f.currency === undefined }, "Fixed: 2 decimals"), ...cs.map(q => h("option", { value: q.id, selected: f.currency === q.id }, q.label || q.id)),
      ...(f.currency !== undefined && !cs.some(q => q.id === f.currency) ? [h("option", { value: f.currency, selected: true }, f.currency)] : []))) : "";
  return h("div", {}, h("label", { className: "cv-field" }, h("span", {}, "Type"), pick), lines, link,
    h("small", {}, "Stacked lines are separate answers (name, name_2, ...) in one box. A number takes digits only; an amount follows its currency's decimals. The key and wording stay."));
}
function questionPanel(f: Field): Node[] {
  const cv = host.country?.();
  const at = locate(t(), f.id)!, g = gridOf(f), row = laid?.rows.find(r => r.ids.includes(g.id));
  const autoCols = row?.cols[row.ids.indexOf(g.id)], of = row?.of ?? 12, n = autoCols ?? of;
  const page = laid?.questions.find(q => q.id === f.id)?.page;
  const free = !isLocked({ si: at.si, id: f.id });
  const places = labelPlaces(f), place = () => placeOf(f);
  const labelPlace = f.kind === "check" || !places.length ? "" : h("div", { id: "cvLabelPlace" }, segmented("Label placement", places, place(), v => edit(() => setPlace(f, v)),
    "Left puts the words beside the box, Top above it. None hides the words on the form; the question keeps its name for Check form, Fill and the QR code.", v => (v === "none" ? false : off("beside"))));
  const kids = hasOptions(f.kind) ? allFields(t()).filter(q => q.optionsBy?.field === f.id) : [];
  const opts = kids.length ? parentOptions(f, kids) : hasOptions(f.kind) ? textBox("Options, one per line", (f.options ?? []).join("\n"), v => { f.options = v.split("\n").map(o => o.trim()).filter(Boolean); }, { long: true }) : "";
  const optOrder = hasOptions(f.kind) && (f.options?.length ?? 0) > 1 ? h("div", { className: "cv-field" },
    h("span", {}, "Option order"),
    h("div", { className: "cv-opt-list" }, ...(f.options ?? []).map((o, i) => {
      const cap = f.captions?.[i];
      const lbl = cap && cap !== o ? `${o} (${cap})` : o;
      return h("div", { className: "cv-opt-row", "data-opt-idx": String(i) },
        h("span", { title: lbl }, lbl),
        h("button", { type: "button", className: "cv-small", disabled: i === 0, "aria-label": `Move option ${i + 1} up`, title: "Move up", onclick: () => edit(form => { const ff = locate(form, f.id)?.field; if (ff) reorderFieldOption(ff, i, i - 1); }) }, "↑"),
        h("button", { type: "button", className: "cv-small", disabled: i === (f.options?.length ?? 0) - 1, "aria-label": `Move option ${i + 1} down`, title: "Move down", onclick: () => edit(form => { const ff = locate(form, f.id)?.field; if (ff) reorderFieldOption(ff, i, i + 1); }) }, "↓"));
    })),
    h("small", {}, f.spots?.length ? "Reordering syncs options, captions, and canvas positions." : "Reorders the choices.")) : "";
  const answerType = h("label", { className: "cv-field" }, h("span", {}, "Answer type"),
    h("select", { ...no("question-type", qTarget(f.id)), onchange: (e: Event) => edit(() => {
      f.kind = (e.target as HTMLSelectElement).value as Kind;
      if (hasOptions(f.kind) && !f.options?.length) f.options = [...SAMPLE_OPTIONS];
      if (!hasOptions(f.kind)) delete f.options;
    }) }, ...(Object.keys(KINDS) as Kind[]).map(k => h("option", { value: k, selected: k === f.kind }, KINDS[k]))));
  const all: Node[] = [
    headCard(glyph(f.kind), f.label || "(no wording)", `${num(f.id)} · ${page === undefined ? "" : `page ${page + 1} · `}${KINDS[f.kind]}`),
    h("p", { className: "cv-crumb" }, h("button", { type: "button", className: "cv-link", onclick: () => select({ si: at.si }) }, secName(at.si)), ` / question ${num(f.id)}`),
    ...(cv ? [scopeGroup(cvTitle(cv), h("p", { className: "cv-lead" }, cv.also.length > 1 ? `Edits to this question are saved in each selected country's changes (${cv.also.join(", ")}) and marked on the page.` : `Edits to this question are saved as ${cv.base ? "the changes for All countries" : `${cv.code}'s changes`} and marked on the page.`),
      ...(host.differs?.(f.id).length ? [h("p", { className: "cv-lead cv-differs", role: "note" }, `Differs between the selected countries: ${[cv.code, ...host.differs(f.id)].join(", ")} (showing ${cv.code}). An edit sets the same value in all of them.`)] : []))] : []),
    group("Basics",
      keyBox(f),
      textBox("Wording", f.label, v => {
        const flip = !v !== !f.label.trim(); // emptied, or typed again: the placement control changes with it
        if (!v) hideWords(f); else if (f.was) showWords(f, v);
        f.label = v;
        if (flip) document.querySelectorAll("#cvLabelPlace button").forEach((b, i) => b.setAttribute("aria-checked", String(places[i]?.[1] === place()))); // (in place: no redraw, so the typing, undo step and caret stay)
        const name = document.querySelector(".cv-ih .cv-it"); // the header card follows the typing
        if (name) name.textContent = v || "(no wording)";
        if (!autoKey.has(f)) return;
        renameField(t(), f, uniqueId(t(), v || "question", f));
        sel = { si: at.si, id: f.id };
        const key = document.getElementById("cvKey") as HTMLInputElement | null;
        if (key) key.value = f.id;
      }, { long: f.label.length > 60, id: "cvLabel" }),
      answerType,
      typeControl(f),
      opts,
      optOrder,
      f.kind === "select" ? h("div", { className: "cv-inline" }, h("small", {}, "Fill with:"),
        ...Object.keys(LISTS).map(n => h("button", { type: "button", className: "cv-small", onclick: () => edit(() => { f.options = [...LISTS[n as keyof typeof LISTS]]; }) }, LIST_NAMES[n] ?? n))) : "",
      (f.kind === "select" || f.kind === "radio") && f.options?.length ? h("button", { type: "button", className: "cv-small", id: "cvAddChild", onclick: () => addChild(f) }, "+ Add a drop-down that depends on this") : "",
    ),
    ...(f.kind === "text" ? [linesGroup(f)] : []),
    ...(labelPlace ? [group("Label", labelPlace)] : []),
    profileGroup({ scope: "question", o: f, s: t().sections.find(x => x.fields.includes(f)) }),
    isFixed(t()) ? placeGroup("Size and place", "Sizes are in points (1 pt ≈ 0.35 mm), counted from the top left. You can also drag it on the page.") : group("Size and place",
      h("p", { className: "cv-lead" }, "You can also drag it on the page. Sizes are in points (1 pt ≈ 0.35 mm)."),
      ...(!free ? [h("p", { className: "cv-locknote" }, "Locked: unlock it (outline or toolbar) to change its width, height or place.")] : []),
      segmented("Width", WIDTHS, g.cols, v => edit(() => { if (v) g.cols = v; else delete g.cols; }),
        `Share of the row, out of ${of} columns${of < 12 ? " (a half-width section)" : ""}. ${g.cols ? "" : `Auto gives it ${autoCols ?? "?"} now, from its wording and most characters, and widens text boxes to fill the row.`}`, !free),
      segmented("Alignment", ALIGN3, g.align ?? "left", v => edit(() => { if (v === "left") delete g.align; else g.align = v; delete g.colsOffset; }), "Aligns the question in its row when narrower than full width.", !free),
      hasBox(f) ? h("label", { className: "cv-field" }, h("span", {}, "Answer box"), h("select", { "aria-label": "Answer box width", disabled: !free, onchange: (e: Event) => { const v = parseInt((e.target as HTMLSelectElement).value, 10); edit(() => { if (v) g.box = v; else delete g.box; }); } },
        h("option", { value: "0", selected: !g.box }, "Full width"), ...Array.from({ length: Math.max(0, n - 1) }, (_, i) => h("option", { value: String(i + 1), selected: g.box === i + 1 }, `${i + 1} of ${n} columns`)))) : "",
      f.kind === "long" ? h("label", { className: "cv-field" }, h("span", {}, "Box height (points)"), h("input", { type: "number", min: "20", max: "600", value: f.height ?? 50, disabled: !free, onchange: (e: Event) => edit(() => {
        const v = Math.round(Math.max(20, Math.min(600, parseInt((e.target as HTMLInputElement).value, 10) || 50))); // the same limits as dragging the bottom edge
        if (v === 50) delete f.height; else f.height = v;
      }) })) : "",
    ),
    group("Advanced", ...(cv ? [backButton(f.id)] : [h("p", { className: "cv-lead" }, "Nothing more to set for this question.")])),
    h("div", { className: "cv-actions" },
      h("button", { type: "button", onclick: () => duplicate() }, "Duplicate"),
      h("button", { type: "button", className: "danger", onclick: () => deleteSelection() }, "Delete question"),
    ),
  ];
  const lead = all.slice(0, cv ? 3 : 2), rc = rulesCtx(f), count = ruleSentences(f, rc).length; // the card, the way back, and the country note
  const tabBtn = (k: "field" | "rules", name: string) => h("button", { type: "button", role: "tab", id: `cvQTab-${k}`, "aria-selected": String(qTab === k), "aria-controls": "cvPanel", tabIndex: qTab === k ? 0 : -1,
    onclick: () => { qTab = k; refreshPanel(); },
    onkeydown: (e: KeyboardEvent) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); qTab = k === "field" ? "rules" : "field"; refreshPanel(); requestAnimationFrame(() => document.getElementById(`cvQTab-${qTab}`)?.focus()); } } }, name);
  const tabs = h("div", { className: "cv-qtabs", role: "tablist", "aria-label": "This question" }, tabBtn("field", "Field"), tabBtn("rules", count ? `Rules & checks (${count})` : "Rules & checks"));
  return [...lead, tabs, ...(qTab === "rules" ? rulesTab(f, rc) : all.slice(lead.length))];
}

/** Gives these rules to the questions in `ids`, in one undo step; a loop is refused with the usual message under the box, and the rest still go through. */
function applyRules(from: string, set: ReturnType<typeof copyRuleSet>, ids: string[], noteOn = from) { // `from`: the question the rules come from (skipped); `noteOn`: the question whose panel shows what was refused
  const probe = applySet(structuredClone(t()), set, ids, num, from);
  if (probe.done.length) edit(form => { applySet(form, set, probe.done, num, from); });
  ruleNote = probe.refused.length ? { id: noteOn, text: probe.refused.map(r => `${num(r.id)}: ${r.text}`).join(" ") } : undefined;
  if (!probe.done.length || ruleNote) refreshPanel();
}

/** What the Rules & checks tab needs from the canvas. */
/** "+ Add a drop-down that depends on this": a new drop-down after the parent (the usual placement and reveal), its choices following the parent's answer; its Rules tab opens with the mapping. */
function addChild(parent: Field) {
  const c = newField("select");
  c.label = `${parent.label.trim() || "Drop-down"} - details`;
  c.options = [];
  c.optionsBy = { field: parent.id, lists: {} };
  c.id = uniqueId(t(), c.label, c);
  qTab = "rules";
  select({ si: locate(t(), parent.id)!.si, id: parent.id });
  addField(c);
}
/** A parent's options box, when drop-downs depend on it: committed when left, so a renamed choice carries its list and a removed choice asks before its list is dropped. */
function parentOptions(f: Field, kids: Field[]): Node {
  return h("label", { className: "cv-field" }, h("span", {}, "Options, one per line"), h("textarea", { rows: 4, value: (f.options ?? []).join("\n"), "aria-label": "Options, one per line",
    onchange: (e: Event) => {
      const old = f.options ?? [], next = (e.target as HTMLTextAreaElement).value.split("\n").map(o => o.trim()).filter(Boolean);
      const gone = old.filter(o => !next.includes(o)), added = next.filter(o => !old.includes(o));
      const rename = old.length === next.length && gone.length === 1 && added.length === 1 ? ([gone[0], added[0]] as const) : undefined;
      const lost = rename ? [] : kids.flatMap(k => gone.filter(o => k.optionsBy!.lists[o]).map(o => `"${o}" (${k.label})`));
      if (lost.length && !confirm(`Removing ${lost.join(", ")} also drops the list${lost.length > 1 ? "s" : ""} typed for ${lost.length > 1 ? "them" : "it"}. Remove anyway?`)) return refreshPanel();
      edit(() => {
        f.options = next;
        for (const k of kids) { const l = k.optionsBy!.lists; if (rename) { if (l[rename[0]]) { l[rename[1]] = l[rename[0]]; delete l[rename[0]]; } } else for (const o of gone) delete l[o]; }
      });
    } }), h("small", {}, "The drop-downs that depend on this one have a list for each choice: renaming a choice keeps its list."));
}

const rulesCtx = (f: Field): RulesCtx => ({
  addChild: () => addChild(f),
  setRepeat: (si, g, another) => edit(form => setRepeat(form, si, g, another)),
  t, no: num, values: () => host.values(), edit: change => edit(change), redraw: () => refreshPanel(), hover, select: id => { const at = locate(t(), id); if (at) { select({ si: at.si, id }); scrollTo(at.si, id); } },
  formatOff: off("question-format", qTarget(f.id)), recorded: recorded(), checksOff: off("form-settings"),
  setDefault: v => { const all = { ...host.values() }; if (v === undefined || v === "" || v === false) delete all[f.id]; else all[f.id] = v; host.setValues(all); host.changed(); render(); },
  note: ruleNote?.id === f.id ? ruleNote.text : undefined,
  applyTo: ids => applyRules(f.id, copyRuleSet(f), ids),
  copyFrom: id => { const from = locate(t(), id)?.field; if (from) applyRules(from.id, copyRuleSet(from), [f.id], f.id); },
  previewing: previewKey,
  preview: rule => {
    const key = JSON.stringify(rule);
    if (previewKey === key) { answersShown = {}; previewKey = undefined; }
    else { const q = locate(t(), rule.field)?.field; answersShown = { [rule.field]: q?.kind === "check" ? rule.values[0] !== "false" : rule.values[0] ?? "" }; previewKey = key; }
    render(true); refreshPanel();
  },
});

function keyBox(f: Field) {
  const input = h("input", { value: f.id, id: "cvKey", className: "mono", spellcheck: false, "aria-describedby": "cvKeyHint", ...no("question-key", qTarget(f.id)),
    onchange: (e: Event) => {
      const want = (e.target as HTMLInputElement).value.trim();
      const id = uniqueId(t(), want || f.label, f);
      autoKey.delete(f);
      if (id !== f.id) edit(form => { renameField(form, f, id); sel = { si: sel!.si, id }; });
      else input.value = f.id;
    } });
  return h("label", { className: "cv-field" }, h("span", {}, "JSON key (answer name)"), input, h("small", { id: "cvKeyHint" }, "The name this answer is saved under in the QR code and exported data. Use letters, numbers and _ only. If a rule uses this name, it updates for you."));
}

function reviewPanel(issues: Issue[]): Node[] {
  const stale = host.country?.()?.stale ?? [];
  const staleGroup = stale.length ? group(`Stale country changes (${stale.length})`, h("p", { className: "cv-lead" }, "These changes in the country file name a form or question the form no longer has. They are ignored; remove them from the file."), h("ul", { className: "cv-issues" }, ...stale.map(m => h("li", { className: "tip" }, m)))) : "";
  if (!issues.length) return [h("p", { className: "cv-lead cv-clear" }, "Nothing to fix. The form builds with lc-form and reads well."), staleGroup].filter(Boolean) as Node[];
  const fixable = issues.filter(i => i.level === "tip" && i.fix);
  const item = (i: Issue) => h("li", { className: i.level },
    h("button", { type: "button", className: "cv-issue", onclick: () => { sel = i.logo ? { si: 0, logo: true } : i.block ? { si: i.si, block: i.block } : { si: i.si, id: i.id }; render(); if (!i.logo && !i.block) scrollTo(i.si, i.id); } },
      h("span", { className: "cv-dot", "aria-label": i.level }), i.say),
    i.fix ? h("button", { type: "button", className: "cv-small", onclick: () => edit(f => { i.fix!.apply(f); if (sel && !f.sections[sel.si]) sel = undefined; }) }, i.fix.label) : "");
  const problems = issues.filter(i => i.level === "problem"), tips = issues.filter(i => i.level === "tip");
  return [
    problems.length ? group(`Problems (${problems.length})`, h("p", { className: "cv-lead" }, "lc-form would refuse to build the form until these are fixed."), h("ul", { className: "cv-issues" }, ...problems.map(item))) : "",
    tips.length ? group(`Tips (${tips.length})`, h("ul", { className: "cv-issues" }, ...tips.map(item)),
      fixable.length > 1 ? h("button", { type: "button", onclick: () => edit(f => { for (const i of review(f, layout(f)).filter(i => i.level === "tip" && i.fix)) i.fix!.apply(f); }) }, `Apply all ${fixable.length} fixes`) : "") : "",
    staleGroup,
  ].filter(Boolean) as Node[];
}

// ---- page items (Template.shapes): rectangles, rounded rectangles, ellipses, lines and text boxes placed anywhere on a page, in front of or behind the form.
// One list (the stacking order); drawn from layout.ts (shapeDraw) for the canvas, the Fill preview and the PDF. Every change goes through readShape (the same checks as a file).
const shapeOf = (id?: string) => (id === undefined ? undefined : t().shapes?.find(x => x.id === id));
const SHAPE_NAME: Record<ShapeKind, string> = { rect: "Rectangle", round: "Rounded rectangle", ellipse: "Ellipse", line: "Line", text: "Text box", logo: "Logo", addbtn: "Add button" };
const shapeName = (s: PageShape) => (s.kind === "text" && s.text ? `Text: ${s.text.length > 18 ? `${s.text.slice(0, 17)}…` : s.text}` : SHAPE_NAME[s.kind]);
const newShape = (kind: ShapeKind): PageShape => ({ id: "", kind, frame: kind === "line" ? { page: 0, x: 0, y: 0, w: 120, h: 0 } : kind === "text" ? { page: 0, x: 0, y: 0, w: 160, h: 40 } : { page: 0, x: 0, y: 0, w: kind === "ellipse" ? 100 : 120, h: 60 },
  ...(kind === "text" ? { text: "Text", size: 12, color: "#000000" } : { stroke: "#000000", sw: 1 }) });
const newLogo = (p: Awaited<ReturnType<typeof bankLogo>>): PageShape => ({ id: "", kind: "logo", frame: { page: 0, x: 0, y: 0, w: 72, h: Math.round((72 * p.ph) / p.pw * 100) / 100 }, img: p.img, mime: p.mime, pw: p.pw, ph: p.ph, alt: p.alt });
function shapeTile(name: string, kind: ShapeKind, label = name) {
  const click = () => addShape(newShape(kind));
  const b = h("button", { type: "button", className: "cv-kind", id: `cvDesign${name.replace(/ /g, "")}`, title: `Add a ${label.toLowerCase()} to the page${kind === "rect" ? " (Properties: Rectangle, Rounded or Ellipse)" : ""}. Or drag it onto the page.` }, glyph(name), h("span", { className: "cv-cl" }, label));
  b.onpointerdown = e => startDrag(e, b, { kind: "newshape", make: () => newShape(kind) }, name, click);
  return h("div", { className: "cv-ct" }, b);
}
/** A key no other page item has: "rectangle", "rectangle_2", ... */
function freeShapeId(shapes: PageShape[], kind: PageShape["kind"]) {
  const taken = new Set(shapes.map(x => x.id)), base = SHAPE_NAME[kind].toLowerCase().replace(/ /g, "_");
  let id = base, n = 2;
  while (taken.has(id)) id = `${base}_${n++}`;
  return id;
}
/** Adds a page item: its centre at `at` (a drop), else on the page showing, a little lower for each one already there. A key no other item has. */
function addShape(it: PageShape, at?: { page: number; x: number; y: number }) {
  const page = at?.page ?? currentPage(), here = (t().shapes ?? []).filter(x => x.frame.page === page).length;
  if (here >= SHAPE_MAX.perPage) return toast(`A page holds at most ${SHAPE_MAX.perPage} items.`);
  const { w, h: hh } = it.frame, cx = at?.x ?? W / 2 - w / 2 + 12 * (here % 10) + w / 2, cy = at?.y ?? H - 200 - 12 * (here % 10) - hh / 2;
  const id = freeShapeId(t().shapes ?? [], it.kind);
  const r = readShape({ ...it, id, frame: { page, x: Math.max(0, Math.min(W - w, Math.round(cx - w / 2))), y: Math.max(hh, Math.min(H, Math.round(cy + hh / 2))), w, h: hh } });
  if (!r.shape) return toast(r.notes[0]);
  edit(f => { (f.shapes ??= []).push(r.shape!); sel = { si: 0, shape: id }; });
}
/** Changes one item: the new values are read the way a file's are; a refusal ("ignored": a colour that is not #RRGGBB or near the mandatory red, a text that is not text) is said and nothing changes. A key set to undefined is removed. */
function shapeSet(id: string, patch: Record<string, unknown>) {
  const cur = shapeOf(id);
  if (!cur) return;
  const cand: Record<string, unknown> = { ...cur, ...patch, frame: { ...cur.frame, ...((patch.frame as object | undefined) ?? {}) } };
  for (const k of Object.keys(cand)) if (cand[k] === undefined) delete cand[k];
  const r = readShape(cand, id);
  if (!r.shape) return toast(r.notes[0]);
  if (r.notes.some(n => n.includes("ignored"))) { toast(r.notes.find(n => n.includes("ignored"))!); return refreshPanel(); }
  edit(f => { const i = f.shapes!.findIndex(x => x.id === id); f.shapes![i] = r.shape!; });
}

/** Bring forward / Send backward (one place among the items in the same layer), To front / To back (the whole list). */
function shapeOrder(id: string, how: "forward" | "back" | "front" | "rear") {
  const list = t().shapes ?? [], i = list.findIndex(x => x.id === id);
  if (i < 0) return;
  const same = (k: number) => !!list[k].behind === !!list[i].behind;
  let j = i;
  if (how === "front") j = list.length - 1; else if (how === "rear") j = 0;
  else { const step = how === "forward" ? 1 : -1; for (let k = i + step; k >= 0 && k < list.length; k += step) if (same(k)) { j = k; break; } }
  if (j === i) return toast(how === "forward" || how === "front" ? "It is already in front." : "It is already at the back.");
  edit(f => { const [x] = f.shapes!.splice(i, 1); f.shapes!.splice(j, 0, x); });
}
/** The handles of a selected page item: 8 for a box (4 corners, 4 sides), the 2 end points for a line; none while it is locked. */
function shapeHandles(box: Box, ov: HTMLElement) {
  const it = shapeOf(sel!.shape);
  if (!it || it.locked) return;
  const at = (edge: Edge, x: number, y: number, say: string, down: (e: PointerEvent, el: HTMLElement) => void) => { const el = hit(`cv-handle ${edge}`, x, y, 0, 0, { title: say, "aria-label": say }); el.onpointerdown = e => down(e, el); ov.append(el); };
  if (it.kind === "line") {
    const [a, b] = lineEnds(box, !!it.flip);
    at("nw", a[0], a[1], "Drag to move the start of the line", (e, el) => lineDrag(e, el, 0));
    at("se", b[0], b[1], "Drag to move the end of the line", (e, el) => lineDrag(e, el, 1));
    return;
  }
  const mx = box.x + box.w / 2, my = box.y + box.h / 2, r = box.x + box.w, top = box.y + box.h, go = (e: PointerEvent, el: HTMLElement, edge: Edge) => resize(e, el, edge);
  if (it.kind !== "logo") { // (a logo keeps its proportions: corner handles only)
  at("w", box.x, my, "Drag the left edge to set the width", (e, el) => go(e, el, "w")); at("e", r, my, "Drag the right edge to set the width", (e, el) => go(e, el, "e"));
  at("n", mx, top, "Drag the top edge to set the height", (e, el) => go(e, el, "n")); at("s", mx, box.y, "Drag the bottom edge to set the height", (e, el) => go(e, el, "s"));
  }
  for (const [edge, x, y] of [["nw", box.x, top], ["ne", r, top], ["sw", box.x, box.y], ["se", r, box.y]] as const) at(edge, x, y, it.kind === "logo" ? "Drag the corner to resize (the proportions stay)" : "Drag the corner to set the width and height", (e, el) => go(e, el, edge));
}
/** The two end points of a line item's box [start, end]: top-left to bottom-right, or with `flip` bottom-left to top-right (PDF points). */
const lineEnds = (box: Box, flip: boolean): [[number, number], [number, number]] => (flip ? [[box.x, box.y], [box.x + box.w, box.y + box.h]] : [[box.x, box.y + box.h], [box.x + box.w, box.y]]);
/** Dragging one end of a line: the other end stays; the box and the direction follow. */
function lineDrag(e: PointerEvent, el: HTMLElement, end: 0 | 1) {
  e.preventDefault();
  e.stopPropagation();
  const { box, ov } = selectionBox()!, id = sel!.shape!, ends = lineEnds(box, !!shapeOf(id)?.flip), keep = ends[end ? 0 : 1];
  const ghost = hit("cv-ghostbox", box.x, box.y, box.w, box.h, {}), tag = h("span", { className: "cv-tag" });
  ghost.append(tag);
  ov.append(ghost);
  let to = ends[end];
  track(e, el, ev => {
    const at = pointAt(ev);
    if (!at || at.page !== box.page) return;
    to = [Math.max(0, Math.min(W, Math.round(at.x * 2) / 2)), Math.max(0, Math.min(H, Math.round(at.y * 2) / 2))];
    if (ev.altKey || ev.metaKey) showGuides(0, [], []);
    else { const g = pageTargets(box.page, { shape: id }), r = snapBox({ x: to[0], y: to[1], w: 0, h: 0 }, g, { x: "l", y: "b" }); to = [to[0] + r.dx, to[1] + r.dy]; showGuides(box.page, r.xs, r.ys); }
    const x = Math.min(keep[0], to[0]), y = Math.min(keep[1], to[1]), w = Math.abs(keep[0] - to[0]), hh = Math.abs(keep[1] - to[1]);
    Object.assign(ghost.style, { left: pct(x, W), top: pct(H - y - hh, H), width: pct(w, W), height: pct(hh, H) });
    tag.textContent = `${Math.round(Math.hypot(w, hh))} points long`;
  }, ok => {
    ghost.remove();
    showGuides(0, [], []);
    if (!ok) return;
    const [l, r] = keep[0] <= to[0] ? [keep, to] : [to, keep];
    shapeSet(id, { frame: { x: Math.min(keep[0], to[0]), y: Math.max(keep[1], to[1]), w: Math.abs(keep[0] - to[0]), h: Math.abs(keep[1] - to[1]) }, flip: l[1] < r[1] ? true : undefined }); // the left end lower than the right: bottom-left to top-right
  });
}
/** The toolbar of a selected page item. */
function shapeBar() {
  const it = shapeOf(sel!.shape)!, free = !it.locked;
  document.getElementById("cvStat")!.textContent = `${shapeName(it)} · ${Math.round(it.frame.w)} × ${Math.round(it.frame.h)} pt${it.hidden ? " · hidden" : ""}${it.behind ? " · behind the form" : ""}`;
  const btn = (label: string, title: string, onclick: () => void, extra: Record<string, unknown> = {}) => h("button", { type: "button", title, onclick, ...extra }, label);
  const bar = h("div", { className: "cv-float" },
    btn("Forward", "Bring forward (Alt+Up)", () => shapeOrder(it.id, "forward")), btn("Backward", "Send backward (Alt+Down)", () => shapeOrder(it.id, "back")),
    btn("Duplicate", "Duplicate (Ctrl/Cmd+D)", duplicate), btn(free ? "Lock" : "Unlock", free ? "Lock: it cannot be moved or resized" : "Unlock it", () => toggleLock(sel!), { "aria-pressed": String(!free) }),
    btn(it.hidden ? "Show" : "Hide", "Hide: not drawn in Preview or the PDF (it stays in the list)", () => shapeSet(it.id, { hidden: it.hidden ? undefined : true }), { "aria-pressed": String(!!it.hidden) }),
    btn("Delete", "Delete (Delete key)", deleteSelection, { className: "danger" }));
  bar.onpointerdown = e => e.stopPropagation();
  return bar;
}
/** The properties of a page item: shape, place and size, outline, fill, words, layer. */
function shapePanel(id: string): Node[] {
  const it = shapeOf(id);
  if (!it) return [];
  const free = !it.locked, set = (patch: Record<string, unknown>) => shapeSet(id, patch), box = it.kind !== "line" && it.kind !== "logo" && it.kind !== "addbtn", text = it.kind === "text", pic = it.kind === "logo", ratio = it.frame.h / it.frame.w;
  const pos = (label: string, get: () => number, put: (n: number) => Record<string, unknown>) => h("label", { className: "cv-field" }, h("span", {}, label),
    h("input", { type: "number", step: "0.5", value: String(Math.round(get() * 2) / 2), disabled: !free, "aria-label": label, onchange: (e: Event) => { const n = parseFloat((e.target as HTMLInputElement).value); if (Number.isFinite(n)) set({ frame: put(n) }); } }));
  const colour = (label: string, key: "stroke" | "fill" | "color", now: string | undefined, dflt: string, none: boolean) => {
    const hex = h("input", { type: "text", value: now ?? "", placeholder: none ? "none" : dflt, maxLength: 7, spellcheck: false, "aria-label": `${label} as #RRGGBB`, className: "mono", onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); set({ [key]: v === "" ? undefined : v }); } });
    const pick = h("input", { type: "color", value: now ?? dflt, "aria-label": `${label}: pick a colour`, onchange: (e: Event) => set({ [key]: (e.target as HTMLInputElement).value }) });
    return h("label", { className: "cv-field" }, h("span", {}, label), h("div", { className: "cv-inline" }, pick, hex, ...(none && now ? [h("button", { type: "button", className: "cv-small", onclick: () => set({ [key]: undefined }) }, "None")] : [])));
  };
  const addbtn = it.kind === "addbtn";
  const groups: Node[] = [
    ...(box ? [group("Shape", segmented("Shape", [["Rectangle", "rect"], ["Rounded", "round"], ["Ellipse", "ellipse"], ...(text ? [["Text", "text"] as [string, ShapeKind]] : [])] as [string, ShapeKind][], it.kind, v => set({ kind: v }), undefined, !free))] : []),
    group("Position and size",
      ...(!free ? [h("div", { className: "cv-inline" }, h("p", { className: "cv-locknote" }, "Locked: unlock it to change its place or size."), h("button", { type: "button", className: "cv-small", id: "cvShapeUnlock", onclick: () => set({ locked: undefined }) }, "Unlock"))] : []),
      pos("X (points)", () => it.frame.x, n => ({ x: n })), pos("Y (points, down from the page top)", () => H - it.frame.y, n => ({ y: H - n })),
      pos("Width (points)", () => it.frame.w, n => (pic ? { w: n, h: n * ratio } : { w: n })), pos("Height (points)", () => it.frame.h, n => (pic ? { h: n, w: n / ratio } : { h: n })),
      ...(it.kind === "line" ? [segmented("Direction", [["Down to the right", false], ["Up to the right", true]] as [string, boolean][], !!it.flip, v => set({ flip: v ? true : undefined }), undefined, !free)] : []),
      h("small", {}, "Arrow keys move the selection 1 point (Shift: 8). Dragging snaps to the edges of other items (dotted lines); hold Alt or Cmd to drag freely.")),
    ...(pic ? [group("Picture", textBox("Description (alt text)", it.alt ?? "", v => { set({ alt: v }); }, { long: true, id: "cvShapeAlt", hint: "Read aloud by screen readers; say what the logo shows." }), h("small", {}, "Resizing keeps the picture's proportions."))] : [group(text ? "Box (optional)" : "Outline and fill",
      colour("Outline colour", "stroke", it.stroke, "#000000", false),
      numberField("Outline width (points, 0 to 6)", it.sw ?? (text ? 0 : addbtn ? 0 : 1), SHAPE_SW.min, SHAPE_SW.max, v => set({ sw: v })),
      ...(it.kind === "line" ? [] : [colour("Fill colour", "fill", it.fill, addbtn ? "#000000" : "#ffffff", !addbtn)]),
      ...(addbtn ? [colour("Text colour", "color", it.color, "#ffffff", false), numberField("Font size (points, 6 to 36)", it.size ?? 9, SHAPE_SIZE.min, SHAPE_SIZE.max, v => set({ size: v })), numberField("Corner radius (points, 0 to 8)", it.r ?? 0, 0, 8, v => set({ r: v }))] : []),
      h("small", {}, "A colour near the mandatory red is refused: red keeps its meaning."))]),
    ...(text ? [group("Words",
      textBox("Words", it.text ?? "", v => { it.text = v.slice(0, SHAPE_MAX.text); }, { long: true, max: SHAPE_MAX.text, hint: "Printed on the page; it is not a question and does not appear in the Fill step." }),
      numberField(`Size (points, ${SHAPE_SIZE.min} to ${SHAPE_SIZE.max})`, it.size ?? SHAPE_SIZE.dflt, SHAPE_SIZE.min, SHAPE_SIZE.max, v => set({ size: v })),
      colour("Colour", "color", it.color, "#000000", false),
      tickBox("Bold", !!it.bold, v => set({ bold: v ? true : undefined })),
      segmented("Align", ALIGN3, it.align ?? "left", v => set({ align: v === "left" ? undefined : v })))] : []),
    group("Layer",
      segmented("Draw", [["Behind the form", true], ["In front of the form", false]] as [string, boolean][], !!it.behind, v => set({ behind: v ? true : undefined })),
      h("div", { className: "cv-actions" },
        h("button", { type: "button", onclick: () => shapeOrder(id, "forward") }, "Bring forward"), h("button", { type: "button", onclick: () => shapeOrder(id, "back") }, "Send backward"),
        h("button", { type: "button", onclick: () => shapeOrder(id, "front") }, "To front"), h("button", { type: "button", onclick: () => shapeOrder(id, "rear") }, "To back")),
      tickBox("Locked", !!it.locked, v => set({ locked: v ? true : undefined }), "No dragging or resizing in the Studio"),
      tickBox("Hidden", !!it.hidden, v => set({ hidden: v ? true : undefined }), "Not drawn in Preview or the PDF; it stays in the list")),
  ];
  return [headCard(glyph(SHAPE_NAME[it.kind]), shapeName(it), `${SHAPE_NAME[it.kind]} · page ${it.frame.page + 1}`),
    ...groups,
    ...(addbtn ? [h("small", {}, "The + button of an Add another question. The - of each added copy sits at the same place and size under it. Delete the rule to remove it.")] : []),
    h("div", { className: "cv-actions" }, h("button", { type: "button", onclick: () => duplicate() }, "Duplicate"), h("button", { type: "button", className: "danger", onclick: () => deleteSelection() }, "Delete"))];
}
/** A number box for a page item (kept in range by readShape too). */
const numberField = (label: string, value: number, min: number, max: number, set: (n: number) => void) =>
  h("label", { className: "cv-field" }, h("span", {}, label), h("input", { type: "number", min: String(min), max: String(max), step: "0.5", value: String(value), "aria-label": label, onchange: (e: Event) => { const n = parseFloat((e.target as HTMLInputElement).value); if (Number.isFinite(n)) set(n); } }));
/** The Layers list of the left panel: every page item, front first (in front of the form, then behind it), with Hide and Lock; hidden and locked ones can be selected here. */
function layersList(q: string, selectedKeys: Set<string>): HTMLLIElement[] {
  const list = t().shapes ?? [];
  if (!list.length || /^if:/i.test(q)) return [];
  const order = [...list].reverse(), rows = [...order.filter(s => !s.behind), ...order.filter(s => s.behind)].filter(s => !q || `${shapeName(s)} page ${s.frame.page + 1} page item layer`.toLowerCase().includes(q));
  if (!rows.length) return [];
  const lockedCount = rows.filter(s => s.locked).length;
  return [h("li", { className: "cv-pg", id: "cvLayers" }, h("div", { className: "cv-pgname" }, "Page items (front first)"),
    ...(lockedCount > 0 ? [h("div", { className: "cv-inline" }, h("button", { type: "button", className: "cv-small", id: "cvUnlockAllShapes", onclick: () => edit(f => { for (const s of f.shapes ?? []) delete s.locked; }) }, `Unlock all locked items (${lockedCount})`))] : []),
    ...rows.map(s => h("div", { className: `cv-row item shp${selectedKeys.has(selKey({ si: 0, shape: s.id })) ? " on" : ""}${s.locked ? " is-locked" : ""}${s.hidden ? " is-hidden" : ""}`, "data-shape": s.id },
      h("button", {
        type: "button",
        className: "cv-rowbtn",
        title: "Click to select (Shift+click to multi-select)",
        onmousedown: (e: MouseEvent) => { if (e.shiftKey && isFixed(t())) e.preventDefault(); },
        onclick: (e: MouseEvent) => {
          if (e.shiftKey && isFixed(t())) { e.preventDefault(); return toggleSel({ si: 0, shape: s.id }); }
          select({ si: 0, shape: s.id });
          document.querySelector(`.cv-shp[data-shape="${CSS.escape(s.id)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
        },
      },
        glyph(SHAPE_NAME[s.kind]), h("span", { className: "cv-name" }, shapeName(s)), h("span", { className: "cv-n" }, `p${s.frame.page + 1}${s.behind ? " back" : ""}`)),
      h("button", { type: "button", className: "cv-lock", "aria-pressed": String(!!s.hidden), "aria-label": `${s.hidden ? "Show" : "Hide"} ${shapeName(s)}`, title: s.hidden ? "Show it again" : "Hide: not drawn in Preview or the PDF", onclick: (e: Event) => { e.stopPropagation(); shapeSet(s.id, { hidden: s.hidden ? undefined : true }); } }, s.hidden ? "Hidden" : "Hide"),
      h("button", { type: "button", className: "cv-lock", "aria-pressed": String(!!s.locked), "aria-label": `${s.locked ? "Unlock" : "Lock"} ${shapeName(s)}`, title: s.locked ? "Unlock: allow moving and resizing" : "Lock: no moving or resizing", onclick: (e: Event) => { e.stopPropagation(); shapeSet(s.id, { locked: s.locked ? undefined : true }); } }, s.locked ? "Locked" : "Lock"))))];
}

// ---- actions on the selection
/** One question back to the base's (country versions only); one undo step. */
function backToBase(id: string) {
  snapshot();
  host.backToBase!(id);
  if (sel && !t().sections[sel.si]) sel = undefined;
  else if (sel?.id && !locate(t(), sel.id)) sel = { si: sel.si };
  render();
}
function backSection(si: number) {
  snapshot();
  host.backSection!(si);
  if (sel && !t().sections[sel.si]) sel = undefined;
  render();
}
/** One design part back to the form underneath (country versions only); one undo step. */
function backDesign(part: string) {
  snapshot();
  host.backDesign!(part);
  render();
}
/** The "Country version" group of the logo, a block or a header text: where the selected countries differ, and Back to All when one has its own. */
function designCountry(part: string, what: string): Node[] {
  const cv = host.country?.(), differs = host.differsDesign?.(part) ?? [], back = !!cv && !cv.base && !!host.hasOverride?.(part);
  if (!cv || !(differs.length || back)) return [];
  return [scopeGroup(cvTitle(cv),
    ...(differs.length ? [h("p", { className: "cv-lead cv-differs", role: "note" }, `Differs between the selected countries: ${[cv.code, ...differs].join(", ")} (showing ${cv.code}). An edit sets the same value in all of them.`)] : []),
    ...(back ? [h("div", { className: "cv-inline" }, h("small", {}, `${cv.also.length > 1 ? "These countries have their" : "This country has its"} own ${what}.`), h("button", { type: "button", className: "cv-small", id: "cvBackDesign", onclick: () => backDesign(part) }, "Back to All"))] : []))];
}
const backButton = (id: string, label = host.country?.()?.base ? "Back to lc-form" : "Back to All") => h("button", { type: "button", className: "cv-small", onclick: () => backToBase(id) }, label);

/** Delete on a group: everything selected goes in one undo step (a card takes its questions; the QR code section falls back to the form's own page). */
function deleteGroup() {
  const ms = members(), ids = ms.filter(m => m.id).map(m => m.id!), shapes = new Set(ms.flatMap(m => m.shape ?? [])), texts = ms.flatMap(m => m.text ?? []).sort((a, b) => b - a), cards = off("section-delete") ? [] : ms.filter(isCard).map(m => m.si).sort((a, b) => b - a);
  edit(f => {
    for (const id of ids) if (locate(f, id)) for (const g of boxGroup(f, id)) removeField(f, g.id); // (a box with lines: its lines go with it)
    if (shapes.size) { f.shapes = f.shapes!.filter(x => !shapes.has(x.id)); if (!f.shapes.length) delete f.shapes; }
    if (ms.some(m => m.qr)) delete f.qrBlock;
    for (const i of texts) f.texts!.splice(i, 1); // (highest first, so the numbers still match)
    if (f.texts && !f.texts.length) delete f.texts;
    for (const si of cards) removeSection(f, si);
    sel = undefined; more = []; moreFor = undefined; hoverId = undefined; picking = undefined; closeRuleEditor();
  });
}
/** Duplicate on a group: copies of its questions, cards, printed texts and page items, selected afterwards, in one undo step. The QR code section is not copied. */
function duplicateGroup() {
  const ms = members(), cards = new Set(ms.filter(isCard).map(m => m.si)), made: NonNullable<Sel>[] = [];
  const skipped = ms.some(m => m.qr);
  edit(f => {
    for (const m of ms) if (m.id && !cards.has(m.si)) { // (a question in a copied card is copied with it)
      const at = locate(f, m.id);
      if (!at) continue;
      const group = boxGroup(f, m.id), [copy, ...rest] = cloneFields(f, group).fields;
      f.sections[at.si].fields.splice(at.qi + group.length, 0, copy, ...rest);
      setBelow(f, f.sections[at.si], [copy, ...rest]);
      made.push({ si: at.si, id: copy.id });
    }
    for (const m of ms) if (m.text !== undefined && f.texts?.[m.text]) {
      const copy = structuredClone(f.texts[m.text]);
      copy.frame.x = half(Math.min(W - copy.frame.w, copy.frame.x + 10));
      copy.frame.y = half(Math.max(copy.frame.h, copy.frame.y - 10));
      f.texts.push(copy);
      made.push({ si: 0, text: f.texts.length - 1 });
    }
    for (const m of ms) if (m.shape) {
      const it = f.shapes?.find(x => x.id === m.shape);
      if (!it || f.shapes!.filter(x => x.frame.page === it.frame.page).length >= SHAPE_MAX.perPage) continue;
      const id = freeShapeId(f.shapes!, it.kind), r = readShape({ ...structuredClone(it), id, frame: { ...it.frame, x: Math.min(W - it.frame.w, it.frame.x + 10), y: Math.max(it.frame.h, it.frame.y - 10) } });
      if (r.shape) { f.shapes!.push(r.shape); made.push({ si: 0, shape: id }); }
    }
    const from = [...cards].sort((a, b) => a - b);
    for (const si of [...from].reverse()) f.sections.splice(si + 1, 0, cloneSections(f, [f.sections[si]])[0]); // (highest first, so the numbers still match)
    from.forEach((si, k) => made.push({ si: si + 1 + k })); // (each copy sits after its card, and after the copies made before it)
    sel = undefined;
  }, false, true);
  if (made.length) setGroup(made.map(m => (m.id ? { si: locate(t(), m.id)?.si ?? m.si, id: m.id } : m)));
  if (skipped) toast("The QR code section can't be duplicated: the rest was.");
}
/** Lock / Unlock on a group: unlocks locked items when any are locked, otherwise locks all. (A page item's lock is saved in the form, in one step.) */
function lockGroup(force?: boolean) {
  const ms = members(), on = force ?? !ms.some(m => isLocked(m));
  for (const m of ms) if (!m.shape) { if (on) locked.add(lockKey(m)); else locked.delete(lockKey(m)); }
  const ids = ms.flatMap(m => (m.shape && !!shapeOf(m.shape)?.locked !== on ? m.shape : []));
  if (ids.length) edit(f => { for (const it of f.shapes!) if (ids.includes(it.id)) { if (on) it.locked = true; else delete it.locked; } }, true);
  drawOutline();
  drawPages();
  refreshPanel();
}
export type AlignHow = "left" | "center" | "right" | "top" | "middle" | "bottom" | "distH" | "distV";
/** How far each box moves (dx right, dy up, points) to line up with the bounding box of all of them, or (distH / distV, 3 or more) to have equal gaps between them across it. A box that is not `free` (locked) stays put. */
export function alignDeltas(its: { box: Box; free: boolean }[], how: AlignHow): { dx: number; dy: number }[] {
  const x1 = Math.min(...its.map(i => i.box.x)), x2 = Math.max(...its.map(i => i.box.x + i.box.w)), y1 = Math.min(...its.map(i => i.box.y)), y2 = Math.max(...its.map(i => i.box.y + i.box.h));
  const out = its.map(() => ({ dx: 0, dy: 0 })), set = (i: number, dx: number, dy: number) => { if (its[i].free) out[i] = { dx, dy }; };
  if (how === "distH" || how === "distV") {
    const x = how === "distH", pos = (b: Box) => (x ? b.x : b.y), len = (b: Box) => (x ? b.w : b.h);
    const order = its.map((_, i) => i).sort((a, b) => pos(its[a].box) - pos(its[b].box));
    const gap = ((x ? x2 - x1 : y2 - y1) - order.reduce((n, i) => n + len(its[i].box), 0)) / Math.max(1, order.length - 1);
    let at = x ? x1 : y1;
    for (const i of order) { const d = at - pos(its[i].box); set(i, x ? d : 0, x ? 0 : d); at += len(its[i].box) + gap; }
    return out;
  }
  its.forEach(({ box: b }, i) => set(i,
    how === "left" ? x1 - b.x : how === "right" ? x2 - (b.x + b.w) : how === "center" ? (x1 + x2) / 2 - (b.x + b.w / 2) : 0,
    how === "bottom" ? y1 - b.y : how === "top" ? y2 - (b.y + b.h) : how === "middle" ? (y1 + y2) / 2 - (b.y + b.h / 2) : 0));
  return out;
}
/** What Align / Distribute / Match act on: the selected items on the first one's page, with their boxes (a question inside a selected, unlocked card goes with the card, so it is left out). */
function alignItems() {
  const page = boxOf(sel!)?.page, cards = new Set(members().filter(m => isCard(m) && !isLocked(m)).map(m => m.si));
  return members().filter(m => !m.block && !m.logo && !(m.id && cards.has(m.si))).flatMap(m => { const box = boxOf(m); return box && box.page === page ? [{ m, box, free: !isLocked(m) }] : []; });
}
function alignSelected(how: AlignHow) {
  const its = alignItems(), d = alignDeltas(its, how);
  if (d.some(v => Math.abs(v.dx) > 0.01 || Math.abs(v.dy) > 0.01)) edit(f => { its.forEach((it, i) => { if (d[i].dx || d[i].dy) moveBy(f, it.m, d[i].dx, d[i].dy, true); }); });
}
/** Match width / height: every unlocked item takes the first selected item's size (a one-line question and the QR code section keep their height; a question's width is its box's). One undo step. */
function matchSelected(dim: "w" | "h") {
  const its = alignItems(), ref = its.find(i => selKey(i.m) === selKey(sel!)) ?? its[0];
  if (!ref) return;
  edit(f => {
    for (const it of its) {
      const p = placed(f, it.m), d = ref.box[dim] - it.box[dim];
      if (it === ref || !it.free || !p || it.m.qr || Math.abs(d) < 0.01) continue;
      const { o, rel } = p, fld = it.m.id ? locate(f, it.m.id)?.field : undefined;
      if (dim === "w") {
        o.w = half(Math.max(it.m.shape ? 1 : 12, rel ? o.w + d : ref.box.w));
        if (it.m.id) for (const g of boxGroup(f, it.m.id).slice(1)) if (g.at) g.at.w = half(g.at.w + d); // (the lines of its box follow)
      } else if (!rel) o.h = half(Math.max(it.m.shape ? 1 : 8, ref.box.h));
      else if (fld?.kind === "long") o.h = half(Math.max(8, (o.h ?? 50) + d));
      if (it.m.shape) fixShape(f, it.m.shape);
    }
  });
}
const ICONS: Record<string, string> = {
  left: '<path d="M2 1v14"/><rect x="4" y="3" width="10" height="4"/><rect x="4" y="9" width="6" height="4"/>',
  center: '<path d="M8 1v14"/><rect x="2" y="3" width="12" height="4"/><rect x="4" y="9" width="8" height="4"/>',
  right: '<path d="M14 1v14"/><rect x="2" y="3" width="10" height="4"/><rect x="6" y="9" width="6" height="4"/>',
  top: '<path d="M1 2h14"/><rect x="3" y="4" width="4" height="10"/><rect x="9" y="4" width="4" height="6"/>',
  middle: '<path d="M1 8h14"/><rect x="3" y="2" width="4" height="12"/><rect x="9" y="4" width="4" height="8"/>',
  bottom: '<path d="M1 14h14"/><rect x="3" y="2" width="4" height="10"/><rect x="9" y="6" width="4" height="6"/>',
  distH: '<path d="M2 1v14M14 1v14"/><rect x="6" y="4" width="4" height="8"/>',
  distV: '<path d="M1 2h14M1 14h14"/><rect x="4" y="6" width="8" height="4"/>',
  matchW: '<rect x="2" y="3" width="12" height="4"/><rect x="2" y="9" width="12" height="4"/><path d="M2 1v14M14 1v14" stroke-dasharray="1.5 1.5"/>',
  matchH: '<rect x="3" y="2" width="4" height="12"/><rect x="9" y="2" width="4" height="12"/><path d="M1 2h14M1 14h14" stroke-dasharray="1.5 1.5"/>',
};
/** The Align / Distribute / Match icon buttons of a group on a form placed by hand (icons are fixed strings of ours, no user text). */
function alignBar(): HTMLElement {
  const n = alignItems(), free = n.filter(i => i.free).length;
  const icon = (key: string, label: string, run: () => void, need: number) => {
    const b = h("button", { type: "button", className: "cv-ico", title: need > 2 ? `${label} (needs 3 or more items)` : label, "aria-label": label, disabled: n.length < need || !free, onclick: run });
    b.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">${ICONS[key]}</svg>`;
    return b;
  };
  return h("div", { className: "cv-align", role: "group", "aria-label": "Align and distribute" },
    icon("left", "Align left", () => alignSelected("left"), 2), icon("center", "Align centre", () => alignSelected("center"), 2), icon("right", "Align right", () => alignSelected("right"), 2),
    icon("top", "Align top", () => alignSelected("top"), 2), icon("middle", "Align middle", () => alignSelected("middle"), 2), icon("bottom", "Align bottom", () => alignSelected("bottom"), 2),
    icon("distH", "Distribute horizontally", () => alignSelected("distH"), 3), icon("distV", "Distribute vertically", () => alignSelected("distV"), 3),
    icon("matchW", "Match width", () => matchSelected("w"), 2), icon("matchH", "Match height", () => matchSelected("h"), 2));
}
/** The toolbar and the panel of a group selection: only what applies to all of it. */
function multiBar() {
  const { lockedCount } = resolveGroupMovers(members(), isLocked, isCard);
  const btn = (label: string, title: string, onclick: () => void, extra: Record<string, unknown> = {}) => h("button", { type: "button", title, onclick, ...extra }, label);
  const lockBtn = lockedCount > 0
    ? btn(`Unlock (${lockedCount})`, `Unlock ${lockedCount} locked item${lockedCount === 1 ? "" : "s"} in selection`, () => lockGroup(false), { "aria-pressed": "true" })
    : btn("Lock", "Lock all selected items", () => lockGroup(true), { "aria-pressed": "false" });
  const bar = h("div", { className: "cv-float" }, ...(isFixed(t()) ? [alignBar()] : []), btn("Duplicate", "Duplicate (Ctrl/Cmd+D)", duplicateGroup), lockBtn, btn("Delete", "Delete (Delete key)", deleteGroup, { className: "danger" }));
  bar.onpointerdown = e => e.stopPropagation();
  return bar;
}
function multiPanel(): Node[] {
  const ms = members(), { movers: mv, lockedCount } = resolveGroupMovers(ms, isLocked, isCard);
  const b = (label: string, run: () => void, cls = "cv-small") => h("button", { type: "button", className: cls, onclick: run }, label);
  const lockBtn = lockedCount > 0 ? b(`Unlock (${lockedCount})`, () => lockGroup(false)) : b("Lock", () => lockGroup(true));
  return [group(`${ms.length} items selected`,
    h("p", { className: "cv-lead" }, "Drag one of them, or press the arrow keys (Shift: 8 points), to move them all. Shift+click adds or removes one; Esc selects nothing."),
    ...(lockedCount > 0 ? [h("p", { className: "cv-locknote" }, mv.length === 0 ? `All ${ms.length} selected items are locked. Unlock them to move.` : `${lockedCount} locked item${lockedCount === 1 ? "" : "s"} in selection (${mv.length} unlocked will move).`)] : []),
    h("div", { className: "cv-inline" }, b("Duplicate", duplicateGroup), lockBtn, b("Delete", deleteGroup, "cv-small danger")))];
}
function deleteSelection() {
  if (extra().length) return deleteGroup();
  if (sel?.btn) {
    const b = sel.btn, si = sel.si;
    if (b.kind === "qr") { patchBtnEdit(b, si, () => ({ hide: true })); sel = undefined; return; }
    edit(f => {
      const s = f.sections[si];
      if (!s) return;
      if (s.buttons) { s.buttons = s.buttons.filter(n => n !== b.name); if (!s.buttons.length) delete s.buttons; }
      if (s.buttonEdits) { delete s.buttonEdits[b.name]; if (!Object.keys(s.buttonEdits).length) delete s.buttonEdits; }
      sel = { si };
    });
    return;
  }
  if (sel?.logo) return deleteLogo();
  if (sel?.shape) { const id = sel.shape; return edit(f => { f.shapes = f.shapes!.filter(x => x.id !== id); if (!f.shapes.length) delete f.shapes; sel = undefined; }); }
  if (sel?.qr) return edit(f => { delete f.qrBlock; sel = undefined; }); // the form falls back to its own QR code page
  if (sel?.text !== undefined) { const i = sel.text; return edit(f => { f.texts!.splice(i, 1); if (!f.texts!.length) delete f.texts; sel = undefined; }); }
  if (sel?.block) {
    const id = sel.block, si = sel.si;
    return edit(f => { removeBlock(f, id); for (const s of f.sections) if (s.blocks && !s.blocks.length) delete s.blocks; sel = f.sections.length ? { si: Math.min(si, f.sections.length - 1) } : undefined; });
  }
  if (!sel || (!sel.id && off("section-delete"))) return; // a section cannot be deleted in Base or a country
  const s = sel;
  edit(f => {
    if (s.id) for (const g of boxGroup(f, s.id)) removeField(f, g.id); // (a box with lines: its lines go with it)
    else removeSection(f, s.si);
    sel = s.id && f.sections[s.si] ? { si: s.si } : undefined;
    more = []; moreFor = undefined; hoverId = undefined; picking = undefined; closeRuleEditor();
  });
}
function duplicate() {
  if (!sel) return;
  if (extra().length) return duplicateGroup();
  const why = dupWhy(sel);
  if (why) return toast(why);
  const s = sel;
  if (s.logo) return toast("There is one logo: replace it instead.");
  if (s.shape) { const it = shapeOf(s.shape)!; return addShape({ ...structuredClone(it), id: "" }, { page: it.frame.page, x: it.frame.x + it.frame.w / 2 + 10, y: it.frame.y - it.frame.h / 2 - 10 }); }
  if (s.qr) return toast("There is one QR code section: it can't be duplicated.");
  if (s.btn) return toast("Action buttons can't be duplicated.");
  if (s.text !== undefined) {
    const ti = s.text;
    edit(f => {
      const src = f.texts?.[ti];
      if (!src) return;
      const copy = structuredClone(src);
      copy.frame.x = half(Math.min(W - copy.frame.w, copy.frame.x + 10));
      copy.frame.y = half(Math.max(copy.frame.h, copy.frame.y - 10));
      f.texts!.push(copy);
      sel = { si: 0, text: f.texts!.length - 1 };
    });
    return toast("Duplicated printed text");
  }
  if (s.block) {
    const id = s.block;
    edit(f => {
      const cur = blockAt(id)!, sec = f.sections[cur.si], seq = seqOf(sec), copy = { ...structuredClone(cur.block), id: uniqueBlockId(f, id) } as Block;
      seq.splice(seq.findIndex(x => "block" in x && x.block.id === id) + 1, 0, { block: copy });
      setSeq(sec, seq);
      sel = { si: cur.si, block: copy.id };
    });
    return toast(`Duplicated ${blockName(blockAt(sel!.block!)!.block)}`);
  }
  edit(f => {
    if (!s.id) { f.sections.splice(s.si + 1, 0, cloneSections(f, [f.sections[s.si]])[0]); sel = { si: s.si + 1 }; return; }
    const at = locate(f, s.id)!, group = boxGroup(f, s.id), [copy, ...rest] = cloneFields(f, group).fields;
    f.sections[at.si].fields.splice(at.qi + group.length, 0, copy, ...rest);
    if (isFixed(f)) setBelow(f, f.sections[at.si], [copy, ...rest]);
    sel = { si: at.si, id: copy.id };
  }, false, true);
  toast(sel!.id ? `Duplicated as ${num(sel!.id)}` : `Duplicated as section ${sel!.si + 1}`);
}
/** Moves a question to section si at position qi (counted before it is taken out), and with it the lines of its box when it heads one: the group moves as one. */
function moveGroup(f: Template, id: string, si: number, qi: number) {
  const g = boxGroup(f, id), from = locate(f, id);
  if (g.length < 2 || !from) return moveField(f, id, si, qi);
  const src = f.sections[from.si].fields, [lead] = src.splice(from.qi, g.length), to = f.sections[si].fields; // (the lines follow the lead straight after it)
  for (const b of f.sections[from.si].blocks ?? []) if (b.before === id) b.before = src[from.qi]?.id;
  to.splice(Math.max(0, Math.min(from.si === si && qi > from.qi ? qi - g.length : qi, to.length)), 0, lead, ...g.slice(1));
}
/** Moves the selection one place up or down (a question can move into the next section). */
function nudge(by: 1 | -1) {
  if (extra().length) return; // (a group has no one place to move to)
  if (sel?.shape) return shapeOrder(sel.shape, by > 0 ? "back" : "forward"); // Alt+Up brings it forward, Alt+Down sends it back (order is not a move, so a lock does not stop it)
  if (!sel || isLocked(sel) || sel.logo || sel.qr || sel.text !== undefined) return;
  if (sel.block) { // one place earlier or later among the section's questions and blocks; past the end, into the next (or previous) section
    const id = sel.block, cur = blockAt(id)!, seq = seqOf(t().sections[cur.si]), i = seq.findIndex(x => "block" in x && x.block.id === id), j = i + by;
    if ((j < 0 || j >= seq.length) && !t().sections[cur.si + by]) return;
    return edit(f => {
      const sec = f.sections[cur.si], s2 = seqOf(sec), [item] = s2.splice(i, 1);
      if (j >= 0 && j < seq.length) { s2.splice(j, 0, item); setSeq(sec, s2); return; }
      setSeq(sec, s2);
      const to = f.sections[cur.si + by], ts = seqOf(to);
      ts.splice(by > 0 ? 0 : ts.length, 0, item);
      setSeq(to, ts);
      sel = { si: cur.si + by, block: id };
    });
  }
  if (!sel.id) {
    if (off("section-order")) return; // sections keep their order in Base and country versions
    const j = sel.si + by;
    if (j < 0 || j >= t().sections.length) return;
    const si = sel.si;
    return edit(f => { [f.sections[si], f.sections[j]] = [f.sections[j], f.sections[si]]; sel = { si: j }; });
  }
  const id = sel.id, at = locate(t(), id)!, n = boxGroup(t(), id).length; // (a box with lines moves whole: past the next question, or before the box above)
  const len = t().sections[at.si].fields.length;
  edit(f => {
    const fs = f.sections[at.si].fields, later = followerIds(fs);
    let before = at.qi - 1;
    while (before > 0 && later.has(fs[before].id)) before--;
    if (by < 0 && at.qi === 0 && at.si > 0) moveGroup(f, id, at.si - 1, f.sections[at.si - 1].fields.length);
    else if (by > 0 && at.qi + n === len && at.si < f.sections.length - 1) moveGroup(f, id, at.si + 1, 0);
    else moveGroup(f, id, at.si, by > 0 ? outsideLines(fs, at.qi + n + 1) : before);
    sel = { si: locate(f, id)!.si, id };
  });
}
function focusLabel() {
  tab = "props";
  requestAnimationFrame(() => { const el = document.getElementById("cvLabel") as HTMLInputElement | null; el?.focus(); el?.select(); });
}

/** Arrow keys on the selection: Left / Right one column narrower / wider (Shift: its answer box; a section: half / full), Up / Down one place earlier / later. A locked one stays. */
function arrow(e: KeyboardEvent) {
  if (!sel) return;
  if (sel.btn) {
    const by = e.shiftKey ? 8 : 1, dx = e.key === "ArrowRight" ? by : e.key === "ArrowLeft" ? -by : 0, dy = e.key === "ArrowUp" ? by : e.key === "ArrowDown" ? -by : 0;
    if (dx || dy) patchBtnEdit(sel.btn, sel.si, cur => ({ dx: (cur?.dx ?? 0) + dx, dy: (cur?.dy ?? 0) + dy }));
    return;
  }
  if (extra().length) return fixedNudge(e); // a group: all of it moves
  if (isLocked(sel)) return;
  if (sel.shape || (isFixed(t()) && !sel.block && !sel.logo)) return fixedNudge(e); // placed by hand: a nudge of 1 point (Shift: 8)
  if (e.key === "ArrowUp" || e.key === "ArrowDown") return nudge(e.key === "ArrowUp" ? -1 : 1);
  if (sel.block || sel.logo || sel.qr || sel.text !== undefined) return;
  const by = e.key === "ArrowRight" ? 1 : -1;
  if (!sel.id) {
    const s = t().sections[sel.si];
    if (s.signoff) return;
    return edit(() => { const n = secSpan(s) || 12; setSecSpan(s, Math.max(3, Math.min(12, n + by))); }); // one column of the 12 wider / narrower
  }
  const f = gridOf(locate(t(), sel.id)!.field), row = laid?.rows.find(r => r.ids.includes(f.id));
  if (!row) return;
  const n = row.cols[row.ids.indexOf(f.id)];
  if (e.shiftKey && hasBox(f)) {
    const was = f.box && f.box < n ? f.box : n, next = Math.max(1, Math.min(n, was + by));
    return edit(() => { if (next >= n) delete f.box; else f.box = next; });
  }
  const next = Math.max(1, Math.min(row.of, n + by));
  edit(() => { f.cols = next; });
}

function keys(e: KeyboardEvent) {
  if (root.hidden || !root.isConnected) return;
  const typingIn = (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]");
  const mod = e.metaKey || e.ctrlKey;
  if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); return setZoom(zoom * 1.2); }
  if (mod && e.key === "-") { e.preventDefault(); return setZoom(zoom / 1.2); }
  if (mod && e.key === "0") { e.preventDefault(); return setZoom(1); }
  if (e.key === " " && !typingIn && !(e.target as HTMLElement).closest("button, a, [role=button]")) { e.preventDefault(); spaceDown = true; root.classList.add("space"); }
  if (mod && e.key.toLowerCase() === "z" && !typingIn) { e.preventDefault(); return e.shiftKey ? restore(redo, undo) : restore(undo, redo); }
  if (e.key === "Escape" && picking) return stopPick();
  if (typingIn) return;
  if (!mod && !e.altKey && !root.classList.contains("preview")) {
    if (e.key === "/") { e.preventDefault(); setLeftTab("layout"); document.getElementById("cvSearch")!.focus(); return; }
    const add = shortcuts.get(e.key.toLowerCase());
    if (add && e.key.length === 1) { e.preventDefault(); return add(); }
  }
  if (root.classList.contains("preview")) return;
  if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { // the menu key: the menu opens at the focused thumbnail, or at the selection
    e.preventDefault();
    const w = (e.target as HTMLElement).closest<HTMLElement>(".cv-thw");
    if (w) return pageMenu(+w.dataset.p!, w.querySelector<HTMLElement>(".cv-thmore")!);
    const box = document.querySelector<HTMLElement>(".cv-q.sel, .cv-sec.sel")?.getBoundingClientRect(), pg = document.querySelector<HTMLElement>(`.cv-page[data-page="${currentPage()}"]`)!;
    return box ? menuAt(document.querySelector<HTMLElement>(".cv-q.sel, .cv-sec.sel")!, box.left + 12, box.top + 12) : menuAt(pg, pg.getBoundingClientRect().left + 40, innerHeight / 2);
  }
  if (mod && !e.altKey && e.key.toLowerCase() === "v") { // the browser's paste event follows (onPaste: pictures, else the app's clipboard); if none comes, paste the app's own
    clearTimeout(pasteTimer);
    pasteTimer = setTimeout(() => paste());
    return;
  }
  if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "a" && isFixed(t()) && laid) {
    e.preventDefault();
    const page = currentPage(), all = selectAllOnPage(laid, page);
    setGroup(all);
    toast(all.length ? `Selected ${all.length} item${all.length === 1 ? "" : "s"} on page ${page + 1}` : `Nothing to select on page ${page + 1}`);
    return;
  }
  if (mod && !e.altKey && e.key.toLowerCase() === "c" && !getSelection()?.toString()) { e.preventDefault(); return copySel(); }
  if (e.key === "Escape") select(undefined);
  else if ((e.key === "Delete" || e.key === "Backspace") && sel) { e.preventDefault(); deleteSelection(); }
  else if ((e.key === "Delete" || e.key === "Backspace") && headSel && isMovable(headSel)) { e.preventDefault(); deleteHead(headSel); }
  else if (mod && e.key.toLowerCase() === "d" && sel) { e.preventDefault(); duplicate(); }
  else if (!mod && !e.altKey && headSel && isMovable(headSel) && /^Arrow/.test(e.key)) { e.preventDefault(); arrowHead(e, headSel); }
  else if (!mod && !e.altKey && sel && /^Arrow/.test(e.key)) { e.preventDefault(); arrow(e); }
  else if (e.altKey && !mod && sel?.id && (e.key === "ArrowRight" || e.key === "Enter")) { e.preventDefault(); quickAdd(e.key === "Enter" ? "below" : "beside"); } // (Alt+Down already moves the selection)
  else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && sel) { e.preventDefault(); nudge(e.key === "ArrowUp" ? -1 : 1); }
}
