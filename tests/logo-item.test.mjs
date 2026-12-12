// node --test (npm test). The logo page item (issue #61): kind "logo" in Template.shapes is read like any page item, drawn as one picture in the layout (so the canvas, Fill and the PDF agree),
// and the PDF embeds the same picture once however many logos are placed.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { createServer } = createRequire(resolve(root, "package.json"))("vite");
const server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
test.after(() => server.close());
const load = async () => ({ ...(await server.ssrLoadModule("/src/storage.ts")), ...(await server.ssrLoadModule("/src/layout.ts")) });
const HASH = "a".repeat(64);
const logo = (id, x, extra = {}) => ({ id, kind: "logo", frame: { page: 0, x, y: 700, w: 60, h: 25 }, img: HASH, mime: "image/jpeg", pw: 1500, ph: 624, alt: "DBS Bank", ...extra });

test("logo item: read keeps the picture, refuses a bad hash, drops outline and words", async () => {
  const { readShape } = await load();
  const ok = readShape(logo("a", 10, { stroke: "#000000", text: "x" })).shape;
  assert.equal(ok.img, HASH); assert.equal(ok.alt, "DBS Bank"); assert.equal(ok.stroke, undefined); assert.equal(ok.text, undefined);
  assert.equal(readShape(logo("a", 10, { img: "nothash" })).shape, undefined, "a bad hash is refused");
  assert.equal(readShape(logo("a", 10, { pw: 0 })).shape, undefined, "no pixel size is refused");
});

test("logo item: lays out as one image per item on the page; hidden draws nothing; two logos, one picture ref", async () => {
  const L = await load(), form = L.DESIGNS.find(d => d.file === "design:lc-compact-a").form;
  const base = L.layout(structuredClone(form), {}), n0 = base.pages[0].filter(s => s.t === "image").length;
  const f = structuredClone(form); f.shapes = [logo("l1", 300), logo("l2", 400), logo("l3", 100, { hidden: true })];
  const laid = L.layout(f, {}), imgs = laid.pages[0].filter(s => s.t === "image");
  assert.equal(imgs.length, n0 + 2, "two drawn, the hidden one is not");
  assert.deepEqual(imgs.filter(s => s.ref === HASH).map(s => [s.x, s.y, s.w, s.h]), [[300, 675, 60, 25], [400, 675, 60, 25]]);
  assert.ok(laid.deco.some(d => d.id === "l3" && d.hidden), "hidden one is still listed");
});
