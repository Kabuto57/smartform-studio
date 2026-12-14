// REPEATING ROWS ("Customer can add more rows": "+" / "-" as the old bank forms' repeating subforms). AcroForm cannot add rows to a page, so a group draws `max` rows, the ones past `min` hidden until "+" is pressed.
// The designer builds ordinary questions first; the rule "Customer can add more rows" (rules-ui.ts) names some of the section's questions as the group's columns (Section.repeat.cols: their ids). They stay ordinary questions in
// the editor; expandRepeat() turns them into rows BEFORE layout() and rulesTable(), so the rules engine sees plain questions with showIf:
//   <col>       row 1 of column <col>: the question itself (its answers and its QR key do not change)
//   <col>_<r>   row r >= 2 (the QR code carries <col>, <col>_2 .. <col>_n of the SHOWN rows)
//   <id>_rows   a hidden counter (the number of rows shown, "1".."max"), which the rows past `min` have in their showIf; the QR code carries it as a number
// A flowing section draws the group as a small table (a header of the columns' labels, then the rows) where its first column was; a hand-placed one keeps row 1 where it is and stacks the other rows under it
// (the room is made when the rule is saved, rules-ui.ts / editor.ts). A form with no repeating group is returned as it is (same object), so every other form lays out and builds exactly as before.
import { REPEAT_KINDS, followerIds, type Field, type Repeat, type RepeatOf, type Rule, type Section, type Template, type Values } from "./model";

export const ANOTHER_W = 18, ANOTHER_H = 14; // the "+" / "-" of "Add another" (points; a hand-placed one is a page item with its own size)
export const ROW_H = 19, HEAD_H = 13, REM_W = 16, REM_GAP = 6, ADD_W = 56, ADD_H = 14, BTN_GAP = 4, ROW_STEP = 16; // geometry shared by the flowed and the hand-placed layout (points); ROW_STEP: a hand-placed row under the one above (a box 10 high and 6 between)
export const rowId = (col: string, r: number) => (r === 1 ? col : `${col}_${r}`);
export const rowsId = (g: Pick<Repeat, "id">) => `${g.id}_rows`;
export const addName = (g: Pick<Repeat, "id">) => `__add_${g.id}`;
export const removeName = (g: Pick<Repeat, "id">, r: number) => `__rm_${g.id}_${r}`;
/** The keys a group makes besides its own questions: the counter and rows 2..max of each column. */
export const rowKeys = (g: Repeat) => [rowsId(g), ...g.cols.flatMap(c => Array.from({ length: g.max - 1 }, (_, i) => rowId(c, i + 2)))];
export const ADD_TIP = "Add a row", REMOVE_TIP = "Remove this row";

/** The rows shown now: the counter's value kept between min and max. */
type Count = Pick<Repeat, "id" | "min" | "max">;
export function rowCount(g: Count, values: Values): number {
  const n = Math.floor(Number(values[rowsId(g)] ?? g.min));
  return Number.isFinite(n) ? Math.min(g.max, Math.max(g.min, n)) : g.min;
}
/** "+": one more row (blank); false at max. */
export function addRow(g: Count, values: Values): boolean {
  const n = rowCount(g, values);
  if (n >= g.max) return false;
  values[rowsId(g)] = String(n + 1);
  return true;
}
/** "-" on row r: the later rows move up, the last row is cleared and hidden; false at min. The same as the PDF's script (smartform/js/repeat.js). */
export function removeRow(g: RepeatOf, values: Values, r: number): boolean {
  const n = rowCount(g, values);
  if (n <= g.min || r < 1 || r > n) return false;
  for (let k = r; k <= n; k++) for (const c of g.cols) {
    const from = rowId(c.id, k + 1), to = rowId(c.id, k);
    if (k < n && from in values) values[to] = values[from]; else delete values[to];
  }
  values[rowsId(g)] = String(n - 1);
  return true;
}

/** Where the columns sit in a table `w` points wide: x offset and width of each, after the room kept at the left for each row's "-" button (which sits at `bx`; "+ Add row" is under the table at the same edge). */
export function repeatCols(g: { cols: unknown[]; another?: boolean }, w: number) {
  if (g.another) { const cw = w - ANOTHER_W - REM_GAP; return { xs: [0], cw, bx: cw + REM_GAP }; } // "Add another" on a flowing section: the one column, then the "+" (and each copy's "-") at its right
  const lead = REM_W + REM_GAP, n = g.cols.length, cw = (w - lead - (n - 1) * BTN_GAP) / n;
  return { xs: g.cols.map((_, i) => lead + i * (cw + BTN_GAP)), cw, bx: 0 };
}

