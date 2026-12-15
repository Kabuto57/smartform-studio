// Pure geometry, option-layout, and mutation helpers for the Studio direct-manipulation editor (#72).
// Zero DOM dependencies so node --test can verify every invariant directly.
import { ACCENT, H, OPT, W, hexRGB, safe, width, type Box, type Laid, type RGB } from "./layout";
import { locate, type ButtonEdit, type ButtonName, type Field, type QrButtons, type Section, type Template } from "./model";

const half = (v: number) => Math.round(v * 2) / 2;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Suppress the label/box split handle unless the question actually has a visible label and >= 8 pt of label room. */
export function shouldShowLabelSplitHandle(f: Pick<Field, "label">, boxX: number, answerX: number): boolean {
  return f.label.trim().length > 0 && answerX - boxX >= 8;
}

/** Small boxes use compact, outward-biased handle hit pads so dragging inside the box moves it instead of grabbing edges. */
export function isCompactBox(box: Pick<Box, "w" | "h">): boolean {
  return box.w < 40 || box.h < 28;
}

export interface FixedResizeOpts {
  minW: number;
  minH: number;
  bounds?: { x: number; y: number; w: number; h: number };
  aspectRatio?: number;
  snapDx?: number;
  snapDy?: number;
}

/**
 * Pure 8-handle resize math for hand-placed items.
 * Strictly keeps the opposite edge anchored (e.g. right edge on w/nw/sw, top edge on s/sw/se) even when clamped to minW/minH or card bounds.
 */
export function computeFixedResize(
  box: { x: number; y: number; w: number; h: number },
  edge: string,
  dx: number,
  dyUp: number,
  opts: FixedResizeOpts,
): { x: number; y: number; w: number; h: number } {
  const L = edge.includes("w"), R = edge.includes("e"), T = edge.includes("n"), B = edge.includes("s");
  const right0 = box.x + box.w, top0 = box.y + box.h;
  const loX = opts.bounds ? Math.min(opts.bounds.x, box.x) : 0;
  const hiX = opts.bounds ? Math.max(opts.bounds.x + opts.bounds.w, right0) : W;
  const loY = opts.bounds ? Math.min(opts.bounds.y, box.y) : 0;
  const hiY = opts.bounds ? Math.max(opts.bounds.y + opts.bounds.h, top0) : H;

  let x = box.x, w = box.w, y = box.y, h = box.h;
  const sdx = opts.snapDx ?? 0, sdy = opts.snapDy ?? 0;

  if (L && !R) {
    w = Math.max(opts.minW, Math.min(right0 - loX, box.w - dx - sdx));
    x = right0 - w;
  } else if (R && !L) {
    w = Math.max(opts.minW, Math.min(hiX - box.x, box.w + dx + sdx));
    x = box.x;
  }

  if (T && !B) {
    h = Math.max(opts.minH, Math.min(hiY - box.y, box.h + dyUp + sdy));
    y = box.y;
  } else if (B && !T) {
    h = Math.max(opts.minH, Math.min(top0 - loY, box.h - dyUp - sdy));
    y = top0 - h;
  }

  if (opts.aspectRatio && opts.aspectRatio > 0) {
    h = w / opts.aspectRatio;
    x = L && !R ? right0 - w : box.x;
    y = T && !B ? box.y : top0 - h;
  }

  return { x, y, w, h };
}

/** Pure flowing left-edge ("w") column resize math: keeps the right edge column anchored and adjusts cols + colsOffset. */
export function computeFlowingWestResize(p: {
  curStart: number;
  cellN: number;
  minStart: number;
  wantedStart: number;
  rowBaseOffset: number;
}): { newStart: number; newCols: number; newOffset: number } {
  const curEnd = p.curStart + p.cellN - 1;
  const newStart = Math.max(p.minStart, Math.min(curEnd, p.wantedStart));
  const newCols = curEnd - newStart + 1;
  const newOffset = Math.max(0, p.rowBaseOffset + (newStart - p.curStart));
  return { newStart, newCols, newOffset };
}

export interface OptionRect extends Box {
  index: number;
  label: string;
  dx: number;
  dy: number;
}

/** Computes per-option bounding boxes and spot offsets [dx, dy] on isFixed forms from laid.fields widgets without mutating Laid. */
export function optionRects(form: Template, laid: Laid, q: Field, si: number): OptionRect[] {
  const frame = form.sections[si]?.frame;
  const opts = q.options ?? [];
  if (!frame || !q.at || (q.kind !== "radio" && q.kind !== "checks") || !opts.length) return [];
  const ax = frame.x + q.at.x, ay = frame.y - q.at.y;
  const radioWidgets = q.kind === "radio" ? (laid.fields.find(f => f.name === q.id)?.widgets ?? []) : [];
  const out: OptionRect[] = [];
  for (let i = 0; i < opts.length; i++) {
    const w = q.kind === "radio"
      ? (radioWidgets.find(x => x.state === String(i)) ?? radioWidgets[i])
      : laid.fields.find(f => f.name === `${q.id}__${i}`)?.widgets[0];
    if (!w) continue;
    const bw = w.border ? w.bw ?? 0 : 0;
    const ox = w.rect[0] + bw / 2;
    const oy = w.rect[1] + bw / 2 + 10.5;
    const cap = q.captions?.[i] ?? opts[i];
    const capText = cap ? safe(cap) : "";
    const capW = capText ? width(capText, OPT) : 0;
    const bx = ox - 1;
    const by = w.rect[1] - 1.5;
    const bh = Math.max(w.rect[3] - w.rect[1] + 2, 11);
    const bwd = Math.max(w.rect[2] - w.rect[0] + 2, capW ? 11 + capW + 2 : 11);
    out.push({
      index: i,
      label: capText || opts[i],
      page: w.page,
      x: round2(bx),
      y: round2(by),
      w: round2(bwd),
      h: round2(bh),
      dx: round2(ox - ax),
      dy: round2(ay - oy),
    });
  }
  return out;
}

