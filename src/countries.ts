// BASE AND COUNTRY VERSIONS: what a country's file changes in the smart forms (merging, diffing, recording), and the countries the Studio knows (countries.json plus the copies edited in this browser).
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/countries/merge.ts             COUNTRY VERSIONS OF THE SMART FORMS
//   src/countries/store.ts             THE COUNTRIES THE STUDIO KNOWS (the same two places as the workbench's forms, form-registr
//   src/canvas/version-diff.ts         Plain-words differences between a saved version's form and the working copy, for the Versi
//   src/canvas/versions-panel.ts       The Versions tab (left panel, beside Pages): this form's saved versions in the selected sc

import { LOCAL_FILES, DESIGNS, cleanBlock, cleanButtons, cleanField, cleanLogo, cleanRule, cleanSizes, cleanStyle, readStyle, cleanLooks, cleanProfile, readProfile, isHash, LISTS, versionsOf, defaultOf, saveVersion, makeDefault, renameVersion, deleteVersion, NAME_MAX, problem, type SmartForm, type Version } from "./storage";
import {
  KINDS, hasOptions, slug, allFields, locate, removeBlock, removeField, wouldCycle, LINES_MAX, validLines, type Block, type Field, type HeaderButtons, type PageShape, type HeaderSizes, type Kind, type Logo, type Profile, type Rule, type RuleEdit, type Section, type Style,
  type Template,
  MENU_CODE,
} from "./model";
import { PAGE_ROOM, readShapes } from "./layout";
import { MENU } from "./smartform/acrobat-js";
import type { MenuItem, MenuOptions } from "./pdf";
import { NS, h } from "./dom";
import COUNTRIES_JSON from "../countries.json";

// ===== from src/countries/merge.ts ==============================================================================

// COUNTRY VERSIONS OF THE SMART FORMS
// A country file (a country's entry in countries.json) lists only what differs from the base forms. Merging it into the base gives that
// country's forms, so a change to the base reaches every country that did not change the same thing, and a country's
// change stays with that country. Changes are named by form file + question key, never by position.
//
//   { "country": "HK", "name": "Hong Kong",
//     "menu": { "title": "Trade Application Forms - Hong Kong", "forms": ["lc_form.py", "bg_form.py"] },
//     "forms": { "lc_form.py": {
//         "hide":   ["applicant_name_4"],
//         "change": { "applicant_name": { "label": "Applicant (company) name", "required": true, "max": 40,
//                                          "options": "ISO_COUNTRIES" } },
//         "add":    [ { "after": "applicant_name", "question": { "id": "tax_id", "label": "Tax ID", "kind": "text", "max": 20 } } ] } } }
//
// Layout is recorded too: a question's "cols" (width out of 12), "box" (answer box length in columns) and "height" (paragraph box, points),
// each null to go back to automatic; "sections" by title (the second section of the same title is "Title #2"): "width" ("auto", "half",
// "full"), "span" (3 to 12 of the page's 12 columns, null: none; sections one after another whose spans add up to 12 or less share a row), "min_height" (points, null: fit the questions), "title" (up to 120 characters) and "note" (the line under the heading, up to 500;
// "" removes it). The key is always the title in the form underneath, so a renamed section keeps its key; and "move": questions moved, each { "id", "after": id } (just after that
// question, wherever it is) or { "id", "section": title } (at the start of that section).
//     "sections": { "Dates": { "width": "half", "min_height": 150 } },
//     "move":     [ { "id": "applicant_email", "after": "applicant_name" } ]
// A question's "lines" (text: the ids of the questions straight after it, up to 7; null splits them) draws them as one label over one box with a ruled line each; each stays its own field.
// A question's "requiredIf" / "activeIf" (a list of rules { "field": id, "values": [answers], "not": true }, up to 20 rules of up to 50 values; null or []: none) set its
// "mandatory when" and "locked until" conditions. A rule naming a question the form lacks, or one that would make a loop, is dropped (listed as stale); requiredIf replaces plain "required".
//     "change": { "applicant_town": { "requiredIf": [ { "field": "applicant_name", "values": ["X"] } ] } }
// A question's "beside" (the label sits beside an answer box this many points wide, null: back to automatic) is a change like "cols" and "box".
// Design (smart forms): the form's header "logo" and each section's design "blocks" (image, heading, divider, spacer). A picture is named by its SHA-256
// hash; its bytes are never in a changes file (they live in the browser that made them). "logo" is the whole logo, or null to remove the one underneath.
// "blocks" is keyed by block id: an object puts that block (added, changed or moved: it replaces any block with that id) into the section named by
// its section key, at index "at" of the section's blocks, or null removes it. "before" is the question key the block sits above (none: after the last).
//     "logo":   { "img": "<64 hex>", "mime": "image/png", "pw": 400, "ph": 100, "h": 20, "align": "left", "alt": "Bank logo" },
//     "blocks": { "intro": { "id": "intro", "type": "heading", "text": "Applicant", "section": "Dates", "at": 0, "before": "applicant_name" },
//                 "old_banner": null }
// "form": the header's own texts, each optional: the title, the instructions under it ("note"), the issuer and the form code. The code is the BASE
// part: a country's "-HK" after the version is added when the form is merged (see countryCode), so "code" never holds it. An empty "issuer" or "code" removes it.
//     "form":   { "title": "Amendment to Documentary Credit", "note": "Please complete in block letters.", "issuer": "Demo Bank", "code": "Form LCA-01 · v1.1 · Nov 2026" }
// "form" also holds the header's Check form / Reset form buttons and the rule under the header row. "buttons" is { "check": {...}, "reset": {...} }, each
// { "caption": "Check", "dx": -20, "dy": 4, "hide": true } (a caption up to 30 characters; dx / dy a move in points, right and up are +, kept on the page);
// "rule" is { "w": 2, "dy": -3, "hide": true } (thickness 0.25 to 6 points for every page, a vertical move, hidden). Either replaces the whole entry underneath; {} puts it back.
//     "form":   { "buttons": { "check": { "caption": "Check", "dx": -20 } }, "rule": { "w": 2 } }
// "sizes" is the page-1 header texts' font sizes in points: { "title": 18, "issuer": 11, "note": 8, "code": 8 } (title 10 to 28, the others 7 to 14, kept in range;
// a size equal to the default 14 / 9 / 7 / 7 is dropped, other keys are dropped). It replaces the whole entry underneath; {} puts the defaults back.
// "style" is the form's look: { "sectionSize": 8, "labelSize": 7, "textSize": 9 } (points, 6 to 36), { "sectionGap": 8, "questionGap": 9, "sectionPad": 8 } (points, 0 to 60) and
// { "textColor": "#222222", "bandColor": "#dde6f5", "bandText": "#000000", "borderColor": "#444444" } (#RRGGBB only; a colour near the mandatory red is ignored). A section's
// own "style" (in "sections" and "newSections") holds only "bandColor", "bandText", "sectionPad" and "questionGap". Out-of-range numbers are kept in range and anything else wrong is
// ignored with a note in the Review list. A style replaces the whole entry underneath; {} puts the defaults back.
// "shapes" is the form's page items (free rectangles, rounded rectangles, ellipses, lines and text boxes), the WHOLE list: it replaces the list underneath ([] removes it).
//     { "id": "box_1", "kind": "rect" | "round" | "ellipse" | "line" | "text", "frame": { "page": 0, "x": 60, "y": 700, "w": 120, "h": 40 } (points; y is the TOP edge, up from the page bottom),
//       "stroke": "#336699", "sw": 1.5 (0 to 6), "fill": "#eef3ff", "behind": true (under the form's own drawing), "locked": true, "hidden": true,
//       a line: "flip": true (bottom-left to top-right); a text box: "text", "size" (6 to 36), "color", "bold", "align": "left" | "center" | "right" }.
// Items are checked as a form file's are: numbers kept in range and on the page, #RRGGBB only (never near the mandatory red), at most 200 on a page; what is wrong is ignored and listed in Review.
// Sections (smart forms): "newSections" are whole sections this version added (or a duplicate of one): { "key": "new_tax_id" (any text not used by another new section; the
// studio makes it from the first question's key), "after": the key of the section before it ("" first; a section's key is its title, "Title #2" for the second of that title,
// or the "key" of another new section), "kind": "questions" | "bank" | "signature", "title", "note", "width" ("half" | "full"), "span" (3 to 12), "min_height", "fields": [ questions, each as in "add"
// but with caps ], "blocks": [ design blocks ] }. Up to 50 new sections of up to 200 questions. A question's key must not be on the form already. A question's rules naming
// a question the form lacks, or making a loop, are dropped (listed as stale). "sections": { "<key>": { "hide": true } } deletes a section of the form underneath (its questions with it),
// and "order" lists the keys of the sections of the form underneath, in the order they should have (the ones left out stay after the one before them).
//     "newSections": [ { "key": "new_tax_id", "after": "Dates", "kind": "questions", "title": "Tax", "fields": [ { "id": "tax_id", "label": "Tax ID", "kind": "text", "max": 20, "required": true } ] } ],
//     "sections":    { "Dates #2": { "hide": true } },  "order": [ "Dates", "Applicant" ]
// Everything except "country" is optional. Merge order inside a form: change, sections, move, add, sections deleted / ordered / new, conditions, form, blocks, logo, hide.

export interface QuestionChange {
  label?: string;
  ask?: string | null;            // the name Check form and the QR code use when the label is hidden (wording ""); null: none
  required?: boolean;
  max?: number | null;            // null: no limit
  min?: number | null;            // the fewest characters; null: none
  options?: string | string[];    // a named list (CURRENCIES, COUNTRIES, ISO_COUNTRIES) or the choices themselves
  cols?: number | null;           // width out of 12 columns; null: automatic
  box?: number | null;            // the answer box's length in columns (text, paragraph, date, list); null: the whole question
  height?: number | null;         // a paragraph box's height in points; null: the default
  beside?: number | null;         // the label sits beside an answer box this many points wide; null: automatic
  lines?: string[] | null;        // text: the questions straight after it drawn in its box, one ruled line each (each stays its own field); null or []: separate again
  requiredIf?: Rule[] | null;     // "mandatory when": any one rule holding makes it required (replaces plain required); null or []: no condition
  activeIf?: Rule[] | null;       // "locked until": the question is open only while one of these rules holds; null or []: no condition
  look?: Profile | null;          // the question's own style (answer box and tick tokens, see Profile); null: follow the profile
}
/** Caps on a rule list read from a file (the canvas never makes more than a few). */
export const RULES_MAX = { rules: 20, values: 50, chars: 200 } as const;
/** A design block put into a section (see the header): the block itself, the section key it goes in, and its index among that section's blocks. */
export type BlockChange = Block & { section: string; at: number };
const spanOk = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 3 && v <= 12;
export interface SectionChange { width?: "auto" | "half" | "full"; span?: number | null; min_height?: number | null; title?: string; note?: string; hide?: true; style?: Style; look?: Profile }
export type NewSectionKind = "questions" | "bank" | "signature";
/** A whole section this version added: where it goes (after the section with key `after`, "" first), what it is, and its questions and design blocks. */
export interface NewSection { key: string; after: string; kind: NewSectionKind; title: string; note?: string; width?: "half" | "full"; span?: number; min_height?: number; fields: Field[]; blocks?: Block[]; style?: Style; look?: Profile }
/** The most new sections a file holds, the most questions and blocks in each, and the longest key. */
export const NEW_SECTION_MAX = { sections: 50, fields: 200, blocks: 50, key: 200 } as const;
/** Longest section title and note under its heading a changes file holds (what the canvas boxes allow too). */
export const SECTION_MAX = { title: 120, note: 500 } as const;
export interface Move { id: string; after?: string; section?: string }  // just after a question, or at the start of a section (by its key)
export interface AddedQuestion { after?: string; question: Field }  // no "after": at the start of the form
/** The form's header texts (see the header). `code` is without the country's suffix. */
export interface FormHeader { title?: string; note?: string; issuer?: string; code?: string; buttons?: HeaderButtons; rule?: RuleEdit; sizes?: HeaderSizes; style?: Style; profile?: Profile }
export const HEADER_MAX = { title: 200, note: 2000, issuer: 100, code: 100 } as const;
/** "Form LC-01 · v1.0-HK" -> "Form LC-01 · v1.0": the base part of a form code. */
export const baseCode = (code: string | undefined) => code?.replace(/(v\d+(?:\.\d+)*)-[A-Z]{2}(?![\d.])/, "$1");
export interface FormChanges { hide?: string[]; change?: Record<string, QuestionChange>; add?: AddedQuestion[]; sections?: Record<string, SectionChange>; newSections?: NewSection[]; order?: string[]; move?: Move[]; logo?: Logo | null; blocks?: Record<string, BlockChange | null>; form?: FormHeader; shapes?: PageShape[] }
export interface CountryFile {
  country: string;                // ISO 3166-1 alpha-2, e.g. "HK"
  name?: string;
  menu?: { title?: string; forms?: string[]; entries?: MenuItem[] };  // entries: the whole menu (used instead of forms when there)
  forms?: Record<string, FormChanges>;
}

