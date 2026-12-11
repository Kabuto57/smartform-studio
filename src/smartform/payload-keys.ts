// A form's own names for its answers in the QR payload: ONE table on the form (`payloadKeys`), applied by one generic piece of the payload script.
// Each row: the payload key `key` takes the answers of the boxes `from`, the ones that are not blank. One box: its answer as it is (text, true for a tick,
// a list for a group of ticks): that is a plain rename. Several boxes: their answers joined with one space (as lc-form's pipe format joins boxes). Those boxes
// then leave the payload. A row with no `key` only removes its boxes. A key whose boxes are all blank is left out.
// Only a form with the table gets it; every other form's payload script is untouched. Plain old JavaScript in the script (var only, ASCII).
import type { PayloadKey } from "../model";

const PAYLOAD_LINE = /var out = \{"form": [^\n]*"data": data\};/;
/** The script text with the table applied just before the payload is put together. */
export const withPayloadKeys = (script: string, table: PayloadKey[]): string => {
  if (!PAYLOAD_LINE.test(script)) throw new Error("lcPayload changed: the payload keys patch (src/smartform/payload-keys.ts) no longer fits");
  const code = `var PK = ${JSON.stringify(table)}, pk, pj, pv, pw, pq, pgone = {}, pnew = {};
  for (pk = 0; pk < PK.length; pk++) {
    pv = [];
    for (pj = 0; pj < PK[pk].from.length; pj++) { pgone[PK[pk].from[pj]] = 1; pw = data[PK[pk].from[pj]]; if (pw !== undefined && pw !== "") pv.push(pw); }
    if (pv.length && PK[pk].key) pnew[PK[pk].key] = pv.length == 1 ? pv[0] : pv.join(" ");
  }
  for (pq in pgone) delete data[pq];
  for (pq in pnew) data[pq] = pnew[pq];`;
  return script.replace(PAYLOAD_LINE, line => code + "\n  " + line);
};
