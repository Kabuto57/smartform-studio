// ONE QR CODE = ONE COMPLETE JSON OBJECT. lcPackQr(text, cap) turns the payload text (what lcPayload makes: {"form", "version", "saved", "complete", "data": {...}})
// into a list of texts, one per QR code. Every text is valid JSON on its own, at most `cap` bytes (UTF-8), and carries the whole envelope:
//   {"form": ..., "version": ..., "saved": ..., "complete": ..., "part": "i/n", "data": {...}}      ("truncated": [...] too, when the payload has it)
// Packing: walk the data's pairs in order. Before a pair is added the candidate code is serialised and measured (envelope included); if it fits the pair
// goes in, if not the code is finished and a new one starts with that pair whole. A pair is never split, except one VALUE that cannot fit an empty code
// (a very long paragraph): its text is cut into consecutive pieces, each filling a code, all under the SAME key.
// "sf_code" (the form's own code, first in `data`) is not packed like a pair: it is repeated at the start of the data of EVERY code, and counted in the cap.
// THE MERGE RULE (how a reader puts the codes back together): take the codes in "part" order; every key of "data" is copied; a key that appears in several
// codes is one split value: its string pieces are joined in code order. Keys of the payload outside "data" (an attached form's answers) are packed and merged the same way.
// "part" is "i/n": code i of n (n is right in every code: the codes are packed first, numbered after). The QR structured-append header is NOT used: a reader that
// joins the bytes of structured-append codes would hand back several objects stuck together, which no JSON parser accepts; "part" already gives the order.
// Plain old JavaScript (var and function only, ASCII): this file is read by the unit test AND written into the PDF's document script (qr-objects.ts drops the word `export`).
export function lcPackQr(text, cap) {
  if (!text || !/\S/.test(text)) return [];
  var p = JSON.parse(text), data = p.data || {}, SKIP = {form: 1, version: 1, saved: 1, complete: 1, truncated: 1, part: 1, data: 1};
  var SC = "sf_code" in data, items = [], codes = [], cur, it, k, i, rest, lo, hi, mid, n;
  for (k in data) if (!SC || k != "sf_code") items.push({d: 1, k: k, v: data[k]});
  for (k in p) if (!SKIP[k]) items.push({d: 0, k: k, v: p[k]});
  function bytes(s) { return unescape(encodeURIComponent(s)).length; }
  function fresh() { var d = {}; if (SC) d.sf_code = data.sf_code; return {d: d, x: {}, n: 0}; } // sf_code opens the data of EVERY code
  function make(part, o) {
    var r = {}, key;
    r.form = p.form; r.version = p.version; r.saved = p.saved; r.complete = p.complete;
    if (p.truncated) r.truncated = p.truncated;
    r.part = part; r.data = o.d;
    for (key in o.x) r[key] = o.x[key];
    return r;
  }
  function put(o, item, v) { if (item.d) o.d[item.k] = v; else o.x[item.k] = v; }
  function drop(o, item) { if (item.d) delete o.d[item.k]; else delete o.x[item.k]; }
  function fits(o) { return bytes(JSON.stringify(make("99/99", o))) <= cap; } // "99/99": the widest part there can be, so the real "i/n" always fits too
  cur = fresh();
  for (i = 0; i < items.length; i++) {
    it = items[i];
    put(cur, it, it.v);
    if (fits(cur)) { cur.n++; continue; }
    drop(cur, it);
    if (cur.n) { codes.push(cur); cur = fresh(); put(cur, it, it.v); if (fits(cur)) { cur.n++; continue; } drop(cur, it); }
    // not even an empty code holds this pair: only a text can be cut
    if (typeof it.v != "string") throw new Error("the answer " + it.k + " is too long for one QR code");
    rest = it.v;
    for (;;) {
      put(cur, it, rest);
      if (fits(cur)) { cur.n++; break; }
      lo = 0; hi = rest.length - 1; // the longest piece that fits (a longer piece never takes fewer bytes)
      while (lo < hi) { mid = (lo + hi + 1) >> 1; put(cur, it, rest.slice(0, mid)); if (fits(cur)) lo = mid; else hi = mid - 1; }
      if (lo > 0 && (rest.charCodeAt(lo - 1) & 0xFC00) == 0xD800) lo--; // never between the two halves of one character
      if (lo < 1) throw new Error("a QR code is too small for the answer " + it.k);
      put(cur, it, rest.slice(0, lo)); cur.n++; codes.push(cur); cur = fresh(); rest = rest.slice(lo);
    }
  }
  if (cur.n || !codes.length) codes.push(cur);
  n = codes.length;
  if (n > 99) throw new Error("the answers need " + n + " QR codes");
  for (i = 0; i < n; i++) codes[i] = JSON.stringify(make((i + 1) + "/" + n, codes[i]));
  return codes;
}