/** The main menu's own entries (menu.entries): a code goes into field names and JavaScript names in the PDF, so it is capital letters and digits only. */
export const MENU_GROUP = /^[A-Za-z0-9][A-Za-z0-9 &,.'()/-]{0,39}$/, MENU_FILE = /^(?:[A-Za-z0-9_-]{1,64}\.(?:py|json)|design:[a-z0-9-]{1,64})$/; // (a file name, or design:<name> for a design published with the site)
export const MENU_MAX = { entries: 40, title: 120 } as const;
/** Checks menu.entries (the first problem is thrown as a sentence); whether a form exists is not checked here (a Local form is not in the built site: menuOf notes it as stale). */
function readEntries(x: unknown): MenuItem[] {
  if (!Array.isArray(x) || x.length > MENU_MAX.entries) throw new Error(`menu "entries" must be a list of at most ${MENU_MAX.entries} entries`);
  const codes = new Set<string>();
  return x.map((e, i) => {
    const at = `menu entries[${i}]`;
    if (!obj(e)) throw new Error(`${at} must be { "group": ..., "code": ..., "file": ... }`);
    only(at, e, ["group", "code", "file", "title"]);
    if (typeof e.group !== "string" || !MENU_GROUP.test(e.group)) throw new Error(`${at}: "group" must be 1 to 40 letters, digits, spaces and & , . ' ( ) / -`);
    if (typeof e.code !== "string" || !MENU_CODE.test(e.code) || e.code === "ACCEPT" || codes.has(e.code)) throw new Error(`${at}: "code" must be 2 to 8 capital letters or digits, starting with a letter, not ACCEPT, and used once`);
    if (typeof e.file !== "string" || !MENU_FILE.test(e.file)) throw new Error(`${at}: "file" must be a form file name such as "lc_form.py" or "my-form.json", or a design such as "design:lc-original"`);
    if (e.title !== undefined && (typeof e.title !== "string" || e.title.length > MENU_MAX.title || /[\u0000-\u001f\u007f]/.test(e.title))) throw new Error(`${at}: "title" must be text of at most ${MENU_MAX.title} characters`);
    codes.add(e.code);
    return { group: e.group, code: e.code, file: e.file, ...(e.title ? { title: e.title } : {}) };
  });
}

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const whole = (x: unknown) => Number.isInteger(x) && (x as number) > 0;
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every(s => typeof s === "string");

/** A logo in a file: a hash (never bytes), the picture's size, a description; made safe the way a form from outside is. */
function readLogo(x: unknown, w: string): Logo {
  if (!obj(x)) throw new Error(`${w} must be an object (or null to remove the logo)`);
  only(w, x, ["img", "mime", "pw", "ph", "h", "align", "alt"]);
  if (!isHash(x.img)) throw new Error(`${w}.img must be the picture's SHA-256 hash (64 hex digits); the picture itself is never in a changes file`);
  for (const k of ["pw", "ph"]) if (!(typeof x[k] === "number" && Number.isFinite(x[k]) && (x[k] as number) > 0)) throw new Error(`${w}.${k} must be the picture's size in pixels`);
  if (typeof x.alt !== "string") throw new Error(`${w}.alt must be text (the picture's description)`);
  return cleanLogo(x)!;
}
function readBlock(id: string, x: unknown, w: string): BlockChange {
  if (!obj(x)) throw new Error(`${w} must be an object (or null to remove the block)`);
  only(w, x, ["id", "before", "type", "section", "at", "img", "mime", "pw", "ph", "cols", "align", "h", "alt", "text", "size", "weight"]);
  if (!id || x.id !== id) throw new Error(`${w}.id must be "${id}", the key it is filed under`);
  if (typeof x.section !== "string" || !x.section) throw new Error(`${w}.section must be the key of a section (its title)`);
  if (!(Number.isInteger(x.at) && (x.at as number) >= 0)) throw new Error(`${w}.at must be a whole number from 0`);
  if (x.before !== undefined && typeof x.before !== "string") throw new Error(`${w}.before must be a question key`);
  const b = cleanBlock(x);
  if (!b) throw new Error(`${w}.type must be "image", "heading", "divider" or "spacer"`);
  if (b.type === "image") {
    if (!isHash(x.img)) throw new Error(`${w}.img must be the picture's SHA-256 hash (64 hex digits); the picture itself is never in a changes file`);
    for (const k of ["pw", "ph"]) if (!(typeof x[k] === "number" && Number.isFinite(x[k]) && (x[k] as number) > 0)) throw new Error(`${w}.${k} must be the picture's size in pixels`);
    if (typeof x.alt !== "string") throw new Error(`${w}.alt must be text (the picture's description)`);
  }
  return { ...b, section: x.section, at: x.at as number };
}

/** A list of rules from a file: the shape and the caps (whether the questions exist, and loops, are checked when the changes are applied). */
function readRules(x: unknown, w: string): Rule[] {
  if (!Array.isArray(x) || x.length > RULES_MAX.rules) throw new Error(`${w} must be a list of up to ${RULES_MAX.rules} rules, or null`);
  return x.map((r, i) => {
    const at = `${w}[${i}]`;
    if (!obj(r)) throw new Error(`${at} must be { "field": ..., "values": [...] }`);
    only(at, r, ["field", "values", "not"]);
    if (typeof r.field !== "string" || !r.field || r.field.length > RULES_MAX.chars) throw new Error(`${at}.field must be a question key (up to ${RULES_MAX.chars} characters)`);
    if (!strings(r.values) || r.values.length > RULES_MAX.values || r.values.some(v => v.length > RULES_MAX.chars)) throw new Error(`${at}.values must be a list of up to ${RULES_MAX.values} answers of up to ${RULES_MAX.chars} characters`);
    if (r.not !== undefined && typeof r.not !== "boolean") throw new Error(`${at}.not must be true or false`);
    return { field: r.field, values: [...r.values], ...(r.not && { not: true }) };
  });
}

/** One question in a file ("add", or a new section's "fields"): its key, wording and kind, and the optional parts the right shape. */
function readQuestion(q: unknown, w: string) {
  if (!obj(q) || typeof q.id !== "string" || !q.id || typeof q.label !== "string" || !(typeof q.kind === "string" && q.kind in KINDS))
    throw new Error(`${w} needs "id", "label" and a "kind" (${Object.keys(KINDS).join(", ")})`);
  if (q.max !== undefined && !whole(q.max)) throw new Error(`${w}.max must be a whole number above 0`);
  if (q.half !== undefined && typeof q.half !== "boolean") throw new Error(`${w}.half must be true or false`);
  if (q.look !== undefined && !obj(q.look)) throw new Error(`${w}.look must be an object`);
  if (q.ask !== undefined && (typeof q.ask !== "string" || q.ask.length > FIELD_CAPS.label)) throw new Error(`${w}.ask must be text of up to ${FIELD_CAPS.label} characters`);
  if (q.required !== undefined && typeof q.required !== "boolean") throw new Error(`${w}.required must be true or false`);
  if (q.options !== undefined && !strings(q.options)) throw new Error(`${w}.options must be a list of choices`);
  if (hasOptions(q.kind as Kind) && !(strings(q.options) && q.options.length)) throw new Error(`${w}: a "${q.kind}" question needs "options", a list of choices`);
}
/** The question keys of a Field a new section may hold (anything else is dropped when read). */
const FIELD_KEYS = ["id", "label", "kind", "options", "half", "required", "requiredIf", "activeIf", "max", "min", "format", "swiftSet", "currency", "optionsBy", "cols", "box", "beside", "words", "lines", "height", "ask", "look"] as const;
const FIELD_CAPS = { id: 200, label: 1000, option: 500, options: 500, format: 40 } as const;
/** A new section's question as it is kept: the known parts only, rules checked, text capped. */
function readNewQuestion(q: unknown, w: string): Field {
  readQuestion(q, w);
  const x = q as Record<string, unknown>, pick: Record<string, unknown> = {};
  for (const k of FIELD_KEYS) if (x[k] !== undefined) pick[k] = x[k];
  if ((pick.id as string).length > FIELD_CAPS.id || (pick.label as string).length > FIELD_CAPS.label) throw new Error(`${w}: the key is longer than ${FIELD_CAPS.id} or the wording longer than ${FIELD_CAPS.label} characters`);
  if (pick.options !== undefined && ((pick.options as string[]).length > FIELD_CAPS.options || (pick.options as string[]).some(o => o.length > FIELD_CAPS.option))) throw new Error(`${w}.options has more than ${FIELD_CAPS.options} choices or one longer than ${FIELD_CAPS.option} characters`);
  if (pick.format !== undefined && !(typeof pick.format === "string" && pick.format.length <= FIELD_CAPS.format)) throw new Error(`${w}.format must be text of up to ${FIELD_CAPS.format} characters`);
  for (const k of ["requiredIf", "activeIf"] as const) if (pick[k] !== undefined) pick[k] = readRules(pick[k], `${w}.${k}`);
  for (const [k, lo, hi] of [["cols", 1, 12], ["box", 1, 12], ["height", 20, 600]] as const)
    if (pick[k] !== undefined && !(Number.isInteger(pick[k]) && (pick[k] as number) >= lo && (pick[k] as number) <= hi)) throw new Error(`${w}.${k} must be a whole number from ${lo} to ${hi}`);
  if (pick.beside !== undefined && !(typeof pick.beside === "number" && pick.beside > 0 && pick.beside <= 600)) throw new Error(`${w}.beside must be a number of points above 0 and at most 600`);
  for (const k of ["words", "lines"] as const) if (pick[k] !== undefined && !(strings(pick[k]) && (pick[k] as string[]).length <= 20 && (pick[k] as string[]).every(v => v.length <= FIELD_CAPS.id))) throw new Error(`${w}.${k} must be a list of up to 20 question keys`);
  return cleanField(pick);
}
/** A new section from a file: the shape and the caps (whether its questions' keys are free is checked when the section is put in). */
function readNewSection(x: unknown, w: string): NewSection {
  if (!obj(x)) throw new Error(`${w} must be an object`);
  only(w, x, ["key", "after", "kind", "title", "note", "width", "span", "min_height", "fields", "blocks", "style", "look"]);
  if (x.look !== undefined && !obj(x.look)) throw new Error(`${w}.look must be an object`);
  if (x.style !== undefined && !obj(x.style)) throw new Error(`${w}.style must be an object`);
  if (typeof x.key !== "string" || !x.key || x.key.length > NEW_SECTION_MAX.key) throw new Error(`${w}.key must be text of 1 to ${NEW_SECTION_MAX.key} characters`);
  if (typeof x.after !== "string" || x.after.length > NEW_SECTION_MAX.key) throw new Error(`${w}.after must be the key of the section before it ("" for first)`);
  if (!(x.kind === "questions" || x.kind === "bank" || x.kind === "signature")) throw new Error(`${w}.kind must be "questions", "bank" or "signature"`);
  for (const [k, max] of Object.entries(SECTION_MAX)) if (x[k] !== undefined && !(typeof x[k] === "string" && (x[k] as string).length <= max)) throw new Error(`${w}.${k} must be text of up to ${max} characters`);
  if (typeof x.title !== "string") throw new Error(`${w}.title must be text`);
  if (x.width !== undefined && !(x.width === "full" || (x.width === "half" && x.kind !== "signature"))) throw new Error(`${w}.width must be "full" or "half" (a signature section is always full width)`);
  if (x.span !== undefined && !(spanOk(x.span) && x.kind !== "signature")) throw new Error(`${w}.span must be a whole number of columns from 3 to 12 (a signature section is always full width)`);
  if (x.min_height !== undefined && !(typeof x.min_height === "number" && x.min_height > 0 && x.min_height <= PAGE_ROOM)) throw new Error(`${w}.min_height must be a number of points above 0 and at most a page`);
  if (!Array.isArray(x.fields) || x.fields.length > NEW_SECTION_MAX.fields) throw new Error(`${w}.fields must be a list of up to ${NEW_SECTION_MAX.fields} questions`);
  const out: NewSection = { key: x.key, after: x.after, kind: x.kind, title: x.title, fields: x.fields.map((q, i) => readNewQuestion(q, `${w}.fields[${i}]`)) };
  if (x.note !== undefined) out.note = x.note as string;
  if (x.width !== undefined) out.width = x.width as "half" | "full";
  if (x.span !== undefined) out.span = x.span as number;
  if (x.min_height !== undefined) out.min_height = x.min_height;
  if (x.style !== undefined) out.style = x.style as Style; // (cleaned, and noted, when applied)
  if (x.look !== undefined) out.look = x.look as Profile;
  if (x.blocks !== undefined) {
    if (!Array.isArray(x.blocks) || x.blocks.length > NEW_SECTION_MAX.blocks) throw new Error(`${w}.blocks must be a list of up to ${NEW_SECTION_MAX.blocks} design blocks`);
    out.blocks = x.blocks.map((b, i) => {
      const at = `${w}.blocks[${i}]`;
      if (!obj(b) || typeof b.id !== "string") throw new Error(`${at} must be a design block with an "id"`);
      if ("section" in b || "at" in b) throw new Error(`${at}: a block inside a new section has no "section" or "at"`);
      const { section: _s, at: _a, ...rest } = readBlock(b.id, { ...b, section: "-", at: 0 }, at);
      return rest as Block;
    });
  }
  return out;
}

// ---- Reading a file (checked on load; a plain sentence for the first thing wrong)
function only(where: string, o: Record<string, unknown>, allowed: string[]) {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) throw new Error(`${where}: "${k}" is not a setting (use ${allowed.map(a => `"${a}"`).join(", ")})`);
}
const BAD_KEYS = new Set(["__proto__", "constructor", "prototype"]); // names that would reach an object's own machinery when used as a key

