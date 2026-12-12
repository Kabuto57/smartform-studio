// node --test: per-question look (fill, border, font size) and label placement reach the laid-out page, hand-placed and flowing.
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
const rgb = c => c?.map(v => Math.round(v * 255));
const plain = f => f.sections.flatMap(s => s.fields).find(x => x.kind === "text" && !x.required && !x.requiredIf?.length && !x.lines?.length && !x.activeIf?.length && !/_\d+$/.test(x.id));
/** What a question's box looks like on the page: the field's own fill and border, or (a rounded box) the page shape under its transparent field. */
const boxOf = (laid, id) => {
  const w = laid.fields.find(x => x.name === id).widgets[0], [x0, y0] = w.rect;
  if (w.bg || w.border) return { fill: rgb(w.bg), border: rgb(w.border), r: w.r };
  const r = laid.pages[w.page].find(p => p.t === "rect" && Math.abs(p.x - x0) < 4 && Math.abs(p.y - y0) < 4 && p.fill);
  return r ? { fill: rgb(r.fill), border: rgb(r.border), r: r.r } : {};
};

for (const [file, round] of [["design:lc-original", true], ["design:lc-compact-a", true], ["design:lc-original", false], ["design:lc-compact-a", false], ["design:validation-test", true]]) {
  test(`look: fill, border${round ? ", radius" : ""}, font size on ${file}${round ? "" : " (square, no profile)"}`, async () => {
    const { DESIGNS, layout } = await load();
    const f = structuredClone(DESIGNS.find(d => d.file === file).form), q = plain(f);
    assert.ok(q, "a plain text question");
    const get = () => layout(f, {});
    const was = boxOf(get(), q.id);
    q.look = { boxFill: "#ffeedd", boxBorder: "#0033aa", ...(round ? { boxRadius: 5 } : {}), textSize: 12 };
    if (round && file !== "design:validation-test") f.profile ??= { boxRadius: 0 }; // (a hand-placed form opts in to rounded boxes by having a profile; the editor does this)
    const laid = get(), now = boxOf(laid, q.id);
    assert.equal(laid.fields.find(x => x.name === q.id).size, 12, "font size");
    assert.deepEqual(now.fill, [255, 238, 221], "fill");
    assert.deepEqual(now.border, [0, 51, 170], "border colour");
    assert.notDeepEqual(now, was, "the look changed");
    if (round) assert.equal(now.r, 5, "corner radius");
    q.required = true; // a blank mandatory box stays red whatever the custom border
    const laid2 = get(), red = rgb(laid2.fields.find(x => x.name === `${q.id}__ring`)?.widgets[0].border) ?? boxOf(laid2, q.id).border; // (a rounded box: the red is the ring over it)
    assert.ok(red && red[0] > 180 && red[2] < 80, `mandatory red wins over a custom border colour (${red})`);
  });
}
test("look.labelBeside moves only that question's label (flowing)", async () => {
  const { DESIGNS, layout } = await load();
  const f = structuredClone(DESIGNS.find(d => d.file === "design:validation-test").form), q = plain(f);
  const at = () => JSON.stringify(layout(f, {}).questions.find(x => x.id === q.id));
  const before = at();
  q.look = { labelBeside: true };
  assert.notEqual(at(), before, "the question's layout changed");
  q.look = { labelBeside: false };
  assert.equal(at(), before, "false = as the form has it");
});
