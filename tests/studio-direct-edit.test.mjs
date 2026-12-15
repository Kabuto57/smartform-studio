// node --test (npm test): direct-manipulation Studio fixes (#72) — pure math, storage cleaning, layout, and PDF rendering.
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
  ...(await server.ssrLoadModule("/src/model.ts")),
  ...(await server.ssrLoadModule("/src/storage.ts")),
  ...(await server.ssrLoadModule("/src/layout.ts")),
  ...(await server.ssrLoadModule("/src/pdf.ts")),
  ...(await server.ssrLoadModule("/src/editor.ts")),
  ...(await server.ssrLoadModule("/src/editor-math.ts")),
});

test("small-box and label-split handle guards suppress overlapping split handles", async () => {
  const L = await load();
  const blankField = { id: "Special_Paragraph_Weight_Note_Originals", label: "", kind: "text", at: { x: 106, y: 16, w: 19, lab: 3 } };
  assert.equal(L.shouldShowLabelSplitHandle(blankField, 106, 109), false, "blank label suppresses split handle");
  assert.equal(L.shouldShowLabelSplitHandle({ ...blankField, label: "   " }, 106, 120), false, "whitespace-only label suppresses split handle");
  assert.equal(L.shouldShowLabelSplitHandle({ ...blankField, label: "No." }, 106, 109), false, "narrow < 8pt gap suppresses split handle");
  assert.equal(L.shouldShowLabelSplitHandle({ ...blankField, label: "Originals" }, 106, 146), true, "real label with >= 8pt room shows split handle");

  assert.equal(L.isCompactBox({ x: 106, y: 700, w: 19, h: 10 }), true, "19x10 box is compact");
  assert.equal(L.isCompactBox({ x: 100, y: 500, w: 180, h: 50 }), false, "180x50 box is not compact");
});

test("fixedResize math anchors right edge on w/nw/sw across small, rounded, and bounded boxes", async () => {
  const L = await load();
  const card = { x: 24, y: 100, w: 268, h: 200 };
  const box = { x: 130.32, y: 200, w: 157.68, h: 10 }; // DC_Tenor_Days_After-like
  const right0 = box.x + box.w;

  const rW = L.computeFixedResize(box, "w", 30, 0, { minW: 12, minH: 9, bounds: card });
  assert.ok(Math.abs((rW.x + rW.w) - right0) < 1e-6, `w drag keeps right edge fixed (${rW.x + rW.w} vs ${right0})`);
  assert.ok(rW.x > box.x && rW.w < box.w, "w drag right moves left edge inward and shrinks width");

  const rClamp = L.computeFixedResize(box, "w", 500, 0, { minW: 12, minH: 9, bounds: card });
  assert.equal(rClamp.w, 12, "clamps to minW");
  assert.ok(Math.abs((rClamp.x + rClamp.w) - right0) < 1e-6, "minW clamp still preserves right edge");

  const rSnapClamp = L.computeFixedResize(box, "w", 145, 0, { minW: 12, minH: 9, bounds: card, snapDx: 10 });
  assert.ok(Math.abs((rSnapClamp.x + rSnapClamp.w) - right0) < 1e-6, "post-snap minW clamp preserves right edge");

  const tall = { x: 50, y: 140, w: 120, h: 50 };
  const rNW = L.computeFixedResize(tall, "nw", 20, -15, { minW: 12, minH: 8, bounds: card });
  assert.ok(Math.abs((rNW.x + rNW.w) - (tall.x + tall.w)) < 1e-6, "nw preserves right edge");
  assert.ok(Math.abs(rNW.y - tall.y) < 1e-6, "nw preserves bottom edge");
  assert.equal(rNW.h, 35, "nw dragging down shrinks height from top");

  const rSW = L.computeFixedResize(tall, "sw", 20, 15, { minW: 12, minH: 8, bounds: card });
  assert.ok(Math.abs((rSW.x + rSW.w) - (tall.x + tall.w)) < 1e-6, "sw preserves right edge");
  assert.ok(Math.abs((rSW.y + rSW.h) - (tall.y + tall.h)) < 1e-6, "sw preserves top edge");
  assert.equal(rSW.h, 35, "sw dragging up shrinks height from bottom");
});