/** `base`: the Base file (the BASE entry of countries.json): the same changes, but no "country" and no "name"; read with country "". */
export function readCountry(raw: unknown, base = false): CountryFile {
  if (!obj(raw)) throw new Error("the file is not a JSON object");
  if (base) { only("the file", raw, ["menu", "forms"]); return { ...readCountry({ country: "XX", ...raw }), country: "" }; }
  only("the file", raw, ["country", "name", "menu", "forms"]);
  if (typeof raw.country !== "string" || !/^[A-Z]{2}$/.test(raw.country)) throw new Error('"country" must be two capital letters, e.g. "HK"');
  if (raw.name !== undefined && typeof raw.name !== "string") throw new Error('"name" must be text');
  if (raw.menu !== undefined) {
    if (!obj(raw.menu)) throw new Error('"menu" must be { "title": ..., "forms": [...] }');
    only('"menu"', raw.menu, ["title", "forms", "entries"]);
    if (raw.menu.entries !== undefined) readEntries(raw.menu.entries);
    if (raw.menu.title !== undefined && typeof raw.menu.title !== "string") throw new Error('menu "title" must be text');
    if (raw.menu.forms !== undefined && !strings(raw.menu.forms)) throw new Error('menu "forms" must be a list of form file names');
  }
  if (raw.forms !== undefined && !obj(raw.forms)) throw new Error('"forms" must be an object keyed by form file, e.g. { "lc_form.py": {...} }');
  for (const [file, ch] of Object.entries(raw.forms ?? {})) {
    const at = `forms[${JSON.stringify(file)}]`;
    if (BAD_KEYS.has(file)) throw new Error(`${at} is not an allowed form file name`);
    if (!obj(ch)) throw new Error(`${at} must be { "hide": ..., "change": ..., "add": ... }`);
    only(at, ch, ["hide", "change", "add", "sections", "newSections", "order", "move", "logo", "blocks", "form", "shapes"]);
    if (ch.shapes !== undefined && !Array.isArray(ch.shapes)) throw new Error(`${at}.shapes must be a list of page items (what is wrong inside it is dropped when applied, and listed in Review)`);
    if (ch.form !== undefined) {
      const w = `${at}.form`;
      if (!obj(ch.form)) throw new Error(`${w} must be { "title": ..., "note": ..., "issuer": ..., "code": ... }`);
      only(w, ch.form, ["title", "note", "issuer", "code", "buttons", "rule", "sizes", "style", "profile"]);
      if (ch.form.profile !== undefined && !obj(ch.form.profile)) throw new Error(`${w}.profile must be an object`);
      if (ch.form.style !== undefined && !obj(ch.form.style)) throw new Error(`${w}.style must be an object`); // (what is wrong inside it is dropped when applied, and listed in Review)
      for (const [k, clean] of [["buttons", cleanButtons], ["rule", cleanRule], ["sizes", cleanSizes]] as const) { // read leniently: caps, clamps to the page, unknown keys dropped ({} = back to the form underneath)
        if (ch.form[k] === undefined) continue;
        if (!obj(ch.form[k])) throw new Error(`${w}.${k} must be an object`);
        ch.form[k] = clean(ch.form[k]) ?? {};
      }
      for (const [k, max] of Object.entries(HEADER_MAX)) {
        const v = ch.form[k];
        if (v === undefined) continue;
        if (typeof v !== "string") throw new Error(`${w}.${k} must be text`);
        if (v.length > max) throw new Error(`${w}.${k} is longer than ${max} characters`);
      }
    }
    if (ch.logo !== undefined && ch.logo !== null) ch.logo = readLogo(ch.logo, `${at}.logo`);
    if (ch.blocks !== undefined) {
      if (!obj(ch.blocks)) throw new Error(`${at}.blocks must be an object keyed by block id`);
      if (Object.keys(ch.blocks).length > 500) throw new Error(`${at}.blocks has more than 500 blocks`);
      for (const id of Object.keys(ch.blocks)) if (BAD_KEYS.has(id)) throw new Error(`${at}.blocks has a block id that is not allowed`);
      for (const [id, b] of Object.entries(ch.blocks)) ch.blocks[id] = b === null ? null : readBlock(id, b, `${at}.blocks[${JSON.stringify(id)}]`);
    }
    if (ch.hide !== undefined && !strings(ch.hide)) throw new Error(`${at}.hide must be a list of question keys`);
    if (ch.change !== undefined && !obj(ch.change)) throw new Error(`${at}.change must be an object keyed by question`);
    for (const [id, c] of Object.entries(ch.change ?? {})) {
      const w = `${at}.change[${JSON.stringify(id)}]`;
      if (!obj(c)) throw new Error(`${w} must be an object`);
      only(w, c, ["label", "ask", "required", "max", "min", "options", "cols", "box", "height", "beside", "lines", "requiredIf", "activeIf", "look"]);
      if (c.look !== undefined && c.look !== null && !obj(c.look)) throw new Error(`${w}.look must be an object, or null`);
      for (const k of ["requiredIf", "activeIf"] as const) if (c[k] !== undefined && c[k] !== null) c[k] = readRules(c[k], `${w}.${k}`);
      if (c.lines !== undefined && c.lines !== null && !(strings(c.lines) && c.lines.length < LINES_MAX && c.lines.every(x => x))) throw new Error(`${w}.lines must be a list of up to ${LINES_MAX - 1} question keys, or null`);
      for (const [k, lo, hi] of [["cols", 1, 12], ["box", 1, 12], ["height", 20, 600]] as const)
        if (c[k] !== undefined && c[k] !== null && !(Number.isInteger(c[k]) && (c[k] as number) >= lo && (c[k] as number) <= hi)) throw new Error(`${w}.${k} must be a whole number from ${lo} to ${hi}, or null`);
      if (c.beside !== undefined && c.beside !== null && !(typeof c.beside === "number" && Number.isFinite(c.beside) && c.beside > 0 && c.beside <= 600)) throw new Error(`${w}.beside must be a number of points above 0 and at most 600, or null`);
      if (c.label !== undefined && typeof c.label !== "string") throw new Error(`${w}.label must be text`);
      if (c.ask !== undefined && c.ask !== null && (typeof c.ask !== "string" || c.ask.length > FIELD_CAPS.label)) throw new Error(`${w}.ask must be text of up to ${FIELD_CAPS.label} characters, or null`);
      if (c.required !== undefined && typeof c.required !== "boolean") throw new Error(`${w}.required must be true or false`);
      if (c.max !== undefined && c.max !== null && !whole(c.max)) throw new Error(`${w}.max must be a whole number above 0, or null`);
      if (c.min !== undefined && c.min !== null && !whole(c.min)) throw new Error(`${w}.min must be a whole number above 0, or null`);
      if (c.options !== undefined && typeof c.options !== "string" && !strings(c.options)) throw new Error(`${w}.options must be a list name or a list of choices`);
    }
    if (ch.sections !== undefined && !obj(ch.sections)) throw new Error(`${at}.sections must be an object keyed by section title`);
    for (const [key, c] of Object.entries(ch.sections ?? {})) {
      const w = `${at}.sections[${JSON.stringify(key)}]`;
      if (!obj(c)) throw new Error(`${w} must be an object`);
      only(w, c, ["width", "span", "min_height", "title", "note", "hide", "style", "look"]);
      if (c.look !== undefined && !obj(c.look)) throw new Error(`${w}.look must be an object`);
      if (c.style !== undefined && !obj(c.style)) throw new Error(`${w}.style must be an object`);
      if (c.hide !== undefined && c.hide !== true) throw new Error(`${w}.hide must be true`);
      for (const [k, max] of Object.entries(SECTION_MAX)) {
        const v = c[k];
        if (v === undefined) continue;
        if (typeof v !== "string") throw new Error(`${w}.${k} must be text`);
        if (v.length > max) throw new Error(`${w}.${k} is longer than ${max} characters`);
      }
      if (c.width !== undefined && !["auto", "half", "full"].includes(c.width as string)) throw new Error(`${w}.width must be "auto", "half" or "full"`);
      if (c.span !== undefined && c.span !== null && !spanOk(c.span)) throw new Error(`${w}.span must be a whole number of columns from 3 to 12 (of 12), or null`);
      if (c.min_height !== undefined && c.min_height !== null && !(typeof c.min_height === "number" && c.min_height > 0 && c.min_height <= PAGE_ROOM)) throw new Error(`${w}.min_height must be a number of points above 0 and at most a page (${Math.floor(PAGE_ROOM)}), or null`);
    }
    if (ch.newSections !== undefined) {
      if (!Array.isArray(ch.newSections) || ch.newSections.length > NEW_SECTION_MAX.sections) throw new Error(`${at}.newSections must be a list of up to ${NEW_SECTION_MAX.sections} sections`);
      ch.newSections = ch.newSections.map((n, i) => readNewSection(n, `${at}.newSections[${i}]`));
      const keys = (ch.newSections as NewSection[]).map(n => n.key);
      if (new Set(keys).size !== keys.length) throw new Error(`${at}.newSections: two sections have the same key`);
    }
    if (ch.order !== undefined && !(strings(ch.order) && ch.order.length <= 250 && ch.order.every(k => k.length <= NEW_SECTION_MAX.key))) throw new Error(`${at}.order must be a list of up to 250 section keys`);
    if (ch.move !== undefined && !Array.isArray(ch.move)) throw new Error(`${at}.move must be a list`);
    ((ch.move ?? []) as unknown[]).forEach((m, n) => {
      const w = `${at}.move[${n}]`;
      if (!obj(m)) throw new Error(`${w} must be { "id": ..., "after": ... } or { "id": ..., "section": ... }`);
      only(w, m, ["id", "after", "section"]);
      if (typeof m.id !== "string" || !m.id) throw new Error(`${w}.id must be a question key`);
      if ((m.after === undefined) === (m.section === undefined) || (m.after ?? m.section) === undefined || typeof (m.after ?? m.section) !== "string") throw new Error(`${w} needs exactly one of "after" (a question key) or "section" (a section title)`);
    });
    if (ch.add !== undefined && !Array.isArray(ch.add)) throw new Error(`${at}.add must be a list`);
    ((ch.add ?? []) as unknown[]).forEach((a, n) => {
      const w = `${at}.add[${n}]`;
      if (!obj(a)) throw new Error(`${w} must be { "after": ..., "question": {...} }`);
      only(w, a, ["after", "question"]);
      if (a.after !== undefined && typeof a.after !== "string") throw new Error(`${w}.after must be a question key`);
      readQuestion(a.question, `${w}.question`);
    });
  }
  return raw as unknown as CountryFile;
}

