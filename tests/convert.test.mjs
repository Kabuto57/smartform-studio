// node --test (npm test). Convert to freeform (src/convert.ts, issue #60): a flowing design becomes a hand-placed one without changing what it asks, checks or carries.
// Auto-tidy: a messy hand-placed card goes back onto the 12-column grid.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { createServer } = createRequire(resolve(root, "package.json"))("vite");
const server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
test.after(() => server.close());
const load = async () => ({ ...(await server.ssrLoadModule("/src/storage.ts")), ...(await server.ssrLoadModule("/src/layout.ts")), ...(await server.ssrLoadModule("/src/convert.ts")),
  ...(await server.ssrLoadModule("/src/samples.ts")), ...(await server.ssrLoadModule("/src/fill.ts")), ...(await server.ssrLoadModule("/src/repeat.ts")), ...(await server.ssrLoadModule("/src/model.ts")) });
const LAYOUT_ONLY = ["at", "spots", "half", "cols", "box", "beside", "height"];
const strip = f => Object.fromEntries(Object.entries(f).filter(([k]) => !LAYOUT_ONLY.includes(k)));
/** A converted question with its label put back (a showIf question's label is printed words and its own label is switched off, wording kept as `ask`). */
const unhide = f => { const q = strip(f); if (q.was) { q.label = q.was.label; if (q.was.made) delete q.ask; delete q.was; } return q; };
const FLEX = new Set(); // questions whose rectangle may differ by more than 1 pt, with the reason (filled in below, asserted exactly)
const rect = (laid, name) => laid.fields.find(f => f.name === name)?.widgets.map(w => w.rect);

async function setup() {
  const L = await load(), design = L.DESIGNS.find(d => d.file === "design:validation-test").form;
  return { L, design, flat: structuredClone(design), conv: L.convertToFreeform(structuredClone(design)) };
}

test("convert: every question's id, rules, options, defaults and repeat config are identical; the form becomes hand-placed", async () => {
  const { L, flat, conv } = await setup();
  assert.ok(!L.isFixed(flat) && L.isFixed(conv), "flowing before, hand-placed after");
  assert.equal(conv.sections.length, flat.sections.length);
  let n = 0;
  flat.sections.forEach((s, si) => {
    const c = conv.sections[si];
    assert.deepEqual(c.fields.map(unhide), s.fields.map(strip), `section ${si} questions`);
    for (const k of ["title", "note", "look", "style", "showIf", "bankOnly"]) assert.deepEqual(c[k], s[k], `section ${si} ${k}`);
    assert.deepEqual(c.repeat && { ...c.repeat, step: undefined }, s.repeat && { ...s.repeat, step: undefined }, `section ${si} repeat (only the row spacing `+"`step`"+` is new)`);
    for (const q of c.fields) { n++; assert.ok(q.at, `${q.id} has a place`); }
  });
  assert.ok(n >= 60, `collected ${n} questions`);
  assert.ok(conv.sections.some(s => s.headed > 0), "the cards keep a printed heading");
  for (const k of ["title", "note", "issuer", "formCode", "checks", "profile", "theme", "payloadKeys", "qrFormat", "checkValue"]) assert.deepEqual(conv[k], flat[k], k);
});

test("convert: Check form on the sample answers still passes, the QR payload keys are the same", async () => {
  const { L, flat, conv } = await setup();
  const run = t => {
    const values = L.sampleFor(t), eng = L.openEdited(t, values);
    for (const q of L.expandRepeat(t).sections.flatMap(x => x.fields)) {
      const v = q.auto ? values[q.id] ?? q.default : values[q.id], set = (n, x) => { const f = eng.doc.getField(n); if (f) f.value = x; };
      if (q.kind === "check") set(q.id, v === true ? "Yes" : "Off");
      else if (q.kind === "checks") (q.options ?? []).forEach((o, i) => set(`${q.id}__${i}`, Array.isArray(v) && v.includes(o) ? "Yes" : "Off"));
      else if (q.kind === "radio") set(q.id, (q.options ?? []).map(L.safe).find(o => v !== undefined && o === L.safe(String(v))) ?? "Off");
      else if (q.kind === "select") { const o = L.safe(String(v ?? "")); set(q.id, (q.optionsBy ? L.choicesOf(q, values).map(L.safe) : eng.doc.getField(q.id)?.options ?? []).includes(o) ? o : ""); }
      else set(q.id, typeof v === "string" ? L.safe(v).slice(0, q.max || undefined) : "");
    }
    const c = eng.check(), pay = eng.payload();
    return { missing: c.missing, bad: c.bad, keys: (Array.isArray(pay) ? pay : [pay]).flatMap(p => Object.keys(JSON.parse(p).data ?? JSON.parse(p))) };
  };
  const a = run(flat), b = run(conv);
  assert.deepEqual(b.missing, []); assert.deepEqual(b.bad, []);
  assert.deepEqual(b.keys.toSorted(), a.keys.toSorted(), "the same payload keys (a repeating group's row counter is listed before its rows now, not after: JSON order only)");
  assert.deepEqual(b.keys.filter(k => !k.endsWith("_rows")), a.keys.filter(k => !k.endsWith("_rows")), "every other key in the same order");
  assert.ok(b.keys.length > 40, `payload keys collected (${b.keys.length})`);
});

