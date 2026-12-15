// node --test: multi-select for Sections and page elements (#74).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { createServer } = createRequire(resolve(root, "package.json"))("vite");
const server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
test.after(() => server.close());

const load = async () => ({
  ...(await server.ssrLoadModule("/src/storage.ts")),
  ...(await server.ssrLoadModule("/src/layout.ts")),
  ...(await server.ssrLoadModule("/src/editor-math.ts")),
});

test("marqueeSelect selects partially-touched full-width sections (19-23 on lc-compact-a p2) without double-selecting child questions", async () => {
  const L = await load();
  const d = structuredClone(L.DESIGNS.find(x => x.file === "design:lc-compact-a").form);
  const laid = L.layout(d, {});

  // Marquee x: 40..500 does NOT enclose x: 24..571 of full-width sections 19, 20, 23 (and spans 21, 22),
  // and y: 500..740 touches sections 19..23 (section 18 sits at y: 758.89..786.89 above it, section 24 at x: 312..372, y: 525.99..549.99).
  const rect = { x: 40, y: 500, w: 460, h: 240 };
  const got = L.marqueeSelect(laid, 1, rect);
  const secIndices = got.filter(L.isCard).map(m => m.si).sort((a, b) => a - b);
  assert.deepEqual(secIndices, [19, 20, 21, 22, 23, 24], "selects all touched sections even when rect is narrower than full-width card");
  assert.equal(secIndices.includes(18), false, "does not select untouched section 18 above the rect");

  // None of the child questions inside the selected sections are duplicated in the flat selection list.
  const secSet = new Set(secIndices);
  const childIds = got.filter(m => m.id);
  assert.equal(childIds.filter(m => secSet.has(m.si)).length, 0, "no child questions belonging to selected sections");

  // Negative/orphan case: if a question is touched outside any touched section, it IS selected.
  const synthLaid = {
    sections: [{ page: 0, si: 0, x: 24, y: 700, w: 200, h: 80 }],
    questions: [
      { page: 0, si: 0, id: "inside_q", x: 30, y: 710, w: 80, h: 12 },
      { page: 0, si: 1, id: "orphan_q", x: 300, y: 710, w: 80, h: 12 },
    ],
    texts: [],
    deco: [],
  };
  const orphanOnly = L.marqueeSelect(synthLaid, 0, { x: 290, y: 700, w: 50, h: 30 });
  assert.deepEqual(orphanOnly, [{ si: 1, id: "orphan_q" }]);
});

test("marqueeSelect includes texts, non-hidden shapes, and qrBox, skips hidden shapes, and deduplicates with keep", async () => {
  const L = await load();
  const synthLaid = {
    sections: [{ page: 1, si: 2, x: 20, y: 500, w: 200, h: 100 }],
    questions: [{ page: 1, si: 2, id: "q1", x: 30, y: 520, w: 60, h: 12 }],
    texts: [
      { page: 1, ti: 5, x: 30, y: 450, w: 80, h: 12 },
      { page: 1, ti: 6, x: 400, y: 450, w: 80, h: 12 },
      { page: 0, ti: 0, x: 30, y: 450, w: 80, h: 12 },
    ],
    deco: [
      { page: 1, id: "vis_rect", x: 25, y: 440, w: 100, h: 30 },
      { page: 1, id: "hid_rect", x: 25, y: 440, w: 100, h: 30, hidden: true },
    ],
    qrBox: { page: 1, x: 100, y: 200, w: 400, h: 445 },
  };
  const keep = [{ si: 2 }, { si: 0, text: 5 }];
  const got = L.marqueeSelect(synthLaid, 1, { x: 50, y: 445, w: 80, h: 70 }, keep);
  const keys = got.map(L.selKey);
  assert.deepEqual(keys, ["s:2", "t:5", "p:vis_rect", "qr"], "keeps existing without duplicates, skips hidden shape & page 0 text, includes touched qrBox");
});