// ---- Merging
const listNamed = (name: string) => (LISTS as Record<string, string[] | undefined>)[name];
/** The list's name when the options are exactly one of the shared lists. */
const listNameOf = (o: string[]) => Object.entries(LISTS).find(([, l]) => l.length === o.length && l.every((x, i) => x === o[i]))?.[0];

/** The base form with one country's changes for it, and what could not be applied ("stale": the base no longer has that question). */
export function applyChanges(base: Template, ch: FormChanges, where = "the form"): { form: Template; stale: string[] } {
  const form = structuredClone(base), stale: string[] = [];
  const later: string[] = []; // changes to a question this version adds itself: applied after add and putSections, stale only if still missing then
  const change = (id: string, c: NonNullable<FormChanges["change"]>[string], f: Field) => {
    if (c.label !== undefined) f.label = c.label;
    if (c.ask !== undefined) { if (c.ask === null) delete f.ask; else f.ask = c.ask; }
    if (c.required !== undefined) { delete f.required; delete f.requiredIf; if (c.required) f.required = true; } // as the canvas's Mandatory: No / Always replaces any condition
    if (c.max !== undefined) { if (c.max === null) delete f.max; else f.max = c.max; }
    if (c.min !== undefined) { if (c.min === null) delete f.min; else f.min = c.min; }
    if (c.look !== undefined) { const r = readProfile(c.look, "question"); stale.push(...r.notes.map(n => `${where}: "${id}" look: ${n}`)); if (r.profile) f.look = r.profile; else delete f.look; }
    if (c.options !== undefined) {
      const o = typeof c.options === "string" ? listNamed(c.options) : c.options;
      if (o) f.options = [...o]; else stale.push(`${where}: "${id}" uses the list "${c.options as string}", which does not exist`);
    }
    for (const k of ["cols", "box", "height", "beside"] as const) {
      if (c[k] === undefined) continue;
      if (k === "beside" && !(f.kind === "text" || f.kind === "date" || f.kind === "select")) { stale.push(`${where}: "${id}" cannot have its label beside the box (only text, date and list questions)`); continue; }
      if (k === "box" && !hasBoxKind(f.kind)) { stale.push(`${where}: "${id}" cannot have an answer box length (only text, paragraph, date and list questions)`); continue; }
      if (k === "height" && f.kind !== "long") { stale.push(`${where}: "${id}" cannot have a height (only paragraph boxes)`); continue; }
      if (c[k] === null) delete f[k]; else f[k] = c[k];
    }
  };
  for (const [id, c] of Object.entries(ch.change ?? {})) { const f = locate(form, id)?.field; if (f) change(id, c, f); else later.push(id); }
  const keys = sectionKeys(form), byKey = new Map([...keys].map(([k, i]) => [k, form.sections[i]])); // (by the section itself: deleting and ordering sections shifts the positions)
  for (const [key, c] of Object.entries(ch.sections ?? {})) {
    const s = byKey.get(key);
    if (!s) { stale.push(`${where}: the section "${key}" is changed, but the form has no such section`); continue; }
    if (c.width !== undefined) {
      delete s.span; // (a span in the same entry is put back just below)
      if (c.width === "auto") delete s.width;
      else if (c.width === "half" && s.signoff) stale.push(`${where}: the section "${key}" is a signature block and stays full width`);
      else s.width = c.width;
    }
    if (c.span !== undefined) {
      if (c.span === null) delete s.span;
      else if (s.signoff) { if (c.span !== 12) stale.push(`${where}: the section "${key}" is a signature block and stays full width`); delete s.span; }
      else if (c.span === 12) { delete s.span; s.width = "full"; } // as the editor's setSecSpan: 6 and 12 are the words half / full, never a span
      else if (c.span === 6) { delete s.span; s.width = "half"; }
      else { delete s.width; s.span = c.span; }
    }
    if (c.min_height !== undefined) { if (c.min_height === null) delete s.min_height; else s.min_height = c.min_height; }
  }
  for (const m of ch.move ?? []) {
    const at = locate(form, m.id), anchor = m.after === undefined ? undefined : locate(form, m.after), to = m.section === undefined ? undefined : keys.get(m.section);
    if (!at) { stale.push(`${where}: "${m.id}" is moved, but the form has no such question`); continue; }
    if (m.after !== undefined && (!anchor || m.after === m.id)) { stale.push(`${where}: "${m.id}" is moved after "${m.after}", but the form has no such question`); continue; }
    if (m.section !== undefined && to === undefined) { stale.push(`${where}: "${m.id}" is moved to the section "${m.section}", but the form has no such section`); continue; }
    form.sections[at.si].fields.splice(at.qi, 1);
    if (anchor) { const a = locate(form, m.after!)!; form.sections[a.si].fields.splice(a.qi + 1, 0, at.field); }
    else form.sections[to!].fields.unshift(at.field);
  }
  for (const a of ch.add ?? []) {
    const id = a.question.id;
    if (locate(form, id)) { stale.push(`${where}: the added question "${id}" is already on the form`); continue; }
    const after = a.after === undefined ? undefined : locate(form, a.after);
    if (a.after !== undefined && !after) { stale.push(`${where}: "${id}" is added after "${a.after}", but the form has no such question`); continue; }
    form.sections[after?.si ?? 0].fields.splice(after ? after.qi + 1 : 0, 0, structuredClone(a.question));
  }
  const gone = putSections(form, ch, keys, stale, where); // sections deleted, ordered and new
  for (const id of later) { const f = locate(form, id)?.field; if (f) change(id, ch.change![id], f); else stale.push(`${where}: "${id}" is changed, but the form has no such question`); }
  for (const [id, c] of Object.entries(ch.change ?? {})) { // conditions: after the questions are all in place, so a rule can name a question this version added
    if (c.requiredIf === undefined && c.activeIf === undefined) continue;
    const f = locate(form, id)?.field;
    if (!f) continue; // (already reported above)
    for (const k of ["requiredIf", "activeIf"] as const) {
      if (c[k] === undefined) continue;
      delete f[k];
      for (const r of c[k] ?? []) {
        if (!locate(form, r.field)) stale.push(`${where}: "${id}" has a rule on "${r.field}", but the form has no such question`);
        else if (wouldCycle(form, id, r.field)) stale.push(`${where}: "${id}" cannot depend on "${r.field}": that would make a loop`);
        else (f[k] ??= []).push({ field: r.field, values: [...r.values], ...(r.not && { not: true }) });
      }
    }
    if (f.requiredIf?.length) delete f.required; // a condition replaces plain "required"
  }
  if (ch.form) { // the header's texts (an empty issuer or code removes it)
    const { title, note, issuer, code, buttons, rule, sizes, style, profile } = ch.form;
    if (profile !== undefined) { const r = readProfile(profile); stale.push(...r.notes.map(n => `${where}: form style profile: ${n}`)); if (r.profile) form.profile = r.profile; else delete form.profile; }
    if (style !== undefined) { const r = readStyle(style); stale.push(...r.notes.map(n => `${where}: form style: ${n}`)); if (r.style) form.style = r.style; else delete form.style; }
    if (buttons !== undefined) { const b = cleanButtons(buttons); if (b) form.buttons = b; else delete form.buttons; }
    if (rule !== undefined) { const r = cleanRule(rule); if (r) form.rule = r; else delete form.rule; }
    if (sizes !== undefined) { const z = cleanSizes(sizes); if (z) form.sizes = z; else delete form.sizes; }
    if (title !== undefined) form.title = title;
    if (note !== undefined) form.note = note;
    if (issuer !== undefined) { if (issuer) form.issuer = issuer; else delete form.issuer; }
    if (code !== undefined) { if (code) form.formCode = code; else delete form.formCode; }
  }
  if (ch.shapes !== undefined) { const r = readShapes(ch.shapes); stale.push(...r.notes.map(n => `${where}: page items: ${n}`)); if (r.shapes.length) form.shapes = r.shapes; else delete form.shapes; } // the whole list replaces the one underneath ([] removes it)
  if (ch.blocks) applyBlocks(form, ch.blocks, stale, where);
  if (ch.logo !== undefined) { if (ch.logo === null) delete form.logo; else form.logo = structuredClone(ch.logo); }
  for (const id of ch.hide ?? []) {
    if (locate(form, id)) removeField(form, id);
    else if (!gone.has(id)) stale.push(`${where}: "${id}" is hidden, but the form has no such question`);
  }
  for (const [id, c] of Object.entries(ch.change ?? {})) { // questions combined into one box with lines (after moves and hiding, so the run is what it will be)
    if (c.lines === undefined) continue;
    const at = locate(form, id);
    if (!at) continue; // (already reported above)
    if (!c.lines?.length) { delete at.field.lines; continue; }
    at.field.lines = [...c.lines];
    if (!validLines(form.sections[at.si].fields, at.qi).length) { delete at.field.lines; stale.push(`${where}: "${id}" is combined with ${c.lines.map(x => `"${x}"`).join(", ")}, but they are not the one-line questions straight after it`); }
  }
  for (const s of form.sections) s.fields.forEach((f, i) => { if (f.lines && !validLines(s.fields, i).length) delete f.lines; }); // a line that was hidden or moved away splits the box
  for (const [key, c] of Object.entries(ch.sections ?? {})) { // last: moves and blocks name a section by the title underneath, so a rename waits until they are placed
    const s = byKey.get(key);
    if (!s) continue; // (already reported above)
    if (c.title !== undefined) s.title = c.title;
    if (c.note !== undefined) { if (c.note) s.note = c.note; else delete s.note; }
    if (c.style !== undefined) { const r = readStyle(c.style, true); stale.push(...r.notes.map(n => `${where}: section "${key}" style: ${n}`)); if (r.style) s.style = r.style; else delete s.style; }
    if (c.look !== undefined) { const r = readProfile(c.look, "section"); stale.push(...r.notes.map(n => `${where}: section "${key}" look: ${n}`)); if (r.profile) s.look = r.profile; else delete s.look; }
  }
  cleanLooks(form, form as unknown as Record<string, unknown>); // (a look inside an added question or section is read the same way)
  return { form, stale };
}

