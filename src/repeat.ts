// REPEATING ROWS ("+" / "-" buttons, as the old bank forms' repeating subforms). AcroForm cannot add rows to a page, so a group draws `max` rows, the ones past `min` hidden until "+" is pressed.
// COMPILE-DOWN: expandRepeat() turns every section's `repeat` into ordinary questions BEFORE layout() and rulesTable(), so the rules engine sees plain questions with showIf:
//   <col>_<r>   row r of column <col>   (ids are always numbered: the QR code carries <col>_1 .. <col>_n of the SHOWN rows)
//   <id>_rows   a hidden counter (the number of rows shown, "1".."max"), which the rows past `min` have in their showIf; the QR code carries it as a number
// A form with no repeating group is returned as it is (same object), so every other form lays out and builds exactly as before.
import type { Field, Repeat, Rule, Section, Template, Values } from "./model";

export const ROW_H = 16, HEAD_H = 13, BTN_W = 16, BTN_GAP = 4; // geometry shared by the flowed and the hand-placed layout (points)
export const rowId = (col: string, r: number) => `${col}_${r}`;
export const rowsId = (g: Pick<Repeat, "id">) => `${g.id}_rows`;
export const addName = (g: Pick<Repeat, "id">) => `__add_${g.id}`;
export const removeName = (g: Pick<Repeat, "id">, r: number) => `__rm_${g.id}_${r}`;
export const ADD_TIP = "Add a row", REMOVE_TIP = "Remove this row";

/** The rows shown now: the counter's value kept between min and max. */
export function rowCount(g: Repeat, values: Values): number {
  const n = Math.floor(Number(values[rowsId(g)] ?? g.min));
  return Number.isFinite(n) ? Math.min(g.max, Math.max(g.min, n)) : g.min;
}
/** "+": one more row (blank); false at max. */
export function addRow(g: Repeat, values: Values): boolean {
  const n = rowCount(g, values);
  if (n >= g.max) return false;
  values[rowsId(g)] = String(n + 1);
  return true;
}
/** "-" on row r: the later rows move up, the last row is cleared and hidden; false at min. The same as the PDF's script (smartform/js/repeat.js). */
export function removeRow(g: Repeat, values: Values, r: number): boolean {
  const n = rowCount(g, values);
  if (n <= g.min || r < 1 || r > n) return false;
  for (let k = r; k <= n; k++) for (const c of g.cols) {
    const from = rowId(c.id, k + 1), to = rowId(c.id, k);
    if (k < n && from in values) values[to] = values[from]; else delete values[to];
  }
  values[rowsId(g)] = String(n - 1);
  return true;
}

/** Where the columns sit in a group `w` points wide: x offset and width of each, and the room kept at the right for the buttons. */
export function repeatCols(g: Repeat, w: number) {
  const room = BTN_W + BTN_GAP, n = g.cols.length, cw = (w - room - (n - 1) * BTN_GAP) / n;
  return { xs: g.cols.map((_, i) => i * (cw + BTN_GAP)), cw, bx: w - BTN_W };
}

const swap = (rules: Rule[] | undefined, ids: Map<string, string>, r: number) => rules?.map(x => ({ ...x, field: ids.has(x.field) ? rowId(x.field, r) : x.field }));
/** Row r's question from column template c. */
function cell(g: Repeat, c: Field, r: number, s: Section): Field {
  const ids = new Set(g.cols.map(x => x.id)), mine = (id?: string) => (id && ids.has(id) ? rowId(id, r) : id);
  const map = new Map([...ids].map(i => [i, i]));
  const q: Field = { ...c, id: rowId(c.id, r), row: r, ask: g.max > 1 ? `${c.label} (row ${r})` : c.label };
  delete q.half; delete q.cols; delete q.at;
  if (c.needs) q.needs = mine(c.needs);
  if (c.with) q.with = mine(c.with);
  if (c.currency) q.currency = mine(c.currency);
  if (c.optionsBy) q.optionsBy = { ...c.optionsBy, field: mine(c.optionsBy.field)! };
  if (c.requiredIf) q.requiredIf = swap(c.requiredIf, map, r);
  if (c.activeIf) q.activeIf = swap(c.activeIf, map, r);
  if (r > g.min) q.showIf = [{ field: rowsId(g), values: Array.from({ length: g.max - r + 1 }, (_, i) => String(r + i)) }];
  if (s.frame) { // a hand-placed section: each box where the table puts it (the section's own words come first: its title line)
    const { xs, cw } = repeatCols(g, s.frame.w - 4), y0 = s.title ? 12 : 2, i = g.cols.indexOf(c);
    q.at = { x: 2 + xs[i], y: r === 1 ? y0 + HEAD_H - 8 : y0 + HEAD_H + (r - 1) * ROW_H, w: cw, ...(r === 1 && { above: true }) };
  }
  return q;
}

export const hasRepeat = (form: Template) => form.sections.some(s => s.repeat || s.repeatOf);
/** The groups of a form, expanded or not. */
export const groupsOf = (form: Template): Repeat[] => form.sections.flatMap(s => (s.repeat ?? s.repeatOf ? [(s.repeat ?? s.repeatOf)!] : []));

/** The form with every repeating group made into ordinary questions (see the top of this file). */
export function expandRepeat(form: Template): Template {
  if (!form.sections.some(s => s.repeat)) return form;
  return { ...form, sections: form.sections.map(s => {
    const g = s.repeat;
    if (!g) return s;
    const counter: Field = { id: rowsId(g), label: `${g.label} rows`, kind: "text", auto: true, default: String(g.min) };
    const rows = Array.from({ length: g.max }, (_, i) => g.cols.map(c => cell(g, c, i + 1, s))).flat();
    const { repeat: _gone, ...rest } = s;
    return { ...rest, repeatOf: g, fields: [...s.fields, counter, ...rows] };
  }) };
}
