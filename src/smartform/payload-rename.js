// Applies a form's payloadKeys table to the payload's `data` (see payload-keys.ts for the table): each row's key takes the answers of its boxes `from` that are not blank.
// One box: its answer as it is (text, true for a tick, a list for a group of ticks), a plain rename. Several boxes: their answers joined with one space.
// Those boxes then leave `data`; a row with no key only removes its boxes. Returns `data`, changed in place. Plain old JavaScript (var and function only, ASCII):
// read by the Fill step AND written into the PDF's payload script (payload-keys.ts drops the word `export`).
export function lcPayloadKeys(data, PK) {
  var pk, pj, pv, pw, pq, pgone = {}, pnew = {};
  for (pk = 0; pk < PK.length; pk++) {
    pv = [];
    for (pj = 0; pj < PK[pk].from.length; pj++) { pgone[PK[pk].from[pj]] = 1; pw = data[PK[pk].from[pj]]; if (pw !== undefined && pw !== "") pv.push(pw); }
    if (pv.length && PK[pk].key) pnew[PK[pk].key] = pv.length == 1 ? pv[0] : pv.join(" ");
  }
  for (pq in pgone) delete data[pq];
  for (pq in pnew) data[pq] = pnew[pq];
  return data;
}
// The form's own code (`sfCode`) as the FIRST key of `data`, "sf_code". Returns a new object (a key order cannot be changed in place).
export function lcPayloadCode(data, code) {
  var pq, pout = { sf_code: code };
  for (pq in data) if (pq != "sf_code") pout[pq] = data[pq];
  return pout;
}
