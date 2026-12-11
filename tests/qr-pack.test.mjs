// node --test (npm test). The QR codes' packing (src/smartform/qr-pack.js, the very text that is written into the PDF's script):
// a payload with a ~10,000 character Goods_Description becomes several codes, each a complete JSON object that parses on its own.
import test from "node:test";
import assert from "node:assert/strict";
import { lcPackQr } from "../src/smartform/qr-pack.js";

const CAP = 2300;                                           // bytes in one code (LC_QR_CAP)
const bytes = s => Buffer.byteLength(s, "utf8");
// the merge rule: codes in order; a key in several codes is one split value, its string pieces joined in code order
const merge = objs => { const out = {}; for (const o of objs) for (const [k, v] of Object.entries(o.data)) out[k] = k in out ? out[k] + v : v; return out; };

test("every code is a complete JSON object, within capacity, and the codes merge back to the answers", () => {
  // quotes, a backslash, a newline, accents, a tick and an emoji (two UTF-16 units, four bytes) all cost more bytes than characters
  const words = ["steel", "coil", 'grade "SAE1006"', "C:\\ship", "caf\u00e9", "\u2713", String.fromCodePoint(0x1f600), "line\nbreak", "2.0mm"];
  let goods = ""; for (let i = 0; goods.length < 10000; i++) goods += words[i % words.length] + " ";
  goods = goods.slice(0, 10000);
  const data = {
    application_date: "11/12/2026", applicant_name: "TAN ENGINEERING PTE LTD", Applicant_Address_1: "12 Marina Boulevard", currency: "USD", amount: "480,000.00",
    tolerance: true, mode_list: ["a", "b"], Port_Of_Loading: "Shanghai Port", Port_Of_Loading_2: "Yangshan Terminal",
    Goods_Description: goods,
    Special_Instructions: "x".repeat(1500), bank_charges: true, authorised_person: "TAN WEI MING, Director",
  };
  const text = JSON.stringify({ form: "LC-01", version: "1.0", saved: "2026-12-11T10:30", complete: true, data }) + "   "; // lcPayload pads with spaces
  const codes = lcPackQr(text, CAP);

  assert.ok(codes.length > 1, "several codes");
  const objs = codes.map(c => JSON.parse(c));                                   // each parses on its own
  codes.forEach((c, i) => {
    assert.ok(bytes(c) <= CAP, `code ${i + 1} is ${bytes(c)} bytes`);
    assert.deepEqual(Object.keys(objs[i]), ["form", "version", "saved", "complete", "part", "data"]);
    assert.equal(objs[i].part, `${i + 1}/${codes.length}`);
    assert.equal(objs[i].form, "LC-01");
  });
  assert.deepEqual(merge(objs), data);                                          // the documented merge rule gives the original data back
  assert.deepEqual(Object.keys(merge(objs)), Object.keys(data));                // ... in the original order

  const inCodes = key => objs.flatMap((o, i) => (key in o.data ? [i] : []));
  assert.ok(inCodes("Goods_Description").length > 1, "the oversized value is split");
  for (const key of Object.keys(data).filter(k => k !== "Goods_Description")) {  // no other pair is split
    assert.equal(inCodes(key).length, 1, key);
    assert.deepEqual(objs[inCodes(key)[0]].data[key], data[key], key);
  }
  assert.notDeepEqual(merge(objs.slice(1)), data);                              // the check bites: with a code missing the answers no longer match
});
