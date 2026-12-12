// node --test: a Soft-cards block on a flowing form keeps its questions and rules and loses its hand positions.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const root = new URL("..", import.meta.url).pathname;
const s = await createServer({ root, server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const blk = await s.ssrLoadModule("/src/blocks.ts");
const form = { title: "t", sections: [{ title: "A", fields: [] }] }, at = { page: 0, x: 0, y: 0 };

test("rows, strips and boxes lose positions, keep kinds and options", () => {
  const sel = blk.flowing(blk.makeRow(form, at, "select", { label: "Port", options: ["Singapore", "Hong Kong"] })).fields[0];
  assert.equal(sel.kind, "select");
  assert.deepEqual(sel.options, ["Singapore", "Hong Kong"]);
  assert.ok(!sel.at && !sel.line);
  const strip = blk.flowing(blk.makeStrip(form, at, false, { label: "Mode", options: ["a", "b"] })).fields[0];
  assert.deepEqual(strip.options, ["a", "b"]);
  assert.ok(!strip.spots && !strip.at);
  const st = blk.flowing(blk.makeStack(form, at, 3)).fields;
  assert.equal(st.length, 3);
  assert.equal(st[0].lines.length, 2);
});
test("document row keeps its rules; a labelless box takes its name; a card is a section", () => {
  const f = blk.flowing(blk.makeChecklist(form, at)).fields;
  assert.equal(f[0].label, "Bill of lading");
  assert.ok(f[1].activeIf && f[1].requiredIf && f[2].activeIf);
  assert.equal(blk.flowing(blk.makeCard(form, at, { full: true })).section.width, "full");
  assert.equal(blk.flowing(blk.makeCard(form, at)).section.width, "half");
  assert.ok(blk.flowing(blk.makeSignoff(form, at)).section.signoff);
});
test.after(() => s.close());
