// node --test (npm test). Tests atomic field/section deletion cleanup and schema-to-canvas bounds reconciliation.
import test from "node:test";
import assert from "node:assert/strict";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { createServer } = createRequire(resolve(root, "package.json"))("vite");
const server = await createServer({ root, logLevel: "silent", server: { middlewareMode: true }, appType: "custom" });
test.after(() => server.close());

test("removeField and removeSection atomically purge all dependent references", async () => {
  const { removeField, removeSection } = await server.ssrLoadModule("/src/model.ts");
  const form = {
    title: "Cleanup Test",
    note: "",
    shapes: [{ id: "add_1", kind: "addbtn", frame: { page: 0, x: 10, y: 700, w: 18, h: 14 } }],
    texts: [{ text: "Conditional note", frame: { page: 0, x: 24, y: 720, w: 100, h: 12 }, showIf: [{ field: "driver", values: ["Yes"] }], move: { when: [{ field: "driver", values: ["Yes"] }], dy: 10 } }],
    checks: [
      { t: "order", a: "date_end", b: "driver", s: 0, m: "bad order" },
      { t: "range", a: "sec2_num", lo: 1, hi: 10, m: "bad range" },
    ],
    payloadKeys: [
      { key: "k_driver", from: ["driver", "other"] },
      { key: "k_only_sec2", from: ["sec2_num"] },
    ],
    attach: {
      form: "bill_of_exchange_obc_form.py",
      code: "BE",
      label: "BE",
      map: [
        { to: ["amount"], from: "driver", need: ["sec2_num"] },
        { to: ["currency"], from: "other", need: ["driver"] },
      ],
    },
    sections: [
      {
        title: "Sec 1",
        showIf: [{ field: "driver", values: ["Yes"] }],
        fields: [
          { id: "driver", label: "Driver", kind: "text" },
          { id: "other", label: "Other", kind: "text", requiredIf: [{ field: "driver", values: ["Yes"] }], activeIf: [{ field: "driver", values: ["Yes"] }], showIf: [{ field: "driver", values: ["Yes"] }], move: { when: [{ field: "driver", values: ["Yes"] }], dy: 5 }, currency: "driver", needs: "driver", with: "driver", total: 35, words: ["driver"], oneOf: ["other", "driver"], set: [{ when: [{ field: "driver", values: ["Yes"] }], value: "X" }, { when: [], value: "", from: "driver" }] },
          { id: "drop", label: "Drop", kind: "select", options: ["A"], optionsBy: { field: "driver", lists: { Yes: ["A"] } } },
        ],
      },
      {
        title: "Sec 2",
        repeat: { id: "g1", label: "G1", cols: ["sec2_num"], min: 1, max: 3, addBtn: "add_1" },
        fields: [
          { id: "sec2_num", label: "Num", kind: "text" },
          { id: "sec2_follow", label: "Follow", kind: "text", requiredIf: [{ field: "sec2_num", values: ["1"] }] },
        ],
      },
      {
        title: "Sec 3",
        fields: [
          { id: "after_sec2", label: "After", kind: "text", showIf: [{ field: "sec2_num", values: ["1"] }], currency: "sec2_num" },
        ],
      },
    ],
  };

  removeField(form, "driver");
  const other = form.sections[0].fields.find(f => f.id === "other");
  const drop = form.sections[0].fields.find(f => f.id === "drop");
  assert.equal(form.sections[0].showIf, undefined);
  assert.equal(other.requiredIf, undefined);
  assert.equal(other.activeIf, undefined);
  assert.equal(other.showIf, undefined);
  assert.equal(other.move, undefined);
  assert.equal(other.currency, undefined);
  assert.equal(other.needs, undefined);
  assert.equal(other.with, undefined);
  assert.equal(other.total, undefined);
  assert.equal(other.words, undefined);
  assert.equal(other.oneOf, undefined);
  assert.equal(other.set, undefined);
  assert.equal(drop.optionsBy, undefined);
  assert.equal(form.texts[0].showIf, undefined);
  assert.equal(form.texts[0].move, undefined);
  assert.deepEqual(form.payloadKeys.find(p => p.key === "k_driver").from, ["other"]);
  assert.equal(form.attach.map.length, 1);
  assert.deepEqual(form.attach.map[0].need, []);
  assert.equal(form.checks.length, 1);

  removeSection(form, 1);
  assert.equal(form.sections.length, 2);
  assert.equal(form.checks, undefined);
  assert.equal(form.shapes, undefined);
  assert.equal(form.payloadKeys.find(p => p.key === "k_only_sec2"), undefined);
  assert.equal(form.sections[1].fields[0].showIf, undefined);
  assert.equal(form.sections[1].fields[0].currency, undefined);
});

test("reconcileCanvas repairs missing or off-canvas frames/spots while keeping valid forms intact", async () => {
  const { cleanForm, DESIGNS } = await server.ssrLoadModule("/src/storage.ts");
  const { W, H } = await server.ssrLoadModule("/src/layout.ts");
  const broken = cleanForm({
    title: "Broken Fixed",
    note: "",
    sections: [
      {
        title: "Off-canvas Card",
        frame: { page: -2, x: -50, y: 950, w: 200, h: 60 },
        fields: [
          { id: "f1", label: "Missing spot", kind: "text" },
          { id: "f2", label: "Off-canvas spot", kind: "text", at: { x: -30, y: 900, w: 120 } },
        ],
      },
      {
        title: "Missing Frame Card",
        fields: [{ id: "f3", label: "No frame", kind: "text" }],
      },
    ],
  });

  for (const s of broken.sections) {
    assert.ok(s.frame, "every section must have a frame");
    assert.ok(s.frame.page >= 0 && s.frame.page <= 49);
    assert.ok(s.frame.x >= 0 && s.frame.x + s.frame.w <= W);
    assert.ok(s.frame.y <= H && s.frame.y - s.frame.h >= 0);
    for (const q of s.fields) {
      assert.ok(q.at, `field ${q.id} must have a spot`);
      assert.ok(s.frame.x + q.at.x >= 0 && s.frame.x + q.at.x < W);
      assert.ok(s.frame.y - q.at.y <= H && s.frame.y - q.at.y - (q.at.h ?? 10) >= 0);
    }
  }

  const compact = DESIGNS.find(d => d.file === "design:lc-compact-a");
  assert.ok(compact);
  assert.equal(compact.form.sections.length, 25);
});