/** Deletes the sections the changes hide (their questions with them), puts the rest in the "order" given, and puts the new sections in. Returns the keys of the questions deleted with a section. */
function putSections(form: Template, ch: FormChanges, keys: Map<string, number>, stale: string[], where: string): Set<string> {
  const gone = new Set<string>();
  for (const i of [...Object.entries(ch.sections ?? {})].flatMap(([k, c]) => (c.hide && keys.has(k) ? [keys.get(k)!] : [])).sort((a, b) => b - a)) {
    for (const f of [...form.sections[i].fields]) { gone.add(f.id); removeField(form, f.id); }
    form.sections.splice(i, 1);
  }
  if (!ch.order?.length && !ch.newSections?.length) return gone;
  const nat = sectionKeys(form), byKey = new Map([...nat].map(([k, i]) => [k, form.sections[i]]));
  if (ch.order?.length) {
    const seen = new Set<string>(), listed: Section[] = [];
    for (const k of ch.order) { const sec = byKey.get(k); if (!sec) stale.push(`${where}: the section order names "${k}", but the form has no such section`); else if (!seen.has(k)) { seen.add(k); listed.push(sec); } }
    const was = [...form.sections], out = [...listed];
    was.forEach((sec, i) => { if (listed.includes(sec)) return; const before = was.slice(0, i).reverse().find(x => out.includes(x)); out.splice(before ? out.indexOf(before) + 1 : 0, 0, sec); }); // a section the order leaves out stays after the one before it
    form.sections = out;
  }
  const todo = [...(ch.newSections ?? [])], placed = new Map<string, Section>(), fresh: Field[] = [];
  const taken = new Set(allFields(form).map(f => f.id)), blockIds = new Set(form.sections.flatMap(x => (x.blocks ?? []).map(b => b.id)));
  const build = (n: NewSection): Section => {
    const sec: Section = { title: n.title, fields: [] };
    if (n.kind === "bank") sec.bankOnly = true;
    if (n.kind === "signature") sec.signoff = true;
    if (n.note) sec.note = n.note;
    if (n.width && !(n.width === "half" && sec.signoff)) sec.width = n.width;
    if (n.span && !sec.signoff && n.span < 12) sec.span = n.span;
    if (n.min_height) sec.min_height = n.min_height;
    if (n.style !== undefined) { const r = readStyle(n.style, true); stale.push(...r.notes.map(m => `${where}: new section "${n.title}" style: ${m}`)); if (r.style) sec.style = r.style; }
    if (n.look !== undefined) { const r = readProfile(n.look, "section"); stale.push(...r.notes.map(m => `${where}: new section "${n.title}" look: ${m}`)); if (r.profile) sec.look = r.profile; }
    for (const q of n.fields) {
      if (taken.has(q.id)) { stale.push(`${where}: the question "${q.id}" of the new section "${n.title}" is already on the form`); continue; }
      taken.add(q.id);
      const f = structuredClone(q);
      sec.fields.push(f); fresh.push(f);
    }
    for (const b of n.blocks ?? []) {
      if (blockIds.has(b.id)) { stale.push(`${where}: the block "${b.id}" of the new section "${n.title}" is already on the form`); continue; }
      blockIds.add(b.id);
      (sec.blocks ??= []).push(structuredClone(b));
    }
    return sec;
  };
  const isNew = new Set(todo.map(n => n.key));
  for (let moved = true; todo.length && moved;) { // each goes after its section; one that follows another new section waits for it
    moved = false;
    for (let i = 0; i < todo.length;) {
      const n = todo[i], anchor = n.after === "" ? null : isNew.has(n.after) ? placed.get(n.after) : byKey.get(n.after);
      if (anchor === undefined) { i++; continue; }
      const sec = build(n);
      form.sections.splice(anchor ? form.sections.indexOf(anchor) + 1 : 0, 0, sec);
      placed.set(n.key, sec); todo.splice(i, 1); moved = true;
    }
  }
  for (const n of todo) { stale.push(`${where}: the new section "${n.title}" goes after "${n.after}", but the form has no such section`); form.sections.push(build(n)); }
  for (const f of fresh) for (const k of ["requiredIf", "activeIf"] as const) { // a new question's rules: only ones naming a question on the form, and no loops
    const rules = f[k];
    if (!rules) continue;
    delete f[k];
    for (const r of rules) {
      if (!locate(form, r.field)) stale.push(`${where}: "${f.id}" has a rule on "${r.field}", but the form has no such question`);
      else if (wouldCycle(form, f.id, r.field)) stale.push(`${where}: "${f.id}" cannot depend on "${r.field}": that would make a loop`);
      else (f[k] ??= []).push(r);
    }
  }
  return gone;
}

/** Puts design blocks into the form (see the header): removals first, then each put in the order of its index. A section without blocks has no "blocks". */
export function applyBlocks(form: Template, blocks: Record<string, BlockChange | null>, stale: string[], where = "the form") {
  const keys = sectionKeys(form), puts: [string, BlockChange][] = [];
  for (const [id, c] of Object.entries(blocks)) {
    if (c) puts.push([id, c]);
    else if (form.sections.some(s => s.blocks?.some(b => b.id === id))) removeBlock(form, id);
    else stale.push(`${where}: the block "${id}" is removed, but the form has no such block`);
  }
  for (const [id, { section, at, ...b }] of puts.sort(([, a], [, z]) => a.at - z.at)) {
    const s = form.sections[keys.get(section) ?? -1];
    if (!s) { stale.push(`${where}: the block "${id}" goes in the section "${section}", but the form has no such section`); continue; }
    removeBlock(form, id);
    const list = (s.blocks ??= []);
    list.splice(Math.min(at, list.length), 0, b as Block);
  }
  for (const s of form.sections) if (s.blocks && !s.blocks.length) delete s.blocks;
}

const hasBoxKind = (k: Kind) => k === "text" || k === "long" || k === "date" || k === "select";
/** A section's key in a country file: its title, and "Title #2" for the second section of that title, and so on. */
export function sectionKeys(t: Template): Map<string, number> {
  const seen = new Map<string, number>(), out = new Map<string, number>();
  t.sections.forEach((s, i) => { const n = (seen.get(s.title) ?? 0) + 1; seen.set(s.title, n); const key = n > 1 ? `${s.title} #${n}` : s.title; if (!out.has(key)) out.set(key, i); });
  return out;
}
export const sectionKey = (t: Template, si: number) => [...sectionKeys(t)].find(([, i]) => i === si)?.[0];

/** "Form LC-01 · v1.0 · Nov 2026" -> "Form LC-01 · v1.0-HK · Nov 2026": the QR code's "version" says which country version made it. */
export const countryCode = (code: string | undefined, cc: string) => code?.replace(/(v\d+(?:\.\d+)*)(?:-[A-Z]{2})?(?![\d.])/, `$1-${cc}`);

/** One form as a country has it: the changes applied, and, when there are any, its form code saying which country version it is
 *  (a form the country leaves as it is keeps the base version: it is the same form). */
export function forCountry(base: Template, ch: FormChanges, cc: string, where?: string): { form: Template; stale: string[] } {
  const { form, stale } = applyChanges(base, ch, where);
  if (!cc || !Object.keys(tidy(ch)).length) return { form, stale }; // no country (Base's own changes) or no changes: the version stays the base's
  const formCode = countryCode(form.formCode, cc);
  if (form.formCode && !/v\d/.test(form.formCode)) stale.push(`${where ?? "the form"}: its form code has no version, so its QR code cannot say "${cc}"`);
  return { form: { ...form, formCode }, stale };
}

/** Every smart form as one country has it (country "": the Base file's changes on lc-form's forms, with no country in the version).
 *  `who` names the file in the stale messages. */
export function mergeCountry(base: SmartForm[], c: CountryFile, who = ""): { forms: SmartForm[]; stale: string[]; menu: MenuOptions } {
  const stale: string[] = [], say = (m: string) => (who ? `${who}: ${m}` : m);
  for (const file of Object.keys(c.forms ?? {})) if (!base.some(f => f.file === file)) stale.push(say(`forms[${JSON.stringify(file)}]: there is no such form`));
  const forms = base.map(f => {
    const { form, stale: s } = forCountry(f.form, c.forms?.[f.file] ?? {}, c.country, `forms[${JSON.stringify(f.file)}]`);
    stale.push(...s.map(say));
    const ids = new Set(allFields(form).map(q => q.id));
    return { ...f, form, defaults: Object.fromEntries(Object.entries(f.defaults).filter(([k]) => ids.has(k))) };
  });
  const m = menuOf(c, [], [...base.map(f => f.file), ...LOCAL_FILES, ...DESIGNS.map(d => d.file)]);
  return { forms, stale: [...stale, ...m.stale.map(say)], menu: m.menu };
}

/** What the Studio shows: lc-form's forms, then the Base file's changes, then (for a country) that country's: a country's change to a
 *  question wins over Base's, and a Base change to a question the country left alone shows in the country. */
export function mergeVersion(lc: SmartForm[], base: CountryFile, country?: CountryFile): { forms: SmartForm[]; stale: string[]; menu: MenuOptions } {
  const b = mergeCountry(lc, base, "BASE.json");
  if (!country) return b;
  const c = mergeCountry(b.forms, country);
  return { forms: c.forms, stale: [...b.stale, ...c.stale], menu: { title: c.menu.title ?? b.menu.title, files: c.menu.files ?? b.menu.files, entries: c.menu.entries ?? (country.menu?.forms ? undefined : b.menu.entries) } }; // (a country that lists forms the old way does not take Base's entries)
}

/** The country's menu: its title, and either its own entries or its form files (in order; the groups stay as in the base menu). `known`: the forms that exist here (smart forms and Local forms). */
function menuOf(c: CountryFile, stale: string[], known: string[]): { stale: string[]; menu: MenuOptions } {
  const listed = MENU.flatMap(([, l]) => l.map(([file]) => file));
  for (const file of c.menu?.forms ?? []) if (!listed.includes(file)) stale.push(`menu: ${file} is not a form the main menu can list`);
  for (const e of c.menu?.entries ?? []) if (!known.includes(e.file)) stale.push(`menu: ${e.code} uses ${e.file}, which is not a form here (a Local form is only on the dev server)`);
  return { stale, menu: { title: c.menu?.title, files: c.menu?.forms?.filter(f => listed.includes(f)), entries: c.menu?.entries } }; // (all of them: an entry whose form is not here is kept, so an edit does not delete it; the PDF skips it)
}