test("convert: each question's widget rectangle moves by 1 pt at most (rows past the first of a repeating group: listed)", async () => {
  const { L, flat, conv } = await setup();
  const before = L.layout(flat, {}), after = L.layout(conv, {});
  const worst = []; let checked = 0;
  const repeatRows = new Set(L.expandRepeat(flat).sections.flatMap(s => s.repeatOf ? s.fields.filter(q => q.row > 1 || q.auto).flatMap(q => [q.id, `${q.id}__list`]) : []));
  const over = [];
  for (const f of before.fields) {
    if (/__ring$|__note__lab/.test(f.name) || f.type === "button") continue;
    const a = after.fields.find(x => x.name === f.name);
    assert.ok(a, `${f.name} still exists`);
    assert.equal(a.widgets.length, f.widgets.length, `${f.name} widgets`);
    f.widgets.forEach((w, i) => {
      const d = Math.max(...w.rect.map((v, k) => Math.abs(v - a.widgets[i].rect[k])));
      checked++;
      if (d > 1) over.push({ name: f.name, d: Math.round(d * 10) / 10, row: repeatRows.has(f.name) });
      if (!repeatRows.has(f.name)) worst.push(d);
    });
  }
  const pw = (n, l) => l.fields.find(f => f.name === n).widgets[0].rect;
  const pb = pw("pf_words", before), pa = pw("pf_words", after);
  assert.ok(Math.max(...pb.map((v, k) => Math.abs(v - pa[k]))) <= 1, `pf_words (Amount in words) fits its card when flowing, so convert leaves it in place (${pb.map(Math.round)} vs ${pa.map(Math.round)})`);
  console.log(`widgets compared: ${checked}; worst (rows past the first excluded) ${Math.max(...worst).toFixed(2)} pt; over 1 pt: ${over.length}\n` + over.map(o => `  ${o.name} ${o.d}${o.row ? " (repeat row)" : ""}`).join("\n"));
  assert.ok(checked > 80, `collected ${checked} widgets`);
  assert.deepEqual(over.filter(o => !/_rows$/.test(o.name)).map(o => o.name), [], "no box moves more than 1 pt (only a group's hidden row counter, which draws nothing, sits elsewhere)");
});

test("convert: every box lies inside its card and the page; a showIf question's label is still printed, with no orphan star", async () => {
  const { L, flat, conv } = await setup();
  const laid = L.layout(conv, {});
  let n = 0;
  for (const s of conv.sections) for (const q of s.fields) {
    const names = q.kind === "checks" ? (q.options ?? []).map((_, i) => `${q.id}__${i}`) : [q.id];
    for (const name of names) for (const w of laid.fields.find(f => f.name === name)?.widgets ?? []) {
      n++;
      const f = s.frame, r = w.rect;
      assert.ok(w.page === f.page && r[0] >= f.x - 1 && r[2] <= f.x + f.w + 1 && r[3] <= f.y + 1 && r[1] >= f.y - f.h - 1, `${name} inside its card (${r.map(Math.round)} vs ${JSON.stringify(f)})`);
      assert.ok(r[0] >= 0 && r[2] <= L.W && r[1] >= 0 && r[3] <= L.H, `${name} inside the page`);
    }
  }
  assert.ok(n > 60, `collected ${n} boxes`);
  const words = (conv.texts ?? []).map(t => t.text);
  for (const id of ["sh_agent_name", "issuing_entity_other", "issuing_branch_other"]) {
    const q = conv.sections.flatMap(s => s.fields).find(x => x.id === id), was = flat.sections.flatMap(s => s.fields).find(x => x.id === id);
    assert.equal(q.label, "", `${id}: its own label is off`); assert.ok(q.ask, `${id}: its name stays as ask`);
    assert.ok(words.includes(was.label), `${id}: "${was.label}" is printed words`);
  }
  const stars = (conv.shapes ?? []).filter(x => x.text === "*");
  assert.ok(stars.every(x => x.frame.page >= 0), "stars are page items");
  assert.ok(laid.pages[0].filter(x => x.t === "text" && x.s === "*").length >= 1);
});