test("flowing left-edge resize and alignment (colsOffset + align) anchor right edge without touching unedited golden forms", async () => {
  const L = await load();
  // Pure flowing west resize helper
  const w1 = L.computeFlowingWestResize({ curStart: 0, cellN: 12, minStart: 0, wantedStart: 4, rowBaseOffset: 0 });
  assert.deepEqual(w1, { newStart: 4, newCols: 8, newOffset: 4 });
  const w2 = L.computeFlowingWestResize({ curStart: 4, cellN: 6, minStart: 3, wantedStart: 2, rowBaseOffset: 2 });
  assert.deepEqual(w2, { newStart: 3, newCols: 7, newOffset: 1 }, "cannot overlap left neighbor ending at column 2");

  // storage cleanForm preserves valid align & colsOffset and drops defaults
  const lc = structuredClone(L.SMART_FORMS.find(f => f.file === "lc_form.py").form);
  const si = lc.sections.findIndex(s => s.fields.some(f => f.id !== "application_date"));
  assert.ok(si >= 0, "found section with flowed fields");
  const idx = lc.sections[si].fields.findIndex(f => f.id !== "application_date");
  assert.ok(idx >= 0, "found first flowed field");
  const f0 = lc.sections[si].fields[idx];
  const fCopy = structuredClone(lc);
  fCopy.sections[si].fields[idx].cols = 6;
  fCopy.sections[si].fields[idx].colsOffset = 6;
  fCopy.sections[si].fields[idx].align = "right";
  const cleaned = L.cleanForm(fCopy);
  assert.equal(cleaned.sections[si].fields[idx].colsOffset, 6);
  assert.equal(cleaned.sections[si].fields[idx].align, "right");

  const defCopy = structuredClone(lc);
  defCopy.sections[si].fields[idx].align = "left";
  defCopy.sections[si].fields[idx].colsOffset = 0;
  const cleanedDef = L.cleanForm(defCopy);
  assert.equal("align" in cleanedDef.sections[si].fields[idx], false, "default left align omitted");
  assert.equal("colsOffset" in cleanedDef.sections[si].fields[idx], false, "zero colsOffset omitted");

  // layout shifts field to right half when cols=6, colsOffset=6 or align="right"
  const laidBase = L.layout(lc, {});
  const qBase = laidBase.questions.find(q => q.id === f0.id);

  const lcOff = structuredClone(lc);
  lcOff.sections[si].fields[idx].cols = 6;
  lcOff.sections[si].fields[idx].colsOffset = 6;
  lcOff.sections[si].fields[idx].newRow = true;
  if (lcOff.sections[si].fields[idx + 1]) lcOff.sections[si].fields[idx + 1].newRow = true;
  const laidOff = L.layout(lcOff, {});
  const qOff = laidOff.questions.find(q => q.id === f0.id);
  const secOff = laidOff.sections.find(s => s.si === si);
  assert.ok(qOff.x > qBase.x + 200, `colsOffset=6 shifts field right (${qOff.x} vs ${qBase.x})`);
  assert.ok(Math.abs((qOff.x + qOff.w) - (secOff.x + secOff.w - L.PAD)) < 2, "right edge anchored to section inner right");

  const lcRight = structuredClone(lc);
  lcRight.sections[si].fields[idx].cols = 6;
  lcRight.sections[si].fields[idx].align = "right";
  lcRight.sections[si].fields[idx].newRow = true;
  if (lcRight.sections[si].fields[idx + 1]) lcRight.sections[si].fields[idx + 1].newRow = true;
  const laidRight = L.layout(lcRight, {});
  const qRight = laidRight.questions.find(q => q.id === f0.id);
  assert.ok(qRight.x > qBase.x + 200, `align=right shifts 6-col field right (${qRight.x})`);
});

