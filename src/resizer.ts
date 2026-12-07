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

  let chosen = read() ?? o.def; // what the person chose; what is shown may be narrower
  const show = () => {
    const max = Math.max(o.min, o.max()), w = clampWidth(chosen, o.min, max);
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
  bar.addEventListener("dblclick", () => { if (!on()) return; chosen = o.def; write(undefined); show(); refitAll(); });

  if (o.refit !== false) {
    refits.add(show);
    if (!listening) { listening = true; addEventListener("resize", refitAll); }
  }
  if (!o.lazy) show();
  return bar;
}
