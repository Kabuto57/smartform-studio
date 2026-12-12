// node --test: the Studio's align / distribute maths and the column edges a hand-placed form snaps to (pure functions of editor.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { createServer } = createRequire(resolve(root, "package.json"))("vite");
const server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
test.after(() => server.close());
const { alignDeltas, columnEdges } = await server.ssrLoadModule("/src/editor.ts");
const { M, W, COLUMN_GAP, PAD } = await server.ssrLoadModule("/src/layout.ts");
const b = (x, y, w, h, free = true) => ({ box: { page: 0, x, y, w, h }, free });

test("align: to the selection's bounding box; a locked item stays put", () => {
  const its = [b(10, 100, 20, 10), b(50, 80, 40, 20), b(30, 60, 10, 10, false)];
  assert.deepEqual(alignDeltas(its, "left").map(d => d.dx), [0, -40, 0], "left edge 10; the locked one stays");
  assert.deepEqual(alignDeltas(its, "right").map(d => d.dx), [60, 0, 0], "right edge 90");
  assert.deepEqual(alignDeltas(its, "center").map(d => d.dx), [30, -20, 0], "centre 50");
  assert.deepEqual(alignDeltas(its, "top").map(d => d.dy), [0, 10, 0], "top 110");
  assert.deepEqual(alignDeltas(its, "bottom").map(d => d.dy), [-40, -20, 0], "bottom 60");
  assert.deepEqual(alignDeltas(its, "middle").map(d => d.dy), [-20, -5, 0], "middle 85");
});
test("distribute: equal gaps between the outer two; the outer two stay", () => {
  const its = [b(0, 0, 10, 10), b(80, 0, 10, 10), b(100, 0, 10, 10), b(20, 0, 10, 10)];
  const d = alignDeltas(its, "distH"), xs = its.map((i, k) => i.box.x + d[k].dx).sort((a, c) => a - c);
  const gaps = xs.slice(1).map((x, k) => x - xs[k] - 10);
  assert.ok(gaps.every(g => Math.abs(g - gaps[0]) < 1e-9), `equal gaps ${gaps}`);
  assert.equal(xs[0], 0); assert.ok(Math.abs(xs[3] + 10 - 110) < 1e-9);
  assert.deepEqual(alignDeltas(its, "distH").map(v => v.dy), [0, 0, 0, 0]);
  const v = alignDeltas([b(0, 0, 10, 10), b(0, 15, 10, 10), b(0, 90, 10, 10, false)], "distV");
  assert.deepEqual(v.map(d => d.dy), [0, 30, 0], "middle one goes to the middle: gaps 35 and 35");
});
test("columns: 12 on the page, 12 inside a card, edges inside their box", () => {
  const page = columnEdges(5), card = columnEdges(5, { x: 100, w: 200 });
  assert.equal(page.length, 24); assert.equal(card.length, 48);
  assert.equal(Math.min(...page), M); assert.ok(Math.abs(Math.max(...page) - (W - M)) < 1e-9);
  const inner = card.slice(24).length ? card.filter((_, i) => i % 4 > 1) : [];
  assert.ok(Math.abs(Math.min(...inner) - (100 + PAD)) < 1e-9 && Math.abs(Math.max(...inner) - (300 - PAD)) < 1e-9, "inner columns span the card less PAD");
  const cw = (200 - 2 * PAD - 11 * COLUMN_GAP) / 12;
  assert.ok(Math.abs(inner[1] - inner[0] - cw) < 1e-9, "a column is as wide as the flowing grid's");
  assert.ok(Math.abs(inner[2] - inner[0] - cw - COLUMN_GAP) < 1e-9, "with COLUMN_GAP between");
});

test("a one-line question's height: at.h is the PDF box's height (10 pt without it); a taller box grows the canvas box", async () => {
  const { DESIGNS } = await server.ssrLoadModule("/src/storage.ts");
  const { layout } = await server.ssrLoadModule("/src/layout.ts");
  const f = structuredClone(DESIGNS.find(d => d.file === "design:lc-compact-a").form), id = "Applicant_Postal_Code";
  const rect = form => layout(form, {}).fields.find(x => x.name === id).widgets[0].rect, hOf = r => r[3] - r[1];
  const q = f.sections.flatMap(s => s.fields).find(x => x.id === id), base = hOf(rect(f));
  assert.ok(base > 8 && base <= 10 && q.at.h === undefined, `no at.h: the standard box (${base})`);
  q.at.h = 22;
  assert.ok(Math.abs(hOf(rect(f)) - 22) < 1.6, `at.h 22 gives a box about 22 pt tall (${hOf(rect(f))})`);
});