test("individual radio/checks option rects, spots seeding, drag, and reorder sync options/captions/spots", async () => {
  const L = await load();
  const d1 = structuredClone(L.DESIGNS.find(d => d.file === "design:lc-compact-a").form);
  const laid = L.layout(d1, {});
  const si = d1.sections.findIndex(s => s.fields.some(f => f.id === "DC_Tenor"));
  const tenor = d1.sections[si].fields.find(f => f.id === "DC_Tenor");
  const rects = L.optionRects(d1, laid, tenor, si);
  assert.equal(rects.length, 3, "DC_Tenor has 3 option rects");
  assert.ok(Math.abs(rects[2].x - rects[0].x) < 0.01, "Date option aligns vertically with Sight");
  assert.ok(rects[1].y < rects[0].y - 5, "Term option sits below Sight (PDF y-up)");
  assert.ok(rects[2].y < rects[1].y - 5, "Date option sits below Term (PDF y-up)");

  // Inline fixture preserving horizontal + vertical spot layout & reorder coverage
  const horizField = { id: "horiz_tenor", label: "", kind: "radio", options: ["Sight", "Term", "Date"], captions: ["Sight", "Term:", "Date"], at: { x: 6, y: 25.5, w: 261 }, spots: [[0, 0], [0, 12], [42.09, 0]] };
  const horizForm = { title: "H", note: "", pages: 1, sections: [{ title: "S", frame: { page: 0, x: 24, y: 780, w: 273, h: 120 }, fields: [horizField] }] };
  const horizRects = L.optionRects(horizForm, L.layout(horizForm, {}), horizField, 0);
  assert.equal(horizRects.length, 3);
  assert.ok(horizRects[2].x > horizRects[0].x + 30, "inline horizontal option sits right of Sight");
  const rHoriz = structuredClone(horizField);
  L.reorderFieldOption(rHoriz, 1, 0);
  assert.deepEqual(rHoriz.spots, [[0, 12], [0, 0], [42.09, 0]]);

  // Without spots: seedSpots recovers exact layout coordinates
  const inlineField = { id: "test_checks", label: "", kind: "checks", options: ["Alpha", "Beta", "Gamma"], at: { x: 10, y: 20, w: 90 } };
  const testForm = { title: "T", note: "", pages: 1, sections: [{ title: "S", frame: { page: 0, x: 24, y: 780, w: 268, h: 120 }, fields: [inlineField] }] };
  const laidInline = L.layout(testForm, {});
  const seeded = L.seedSpots(testForm, laidInline, inlineField, 0);
  assert.equal(seeded.length, 3);
  const beforeWidgets = laidInline.fields.filter(f => f.name.startsWith("test_checks__")).map(f => f.widgets[0].rect);
  const withSpots = structuredClone(testForm);
  withSpots.sections[0].fields[0].spots = seeded;
  const afterWidgets = L.layout(withSpots, {}).fields.filter(f => f.name.startsWith("test_checks__")).map(f => f.widgets[0].rect);
  beforeWidgets.forEach((r, i) => r.forEach((v, k) => assert.ok(Math.abs(v - afterWidgets[i][k]) < 0.05, `seeded spot ${i} matches inline widget`)));

  // Move single option spot
  L.moveOptionSpot(withSpots, L.layout(withSpots, {}), "test_checks", 1, 20, -10);
  assert.deepEqual(withSpots.sections[0].fields[0].spots[0], seeded[0], "option 0 unchanged");
  assert.ok(Math.abs(withSpots.sections[0].fields[0].spots[1][0] - (seeded[1][0] + 20)) < 0.6, "option 1 moved right by 20");
  assert.ok(Math.abs(withSpots.sections[0].fields[0].spots[1][1] - (seeded[1][1] + 10)) < 0.6, "option 1 moved down by 10");

  // Reorder option syncs options, captions, spots
  const rField = structuredClone(tenor);
  L.reorderFieldOption(rField, 1, 0);
  assert.deepEqual(rField.options, ["Term", "Sight", "Date"]);
  assert.deepEqual(rField.captions, ["Term:", "Sight", "Date"]);
  assert.deepEqual(rField.spots, [[0, 10.5], [0, 0], [0, 23.5]]);
});