const swap = (rules: Rule[] | undefined, ids: Set<string>, r: number) => rules?.map(x => ({ ...x, field: ids.has(x.field) ? rowId(x.field, r) : x.field }));
/** Row r's question from column c (`at`: where a hand-placed section draws it, the same for every row: the layout moves row r down by (r - 1) steps). */
function cell(g: RepeatOf, c: Field, r: number, at: Field["at"]): Field {
  const ids = new Set(g.cols.map(x => x.id)), mine = (id?: string) => (id && ids.has(id) ? rowId(id, r) : id);
  const q: Field = { ...c, id: rowId(c.id, r), row: r, ask: g.max > 1 && r > 1 ? `${c.label} (row ${r})` : c.label };
  delete q.half; delete q.cols; delete q.at; delete q.box; delete q.lines;
  if (at) q.at = { ...at };
  if (c.needs) q.needs = mine(c.needs);
  if (c.with) q.with = mine(c.with);
  if (c.currency) q.currency = mine(c.currency);
  if (c.optionsBy) q.optionsBy = { ...c.optionsBy, field: mine(c.optionsBy.field)! };
  if (c.requiredIf) q.requiredIf = swap(c.requiredIf, ids, r);
  if (c.activeIf) q.activeIf = swap(c.activeIf, ids, r);
  if (r > g.min) q.showIf = [{ field: rowsId(g), values: Array.from({ length: g.max - r + 1 }, (_, i) => String(r + i)) }];
  return q;
}

/** The groups of a form, with their columns as questions (a form not yet expanded is expanded first). */
export const groupsOf = (form: Template): RepeatOf[] => expandRepeat(form).sections.flatMap(s => (s.repeatOf ? [s.repeatOf] : []));
/** The group (and its section's number) a question is a column of, in the form as saved. */
export const groupOf = (form: Template, id: string) => { const si = form.sections.findIndex(s => s.repeat?.cols.includes(id)); return si < 0 ? undefined : { si, g: form.sections[si].repeat! }; };

/** The form with every repeating group made into ordinary questions (see the top of this file). */
export function expandRepeat(form: Template): Template {
  if (!form.sections.some(s => s.repeat)) return form;
  return { ...form, sections: form.sections.map(s => {
    const g = s.repeat, { repeat: _gone, ...rest } = s;
    const cols = g ? s.fields.filter(f => g.cols.includes(f.id)) : [];
    if (!g || !cols.length) return g ? rest : s; // (a group whose questions are gone draws nothing)
    const own = s.fields.filter(f => !cols.includes(f));
    let bx = 0, ats = cols.map(c => c.at);
    const item = !!g.addBtn && !!form.shapes?.some(x => x.id === g.addBtn && x.kind === "addbtn"); // "Add another": the "+" and "-" are placed by the designer (a page item), so the columns keep their place
    if (s.frame && !item && cols.every(c => c.at)) { // hand-placed: the "-" buttons sit left of the columns; they all move right if the card has no room there, and the widest right edge gives up what then runs over
      const inner = s.frame.w - 2, need = REM_W + REM_GAP, left = Math.min(...cols.map(c => c.at!.x)), move = Math.max(0, need - left);
      const right = Math.max(...cols.map(c => c.at!.x + c.at!.w)) + move, over = right - inner;
      ats = cols.map(c => ({ ...c.at!, x: c.at!.x + move, w: over > 0 && c.at!.x + move + c.at!.w > right - 0.5 ? Math.max(30, c.at!.w - over) : c.at!.w }));
      bx = left + move - need;
    }
    const rg: RepeatOf = { ...g, cols, before: s.fields.indexOf(cols[0]), bx, ...(item && { item }) };
    const counter: Field = { id: rowsId(g), label: `${g.label} rows`, kind: "text", auto: true, default: String(g.min) };
    const rows = Array.from({ length: g.max }, (_, i) => cols.map((c, k) => cell(rg, c, i + 1, ats[k]))).flat();
    return { ...rest, repeatOf: rg, fields: [...own, counter, ...rows] };
  }) };
}

/** Can this question of its section be a column of a repeating line (one line of Text, Date or Drop-down, always shown)? */
export const canRepeat = (s: Section, f: Field) => REPEAT_KINDS.includes(f.kind) && !f.lines?.length && !f.showIf?.length && !followerIds(s.fields).has(f.id);
