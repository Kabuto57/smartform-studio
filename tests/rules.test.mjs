// node --test (npm test). Every validation rule of src/designs/validation-test.json (one card per rule) is run through the Fill engine (openEdited: the same
// src/smartform/js/document.js the PDF carries): a wrong or blank answer is reported by eng.check() under the right question, a right one clears it, and the conditional rules
// (requiredIf, showIf, activeIf, set, optionsBy, checks across answers) hide / lock / clear / fill as the README says.
// Not here (they live in the PDF's own keystroke / blur scripts or in Acrobat, outside the document script): typing refusals, "needs", the shared limit's typing, the alert on leaving a box, decimals shown.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "vite";

const root = new URL("..", import.meta.url).pathname;
const s = await createServer({ root, server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const { DESIGNS } = await s.ssrLoadModule("/src/storage.ts");
const { sampleFor } = await s.ssrLoadModule("/src/samples.ts");
const { openEdited, color } = await s.ssrLoadModule("/src/fill.ts");
const { expandRepeat } = await s.ssrLoadModule("/src/repeat.ts");
const { choicesOf, FORMATS } = await s.ssrLoadModule("/src/model.ts");
const { safe } = await s.ssrLoadModule("/src/layout.ts");

const design = DESIGNS.find(d => d.file === "design:validation-test");
assert.ok(design, "the Validation test form is registered"); // collect loosely, assert that something was collected
const base = structuredClone(design.form);
for (const q of base.sections.flatMap(x => x.fields)) q.label = q.id; // a label is the id, so check() names the question unambiguously ("Currency" is on three cards)
const VALID = sampleFor(base); // a set of answers that passes every card (samples.test.mjs proves it)

const pad = n => String(n).padStart(2, "0");
const day = plus => { const d = new Date(); d.setDate(d.getDate() + plus); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
const labelOf = (t, id) => { const q = expandRepeat(t).sections.flatMap(x => x.fields).find(f => f.id === id); assert.ok(q, `no question ${id}`); return safe(q.ask ?? q.label); };

/** An engine on the form with `over` answers laid over the valid set (undefined removes one); the answers go into the boxes as app.ts fillIn does. */
function open(over = {}, t = base) {
  const values = { ...VALID, ...over };
  for (const k of Object.keys(over)) if (over[k] === undefined) delete values[k];
  const eng = openEdited(t, values);
  for (const q of expandRepeat(t).sections.flatMap(x => x.fields)) {
    const v = q.auto ? values[q.id] ?? q.default : values[q.id], set = (n, x) => { const f = eng.doc.getField(n); if (f) f.value = x; };
    if (q.kind === "check") set(q.id, v === true ? "Yes" : "Off");
    else if (q.kind === "checks") (q.options ?? []).forEach((o, i) => set(`${q.id}__${i}`, Array.isArray(v) && v.includes(o) ? "Yes" : "Off"));
    else if (q.kind === "radio") set(q.id, (q.options ?? []).map(safe).find(o => v !== undefined && o === safe(String(v))) ?? "Off");
    else if (q.kind === "select") { const o = safe(String(v ?? "")); set(q.id, (q.optionsBy ? choicesOf(q, values).map(safe) : eng.doc.getField(q.id)?.options ?? []).includes(o) ? o : ""); }
    else set(q.id, typeof v === "string" ? safe(v) : "");
  }
  return eng;
}
const put = (eng, id, v) => { eng.doc.getField(id).value = v; };
const box = (eng, id) => eng.doc.getField(id);
/** What check() says now about question `id`: { missing: bool, bad: the message or "" }. */
function say(eng, id, t = base) {
  const c = eng.check(), L = labelOf(t, id), hit = c.bad.find(b => b.startsWith(`${L}: `));
  return { missing: c.missing.includes(L), bad: hit ? hit.slice(L.length + 2) : "" };
}
const wrong = (eng, id, re) => { const r = say(eng, id); assert.match(r.bad, re, `${id}: expected a problem like ${re}`); assert.equal(r.missing, false); };
const fine = (eng, id) => assert.deepEqual(say(eng, id), { missing: false, bad: "" }, `${id} should be fine`);
const blankMissing = (eng, id) => assert.deepEqual(say(eng, id), { missing: true, bad: "" }, `${id} should be listed as missing`);

test("baseline: the valid answers pass Check form", () => {
  const c = open().check();
  assert.deepEqual(c.missing, []);
  assert.deepEqual(c.bad, []);
});

// ---- mandatory ----------------------------------------------------------------------------------------------------
test("required (always): blank is missing, an answer clears it", () => {
  blankMissing(open({ req_applicant_name: "" }), "req_applicant_name");
  fine(open({ req_applicant_name: "A" }), "req_applicant_name");
});
test("requiredIf: mandatory while the tick holds; with no tick the box is locked and cleared (a positive requiredIf also switches the box on), not hidden", () => {
  const e = open({ cm_amend: true, cm_amend_details: "" });
  blankMissing(e, "cm_amend_details");
  assert.equal(box(e, "cm_amend_details").required, true);
  put(e, "cm_amend_details", "Raise the amount");
  fine(e, "cm_amend_details");
  assert.equal(box(e, "cm_amend_details").readonly, false);
  const off = open({ cm_amend: false, cm_amend_details: "left over" });
  fine(off, "cm_amend_details");
  assert.equal(box(off, "cm_amend_details").readonly, true);
  assert.equal(box(off, "cm_amend_details").value, "");
  assert.equal(box(off, "cm_amend_details").display, 0);
});
test("requiredIf with 'not': mandatory once another answer is picked and is not the listed one", () => {
  blankMissing(open({ issuing_entity: "DEMO BANK LTD", issuing_branch: "" }), "issuing_branch");
  fine(open({ issuing_entity: "OTHERS", issuing_branch: "" }), "issuing_branch");
  fine(open({ issuing_entity: "", issuing_branch: "" }), "issuing_branch"); // nothing answered yet: 'not' needs an answer
});
test("oneOf: both blank is missing on both; either one answered clears both", () => {
  const e = open({ oo_phone: "", oo_email: "" });
  blankMissing(e, "oo_phone"); blankMissing(e, "oo_email");
  put(e, "oo_email", "a@b.sg");
  fine(e, "oo_phone"); fine(e, "oo_email");
  const p = open({ oo_phone: "+65 6123 4567", oo_email: "" });
  fine(p, "oo_phone"); fine(p, "oo_email");
});

// ---- showIf / activeIf / set / optionsBy ----------------------------------------------------------------------------------
test("showIf: hidden, not mandatory and its answer cleared while the condition fails; shown and mandatory when it holds", () => {
  const e = open({ sh_agent: "Yes", sh_agent_name: "" });
  assert.equal(box(e, "sh_agent_name").display, 0);
  blankMissing(e, "sh_agent_name");
  put(e, "sh_agent_name", "Lim Trading");
  fine(e, "sh_agent_name");
  put(e, "sh_agent", "No");
  fine(e, "sh_agent_name");
  assert.equal(box(e, "sh_agent_name").display, 1, "hidden");
  assert.equal(box(e, "sh_agent_name").value, "", "answer cleared");
  put(e, "sh_agent", "Yes");
  e.check();
  assert.equal(box(e, "sh_agent_name").display, 0, "shown again");
  blankMissing(e, "sh_agent_name"); // and the old answer did not come back
});
test("showIf on the others boxes: hidden until OTHERS is picked, then mandatory", () => {
  const e = open({ issuing_entity: "OTHERS", issuing_entity_other: "" });
  assert.equal(box(e, "issuing_entity_other").display, 0);
  blankMissing(e, "issuing_entity_other");
  const n = open({ issuing_entity: "DEMO BANK LTD", issuing_entity_other: "" });
  assert.equal(box(n, "issuing_entity_other").display, 1);
  fine(n, "issuing_entity_other");
});
test("activeIf: locked, greyed and cleared until the condition holds; open when it does", () => {
  const e = open({ lk_terms: "Usance", lk_tenor_days: "90" });
  assert.equal(box(e, "lk_tenor_days").readonly, false);
  fine(e, "lk_tenor_days");
  const open_look = box(e, "lk_tenor_days").fillColor;
  put(e, "lk_terms", "Sight");
  fine(e, "lk_tenor_days");
  assert.equal(box(e, "lk_tenor_days").readonly, true, "locked");
  assert.equal(box(e, "lk_tenor_days").value, "", "answer cleared");
  assert.notDeepEqual(box(e, "lk_tenor_days").fillColor, open_look, "greyed");
  put(e, "lk_terms", "Deferred payment");
  e.check();
  assert.equal(box(e, "lk_tenor_days").readonly, true);
  put(e, "lk_terms", "Usance");
  e.check();
  assert.equal(box(e, "lk_tenor_days").readonly, false);
  put(e, "lk_tenor_days", "12a");
  wrong(e, "lk_tenor_days", /whole number/); // its own format still applies while open
});
test("set (fill in with): fills when its condition starts to hold, follows a changed answer, leaves a typed edit alone", () => {
  const e = open({ pf_delivery: undefined, pf_note: "" }); // (a condition that already holds when the form opens has already fired)
  e.check();
  assert.equal(box(e, "pf_note").value, "");
  put(e, "pf_delivery", "Courier");
  e.check();
  assert.equal(box(e, "pf_note").value, "Courier to the applicant's registered address");
  put(e, "pf_note", "Courier, 5th floor");
  e.check();
  assert.equal(box(e, "pf_note").value, "Courier, 5th floor", "the person's edit stays");
  put(e, "pf_delivery", "Collect from branch");
  e.check();
  assert.equal(box(e, "pf_note").value, "To be collected at the branch counter");
  put(e, "pf_delivery", "Courier");
  e.check();
  assert.equal(box(e, "pf_note").value, "Courier to the applicant's registered address", "fires again when the condition starts to hold again");
});
test("optionsBy: the branch list follows the entity, a pick not in the new list is cleared, no entity shows its own list", () => {
  const e = open({ issuing_entity: "DEMO BANK (CHINA) LTD", issuing_branch: "SHANGHAI BRANCH (CHINA)" });
  const lists = design.form.sections.flatMap(x => x.fields).find(f => f.id === "issuing_branch").optionsBy.lists, own = design.form.sections.flatMap(x => x.fields).find(f => f.id === "issuing_branch").options;
  e.check();
  assert.deepEqual(box(e, "issuing_branch").options, lists["DEMO BANK (CHINA) LTD"]);
  assert.equal(box(e, "issuing_branch").value, "SHANGHAI BRANCH (CHINA)");
  fine(e, "issuing_branch");
  put(e, "issuing_entity", "DEMO BANK LTD");
  blankMissing(e, "issuing_branch"); // cleared, and mandatory again
  assert.deepEqual(box(e, "issuing_branch").options, lists["DEMO BANK LTD"]);
  assert.equal(box(e, "issuing_branch").value, "");
  put(e, "issuing_entity", "");
  e.check();
  assert.deepEqual(box(e, "issuing_branch").options, own, "no answer above: its own choices");
});

// ---- characters, formats, length ---------------------------------------------------------------------------------------------
test("min (fewest characters): short is wrong, long enough is fine, blank is Mandatory's business", () => {
  wrong(open({ ch_ref: "ab" }), "ch_ref", /at least 5 characters \(now 2\)/);
  wrong(open({ ch_ref: "abcd" }), "ch_ref", /at least 5/);
  fine(open({ ch_ref: "abcde" }), "ch_ref");
  blankMissing(open({ ch_ref: "" }), "ch_ref");
});
test("max (most characters): the box carries the limit (Acrobat enforces it); a longer answer is cut to it", () => {
  const e = open({ req_applicant_name: "x".repeat(60) });
  const f = e.laid.pages.flatMap(p => p.fields ?? []).concat(e.laid.fields ?? []).find(x => x.name === "req_applicant_name");
  assert.equal(f.max, 35);
  assert.equal(f.value.length <= 35, true);
});
for (const [id, format, good, bad, msg, mandatory] of [
  ["ch_num", "number", "61234567", "6123 45", /whole number/],
  ["ch_let", "letters", "TANENG", "TAN1", /letters only/],
  ["ch_alnum", "alnum", "CUST2026A1", "CUST-26", /letters and numbers only/],
  ["ch_cif", "cif", "1234567", "123456", /7-digit C\.I\.F\./],
  ["ch_ref12", "ref12", "553010012345", "55301001234", /12-digit reference/],
  ["st_fxno", "fx8", "12345678", "1234567", /8-digit FX contract/],
  ["st_fxseq", "fx2", "07", "7", /2-digit FX contract sequence/],
  ["oo_phone", "phone", "+65 (6) 123-4567", "call me", /not a phone number/, true],
  ["st_debit", "account", "123-456-789", "12 34", /not an account number/],
  ["pf_amt", "amount", "1,250,000.50", "12.345", /not an amount/],
]) test(`format ${format}: ${id} refuses a wrong answer and takes a right one`, () => {
  assert.ok(FORMATS[format], "the format exists");
  wrong(open({ [id]: bad }), id, msg);
  if (id === "pf_amt") { wrong(open({ [id]: "abc" }), id, msg); fine(open({ [id]: "1234" }), id); }
  fine(open({ [id]: good }), id);
  if (!mandatory) fine(open({ [id]: "" }), id); // blank: Mandatory's business, not the format's
});
test("format swift (strict SWIFT BIC): 8 or 11 characters, 4 letters + 2 letters + 2 letters/digits (+ 3 letters/digits)", () => {
  for (const ok of ["DEMOSGSG", "DEMOSGSGXXX", "DEMOSG2G", "DEMOSGS1A12"]) fine(open({ bic: ok }), "bic");
  for (const no of ["demosgsg", "DEMOSGS", "DEMOSGSG1", "DEMOSGSG12", "DEMOSGSGXXXX", "DEM0SGSG", "DEMO1GSG", "DEMOSG-G", "DEMO SGSG"]) wrong(open({ bic: no }), "bic", /not a valid SWIFT BIC/);
  fine(open({ bic: "" }), "bic");
});
test("the stock forms' own copies of the SWIFT BIC pattern (their rules table and their typing scripts) are the strict one", () => {
  const dir = new URL("../src/fill/gen/", import.meta.url), found = [];
  for (const f of readdirSync(dir)) for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/\^\[A-Z\]\{4\}[^"\/]*?\$/g)) found.push([f, m[0]]);
  assert.ok(found.length >= 10, `found ${found.length} BIC patterns`);
  for (const [f, p] of found) assert.equal(p, FORMATS.swift.ok.source, f);
});
test("swiftSet: only the SWIFT characters; # & @ % ~ are named; a paragraph box may hold line breaks; without it the older set applies", () => {
  fine(open({ ch_swift: "500 MT coils, as per PI-2026/118 (rev. 2): +5 'ok' ?" }), "ch_swift");
  fine(open({ ch_swift: "line one\nline two" }), "ch_swift");
  for (const c of ["#", "&", "@", "%", "~"]) wrong(open({ ch_swift: `cost ${c} 5` }), "ch_swift", new RegExp(`"${c}" is not allowed: SWIFT messages carry only`));
  wrong(open({ ch_swift: "a # b & c" }), "ch_swift", /"#" "&" are not allowed/);
  fine(open({ pf_unit: "A & B # 5% @ x" }), "pf_unit"); // no swiftSet: the older set (allows # & @ %)
  wrong(open({ pf_unit: "A ~ B" }), "pf_unit", /remove ~/);
  const one = structuredClone(base); // swiftSet on a one-line box (the card has a paragraph box)
  one.sections.flatMap(x => x.fields).find(q => q.id === "pf_unit").swiftSet = true;
  for (const c of ["#", "&", "@", "%"]) wrong(open({ pf_unit: `A ${c} B` }, one), "pf_unit", new RegExp(`"${c}" is not allowed`));
  assert.equal(say(open({ pf_unit: "A-B/C (1): +2, 'x'?." }, one), "pf_unit", one).bad, "");
});

// ---- currency amounts (ISO 4217 decimals) ----------------------------------------------------------------------------------------
test("currency: an amount has its currency's decimals (USD 2, JPY 0, KWD 3, none picked 2), grouped digits allowed", () => {
  fine(open({ cur_ccy: "USD", cur_amt: "1,250.50" }), "cur_amt");
  fine(open({ cur_ccy: "USD", cur_amt: "1250" }), "cur_amt");
  wrong(open({ cur_ccy: "USD", cur_amt: "12.345" }), "cur_amt", /too many decimals: USD has 2/);
  fine(open({ cur_ccy: "JPY", cur_amt: "250,000" }), "cur_amt");
  wrong(open({ cur_ccy: "JPY", cur_amt: "100.5" }), "cur_amt", /whole amount: JPY has no decimals/);
  fine(open({ cur_ccy: "KWD", cur_amt: "1.234" }), "cur_amt");
  wrong(open({ cur_ccy: "KWD", cur_amt: "1.2345" }), "cur_amt", /too many decimals: KWD has 3/);
  wrong(open({ cur_ccy: "SGD", cur_amt: "abc" }), "cur_amt", /not an amount/);
  wrong(open({ cur_ccy: "", cur_amt: "1.234" }), "cur_amt", /too many decimals/); // no currency picked yet: 2
  fine(open({ cur_ccy: "", cur_amt: "1.23" }), "cur_amt");
  blankMissing(open({ cur_amt: "" }), "cur_amt");
});
test("currency in a repeating group: each row follows its own row's currency", () => {
  fine(open(), "buyer_val_2"); // JPY 250000
  wrong(open({ buyer_val_2: "1000.5" }), "buyer_val_2", /whole amount: JPY/);
  wrong(open({ buyer_val: "1.234" }), "buyer_val", /too many decimals: USD has 2/);
});
test("amount in words follows the amount and the currency", () => {
  const v = open();
  v.check();
  assert.equal(box(v, "pf_words").value, "USD Twelve Thousand Five Hundred only");
  const e = open({ pf_amt: "1,250.50", pf_ccy: "KWD" });
  e.check();
  assert.match(box(e, "pf_words").value, /^KWD One Thousand Two Hundred Fifty and Fifty cents only$/);
});

// ---- checks across answers (dates) ----------------------------------------------------------------------------------------------
test("a date must be a real date", () => {
  wrong(open({ dt_app: "31/02/2026" }), "dt_app", /not a real date/);
  fine(open({ dt_app: "28/02/2026" }), "dt_app");
  blankMissing(open({ dt_app: "" }), "dt_app");
});
test("order (on or after): shipment not before application, expiry not before shipment; the same day is fine", () => {
  wrong(open({ dt_app: day(10), dt_ship: day(5) }), "dt_ship", /Latest shipment date cannot be earlier/);
  fine(open({ dt_app: day(10), dt_ship: day(10) }), "dt_ship");
  wrong(open({ dt_ship: day(30), dt_exp: day(29) }), "dt_exp", /Expiry date cannot be earlier/);
  fine(open({ dt_ship: day(30), dt_exp: day(30) }), "dt_exp");
  fine(open({ dt_ship: day(30), dt_exp: "" , dt_deliver: day(1) }), "dt_ship"); // one date blank: the check waits
});
test("order strict (after): the close date must be after the open date, the same day is wrong", () => {
  wrong(open({ dt_open: day(3), dt_close: day(3) }), "dt_close", /must be after the open date/);
  wrong(open({ dt_open: day(3), dt_close: day(2) }), "dt_close", /must be after the open date/);
  fine(open({ dt_open: day(3), dt_close: day(4) }), "dt_close");
  fine(open({ dt_open: "", dt_close: day(4) }), "dt_close");
});
test("cmp lt: the issue date must be before the maturity date", () => {
  wrong(open({ dt_issue: day(5), dt_mature: day(5) }), "dt_issue", /must be before the maturity date/);
  wrong(open({ dt_issue: day(6), dt_mature: day(5) }), "dt_issue", /before the maturity date/);
  fine(open({ dt_issue: day(4), dt_mature: day(5) }), "dt_issue");
});
test("cmp le: the last date may be the cut-off date, not after it", () => {
  fine(open({ dt_last: day(4), dt_cutoff: day(4) }), "dt_last");
  fine(open({ dt_last: day(3), dt_cutoff: day(4) }), "dt_last");
  wrong(open({ dt_last: day(5), dt_cutoff: day(4) }), "dt_last", /cannot be after the cut-off date/);
});
test("cmp against today: the delivery date is 'today or later' (ge)", () => {
  wrong(open({ dt_deliver: day(-1) }), "dt_deliver", /today or later/);
  fine(open({ dt_deliver: day(0) }), "dt_deliver");
  fine(open({ dt_deliver: day(1) }), "dt_deliver");
});
for (const [op, expected] of [["ge", [false, true, true]], ["gt", [false, false, true]], ["le", [true, true, false]], ["lt", [true, false, false]]])
  test(`cmp against today: op ${op} (yesterday, today, tomorrow)`, () => {
    const t = structuredClone(base);
    t.checks = [{ t: "cmp", a: "dt_deliver", b: "@today", op, m: "fails the today check" }];
    [-1, 0, 1].forEach((off, i) => assert.equal(say(open({ dt_deliver: day(off) }, t), "dt_deliver", t).bad === "", expected[i], `${op} at ${off}`));
  });

// ---- check types the Studio's Rules tab cannot make but the engine and the stock forms carry (range, lengths): tried on questions of this form ------------------------
test("range: a number must be from lo to hi (a blank or non-number answer is left to the format)", () => {
  const t = structuredClone(base);
  t.checks = [{ t: "range", a: "ro_tenor", lo: 1, hi: 365, m: "must be 1 to 365 days" }];
  wrong(open({ ro_tenor: "400" }, t), "ro_tenor", /1 to 365/);
  wrong(open({ ro_tenor: "0" }, t), "ro_tenor", /1 to 365/);
  for (const ok of ["1", "30", "365"]) assert.equal(say(open({ ro_tenor: ok }, t), "ro_tenor", t).bad, "", ok);
  assert.equal(say(open({ ro_tenor: "" }, t), "ro_tenor", t).bad, "");
});
test("lengths: an account number's digits (dashes ignored) must be one of the lengths for its currency, '*' for any other", () => {
  const t = structuredClone(base);
  t.checks = [{ t: "lengths", a: "st_debit", b: "st_ccy", by: { USD: [10], "*": [8, 9] }, m: "wrong account length for this currency" }];
  const bad = (ccy, acct) => say(open({ st_ccy: ccy, st_amt: "", st_debit: acct }, t), "st_debit", t).bad;
  assert.match(bad("USD", "123456789"), /wrong account length/);
  assert.equal(bad("USD", "1234-567-890"), "");
  assert.equal(bad("JPY", "12345678"), "");
  assert.equal(bad("JPY", "123456789"), "");
  assert.match(bad("JPY", "1234567890"), /wrong account length/);
  assert.equal(bad("USD", ""), "");
});

// ---- a repeating group is ordinary rules on its rows ------------------------------------------------------------------------------
test("repeating rows: a row past the counter is hidden and never missing; the row the counter shows is mandatory", () => {
  const hidden = open({ buyers_rows: "2" });
  assert.equal(box(hidden, "buyer_name_3").display, 1);
  fine(hidden, "buyer_name_3");
  blankMissing(open({ buyers_rows: "2", buyer_name_2: "" }), "buyer_name_2");
  const three = open({ buyers_rows: "3" });
  assert.equal(box(three, "buyer_name_3").display, 0);
  blankMissing(three, "buyer_name_3");
  put(three, "buyer_name_3", "Third Buyer");
  fine(three, "buyer_name_3");
});

// ---- the same rules through the PDF's own path: one box changes, the script re-checks only what reads it (lcDeps), and the box's look shows the result -----------------------
// (eng.fire is what Acrobat does when a box is left or clicked; no full Check form in between, so a rule that does not re-run when its input changes shows up here.)
const red = (eng, id) => JSON.stringify(box(eng, id).strokeColor) === JSON.stringify(color.red);
test("events: changing the driving box re-runs requiredIf, showIf, activeIf, set, optionsBy, oneOf, currency, words and the date checks", () => {
  let e = open({ cm_amend: false, cm_amend_details: "" });
  put(e, "cm_amend", "Yes"); e.fire("cm_amend");
  assert.equal(box(e, "cm_amend_details").required, true, "requiredIf: now mandatory");
  assert.equal(red(e, "cm_amend_details"), true);
  assert.equal(box(e, "cm_amend_details").readonly, false, "and open");

  e = open({ sh_agent: "Yes", sh_agent_name: "Lim Trading" });
  put(e, "sh_agent", "No"); e.fire("sh_agent");
  assert.equal(box(e, "sh_agent_name").display, 1, "showIf: hidden");
  assert.equal(box(e, "sh_agent_name").value, "", "and cleared");

  e = open({ lk_terms: "Usance", lk_tenor_days: "90" });
  put(e, "lk_terms", "Sight"); e.fire("lk_terms");
  assert.equal(box(e, "lk_tenor_days").readonly, true, "activeIf: locked");
  assert.equal(box(e, "lk_tenor_days").value, "");

  e = open({ pf_delivery: undefined, pf_note: "" });
  put(e, "pf_delivery", "Collect from branch"); e.fire("pf_delivery");
  assert.equal(box(e, "pf_note").value, "To be collected at the branch counter", "set: filled in");

  e = open({ issuing_entity: "DEMO BANK (CHINA) LTD", issuing_branch: "SHANGHAI BRANCH (CHINA)" });
  put(e, "issuing_entity", "DEMO BANK (HONG KONG) LTD"); e.fire("issuing_entity");
  assert.deepEqual(box(e, "issuing_branch").options, ["HONGKONG BRANCH (HONG KONG)", "MACAU BRANCH (HONG KONG)", "OTHERS"], "optionsBy: new list");
  assert.equal(box(e, "issuing_branch").value, "", "the stale pick is cleared");
  assert.equal(box(e, "issuing_branch").required, true, "and mandatory again");

  e = open({ oo_phone: "", oo_email: "" });
  assert.equal(box(e, "oo_email").required, true);
  put(e, "oo_phone", "+65 6123 4567"); e.fire("oo_phone");
  assert.equal(box(e, "oo_email").required, false, "oneOf: the other is no longer mandatory");

  e = open({ cur_ccy: "USD", cur_amt: "100.50" });
  assert.equal(red(e, "cur_amt"), false);
  put(e, "cur_ccy", "JPY"); e.fire("cur_ccy");
  assert.equal(red(e, "cur_amt"), true, "currency: decimals now wrong for JPY");
  put(e, "cur_ccy", "USD"); e.fire("cur_ccy");
  assert.equal(red(e, "cur_amt"), false, "and fine again");

  e = open({ pf_amt: "100", pf_ccy: "USD" });
  put(e, "pf_amt", "2,000"); e.fire("pf_amt");
  assert.equal(box(e, "pf_words").value, "USD Two Thousand only", "words follow the amount");
  put(e, "pf_ccy", "EUR"); e.fire("pf_ccy");
  assert.equal(box(e, "pf_words").value, "EUR Two Thousand only", "and the currency");

  e = open({ dt_app: day(1), dt_ship: day(5), dt_exp: day(9) });
  put(e, "dt_ship", day(0)); e.fire("dt_ship");
  assert.equal(red(e, "dt_ship"), true, "order: a changed");
  put(e, "dt_app", day(-3)); e.fire("dt_app");
  assert.equal(red(e, "dt_ship"), false, "order: b changed, a re-checked");
  put(e, "dt_exp", day(-1)); e.fire("dt_exp");
  assert.equal(red(e, "dt_exp"), true);

  e = open({ dt_issue: day(1), dt_mature: day(5) });
  put(e, "dt_mature", day(0)); e.fire("dt_mature");
  assert.equal(red(e, "dt_issue"), true, "cmp: b changed, a re-checked");
  e = open({ dt_open: day(1), dt_close: day(5) });
  put(e, "dt_open", day(5)); e.fire("dt_open");
  assert.equal(red(e, "dt_close"), true, "strict order: b changed, a re-checked");
  e = open({ dt_last: day(1), dt_cutoff: day(5) });
  put(e, "dt_cutoff", day(0)); e.fire("dt_cutoff");
  assert.equal(red(e, "dt_last"), true, "cmp le: b changed, a re-checked");
});

test.after(() => s.close());
