// A form's own names for its answers in the QR payload: ONE table on the form (`payloadKeys`), applied by ONE generic piece of plain JavaScript (payload-rename.js),
// which the payload script carries as a function and the Fill step calls itself, so both make the same payload.
// Each row: the payload key `key` takes the answers of the boxes `from`, the ones that are not blank. One box: its answer as it is (text, true for a tick,
// a list for a group of ticks): that is a plain rename. Several boxes: their answers joined with one space (as lc-form's pipe format joins boxes). Those boxes
// then leave the payload. A row with no `key` only removes its boxes. A key whose boxes are all blank is left out.
// A form's `sfCode` goes first in `data` as "sf_code" (lcPayloadCode; not a table row, so an edit or an old draft cannot lose it).
// Only a form with the table (or a code) gets it; every other form's payload script is untouched. Plain old JavaScript in the script (var only, ASCII).
import type { PayloadKey, Template } from "../model";
import { expandRepeat } from "../repeat";
import RENAME_JS from "./payload-rename.js?raw";
import CHECKS_JS from "./payload-checks.js?raw";

const PAYLOAD_LINE = /var out = \{"form": [^\n]*"data": data\};/;
/** A form's `checkValue` with the ids of its single tick boxes (what lcPayloadChecks takes); undefined for a form that keeps true / left out. */
export const tickSpec = (form: Template) => form.checkValue && { ids: expandRepeat(form).sections.flatMap(s => s.fields).filter(f => f.kind === "check").map(f => f.id), cv: form.checkValue };
/** The script text with the table (and the tick boxes' two answers, when the form has them) applied just before the payload is put together. */
export const withPayloadKeys = (script: string, table: PayloadKey[], ticks?: ReturnType<typeof tickSpec>, sfCode?: string): string => {
  if (!PAYLOAD_LINE.test(script)) throw new Error("lcPayload changed: the payload keys patch (src/smartform/payload-keys.ts) no longer fits");
  const checks = ticks ? `${CHECKS_JS.replace(/^export /m, "").trimEnd()}\n  data = lcPayloadChecks(data, ${JSON.stringify(ticks.ids)}, ${JSON.stringify(ticks.cv)});\n  ` : "";
  const code = `${checks}${RENAME_JS.replace(/^export /gm, "").trimEnd()}\n  data = lcPayloadKeys(data, ${JSON.stringify(table)});${sfCode !== undefined ? `\n  data = lcPayloadCode(data, ${JSON.stringify(sfCode)});` : ""}`;
  return script.replace(PAYLOAD_LINE, line => code + "\n  " + line);
};
