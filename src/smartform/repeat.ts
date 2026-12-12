// REPEATING ROWS in the PDF's scripts: the library (js/repeat.js) added to the document script of a form that has a repeating group, and the payload's row counts as numbers.
// Only such a form gets either; every other form's script is untouched.
import { rowsId } from "../repeat";
import type { RepeatOf } from "../model";
import REPEAT_JS from "./js/repeat.js?raw";

/** The library with the groups' data filled in. */
export const repeatLibrary = (groups: RepeatOf[], rewrite: (s: string) => string = s => s): string => rewrite(REPEAT_JS).replace("__REPEAT__", () => JSON.stringify(groups.map(g => ({ id: g.id, n: rowsId(g), min: g.min, max: g.max, cols: g.cols.map(c => c.id) }))));
/** The after-Reset-form line: the "-" buttons of the rows that are hidden again. */
export const AFTER_RESET = '\nif (typeof lcRepeat == "function") lcRepeat(this);';

const PAYLOAD_LINE = /var out = \{"form": [^\n]*"data": data\};/;
/** The payload script with each group's row count made a number (`<id>_rows`: 2, not "2"). */
export const withRowCounts = (script: string, groups: RepeatOf[]): string => {
  if (!PAYLOAD_LINE.test(script)) throw new Error("lcPayload changed: the repeating rows patch (src/smartform/repeat.ts) no longer fits");
  const code = groups.map(g => `if (data[${JSON.stringify(rowsId(g))}] !== undefined) data[${JSON.stringify(rowsId(g))}] = Number(data[${JSON.stringify(rowsId(g))}]);`).join("\n  ");
  return script.replace(PAYLOAD_LINE, line => code + "\n  " + line);
};
