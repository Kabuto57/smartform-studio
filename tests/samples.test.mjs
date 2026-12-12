// node --test (npm test). "Fill with sample" on every design must leave no mandatory box blank and no answer wrong by the engine's own Check form
// (a renamed box id once left the compact LC half blank).
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const root = new URL("..", import.meta.url).pathname;
const s = await createServer({ root, server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const { DESIGNS } = await s.ssrLoadModule("/src/storage.ts");
const { sampleFor } = await s.ssrLoadModule("/src/samples.ts");
const { openEdited } = await s.ssrLoadModule("/src/fill.ts");
const { expandRepeat } = await s.ssrLoadModule("/src/repeat.ts");
const { choicesOf } = await s.ssrLoadModule("/src/model.ts");
const { safe } = await s.ssrLoadModule("/src/layout.ts");

assert.ok(DESIGNS.length >= 3); // collect loosely, assert that something was collected
for (const d of DESIGNS) test(`sample answers pass Check form: ${d.file}`, () => {
  const t = d.form, values = sampleFor(t), eng = openEdited(t, values);
  // the studio's answers into the engine's boxes (app.ts fillIn)
  for (const q of expandRepeat(t).sections.flatMap(x => x.fields)) {
    const v = q.auto ? values[q.id] ?? q.default : values[q.id], set = (n, x) => { const f = eng.doc.getField(n); if (f) f.value = x; };
    if (q.kind === "check") set(q.id, v === true ? "Yes" : "Off");
    else if (q.kind === "checks") (q.options ?? []).forEach((o, i) => set(`${q.id}__${i}`, Array.isArray(v) && v.includes(o) ? "Yes" : "Off"));
    else if (q.kind === "radio") set(q.id, (q.options ?? []).map(safe).find(o => v !== undefined && o === safe(String(v))) ?? "Off");
    else if (q.kind === "select") { const o = safe(String(v ?? "")); set(q.id, (q.optionsBy ? choicesOf(q, values).map(safe) : eng.doc.getField(q.id)?.options ?? []).includes(o) ? o : ""); }
    else set(q.id, typeof v === "string" ? safe(v).slice(0, q.max || undefined) : "");
  }
  const c = eng.check();
  assert.deepEqual(c.missing, []);
  assert.deepEqual(c.bad, []);
  assert.ok(eng.payload().length > 0);
});
test.after(() => s.close());