test("selectAllOnPage on design:lc-compact-a page 2 returns sections 18..24, page 2 texts, non-hidden shapes, qrBox, zero duplicates or page 1 items", async () => {
  const L = await load();
  const d = structuredClone(L.DESIGNS.find(x => x.file === "design:lc-compact-a").form);
  // Add one hidden shape on page 2 and ensure it is excluded
  d.shapes.push({ id: "hid_p2", kind: "rect", frame: { page: 1, x: 50, y: 300, w: 40, h: 20 }, hidden: true });
  const laid = L.layout(d, {});

  const all = L.selectAllOnPage(laid, 1);
  const secs = all.filter(L.isCard).map(m => m.si).sort((a, b) => a - b);
  assert.deepEqual(secs, [18, 19, 20, 21, 22, 23, 24], "all Page 2 sections 18..24 selected");

  const expectedTexts = laid.texts.filter(x => x.page === 1).map(x => x.ti).sort((a, b) => a - b);
  const gotTexts = all.filter(m => m.text !== undefined).map(m => m.text).sort((a, b) => a - b);
  assert.deepEqual(gotTexts, expectedTexts, "all Page 2 texts selected");

  const expectedShapes = laid.deco.filter(x => x.page === 1 && !x.hidden).map(x => x.id).sort();
  const gotShapes = all.filter(m => m.shape).map(m => m.shape).sort();
  assert.deepEqual(gotShapes, expectedShapes, "only non-hidden Page 2 shapes selected");
  assert.equal(gotShapes.includes("hid_p2"), false, "hidden Page 2 shape skipped");

  assert.equal(all.some(m => m.qr), true, "qrBox on Page 2 selected");
  assert.equal(all.filter(m => m.id).length, 0, "zero duplicate child questions when all Page 2 sections are selected");

  // Verify zero Page 1 items leaked in
  const p0SecIds = new Set(laid.sections.filter(s => s.page === 0).map(s => s.si));
  const p0TextIds = new Set(laid.texts.filter(x => x.page === 0).map(x => x.ti));
  const p0ShapeIds = new Set(laid.deco.filter(x => x.page === 0).map(x => x.id));
  assert.equal(secs.some(si => p0SecIds.has(si)), false, "no Page 1 sections");
  assert.equal(gotTexts.some(ti => p0TextIds.has(ti)), false, "no Page 1 texts");
  assert.equal(gotShapes.some(id => p0ShapeIds.has(id)), false, "no Page 1 shapes");

  // Also verify orphan questions on a page without their parent section are included
  const withOrphan = {
    sections: [{ page: 1, si: 18, x: 24, y: 758, w: 547, h: 28 }],
    questions: [
      { page: 1, si: 18, id: "q_in_sec", x: 30, y: 760, w: 50, h: 10 },
      { page: 1, si: 99, id: "q_orphan", x: 30, y: 600, w: 50, h: 10 },
    ],
    texts: [],
    deco: [],
  };
  const orphanAll = L.selectAllOnPage(withOrphan, 1);
  assert.deepEqual(orphanAll.map(L.selKey), ["s:18", "q:q_orphan"]);
});