test("convert: a converted repeating group keeps the flowing row spacing; existing groups keep ROW_STEP", async () => {
  const { L, conv } = await setup();
  const g = conv.sections.find(s => s.repeat).repeat;
  assert.equal(g.step, 19);
  const L2 = await load(), old = L2.DESIGNS.flatMap(d => d.form.sections).filter(s => s.repeat);
  assert.ok(old.length >= 3 && old.every(s => s.repeat.step === undefined));
});

test("convert: refuses what a hand-placed form cannot hold", async () => {
  const { L, design } = await setup();
  const sign = structuredClone(design); sign.sections[0].signoff = true;
  assert.match(L.whyNotConvert(sign), /signature/);
  for (const x of L.SMART_FORMS) assert.ok(L.whyNotConvert(x.form), `a stock smart form is refused: ${x.file}`);
  assert.ok(L.SMART_FORMS.length >= 14);
  assert.match(L.whyNotConvert(L.convertToFreeform(structuredClone(design))), /already/);
  assert.throws(() => L.convertToFreeform(sign), /signature/);
});

test("auto-tidy: three moved fields land on the 12-column grid, rows are even, the card fits, ids unchanged", async () => {
  const { L, conv } = await setup();
  const si = conv.sections.findIndex(s => s.title.startsWith("Numbers only")), s = conv.sections[si];
  const ids = s.fields.map(q => q.id);
  s.fields[0].at.x += 37; s.fields[0].at.y += 9; s.fields[2].at.x -= 11; s.fields[3].at.y += 21; s.fields[3].at.x += 5;
  const heights = Object.fromEntries(L.layout(conv, {}).questions.map(q => [q.id, q.h]));
  const onGrid = q => { const inner = s.frame.w - 18, st = (inner - 110) / 12 + 10, k = (q.at.w + 10) / st, c = (q.at.x - 9) / st; return Math.abs(k - Math.round(k)) < 0.1 && Math.abs(c - Math.round(c)) < 0.1; };
  assert.ok(s.fields.some(q => !onGrid(q)), "the card is messy before (the guard bites)");
  assert.equal(L.autoTidy(conv, si, heights), undefined);
  assert.deepEqual(s.fields.map(q => q.id), ids);
  const inner = s.frame.w - 18, colW = (inner - 110) / 12, step = colW + 10;
  for (const q of s.fields) {
    const k = (q.at.w + 10) / step, c = (q.at.x - 9) / step;
    assert.ok(Math.abs(k - Math.round(k)) < 0.1 && Math.abs(c - Math.round(c)) < 0.1, `${q.id} sits on the grid (x ${q.at.x}, w ${q.at.w})`);
    assert.ok(q.at.x >= 8.5 && q.at.x + q.at.w <= s.frame.w - 8.5, `${q.id} inside the card`);
  }
  const ys = [...new Set(s.fields.map(q => q.at.y))].sort((a, b) => a - b);
  assert.ok(ys.length >= 1);
  const tops = new Map(); s.fields.forEach(q => tops.set(q.at.y, Math.max(tops.get(q.at.y) ?? 0, heights[q.id])));
  for (let i = 1; i < ys.length; i++) assert.ok(Math.abs(ys[i] - ys[i - 1] - tops.get(ys[i - 1]) - 6) < 1, "even gap between rows");
  assert.ok(s.frame.h >= ys.at(-1) + tops.get(ys.at(-1)), "the card holds the last row");
  assert.match(L.autoTidy(conv, conv.sections.findIndex(x => x.repeat), heights), /repeating/);
});
