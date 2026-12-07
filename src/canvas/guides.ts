// ALIGNMENT GUIDES (canvas.ts): while a box is dragged or resized, its edge is compared with the edges of the other boxes
// on the page and the section's own edges and centre. Pure functions, so tests/canvas-guides.test.ts can check them.
import { PAD } from "./layout";
import type { Box } from "./layout";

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