test("moving a multi-selected group shifts sections (with child fields), texts, unlocked shapes, and qrBox uniformly by dy", async () => {
  const L = await load();
  const d = structuredClone(L.DESIGNS.find(x => x.file === "design:lc-compact-a").form);
  // Unlock two Page 2 shapes (div71 and box80) while leaving card25 locked to test mixed lock handling
  for (const s of d.shapes) if (s.id === "div71" || s.id === "box80") delete s.locked;
  const laidBefore = L.layout(d, {});

  const selection = L.selectAllOnPage(laidBefore, 1);
  const isLocked = m => (m.shape ? !!d.shapes.find(s => s.id === m.shape)?.locked : false);
  const { movers, lockedCount } = L.resolveGroupMovers(selection, isLocked, L.isCard);
  assert.ok(lockedCount > 0, "some Page 2 shapes remain locked");
  assert.ok(movers.some(L.isCard), "unlocked sections are in movers");
  assert.ok(movers.some(m => m.shape === "div71"), "unlocked shape div71 is in movers");
  assert.equal(movers.some(m => m.shape === "card25"), false, "locked shape card25 is excluded from movers");

  const dyDown = 24;
  for (const m of movers) L.moveBy(d, m, 0, -dyDown, true);
  const laidAfter = L.layout(d, {});

  // Every Page 2 section and all its child questions shifted down by 24pt (PDF y decreased by 24)
  for (const si of [18, 19, 20, 21, 22, 23, 24]) {
    const s0 = laidBefore.sections.find(x => x.si === si);
    const s1 = laidAfter.sections.find(x => x.si === si);
    assert.ok(Math.abs((s0.y - s1.y) - dyDown) < 0.01, `section ${si} moved down by ${dyDown}pt`);
  }
  const p2QsBefore = laidBefore.questions.filter(q => q.page === 1);
  assert.ok(p2QsBefore.length > 0, "Page 2 has questions");
  for (const q0 of p2QsBefore) {
    const q1 = laidAfter.questions.find(q => q.id === q0.id);
    assert.ok(Math.abs((q0.y - q1.y) - dyDown) < 0.01, `child question ${q0.id} moved with its section by ${dyDown}pt`);
  }
  for (const t0 of laidBefore.texts.filter(x => x.page === 1)) {
    const t1 = laidAfter.texts.find(x => x.ti === t0.ti);
    assert.ok(Math.abs((t0.y - t1.y) - dyDown) < 0.01, `text ${t0.ti} moved down by ${dyDown}pt`);
  }
  for (const sid of ["div71", "box80"]) {
    const d0 = laidBefore.deco.find(x => x.id === sid);
    const d1 = laidAfter.deco.find(x => x.id === sid);
    assert.ok(Math.abs((d0.y - d1.y) - dyDown) < 0.01, `unlocked shape ${sid} moved down by ${dyDown}pt`);
  }
  const c0 = laidBefore.deco.find(x => x.id === "card25");
  const c1 = laidAfter.deco.find(x => x.id === "card25");
  assert.equal(c1.y, c0.y, "locked shape card25 stayed put");
  assert.ok(Math.abs((laidBefore.qrBox.y - laidAfter.qrBox.y) - dyDown) < 0.01, "qrBox moved down by dyDown");
});

test("resolveGroupMovers counts locked items, keeps unlocked sections, excludes child fields of moving sections, and filters non-placeables", async () => {
  const L = await load();
  const lockedSet = new Set(["s:1", "q:q3", "p:s1"]);
  const isLocked = m => lockedSet.has(L.selKey(m));
  const members = [
    { si: 0 },                        // unlocked section 0
    { si: 0, id: "q1" },              // child of unlocked section 0 -> excluded
    { si: 1 },                        // locked section 1 -> excluded, counted
    { si: 1, id: "q2" },              // unlocked child of LOCKED section 1 -> kept as mover!
    { si: 0, id: "q3" },              // locked child -> excluded, counted
    { si: 0, text: 4 },               // unlocked text -> kept
    { si: 0, shape: "s1" },           // locked shape -> excluded, counted
    { si: 0, shape: "s2" },           // unlocked shape -> kept
    { si: 0, qr: true },              // unlocked qr -> kept
    { si: 0, block: "blk1" },         // non-placeable -> excluded
    { si: 0, logo: true },            // non-placeable -> excluded
    { si: 0, btn: { kind: "sec", name: "check-form" } }, // non-placeable -> excluded
  ];
  const res = L.resolveGroupMovers(members, isLocked, L.isCard);
  assert.equal(res.lockedCount, 3);
  assert.deepEqual(res.movers.map(L.selKey), ["s:0", "q:q2", "t:4", "p:s2", "qr"]);
});

test("closestPageByY resolves nearest page for marquee drags starting in grey #cvScroll surround", async () => {
  const L = await load();
  const pages = [
    { page: 0, top: 20, bottom: 820 },
    { page: 1, top: 840, bottom: 1640 },
  ];
  assert.equal(L.closestPageByY(pages, 10), 0, "above page 0 resolves to page 0");
  assert.equal(L.closestPageByY(pages, 400), 0, "beside page 0 in grey margin resolves to page 0");
  assert.equal(L.closestPageByY(pages, 828), 0, "gap closer to page 0 resolves to page 0");
  assert.equal(L.closestPageByY(pages, 835), 1, "gap closer to page 1 resolves to page 1");
  assert.equal(L.closestPageByY(pages, 1700), 1, "below page 1 resolves to page 1");
  assert.equal(L.closestPageByY([], 100), -1, "empty page list returns -1");
});