// ---- Recording edits: the difference between the base form and the form as edited
const mandatory = (f: Field) => (f.required ? "always" : f.requiredIf?.length ? "when" : "no");
/** What the country changes, as the edited form shows it. Only the kinds of change a country file can hold; the rest of the edit is not recorded. */
export function diffForm(base: Template, edited: Template): FormChanges {
  const is = new Map(allFields(edited).map(f => [f.id, f]));
  const out: FormChanges = {};
  const hide = allFields(base).map(f => f.id).filter(id => !is.has(id));
  if (hide.length) out.hide = hide;
  const was = new Map(allFields(applyChanges(base, { hide }).form).map(f => [f.id, f])); // the base once those are hidden (their rules go with them)
  for (const [id, f] of is) {
    const b = was.get(id);
    if (!b) continue;
    const c: QuestionChange = {};
    if (f.label !== b.label) c.label = f.label;
    if (f.ask !== b.ask) c.ask = f.ask ?? null;
    if (mandatory(f) !== mandatory(b) && mandatory(f) !== "when") c.required = mandatory(f) === "always";
    if (mandatory(f) === "when" && canon(f.requiredIf) !== canon(b.requiredIf)) c.requiredIf = structuredClone(f.requiredIf!);
    if (canon(f.activeIf ?? []) !== canon(b.activeIf ?? [])) c.activeIf = f.activeIf?.length ? structuredClone(f.activeIf) : null;
    if (f.max !== b.max) c.max = f.max ?? null;
    if (f.min !== b.min) c.min = f.min ?? null;
    if (canon(cleanProfile(f.look, "question")) !== canon(cleanProfile(b.look, "question"))) c.look = cleanProfile(f.look, "question") ?? null;
    if (JSON.stringify(f.options) !== JSON.stringify(b.options) && f.options) c.options = listNameOf(f.options) ?? [...f.options];
    for (const k of ["cols", "box", "height", "beside"] as const) if (f[k] !== b[k]) c[k] = f[k] ?? null;
    if (JSON.stringify(f.lines ?? []) !== JSON.stringify(b.lines ?? [])) c.lines = f.lines?.length ? [...f.lines] : null;
    if (Object.keys(c).length) (out.change ??= {})[id] = c;
  }
  const baseNow = applyChanges(base, { hide }).form;
  // sections: each section of the edited form is one the form underneath has (matched by its questions), or a new one; the ones not matched were deleted
  const mt = matchSections(base, edited), at = baseNow.sections.map((_, bi) => mt.indexOf(bi)); // at: where each section underneath is now (-1: deleted)
  baseNow.sections.forEach((b, bi) => { // width and height by the base's keys (title and note too)
    const s = edited.sections[at[bi]], key = sectionKey(baseNow, bi)!, c: SectionChange = {};
    if (!s) c.hide = true;
    else {
      if (s.width !== b.width) c.width = s.width ?? "auto";
      if (s.span !== b.span) c.span = s.span ?? null;
      if (s.min_height !== b.min_height) c.min_height = s.min_height ?? null;
      if (s.title !== b.title) c.title = s.title.slice(0, SECTION_MAX.title);
      if ((s.note ?? "") !== (b.note ?? "")) c.note = (s.note ?? "").slice(0, SECTION_MAX.note);
      if (canon(cleanStyle(s.style, true)) !== canon(cleanStyle(b.style, true))) c.style = cleanStyle(s.style, true) ?? {};
      if (canon(cleanProfile(s.look, "section")) !== canon(cleanProfile(b.look, "section"))) c.look = cleanProfile(s.look, "section") ?? {};
    }
    if (Object.keys(c).length) (out.sections ??= {})[key] = c;
  });
  // questions moved: walk the edited order of the base's questions, moving each to its place in a copy of the base
  const sim = baseNow.sections.map(s => s.fields.map(f => f.id));
  at.forEach((ei, si) => {
    if (ei < 0) return;
    const ids = edited.sections[ei].fields.filter(f => was.has(f.id)).map(f => f.id);
    ids.forEach((id, qi) => {
      if (sim[si][qi] === id) return;
      const from = sim.findIndex(l => l.includes(id));
      sim[from].splice(sim[from].indexOf(id), 1);
      sim[si].splice(qi, 0, id);
      (out.move ??= []).push(qi ? { id, after: ids[qi - 1] } : { id, section: sectionKey(baseNow, si)! });
    });
  });
  // order and new sections: the sections as the edited form lists them, named by their keys (the form underneath without the deleted ones, then the new ones)
  const kept = { ...baseNow, sections: baseNow.sections.filter((_, bi) => at[bi] >= 0) }, taken = new Set<string>();
  const L = edited.sections.map((s, ei) => {
    if (mt[ei] >= 0) return sectionKey(kept, kept.sections.indexOf(baseNow.sections[mt[ei]]))!;
    const stem = (s.fields[0]?.id ?? (slug(s.title) || "section")).slice(0, 100);
    let key = `new_${stem}`;
    for (let n = 2; taken.has(key); n++) key = `new_${stem}_${n}`;
    taken.add(key);
    return key;
  });
  const natural = kept.sections.map((_, si) => sectionKey(kept, si)!), inOrder = L.filter((_, ei) => mt[ei] >= 0);
  if (inOrder.join("\n") !== natural.join("\n")) out.order = inOrder;
  edited.sections.forEach((s, ei) => {
    if (mt[ei] >= 0) return;
    const n: NewSection = { key: L[ei], after: L[ei - 1] ?? "", kind: s.signoff ? "signature" : s.bankOnly ? "bank" : "questions", title: s.title, fields: s.fields.map(f => newQuestion(f)) };
    if (s.note) n.note = s.note;
    if (s.width) n.width = s.width;
    if (s.span) n.span = s.span;
    if (s.min_height) n.min_height = s.min_height;
    { const st = cleanStyle(s.style, true); if (st) n.style = st; }
    { const lk = cleanProfile(s.look, "section"); if (lk) n.look = lk; }
    if (s.blocks?.length) n.blocks = structuredClone(s.blocks);
    (out.newSections ??= []).push(n);
  });
  edited.sections.forEach((s, si) => s.fields.forEach((q, qi) => {
    if (mt[si] < 0 || was.has(q.id)) return;
    let before = qi ? s.fields[qi - 1] : undefined; // first in its section: after the last of the section before (a new section is not one a question can sit after)
    for (let j = si - 1; !qi && j >= 0; j--) if (mt[j] >= 0) { before = edited.sections[j].fields.at(-1); break; }
    (out.add ??= []).push({ ...(before && { after: before.id }), question: structuredClone(q) });
  }));
  const header: FormHeader = {}; // the header's texts, against the base (the code without a country's suffix)
  if (edited.title !== base.title) header.title = edited.title;
  if ((edited.note ?? "") !== (base.note ?? "")) header.note = edited.note ?? "";
  if ((edited.issuer ?? "") !== (base.issuer ?? "")) header.issuer = edited.issuer ?? "";
  if ((baseCode(edited.formCode) ?? "") !== (baseCode(base.formCode) ?? "")) header.code = baseCode(edited.formCode) ?? "";
  if (canon(edited.buttons) !== canon(base.buttons)) header.buttons = edited.buttons ?? {};
  if (canon(edited.rule) !== canon(base.rule)) header.rule = edited.rule ?? {};
  if (canon(edited.sizes) !== canon(base.sizes)) header.sizes = edited.sizes ?? {};
  if (canon(cleanStyle(edited.style)) !== canon(cleanStyle(base.style))) header.style = cleanStyle(edited.style) ?? {};
  if (canon(cleanProfile(edited.profile)) !== canon(cleanProfile(base.profile))) header.profile = cleanProfile(edited.profile) ?? {};
  if (Object.keys(header).length) out.form = header;
  if (canon(readShapes(edited.shapes).shapes) !== canon(readShapes(base.shapes).shapes)) out.shapes = readShapes(edited.shapes).shapes; // page items: the whole list when it differs
  if (base.logo || edited.logo || [base, edited].some(t => t.sections.some(s => s.blocks?.length))) { // design: the logo and the blocks, against the form as the changes so far make it
    const pre = applyChanges(base, { ...out, sections: out.sections && Object.fromEntries(Object.entries(out.sections).map(([k, { title: _t, note: _n, ...c }]) => [k, c])) }).form; // (without the renames: a block names its section by the title underneath)
    if (canon(edited.logo) !== canon(pre.logo)) out.logo = edited.logo ? structuredClone(edited.logo) : null;
    if (edited.sections.length === pre.sections.length) { const b = diffBlocks(pre, edited); if (b) out.blocks = b; }
  }
  return out;
}

/** A question as a new section keeps it: the parts a file reads (the same as readNewQuestion). */
const newQuestion = (f: Field): Field => structuredClone(Object.fromEntries(FIELD_KEYS.filter(k => f[k] !== undefined).map(k => [k, f[k]])) as unknown as Field);
/** Which section of `base` each section of `edited` is, by position in `base` (-1: a new section). A section is the one holding most of its questions
 *  (at least half, each section of the base used once); one with no questions is the unused one of the same title. */
export function matchSections(base: Template, edited: Template): number[] {
  const owner = new Map<string, number>(), pairs: [number, number, number][] = [];
  base.sections.forEach((s, bi) => s.fields.forEach(f => owner.set(f.id, bi)));
  edited.sections.forEach((s, ei) => {
    const n = new Map<number, number>();
    for (const f of s.fields) { const bi = owner.get(f.id); if (bi !== undefined) n.set(bi, (n.get(bi) ?? 0) + 1); }
    for (const [bi, c] of n) if (c * 2 >= s.fields.length) pairs.push([c, ei, bi]);
  });
  const out = edited.sections.map(() => -1), used = new Set<number>();
  for (const [, ei, bi] of pairs.sort((a, z) => z[0] - a[0] || a[1] - z[1])) if (out[ei] < 0 && !used.has(bi)) { out[ei] = bi; used.add(bi); }
  edited.sections.forEach((s, ei) => {
    if (out[ei] >= 0 || s.fields.length) return;
    const bi = base.sections.findIndex((b, i) => !used.has(i) && b.title === s.title);
    if (bi >= 0) { out[ei] = bi; used.add(bi); }
  });
  return out;
}

/** The blocks a form has that `pre` (the form underneath) does not, or has differently or removed. A section whose blocks would still be in another order is recorded whole. */
function diffBlocks(pre: Template, edited: Template): Record<string, BlockChange | null> | undefined {
  const flat = (t: Template) => new Map(t.sections.flatMap((s, si) => (s.blocks ?? []).map((b, at): [string, BlockChange] => [b.id, { ...structuredClone(b), section: sectionKey(pre, si)!, at } as BlockChange])));
  const was = flat(pre), now = flat(edited), out: Record<string, BlockChange | null> = {};
  for (const id of was.keys()) if (!now.has(id)) out[id] = null;
  for (const [id, b] of now) if (!was.has(id) || canon({ ...was.get(id), at: 0 }) !== canon({ ...b, at: 0 })) out[id] = b;
  const sim = structuredClone(pre);
  applyBlocks(sim, out, []);
  sim.sections.forEach((s, si) => {
    if ((s.blocks ?? []).map(b => b.id).join() === (edited.sections[si].blocks ?? []).map(b => b.id).join()) return;
    for (const [id, b] of now) if (b.section === sectionKey(pre, si)) out[id] = b;
  });
  return Object.keys(out).length ? out : undefined;
}

/** An edit the Studio offers a control for. */
export type Control =
  | "section-title" | "section-note" | "section-kind" | "section-page" | "section-buttons" | "section-order" | "section-delete" | "section-new"
  | "section-half"       // Half width
  | "question-type" | "question-key" | "question-format"
  | "question-condition" // a "mandatory when" or "locked until" rule (adding, changing, removing); always held
  | "form-settings"      // checks across answers (the form's header texts are "form-header")
  | "style"              // sizes, spacing and colours (the form's, or a section's)
  | "shape"              // a page item: rectangle, ellipse, line or text box (adding, changing, moving, removing)
  | "form-header"        // the form's title, instructions under it, issuer and form code
  | "form-attach"        // the supplementary form (Template.attach): a design carries it in its own file; a changes file cannot hold it
  | "design-block"       // an image, heading, divider or spacer in a section (adding, changing, moving, removing)
  | "logo"               // the header logo (setting, changing, removing)
  | "beside"             // a label beside its answer box
  | "question-lines";    // questions combined into one box with lines
/** What the edit is on: `added` is a question or a section this version added itself (its whole definition is in the file); `signoff` a signature-block section. */
export interface Target { added?: boolean; signoff?: boolean }
/**
 * Whether Base or a country file can hold this edit. The controls use it to switch an edit off, and tests/can-record.test.ts checks it against
 * what record() really does (diffForm, then merging it back), so the two cannot drift. It is never looser than record(): everything record()
 * refuses is switched off. It is deliberately a little stricter in one place: renaming a base question's key that nothing waits on would be held
 * (as hide + add), but the key stays off for base questions, because that is a different question, not a rename. Everything not listed here (a question's wording,
 * mandatory No / Always, most characters, options, width, answer box, label beside the box, height, a section's title, note, width and minimum height, moving and hiding questions,
 * the header logo and the design blocks)
 * is always held.
 */
export function canRecord(control: Control, to: Target = {}): boolean {
  switch (control) {
    case "section-half": return !to.signoff;
    case "section-new": case "section-delete": case "section-order": return true;
    case "section-kind": return !!to.added; // a section this version added carries its kind in the file; a base section's stays lc-form's
    case "style": case "shape": case "design-block": case "logo": case "beside": case "form-header": case "section-title": case "section-note": case "question-lines": return true;
    case "question-condition": return true;
    case "question-type": case "question-key": case "question-format": return !!to.added;
    default: return false;
  }
}

/** What a new diff would lose: changes to questions the base does not have (stale) are kept, so they stay listed until someone removes them from the file. */
export function keepStale(prev: FormChanges, base: Template, next: FormChanges): FormChanges {
  const has = new Set(allFields(base).map(f => f.id));
  const hide = [...(next.hide ?? []), ...(prev.hide ?? []).filter(id => !has.has(id))];
  const change = { ...Object.fromEntries(Object.entries(prev.change ?? {}).filter(([id]) => !has.has(id))), ...next.change };
  const keys = sectionKeys(base), ids = (m: Move) => [m.id, m.after].filter((x): x is string => !!x);
  const sections = { ...Object.fromEntries(Object.entries(prev.sections ?? {}).filter(([k]) => !keys.has(k))), ...next.sections };
  const move = [...(prev.move ?? []).filter(m => ids(m).some(x => !has.has(x)) || (m.section !== undefined && !keys.has(m.section))), ...(next.move ?? [])];
  const blocks = { ...Object.fromEntries(Object.entries(prev.blocks ?? {}).filter(([, b]) => b && !keys.has(b.section))), ...next.blocks }; // (a block put in a section the base no longer has stays listed)
  return tidy({ ...next, hide, change, sections, move, blocks });
}

/** The country file with one form's changes replaced (a form with none is left out, and a file with no forms has no "forms"). */
export function withChanges(c: CountryFile, file: string, ch: FormChanges): CountryFile {
  const { forms: _old, ...rest } = c;
  const forms = Object.fromEntries(Object.entries({ ...c.forms, [file]: tidy(ch) }).filter(([, v]) => Object.keys(v).length));
  return Object.keys(forms).length ? { ...rest, forms } : rest;
}

/** Back to base for one question: its changes, its hiding, or its adding are dropped. */
export function revertQuestion(ch: FormChanges, id: string): FormChanges {
  const out: FormChanges = { ...ch, hide: ch.hide?.filter(x => x !== id), add: ch.add?.filter(a => a.question.id !== id), move: ch.move?.filter(m => m.id !== id) };
  if (ch.change) out.change = Object.fromEntries(Object.entries(ch.change).filter(([k]) => k !== id));
  return tidy(out);
}
/** Back to base for one section (its title, note, width and minimum height). */
export function revertSection(ch: FormChanges, key: string): FormChanges {
  return tidy({ ...ch, sections: Object.fromEntries(Object.entries(ch.sections ?? {}).filter(([k]) => k !== key)), blocks: Object.fromEntries(Object.entries(ch.blocks ?? {}).filter(([, b]) => !b || b.section !== key)) });
}
/** The same changes without empty parts, so a file holds only what differs. */
export function tidy(ch: FormChanges): FormChanges {
  const out: FormChanges = {};
  if (ch.hide?.length) out.hide = ch.hide;
  if (ch.change && Object.keys(ch.change).length) out.change = ch.change;
  if (ch.add?.length) out.add = ch.add;
  if (ch.sections && Object.keys(ch.sections).length) out.sections = ch.sections;
  if (ch.newSections?.length) out.newSections = ch.newSections;
  if (ch.order?.length) out.order = ch.order;
  if (ch.move?.length) out.move = ch.move;
  if (ch.logo !== undefined) out.logo = ch.logo;
  if (ch.blocks && Object.keys(ch.blocks).length) out.blocks = ch.blocks;
  if (ch.shapes !== undefined) out.shapes = ch.shapes;
  if (ch.form && Object.keys(ch.form).length) out.form = ch.form;
  return out;
}