/** Seeds q.spots from its rendered option coordinates when spots was not yet set. */
export function seedSpots(form: Template, laid: Laid, q: Field, si: number): [number, number][] {
  const opts = q.options ?? [];
  if (q.spots?.length === opts.length) return q.spots.map(([dx, dy]) => [dx, dy]);
  const rects = optionRects(form, laid, q, si);
  if (rects.length === opts.length) return rects.map(r => [r.dx, r.dy]);
  return opts.map((_, i) => [0, i * 12]);
}

/** Moves a single choice's q.spots[optIndex] by (dxRight, dyUp), seeding q.spots from rendered positions if unset. */
export function moveOptionSpot(form: Template, laid: Laid, id: string, optIndex: number, dxRight: number, dyUp: number): boolean {
  const at = locate(form, id);
  if (!at) return false;
  const f = at.field;
  const spots = seedSpots(form, laid, f, at.si).map(([sx, sy]) => [half(sx), half(sy)] as [number, number]);
  if (optIndex < 0 || optIndex >= spots.length) return false;
  spots[optIndex] = [half(spots[optIndex][0] + dxRight), half(spots[optIndex][1] - dyUp)];
  f.spots = spots;
  return true;
}

/** Reorders one option from `fromIndex` to `toIndex`, keeping options, captions, and spots synchronized. */
export function reorderFieldOption(f: Pick<Field, "options" | "captions" | "spots">, fromIndex: number, toIndex: number): boolean {
  const len = f.options?.length ?? 0;
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= len || toIndex >= len) return false;
  const move = <T,>(arr: T[]) => {
    const [item] = arr.splice(fromIndex, 1);
    arr.splice(toIndex, 0, item);
  };
  move(f.options!);
  if (Array.isArray(f.captions) && f.captions.length === len) move(f.captions);
  if (Array.isArray(f.spots) && f.spots.length === len) move(f.spots);
  return true;
}

export interface ResolvedButton {
  which: "save" | "generate" | "print" | ButtonName;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  caption: string;
  size: number;
  bg: RGB;
  border?: RGB;
  bw: number;
  ink?: RGB;
  r?: number;
  hidden?: boolean;
  baseX: number;
  baseY: number;
  baseW: number;
  baseH: number;
}

/** Resolves a button's geometry and colours from its default box and optional ButtonEdit. */
export function resolveButtonEdit<K extends string>(
  which: K,
  base: { page: number; x: number; y: number; w: number; h: number; caption: string; size: number },
  edit?: ButtonEdit,
): Omit<ResolvedButton, "which"> & { which: K } {
  const w = edit?.w ?? base.w;
  const h = edit?.h ?? base.h;
  const x = Math.max(0, Math.min(W - w, base.x + (edit?.dx ?? 0)));
  const y = Math.max(0, Math.min(H - h, base.y + (edit?.dy ?? 0)));
  const bg = hexRGB(edit?.bg) ?? ACCENT;
  const border = hexRGB(edit?.border);
  const ink = hexRGB(edit?.color);
  return {
    which,
    page: base.page,
    x,
    y,
    w,
    h,
    caption: edit?.caption ?? base.caption,
    size: edit?.size ?? base.size,
    bg,
    border: border ?? bg,
    bw: border ? 0.75 : 0,
    ...(ink && { ink }),
    ...(edit?.r !== undefined && { r: edit.r }),
    ...(edit?.hide && { hidden: true }),
    baseX: base.x,
    baseY: base.y,
    baseW: base.w,
    baseH: base.h,
  };
}

/** Resolves the QR block / QR page buttons (`save`, or `generate` + `print`) with any Template.qrButtons overrides. */
export function resolveQrButtons(
  qr: Laid["qr"],
  qrButtons?: QrButtons,
): (Omit<ResolvedButton, "which"> & { which: "save" | "generate" | "print" })[] {
  if (!qr.slots.length) return [];
  const [bx, by] = qr.button;
  if (qr.single) {
    return [resolveButtonEdit("save", { page: qr.page, x: bx, y: by, w: 300, h: 22, caption: "Save and Print", size: 10 }, qrButtons?.save)];
  }
  return [
    resolveButtonEdit("generate", { page: qr.page, x: bx, y: by, w: 150, h: 22, caption: "Generate QR Code", size: 10 }, qrButtons?.generate),
    resolveButtonEdit("print", { page: qr.page, x: bx + 162, y: by, w: 150, h: 22, caption: "Print Form", size: 10 }, qrButtons?.print),
  ];
}

export type { Section };
