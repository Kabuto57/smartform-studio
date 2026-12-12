// node --test: "+" on a box with lines pushes what is under it down (no overlap, the card grows); "-" gives it all back exactly.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { createServer } = createRequire(resolve(root, "package.json"))("vite");
const server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
test.after(() => server.close());
test("lines: + makes room, - gives it back", async () => {
  const { DESIGNS } = await server.ssrLoadModule("/src/storage.ts");
  const { setLineCount } = await server.ssrLoadModule("/src/model.ts");
  const f = structuredClone(DESIGNS.find(d => d.file === "design:lc-compact-a").form), orig = JSON.stringify(f);
  const s = f.sections.find(x => x.fields.some(q => q.id === "Applicant_Name")), h0 = s.frame.h;
  const out = x => x.frame.page === s.frame.page && x.frame.y <= s.frame.y - h0, key = x => JSON.stringify(x.frame), outside = [...(f.texts ?? []), ...(f.shapes ?? [])].filter(out), before = outside.map(key);
  assert.ok(outside.length, "something lies outside (below) the card");
  const grow = (_f, sec, b) => { if (b > sec.frame.h) sec.frame.h = Math.ceil(b); };
  setLineCount(f, "Applicant_Name", 5, grow); setLineCount(f, "Applicant_Name", 6, grow);
  const ats = s.fields.filter(q => q.at).map(q => q.at);
  const hit = ats.filter((a, i) => ats.some((b, j) => i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + (b.h ?? 10) - 0.01 && b.y < a.y + (a.h ?? 10) - 0.01));
  assert.equal(hit.length, 0, "no two boxes overlap");
  assert.equal(s.frame.h, h0 + 20, "the card grew");
  assert.deepEqual(outside.map(key), before, "no text or shape outside the growing card moved (next card's header and badge stay)");
  setLineCount(f, "Applicant_Name", 5, grow); setLineCount(f, "Applicant_Name", 4, grow);
  assert.equal(JSON.stringify(f), orig, "back to the original");
});