/** Same JSON whatever the order of keys. */
export const canon = (x: unknown): string => JSON.stringify(x, (_, v) => (obj(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** The questions a country changed or added in one form (they get a marker), and those it hid. */
export const changedIds = (ch: FormChanges = {}) => new Set([...Object.keys(ch.change ?? {}), ...(ch.add ?? []).map(a => a.question.id), ...(ch.move ?? []).map(m => m.id)]);

/** The PDF's file name for a country: LC-Application.pdf -> LC-Application-HK.pdf. */
export const nameFor = (name: string, cc: string) => (cc ? name.replace(/(\.pdf)?$/i, `-${cc}.pdf`) : name);

// ---- Several countries at once: one edit recorded in each ticked country's file (they all sit on the same Base)
/** Sets onto each key's properties what the edit changed (prev -> next); a property the edit removed is removed. */
function patchMap<T extends object>(prev: Record<string, T> = {}, next: Record<string, T> = {}, onto: Record<string, T> = {}): Record<string, T> {
  const out: Record<string, Record<string, unknown>> = Object.fromEntries(Object.entries(onto).map(([k, v]) => [k, { ...(v as object) }]));
  for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    const p = (prev[k] ?? {}) as Record<string, unknown>, n = (next[k] ?? {}) as Record<string, unknown>;
    for (const prop of new Set([...Object.keys(p), ...Object.keys(n)])) {
      if (canon(p[prop]) === canon(n[prop])) continue;
      out[k] ??= {};
      if (n[prop] === undefined) delete out[k][prop]; else out[k][prop] = n[prop];
    }
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => Object.keys(v).length)) as Record<string, T>;
}
/** The same for a list whose items are told apart by `key` (an added question or a move is replaced as a whole). */
function patchList<T>(prev: T[] = [], next: T[] = [], onto: T[] = [], key: (x: T) => string): T[] {
  const was = new Map(prev.map(x => [key(x), x])), now = new Map(next.map(x => [key(x), x]));
  let out = onto;
  for (const k of new Set([...was.keys(), ...now.keys()])) {
    if (canon(was.get(k)) === canon(now.get(k))) continue;
    out = out.filter(x => key(x) !== k);
    if (now.has(k)) out = [...out, now.get(k)!];
  }
  return out;
}
/** What one edit changed in a form's changes (`prev` -> `next`, as recorded in the first ticked country), made in another country's changes. */
export function carryEdit(prev: FormChanges, next: FormChanges, onto: FormChanges): FormChanges {
  const was = new Set(prev.hide), now = new Set(next.hide), hide = new Set(onto.hide);
  for (const id of now) if (!was.has(id)) hide.add(id);
  for (const id of was) if (!now.has(id)) hide.delete(id);
  return tidy({
    hide: [...hide],
    change: patchMap(prev.change, next.change, onto.change),
    sections: patchMap(prev.sections, next.sections, onto.sections),
    add: patchList(prev.add, next.add, onto.add, a => a.question.id),
    newSections: patchList(prev.newSections, next.newSections, onto.newSections, n => n.key),
    order: canon(prev.order) === canon(next.order) ? onto.order : next.order,
    move: patchList(prev.move, next.move, onto.move, m => m.id),
    logo: canon(prev.logo) === canon(next.logo) ? onto.logo : next.logo,
    blocks: patchBlocks(prev.blocks, next.blocks, onto.blocks),
    shapes: canon(prev.shapes) === canon(next.shapes) ? onto.shapes : next.shapes,
    form: patchMap({ form: prev.form ?? {} }, { form: next.form ?? {} }, { form: onto.form ?? {} }).form,
  });
}
/** A block put, or removed (null), is carried whole. */
function patchBlocks(prev: FormChanges["blocks"] = {}, next: FormChanges["blocks"] = {}, onto: FormChanges["blocks"] = {}) {
  const out = { ...onto };
  for (const id of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    if (canon(prev[id]) === canon(next[id])) continue;
    if (id in next) out[id] = next[id]; else delete out[id];
  }
  return out;
}
/** An edit made on the first file's form recorded in every file (`files`, all on the same `base`): the first as today, the others get the same change. */
export function recordIn(base: Template, files: CountryFile[], file: string, edited: Template): CountryFile[] {
  const prev = files[0].forms?.[file] ?? {}, ch = keepStale(prev, base, diffForm(base, edited));
  return files.map((c, i) => withChanges(c, file, i ? carryEdit(prev, ch, c.forms?.[file] ?? {}) : ch));
}
/** One form's changes rewritten in every file (Back to base). */
export const updateIn = (files: CountryFile[], file: string, f: (ch: FormChanges) => FormChanges): CountryFile[] => files.map(c => withChanges(c, file, f(c.forms?.[file] ?? {})));
/** For each file's changes (to one form): whether what `pick` takes from the form they make is not as in the first one's. */
export function differingIn(base: Template, chs: FormChanges[], pick: (t: Template) => unknown): boolean[] {
  const seen = chs.map(ch => canon(pick(applyChanges(base, ch).form)));
  return seen.map(s => s !== seen[0]);
}
/** ...whether the question is not as in the first one (its wording, rules, or hidden). */
export const differingCountries = (base: Template, chs: FormChanges[], id: string): boolean[] => differingIn(base, chs, t => allFields(t).find(f => f.id === id));

/** A part of the design a changes file can override: the header logo, one design block (by id), or one of the header's texts. */
export type DesignPart = { logo: true } | { block: string } | { head: keyof FormHeader } | { sec: string; si: number };
/** A design part named as the canvas does: "logo", "block:<id>" or "head:<title|note|issuer|code|buttons|rule|sizes>". */
export function designPart(s: string): DesignPart | undefined {
  if (s === "logo") return { logo: true };
  if (s.startsWith("block:")) return { block: s.slice(6) };
  const sec = /^sec:(\d+):(.*)$/s.exec(s); // "sec:<position>:<key>": a section's title and note
  if (sec) return { sec: sec[2], si: +sec[1] };
  const h = s.slice(5);
  return s.startsWith("head:") && (h === "title" || h === "note" || h === "issuer" || h === "code" || h === "buttons" || h === "rule" || h === "sizes") ? { head: h } : undefined;
}
/** What a design part looks like in a form (the block with where it sits), for comparing countries. */
export const designOf = (t: Template, p: DesignPart): unknown =>
  "logo" in p ? t.logo : "sec" in p ? { title: t.sections[p.si]?.title, note: t.sections[p.si]?.note ?? "" } : "head" in p ? (p.head === "code" ? baseCode(t.formCode) : p.head === "buttons" ? t.buttons : p.head === "rule" ? t.rule : p.head === "sizes" ? t.sizes : t[p.head]) : t.sections.flatMap((s, si) => (s.blocks ?? []).map((b, bi) => ({ b, si, bi }))).find(x => x.b.id === p.block);
/** Whether the changes hold an entry for the part (a country's own logo, block or header text). */
export const overrides = (ch: FormChanges | undefined, p: DesignPart): boolean =>
  "logo" in p ? ch?.logo !== undefined : "sec" in p ? ch?.sections?.[p.sec]?.title !== undefined || ch?.sections?.[p.sec]?.note !== undefined : "head" in p ? ch?.form?.[p.head] !== undefined : !!ch?.blocks && p.block in ch.blocks;
/** Back to the form underneath for one design part: its entry is dropped (the base's, or All's, shows again). */
export function revertDesign(ch: FormChanges, p: DesignPart): FormChanges {
  const out = { ...ch };
  if ("logo" in p) delete out.logo;
  else if ("sec" in p) { const { title: _t, note: _n, ...c } = ch.sections?.[p.sec] ?? {}; out.sections = { ...ch.sections }; if (Object.keys(c).length) out.sections[p.sec] = c; else delete out.sections[p.sec]; }
  else if ("head" in p) { out.form = { ...ch.form }; delete out.form[p.head]; }
  else out.blocks = Object.fromEntries(Object.entries(ch.blocks ?? {}).filter(([id]) => id !== p.block));
  return tidy(out);
}


// ===== from src/countries/store.ts ==============================================================================

// THE COUNTRIES THE STUDIO KNOWS (the same two places as the workbench's forms, form-registry.ts)
//   1. the repo file countries.json (one entry per country, "BASE" first; published with the site),
//   2. country files edited in this browser (localStorage). The browser's copy wins: it is the one being worked on;
//      "Download country file" turns it into the entry to put in countries.json.

/** The countries the studio offers, in this order (the smart-form matrix). A stray file or browser copy of another country is not offered. */
export const COUNTRY_MATRIX = ["SG", "CN", "HK", "ID", "TW"] as const;
export const COUNTRY_NAMES: Record<string, string> = { SG: "Singapore", CN: "China", HK: "Hong Kong", ID: "Indonesia", TW: "Taiwan" };
/** Country codes in the order of the country buttons (SG CN HK ID TW): the first selected one is the one the form shows. */
export const inButtonOrder = (codes: Iterable<string>) => [...new Set(codes)].sort((a, b) => (COUNTRY_MATRIX as readonly string[]).indexOf(a) - (COUNTRY_MATRIX as readonly string[]).indexOf(b));
/** "Singapore, Indonesia, Taiwan" ("All" for none). */
export const countryNames = (codes: string[]) => (codes.length ? codes.map(c => COUNTRY_NAMES[c] ?? c).join(", ") : "All");
const STORE = `${NS}studio-countries`; // localStorage: { "HK": CountryFile, ... }
const { BASE: baseEntry, ...files } = COUNTRIES_JSON as Record<string, unknown>; // { "BASE": changes for every country, "SG": ..., "HK": ... }
const BASE_STORE = `${NS}studio-base`; // localStorage: the Base file's changes, as one CountryFile with country ""

/** The country files in the repo, by country code. A file that cannot be read is left out (see problems()). */
export function publishedCountries(): Record<string, CountryFile> {
  return Object.fromEntries(Object.values(read(files, "countries.json").ok).map(c => [c.country, c]));
}
/** What is wrong with each unreadable file, in words. */
export const problems = (): string[] => [...read(files, "countries.json").bad, ...read(saved()).bad, ...badBase()];
function badBase() {
  const out: string[] = [];
  if (baseEntry !== undefined) try { readCountry(baseEntry, true); } catch (e) { out.push(`countries.json (BASE): ${(e as Error).message}`); }
  try { const mine = localStorage.getItem(BASE_STORE); if (mine) readCountry(JSON.parse(mine), true); } catch (e) { out.push(`Base (this browser): ${(e as Error).message}`); }
  return out;
}

function read(raw: Record<string, unknown>, where = "") {
  const ok: CountryFile[] = [], bad: string[] = [];
  for (const [name, json] of Object.entries(raw)) {
    try { ok.push(readCountry(json)); } catch (e) { bad.push(`${where ? `${where} (${name})` : name}: ${(e as Error).message}`); }
  }
  return { ok, bad };
}
function saved(): Record<string, unknown> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? "{}"); } catch { return {}; }
}

/** Every country: the browser's copy where there is one, else the repo's. */
export function allCountries(): Record<string, CountryFile> {
  return { ...publishedCountries(), ...Object.fromEntries(read(saved()).ok.map(c => [c.country, c])) };
}
export const editedHere = (cc: string) => cc in saved();
export function saveCountry(c: CountryFile) {
  try { localStorage.setItem(STORE, JSON.stringify({ ...saved(), [c.country]: c })); } catch { /* not remembered */ }
}

