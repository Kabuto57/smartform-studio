// A form with `checkValue` [on, off] (model.ts): every single tick box in `ids` is `on` when ticked (the payload has true, or `on` already: running it twice is safe) and `off` when not (the payload leaves it out).
// Run on the payload's `data` before lcPayloadKeys. Returns `data`, changed in place. Plain old JavaScript (var and function only, ASCII):
// read by the Fill step AND written into the PDF's payload script (payload-keys.ts drops the word `export`).
export function lcPayloadChecks(data, ids, cv) {
  var ci;
  for (ci = 0; ci < ids.length; ci++) data[ids[ci]] = data[ids[ci]] === true || data[ids[ci]] === cv[0] ? cv[0] : cv[1];
  return data;
}