test("TextItem color, align, and ButtonEdit extensions validate, layout, and export PDF cleanly", async () => {
  const L = await load();
  const d1 = structuredClone(L.DESIGNS.find(d => d.file === "design:lc-compact-a").form);
  d1.texts[0].color = "#1d4ed8";
  d1.texts[0].align = "center";
  d1.buttons.check = { ...d1.buttons.check, caption: "Validate", w: 92, h: 20, bg: "#1e40af", border: "#1d4ed8", color: "#ffffff", r: 6 };
  d1.qrButtons = { save: { caption: "Save QR", w: 220, h: 28, bg: "#0f172a", border: "#334155", color: "#ffffff", r: 6, size: 11 } };

  // Also test tooRed rejection on TextItem & ButtonEdit
  const bad = structuredClone(d1);
  bad.texts[0].color = "#ff0000";
  bad.buttons.check.bg = "#cc0000";
  const cleanedBad = L.cleanForm(bad);
  assert.equal(cleanedBad.texts[0].color, undefined, "tooRed rejected on TextItem");
  assert.equal(cleanedBad.buttons.check.bg, undefined, "tooRed rejected on ButtonEdit.bg");

  const cleaned = L.cleanForm(d1);
  assert.equal(cleaned.texts[0].color, "#1d4ed8");
  assert.equal(cleaned.texts[0].align, "center");
  assert.equal(cleaned.buttons.check.w, 92);
  assert.equal(cleaned.qrButtons.save.caption, "Save QR");

  const laid = L.layout(cleaned, {});
  const svg = L.pagesSvg(laid);
  assert.ok(svg[0].includes("Validate"), "header button custom caption in SVG");
  assert.ok(svg[1].includes("Save QR"), "QR button custom caption in SVG");

  const pdfBytes = await L.buildFormPdf(cleaned, {});
  assert.ok(pdfBytes instanceof Uint8Array && pdfBytes.length > 5000, "PDF builds cleanly");

  // Flowing form section buttons + qrButtons
  const lc = structuredClone(L.SMART_FORMS.find(f => f.file === "lc_form.py").form);
  lc.sections[0].buttons = ["check-form"];
  lc.sections[0].buttonEdits = { "check-form": { caption: "Verify", w: 90, h: 22, bg: "#1d4ed8", color: "#ffffff", r: 4, dx: -10, dy: 2 } };
  lc.qrButtons = { generate: { caption: "Make QR", w: 160, h: 26, bg: "#0f172a", color: "#ffffff", r: 5 } };
  const lcClean = L.cleanForm(lc);
  const lcLaid = L.layout(lcClean, {});
  const secBtn = lcLaid.fields.find(f => f.name === "__s1_check_form");
  assert.ok(secBtn, "section button laid out");
  assert.equal(secBtn.widgets[0].caption, "Verify");
  assert.ok(Math.abs((secBtn.widgets[0].rect[2] - secBtn.widgets[0].rect[0]) - 90) < 1, "section button width 90");
  const lcPdf = await L.buildFormPdf(lcClean, {});
  assert.ok(lcPdf instanceof Uint8Array && lcPdf.length > 5000, "flowing form PDF with styled buttons builds cleanly");

  // Styled addbtn shape renders widget and PDF cleanly
  const addForm = structuredClone(lc);
  addForm.shapes = [
    {
      id: "add_item", kind: "addbtn",
      frame: { page: 0, x: 60, y: 120, w: 130, h: 20 },
      fill: "#ecfdf5", stroke: "#059669", color: "#065f46", sw: 1.5, size: 9, r: 4,
    },
  ];
  const repSi = addForm.sections.findIndex(s => s.fields.some(f => (f.kind === "text" || f.kind === "date" || f.kind === "select") && !f.lines?.length && !f.showIf?.length));
  assert.ok(repSi >= 0, "found section with repeatable field");
  const repF = addForm.sections[repSi].fields.find(f => (f.kind === "text" || f.kind === "date" || f.kind === "select") && !f.lines?.length && !f.showIf?.length);
  addForm.sections[repSi].repeat = {
    id: "g1", label: "Row", cols: [repF.id], min: 1, max: 2, addBtn: "add_item", another: true,
  };
  const addClean = L.cleanForm(addForm);
  const addLaid = L.layout(addClean, {});
  const addBtnDeco = addLaid.deco.find(s => s.id === "add_item");
  assert.ok(addBtnDeco, "addbtn shape laid out in deco");
  const addBtnField = addLaid.fields.find(f => f.type === "button" && f.widgets?.[0]?.bg && f.widgets[0].ink && f.widgets[0].r === 4);
  assert.ok(addBtnField, "addbtn widget carries styled bg, ink, and corner radius");
  const addPdf = await L.buildFormPdf(addClean, {});
  assert.ok(addPdf instanceof Uint8Array && addPdf.length > 5000, "PDF with styled addbtn builds cleanly");
});