// ---- The Base file: changes to lc-form's forms made in the Studio, under every country ("BASE" in countries.json; {} = none)
/** Base's changes: this browser's copy where there is one, else the repo's file, else none. A file that cannot be read is left out (see problems()). */
export function baseChanges(): CountryFile {
  try { const mine = localStorage.getItem(BASE_STORE); if (mine) return readCountry(JSON.parse(mine), true); } catch { /* unreadable: the repo's file */ }
  try { if (baseEntry !== undefined) return readCountry(baseEntry, true); } catch { /* reported by problems() */ }
  return { country: "" };
}
export const baseEditedHere = () => { try { return localStorage.getItem(BASE_STORE) !== null; } catch { return false; } };
export function saveBase(c: CountryFile) {
  const { country: _none, name: _name, ...rest } = c;
  try { localStorage.setItem(BASE_STORE, JSON.stringify(rest)); } catch { /* not remembered */ }
}
/** The Base file as text, to commit as the "BASE" entry of countries.json. */
export const baseText = (c: CountryFile) => { const { country: _none, name: _name, ...rest } = c; return `${JSON.stringify(rest, null, 2)}\n`; };


// ===== from src/canvas/version-diff.ts ==========================================================================

// Plain-words differences between a saved version's form and the working copy, for the Versions tab's Compare. Reuses diffForm (countries/merge.ts):
// what it would record to turn the version into the working copy is read out as a list.

const KEYS: Record<string, string> = { label: "wording", ask: "name when the wording is hidden", required: "mandatory", max: "most characters", options: "options", cols: "width", box: "answer box length", height: "paragraph height", beside: "label beside the box" };
const HEAD: Record<string, string> = { title: "form title", note: "instructions", issuer: "issuer", code: "form code", buttons: "header buttons", rule: "header rule", style: "look (sizes, spacing, colours)", profile: "style profile" };

/** What differs in the working copy compared with the version's form (empty: nothing). */
export function compareForms(version: Template, working: Template): string[] {
  const d = diffForm(version, working), name = new Map([...allFields(version), ...allFields(working)].map(f => [f.id, f.label || f.id]));
  const out: string[] = [];
  for (const id of d.hide ?? []) out.push(`Hidden in the working copy: ${name.get(id) ?? id}`);
  for (const a of d.add ?? []) out.push(`Added in the working copy: ${a.question.label || a.question.id}`);
  for (const [id, c] of Object.entries(d.change ?? {})) out.push(`${name.get(id) ?? id}: ${Object.keys(c).map(k => KEYS[k] ?? k).join(", ")} differ${Object.keys(c).length === 1 ? "s" : ""}`);
  if (d.move?.length) out.push(`Moved: ${d.move.map(m => name.get(m.id) ?? m.id).join(", ")}`);
  for (const k of Object.keys(d.sections ?? {})) out.push(`Section "${k}": width or minimum height differs`);
  for (const k of Object.keys(d.form ?? {})) out.push(`Header: ${HEAD[k] ?? k} differs`);
  if ("logo" in d) out.push("Header logo differs");
  if (d.shapes) out.push(`Page items differ (${d.shapes.length})`);
  if (d.blocks) out.push(`Design blocks differ (${Object.keys(d.blocks).length})`);
  return out;
}


// ===== from src/canvas/versions-panel.ts ========================================================================

// The Versions tab (left panel, beside Pages): this form's saved versions in the selected scope, newest first, with Make default, Save version and Reset to default,
// and per row Restore, Make default, Rename and Delete (the second click confirms: no browser dialogs). The studio (main.ts) supplies what a version is and how it is loaded.

export interface VersionsDeps {
  /** The open form's key, or undefined when nothing can be versioned. */
  form(): string | undefined;
  /** The scopes being edited ("" is All). The list shows the first one's versions; Make default and Save version make one version for each. */
  scopes(): string[];
  /** The working copy's snapshot for one scope (JSON text). */
  snapshot(scope: string): string;
  /** Puts a snapshot in the working copy, undoable (undefined: the lc-form original). Throws a sentence if it cannot be read. */
  load(data: string | undefined): Promise<void>;
  /** Whether "no default" can mean the lc-form original (smart forms only). */
  hasOriginal(): boolean;
  notify(message: string, error?: boolean): void;
  /** Make default: opens the dialog (name, form version) and saves from there. */
  askDefault(): void;
  /** The differences between a version and the working copy, in words. Throws a sentence if the version cannot be read. */
  compare(v: Version): string[];
  /** Dev server only: writes the form to its file on disk after Save as default. Resolves to a sentence about what was written ("" when there was nothing to write); rejects with why not. */
  toDisk?(): Promise<string>;
  /** Called whenever the tab draws: the top bar's chip and button follow the stored versions. */
  refresh(): void;
}

let comparing: string | undefined, armed: string | undefined, renaming: string | undefined, armTimer: ReturnType<typeof setTimeout> | undefined;
const when = (t: number) => new Date(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const scopeName = (s: string) => (s ? COUNTRY_NAMES[s] ?? s : "All");

/** The label of the Save as default button (top bar and panel): "Make default", or "Make default for HK" / "for HK, ID". */
export const makeDefaultLabel = (scopes: string[]) => { const named = scopes.filter(Boolean); return named.length ? `Save as default for ${named.join(", ")}` : "Save as default"; };

/** Saves a snapshot of the working copy for each selected scope, flagged default or not. */
export function saveNow(d: VersionsDeps, asDefault: boolean, name?: string) {
  const form = d.form();
  if (!form) return;
  const done: string[] = [];
  for (const s of d.scopes()) {
    const r = saveVersion(form, s, d.snapshot(s), { makeDefault: asDefault, name });
    if ("why" in r) return d.notify(r.why, true);
    done.push(`Version ${r.version.n} for ${scopeName(s)}`);
  }
  const said = asDefault ? `Saved ${done.join(", ")} and made ${done.length > 1 ? "them the defaults" : "it the default"}.` : `Saved ${done.join(", ")}.`;
  d.notify(said);
  if (asDefault && d.toDisk) d.toDisk().then(m => m && d.notify(`${said} ${m}`), (e: Error) => d.notify(`${said} The file on disk was NOT changed: ${e.message}`, true)); // the browser save stays either way
}
/** Reset to default: the default version of the first scope, else the lc-form original. */
export async function resetToDefault(d: VersionsDeps) {
  const form = d.form(), s = d.scopes()[0];
  if (!form || s === undefined) return;
  const v = defaultOf(form, s);
  if (!v && !d.hasOriginal()) return d.notify("There is no default version yet: use Save as default first.", true);
  await run(d, v?.data, v ? `Reset to the default version of ${scopeName(s)}.` : `No default yet, so reset to lc-form's original for ${scopeName(s)}.`);
}
async function run(d: VersionsDeps, data: string | undefined, said: string) {
  try { await d.load(data); d.notify(`${said} Undo (Ctrl/Cmd+Z) brings back what you had.`); } catch (e) { d.notify(`That version could not be loaded, so nothing changed: ${(e as Error).message}`, true); }
}

/** Draws the tab into `el`. `again` redraws it (after a change here). */
export function drawVersions(el: HTMLElement, d: VersionsDeps) {
  const again = () => drawVersions(el, d);
  d.refresh();
  const focus = document.activeElement instanceof HTMLElement && el.contains(document.activeElement) ? document.activeElement.id : "";
  const form = d.form(), scopes = d.scopes(), s = scopes[0] ?? "";
  if (!form) { el.replaceChildren(h("p", { className: "cv-intro" }, "Versions are kept for forms on the canvas.")); return; }
  const list = versionsOf(form, s), def = defaultOf(form, s);
  const say = (why: string | undefined) => { if (why) d.notify(why, true); again(); };
  const disarm = () => { armed = undefined; clearTimeout(armTimer); };
  const row = (v: Version) => {
    const id = (a: string) => `cvV-${a}-${v.id}`;
    const edit = renaming === v.id;
    return h("li", { className: `cv-ver${v.default ? " is-default" : ""}`, "data-id": v.id },
      h("div", { className: "cv-ver-top" },
        edit
          ? h("input", { id: id("name"), className: "cv-ver-name", value: v.name ?? "", maxLength: NAME_MAX, placeholder: "Name this version", "aria-label": "Version name",
            onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { renaming = undefined; again(); } e.stopPropagation(); },
            onblur: (e: FocusEvent) => { if (renaming !== v.id) return; renaming = undefined; say(renameVersion(v.id, (e.target as HTMLInputElement).value)); } })
          : h("span", { className: "cv-ver-name", title: v.name ?? "" }, `Version ${v.n}`, v.name ? ` · ${v.name}` : ""),
        v.default ? h("span", { className: "cv-badge" }, "Default") : null),
      h("small", {}, `${when(v.time)} · ${scopeName(v.scope)}`),
      h("div", { className: "cv-ver-acts" },
        h("button", { type: "button", id: id("restore"), className: "cv-small", onclick: () => { disarm(); void run(d, v.data, `Restored the version from ${when(v.time)}.`); } }, "Restore"),
        v.default ? null : h("button", { type: "button", id: id("default"), className: "cv-small", onclick: () => { disarm(); say(makeDefault(v.id)); } }, "Make default"),
        h("button", { type: "button", id: id("compare"), className: "cv-small", "aria-expanded": String(comparing === v.id), onclick: () => { disarm(); comparing = comparing === v.id ? undefined : v.id; again(); } }, "Compare"),
        h("button", { type: "button", id: id("rename"), className: "cv-small", onclick: () => { disarm(); renaming = v.id; again(); document.getElementById(id("name"))?.focus(); } }, "Rename"),
        h("button", { type: "button", id: id("delete"), className: `cv-small danger${armed === v.id ? " armed" : ""}`, disabled: !!v.default, title: v.default ? "This is the default version: make another one the default first." : "",
          onclick: () => {
            if (armed !== v.id) { disarm(); armed = v.id; armTimer = setTimeout(() => { armed = undefined; if (el.isConnected) again(); }, 4000); return again(); }
            disarm();
            say(deleteVersion(v.id));
          } }, armed === v.id ? "Click again to delete" : "Delete")),
      comparing === v.id ? diffBox(v) : null);
  };
  const diffBox = (v: Version) => {
    let lines: string[], bad = "";
    try { lines = d.compare(v); } catch (e) { lines = []; bad = `This version could not be read: ${(e as Error).message}`; }
    return h("div", { className: "cv-diff", id: `cvV-diff-${v.id}`, role: "region", "aria-label": `Version ${v.n} compared with the working copy` },
      h("b", {}, `Version ${v.n} compared with the working copy`),
      bad ? h("p", { className: "cv-hint", role: "alert" }, bad) : lines.length ? h("ul", {}, ...lines.map(l => h("li", {}, l))) : h("p", { className: "cv-hint" }, "No differences: the working copy is this version."));
  };
  let edited = true;
  if (def) try { edited = canon(JSON.parse(d.snapshot(def.scope))) !== canon(JSON.parse(def.data)); } catch { /* shown as edited */ }
  const where = scopes.length ? scopes.map(scopeName).join(", ") : "All";
  const state = !def ? `Editing: ${where} · no default yet` : `Editing: v${def.n} · ${where} · ${edited ? "not default" : "Default"}`;
  const make = h("button", { type: "button", id: "cvVMake", className: "cv-small primary", onclick: () => d.askDefault() }, makeDefaultLabel(scopes));
  const save = h("button", { type: "button", id: "cvVSave", className: "cv-small", onclick: () => { saveNow(d, false); again(); } }, "Save version");
  const reset = h("button", { type: "button", id: "cvVReset", className: "cv-small", disabled: !def && !d.hasOriginal(), title: def ? `Back to the default version saved ${when(def.time)}` : d.hasOriginal() ? "No default yet: back to lc-form's original" : "No default version yet",
    onclick: () => void resetToDefault(d).then(again) }, "Reset to default");
  el.replaceChildren(
    h("p", { className: "cv-intro" }, `Versions of this form in ${scopes.length ? scopes.map(scopeName).join(", ") : "All"}${scopes.length > 1 ? `. The list shows ${scopeName(s)}; Restore and Reset to default are edits like any other, so they reach every selected country` : ""}.`),
    h("p", { className: `cv-vstate${def && !edited ? " is-def" : ""}`, id: "cvVState", role: "status" }, state),
    h("div", { className: "cv-ver-bar" }, make, save, reset),
    ...(problem ? [h("p", { className: "cv-hint", role: "alert" }, problem)] : []),
    list.length ? h("ul", { className: "cv-vers", id: "cvVersions" }, ...list.map(row)) : h("p", { className: "cv-hint", id: "cvVersions" }, "No versions saved yet. Save as default saves one now."),
    h("p", { className: "cv-hint" }, "Versions stay in this browser. Git is the shared history: commit the changes file (Help > Developer files)."));
  if (focus) document.getElementById(focus)?.focus();
}
