import { decimalsOf } from "./lists";
import { rowKeys } from "./repeat"; // (a cycle with repeat.ts, harmless: only used inside functions)
/** A main-menu form's code goes into field names and JavaScript names in the PDF (scoped()): capital letters and digits only, 2 to 8, starting with a letter (ACCEPT, the terms box, is also refused where it is used). */
export const MENU_CODE = /^[A-Z][A-Z0-9]{1,7}$/;
// THE FORM MODEL: the vocabulary of a form (questions, rules, sections, answer formats) and the rules for when a question is mandatory or applies.
// Pure TypeScript: nothing here draws a PDF. src/pdf.ts builds and reads the PDFs.
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/form/types.ts                  THE VOCABULARY OF A FORM
//   src/form/rules.ts                  THE RULES: "is this question mandatory right now?" and "does this question apply right now
//   src/canvas/lines.ts                Questions combined into one box with lines: the first question's `lines` lists the ids of 
//   src/canvas/edit.ts                 CHANGING A FORM (moved down from the editor so layout, storage, countries and the rules panel can use it; only minHeightFor stayed in editor.ts): the few edits the canvas and the design review make (they change the form


// ===== from src/form/types.ts ===================================================================================

// THE VOCABULARY OF A FORM
// What a question, a rule, a section and a whole form ("template") look like, the answer formats
// (amount, phone, ...), and a few small text helpers used everywhere.

/** The kinds of question a form can have. */
export type Kind =
  | "text"    // one line of text
  | "long"    // a paragraph
  | "date"    // a date (DD/MM/YYYY)
  | "radio"   // pick one option
  | "checks"  // tick any of several options
  | "check"   // a single tick box
  | "select"; // a drop-down list

/** One question on the form. */
export interface Field {
  id: string;            // the key: the field's name in the PDF and in the extracted data, e.g. "applicant_name"
  label: string;         // the wording shown on the form
  dateShow?: boolean;    // a date box: shown as DD Mon, YYYY (the answer is still DD/MM/YYYY)
  was?: { label: string; made?: boolean; on?: boolean; at?: Partial<Spot> }; // studio only: what Show label off hid (the exact wording, whether it made `ask`, the spot's label flags), so On brings it back
  ask?: string;          // the name used in Check form's messages and the QR code's wording when the label does not say it (no label drawn, or only "Name:")
  kind: Kind;
  options?: string[];    // the choices, for radio / checks / select
  half?: boolean;        // half width: two half questions share a row
  required?: boolean;    // always mandatory
  requiredIf?: Rule[];   // mandatory only when another answer matches (any one rule is enough)
  showIf?: Rule[];       // hidden (with its label), not mandatory and cleared, unless one of these holds (a fixed copy's alternative blocks)
  spots?: [number, number][]; // a fixed copy's radio: where each choice sits, [dx, dy] points from the question's spot (down is +)
  line?: boolean;        // a fixed copy: drawn as just a line to write on (no box, no tint), as the old form's boxes are
  activeIf?: Rule[];     // only answerable when one of these holds (default: the requiredIf rules); greyed and locked otherwise
  max?: number;          // the most characters allowed, as on the bank's form
  format?: Format;       // which keys the box accepts, and what a whole answer must look like
  at?: Spot;             // placed by hand in the studio's layout editor (otherwise arranged automatically)
  // The smart forms' layout options (lc-form's form files; the studio's canvas):
  cols?: number;         // how much of the row it takes, out of 12 (12 whole row, 6 half); otherwise from its label and max
  colsOffset?: number;   // flowing forms: 1..11 empty grid columns skipped before this question in its row (omitted when 0)
  align?: "left" | "center" | "right"; // flowing forms: horizontal alignment within its row or cell (omitted when "left")
  newRow?: true;         // flowing forms: starts a new row (set when dragged onto a line between rows; cleared when dragged beside a question)
  box?: number;          // text, long, date, select: the answer box is only this many grid columns wide (at most the question's width)
  beside?: number;       // label beside a box this wide, even when the label is long
  words?: string[];      // filled in by the form: the amount in words, from these questions; read-only
  lines?: string[];      // text: the ids of the questions straight after it that share its box, drawn as one label over one box with a ruled line per question (each stays its own field)
  height?: number;       // paragraph boxes: the whole box this many points tall (default 50)
  // A fixed copy of an old form (every section placed by hand): what the old form did that the studio did not
  captions?: string[];   // a pick-one: the words drawn beside each choice when they differ from the choices ("" = none)
  default?: string | boolean; // filled in when the form opens (and by Reset form); the QR code carries it like any answer
  set?: SetRule[];       // "Fill in with ...": when a condition starts to hold, the answer is set once (the person may change it)
  oneOf?: string[];      // "At least one of": the ids of the questions (this one included) of which one must be answered, once this one is mandatory
  move?: MoveRule;       // the question's boxes sit this far higher while a condition holds (the old form flows a block up when the one before it is hidden)
  // Typing rules (a business user sets these per box): checked key by key as the person types
  with?: string;         // the id of the question that shares this one's limit: this answer and that one together at most `total` characters
  total?: number;        // ... the shared limit (65 for the two lines of a shipment place)
  needs?: string;        // the id of a question that must be answered first: nothing can be typed here while it is blank, and this box is cleared if it is emptied (an amount needs its currency)
  decimals?: number;     // a number: always shown with this many decimals when the person leaves the box
  min?: number;          // the fewest characters (checked when the box is left or Check form is pressed; a blank answer is for `required`)
  swiftSet?: boolean;    // "Enforce SWIFT character set": only A-Z a-z 0-9 space / - ? : ( ) . , ' + (and line breaks in a paragraph box); the refused character is named
  currency?: string;     // "Validate as currency amount": the id of the currency question; the amount has that currency's ISO 4217 decimals (lists.ts CURRENCY_DECIMALS)
  optionsBy?: OptionsBy; // a drop-down: its choices depend on the answer to another question (a cascade)
  look?: Profile;        // this question's overrides of the profile (answer box and tick boxes), by key; absent keys follow the section's, then the form's profile
  row?: number;          // made by src/repeat.ts (never saved): this box is in row `row` of a repeating group; only row 1 draws the column's label
  auto?: boolean;        // made by src/repeat.ts (never saved): the group's row counter, a hidden box that is never drawn in a row or asked
}

/** A drop-down's choices by the answer of a parent question (a drop-down or pick-one): `lists[parent answer]` = the choices. With no answer to the parent, or an answer the table does not
 *  list, the drop-down shows its own `options` (nothing, if it has none). A pick that is not in the new list is cleared when the parent changes. */
export interface OptionsBy { field: string; lists: Record<string, string[]> }
/** Every choice a drop-down can ever offer (its own and all the lists): for the box's width. */
export const allChoicesOf = (f: Pick<Field, "options" | "optionsBy">): string[] => [...new Set([...(f.options ?? []), ...Object.values(f.optionsBy?.lists ?? {}).flat()])];
/** The choices a drop-down offers now, given the answers. */
export function choicesOf(f: Pick<Field, "options" | "optionsBy">, values: Values): string[] {
  const by = f.optionsBy, a = by ? values[by.field] : undefined;
  return by && typeof a === "string" && a !== "" && Object.hasOwn(by.lists, a) ? by.lists[a] : f.options ?? [];
}

/** "Fill in with": set `value` (a tick box: true / false) when one of `when` holds. `blank`: only if the question is still blank.
 *  `from`: the key of another question; the rule then makes this box a locked copy of that question's answer (its tick, for a tick box; blank included) while `when` holds (empty: always), and `value` is unused. When `when` stops holding the box unlocks and keeps the last copy. */
export interface SetRule { when: Rule[]; value: string | boolean; blank?: boolean; from?: string }
/** "Move up": while one of `when` holds the boxes sit `dy` points higher (negative: lower). */
export interface MoveRule { when: Rule[]; dy: number }

/** What a button a section adds can do (lc-form acrobat_js.py BUTTON_JS). */
export const BUTTONS = { "check-form": "Check form", "reset-form": "Reset form", "generate-qr": "Generate QR Code", "print-form": "Print Form" } as const;
export type ButtonName = keyof typeof BUTTONS;

/** Where a section sits on the page, in PDF points (the studio's layout editor). y is its TOP edge, counted from
 *  the page's bottom; h 0 = as tall as its questions need. */
export interface Frame { page: number; x: number; y: number; w: number; h: number }
/** Where a question sits inside its section: x from the section's left edge, y down from its top edge. h: paragraph
 *  boxes only (the whole question's height). */
export interface Spot { x: number; y: number; w: number; h?: number; lab?: number; after?: boolean; below?: boolean; above?: boolean; left?: boolean } // lab: a fixed copy's label room (points): the box starts after it, on the same line; after: the label room is at the right end and the words sit after the box; below: the words sit under the box, at its right; above: the words sit above the box even when they would fit beside it; left: a marker for the editor's Label position (the words sit beside the box when they fit, else above, as automatic)

/**
 * A condition on another answer: "when FIELD is one of VALUES".
 * A tick box's values are "true" / "false". With `not`, it means "when FIELD is anything else (but not blank)".
 */
export interface Rule { field: string; values: string[]; not?: boolean }

export interface Section {
  title: string;
  fields: Field[];
  showIf?: Rule[];     // a fixed copy: its note (static wording) is hidden unless one of these holds
  move?: MoveRule;     // a fixed copy: its note sits higher while a condition holds
  ellipse?: boolean;   // a fixed copy: the frame is drawn as an ellipse (the old form's S.V. circle), not as a box
  note?: string;       // a paragraph under the heading, e.g. the applicant's declaration
  signoff?: boolean;   // the PDF adds signature, date and company-stamp lines after the questions
  bankOnly?: boolean;  // filled in by the bank: drawn as a shaded "for bank use only" panel
  frame?: Frame;       // placed by hand on the page (otherwise the sections flow down the pages in order)
  cols?: number;       // questions in an even grid of this many columns, labels lined up (otherwise each takes the width it needs)
  width?: "full" | "half"; // smart forms: always the whole width / half the page (otherwise the layout decides)
  span?: number;       // smart forms: this many of the 12 page columns (3..11; 12 is "full", 6 is "half" and is written as those words); sections one after another whose spans add up to 12 or less share a row. Overrides the automatic pairing
  new_page?: boolean;  // smart forms: starts on a new page (spelt as in lc-form's form files)
  min_height?: number; // smart forms: the section's box is at least this many points tall (blank space at the bottom)
  buttons?: ButtonName[]; // smart forms: a row of buttons at its bottom right
  buttonEdits?: Partial<Record<ButtonName, ButtonEdit>>; // studio: position, size, caption and style overrides for section buttons (omitted when unset)
  blocks?: Block[];    // static design blocks (images, headings, dividers, spacers); NOT questions, so they stay out of `fields`
  style?: Style;       // this section's own header colours and spacing (see Style)
  look?: Profile;      // this section's overrides of the form's style profile (its container and answer boxes), by key; absent keys follow the profile
  repeat?: Repeat;     // a repeating group of rows after the section's own questions (see Repeat); src/repeat.ts turns it into ordinary questions before layout and rules
  headed?: number;     // a hand-placed card whose heading is printed as page items (Convert to freeform): the title is kept as the card's name but not drawn, and its note starts this many points under the top
  repeatOf?: RepeatOf; // made by src/repeat.ts (never saved): the group this section's row questions were made from
}

/** A fixed copy's printed words (a heading, a paragraph, a caption): drawn at `frame` (`size` points, `bold`), never a question and never listed
 *  in the Fill step. `showIf` / `move`: the words show with a block and move up with it, as a section's note does. */
export interface TextItem { text: string; frame: Frame & { size?: number; bold?: boolean }; showIf?: Rule[]; move?: MoveRule;
  layer?: number; color?: string; align?: "left" | "center" | "right" } // layer: drawn after this many sections of the list (so lines of later sections lie over it, as they did when the words were a section); absent = on top of all

/** A free-placed item on a page of any form: a rectangle, rounded rectangle, ellipse, straight line or a box of words. `frame` is where it sits (page from 0; x from the left; y the TOP edge counted
 *  from the page's bottom; w, h in points). A line runs from the frame's top-left to its bottom-right corner, or with `flip` from the bottom-left to the top-right. Colours are "#RRGGBB" (never the mandatory red);
 *  no stroke / fill key = the defaults (a 1 pt black outline, no fill; a text box: no outline). The list is the stacking order: later items lie over earlier ones; `behind` puts an item under the form's own drawing (else over it). Read by readShape (layout.ts). */
export type ShapeKind = "rect" | "round" | "ellipse" | "line" | "text" | "logo" | "addbtn"; // addbtn: the "+" of an "Add another" question (Repeat.addBtn names it); its frame is where "+" sits on row 1, and each added copy's "-" sits at the same place under it, same size
export interface PageShape {
  id: string; kind: ShapeKind; frame: Frame;
  r?: number;                                             // a rounded box's corner radius (0..8 pt); absent = as round as the box allows, up to 8
  stroke?: string; sw?: number; fill?: string;            // outline colour and width (0..6 pt; 0 = none), fill colour (none = not filled)
  text?: string; size?: number; color?: string; bold?: boolean; align?: "left" | "center" | "right"; // a text box: its words, size (6..36), colour, weight, alignment
  img?: string; mime?: "image/png" | "image/jpeg"; pw?: number; ph?: number; alt?: string; // a logo item: the picture (its hash in the picture store, as Logo.img), pixel size and description; drawn contained in the frame
  flip?: boolean; behind?: boolean; locked?: boolean; hidden?: boolean; // locked: no moving or resizing in the studio; hidden: not drawn (in the canvas preview and the PDF), still listed
}

/** A static block between a section's questions. `before`: the id of the question it sits above (absent = after the last). */
export type Block = { id: string; before?: string } & (
  | { type: "image"; img: string; mime: "image/png" | "image/jpeg"; pw: number; ph: number; cols?: number; align?: "left" | "center" | "right"; h?: number; alt: string }
  | { type: "heading"; text: string; size?: 10 | 12 | 14 | 18; align?: "left" | "center" | "right"; cols?: number }
  | { type: "divider"; weight?: 0.5 | 1 | 2; cols?: number; align?: "left" | "center" | "right" }
  | { type: "spacer"; h: number });

/** The company logo in the form's header: img is the image's SHA-256 (hex); pw, ph its pixel size; h its height in points. */
export interface Logo { img: string; mime: "image/png" | "image/jpeg"; pw: number; ph: number; h?: number; align?: "left" | "right"; alt: string }

/** A check across two answers (lc-form's FORM["checks"]), each skipped while its answers are blank:
 *  cmp: date a against date b ("@today" = today's date, local, when checked): op ge on or after, gt after, le on or before, lt before;
 *  order: a is not before b (s 0) or strictly after b (s 1); range: a is from lo to hi;
 *  lengths: account a has one of the lengths listed for currency b ("*": any other). */
export type DateOp = "ge" | "gt" | "le" | "lt";
export const DATE_OPS: Record<DateOp, string> = { ge: "on or after", gt: "after", le: "on or before", lt: "before" };
export const TODAY = "@today";
export type Check =
  | { t: "order"; a: string; b: string; s: 0 | 1; m: string }
  | { t: "cmp"; a: string; b: string; op: DateOp; m: string }
  | { t: "range"; a: string; lo: number; hi: number; m: string }
  | { t: "lengths"; a: string; b: string; by: Record<string, number[]>; m: string };

/** How a button (Check form, Reset form, QR buttons, or section buttons) differs from its default: a new caption, move, size, colours, corner radius or hidden. Unset: default. */
export interface ButtonEdit { caption?: string; dx?: number; dy?: number; hide?: boolean; size?: number; w?: number; h?: number; bg?: string; border?: string; color?: string; r?: number } // size: font size in pt (and for header buttons with no w/h, a small soft button on page 1 only)
export interface HeaderButtons { check?: ButtonEdit; reset?: ButtonEdit }
export interface QrButtons { save?: ButtonEdit; generate?: ButtonEdit; print?: ButtonEdit }
/** The rule under the header row: its thickness in points (all pages), a move up or down in points (up is +), or hidden. */
export interface RuleEdit { w?: number; dy?: number; hide?: boolean }
/** The header texts' font sizes in points, when edited (no key: the size lc-form draws: title 14, issuer 9, note 7, code 7). Page 1 only. */
export interface HeaderSizes { title?: number; issuer?: number; note?: number; code?: number }
/** The form's look: sizes and spacing in points, colours as "#RRGGBB". No key: the compact design's own value. A section's own `style` overrides only
 *  bandColor, bandText, sectionPad and questionGap. Mandatory red is not a style: a text or border colour near it is refused. */
export interface Style {
  sectionSize?: number; labelSize?: number; textSize?: number;      // section heading, question label, answer text (6..36)
  sectionGap?: number; questionGap?: number; sectionPad?: number;   // between sections, between a section's questions, inside a section's box (0..60)
  textColor?: string; bandColor?: string; bandText?: string; borderColor?: string;
}
/** STYLE PROFILE (design tokens): the look every section and question of a form follows unless it overrides a key. `preset` names the starting point;
 *  a key given beside it wins over the preset. Absent = Classic grid (the look before profiles). Drawn by profileOf (layout.ts); read by readProfile (storage.ts).
 *  Colours are "#RRGGBB" (never near the mandatory red); sizes in points. A section's or question's `look` is the same shape and overrides only what it names. */
export type PresetName = "classic" | "soft";
/** A form's THEME (`Template.theme`): the whole look in one word, over the form's preset (THEMES in layout.ts). Absent = the form's own profile / preset as before. */
export type ThemeName = "soft-compact" | "classic";
export interface Profile {
  preset?: PresetName;
  secRadius?: number; secFill?: string; secBorder?: string; secBorderW?: number; secShadow?: boolean; // section container: corner radius, fill, border colour and width, a soft drop shadow
  secCard?: boolean;     // the section is a card (a rounded light container drawn from its frame; a hand-placed form draws it only with this on)
  boxRadius?: number; boxBorder?: string; boxBorderW?: number; boxFill?: string; boxHeight?: number;  // answer boxes: corner radius, border colour and width, fill, height (0 = by the answer text). A radius above 0 makes the box ONE rounded entity (a hand-placed form: only when it has a `profile`)
  boxRule?: string;      // the light rules inside a rounded box of several lines
  headBold?: boolean; labelColor?: string; labelBeside?: boolean;                                       // typography: heading weight, label colour, label beside its box (else above it)
  labelSize?: number;    // the question labels' size (6..36 pt; the form's only: it changes the layout; the form's Style labelSize wins)
  textSize?: number;     // a question's own answer text size (6..36; only a question's `look` sets it)
  tickSize?: number; tickBorder?: string;                                                              // tick boxes and pick-ones: size and border colour
}
/** A whole form. */
/** One row of the `payloadKeys` table: the payload key `key` takes the answers of the boxes `from` (one box: its answer as it is, a plain rename; several: joined with a space, blank ones skipped); those boxes leave the payload. A row with no `key` only removes its boxes. */
export interface PayloadKey { key?: string; from: string[] }

/** One row of an attached form's table: its boxes `to` are filled from this form's box `from` (pdfbuild/attach.js reads the table; no row is code). */
export interface AttachRow {
  to: string[];          // the attached form's question keys
  from: string;          // this form's question key the answer is read from
  need?: string[];       // other keys of this form that must be answered too, else the row is blank and open
  lock?: boolean;        // the boxes are read-only while they have a value
  cases?: Record<string, string>; // the answer of `from` picks a text ("{key}" = that key's answer); no match: blank and open
  decimals?: { of: string; zero: string[] }; // an amount: `zero` currencies (answer of key `of`) have no decimals, others 2
}
/** A second form carried in this form's PDF as hidden pages, added and removed by two buttons and filled from this form's answers by `map`. */
export interface Attach {
  form: string;          // the attached smart form's file name ("bill_of_exchange_obc_form.py")
  code: string;          // its name in field names ("BE" -> "BE.currency")
  label: string;         // what messages call it ("Bill of Exchange")
  button?: string;       // the Add button's caption (default "Add <label>")
  removeButton?: string; // the Remove button's caption (default "Remove <label>")
  map: AttachRow[];
}

export interface Template {
  attach?: Attach;       // smart forms: an attached form (see Attach); the lc-form Python file does not carry it
  title: string;
  note: string;          // the instructions under the title
  sections: Section[];
  shapes?: PageShape[];  // free-placed items on the pages (see PageShape): any form
  texts?: TextItem[];    // a fixed copy: its printed words, placed by hand (not sections: they hold no question)
  base?: string;         // an uploaded PDF (base64) whose own fields are filled, instead of drawing a new layout
  design?: "new";        // the LC only: draw it in the new design instead of the bank's own layout
  issuer?: string;       // who issues the form, shown at the top of every page, e.g. "Demo Bank · Trade Services"
  sfCode?: string;      // the form's identity in the QR payload: every code's `data` starts with "sf_code": this (built in, not a table row)
  formCode?: string;     // the form's reference and version, shown in the header and footer, e.g. "Form LC-01 · v1.0"
  pages?: number;        // at least this many pages (the layout editor's empty pages to draw on)
  checks?: Check[];      // smart forms: checks across answers
  qrFormat?: string;     // smart forms: "pipe" = the QR codes hold the old smart form's pipe-delimited records (lc-form's lc_pipe_form.py)
  payloadKeys?: PayloadKey[]; // the QR payload's own key names: one table, applied by one generic piece of the payload script (smartform/payload-keys.ts)
  checkValue?: [string, string]; // a single tick box's answer in the QR payload: [ticked, not ticked], e.g. ["checked", "unchecked"] (default: true, and left out when not ticked)
  pipe?: unknown;        // ... and this is its table of positions, carried as lc-form has it (the studio does not read it)
  file?: string;         // smart forms: the form file's name in lc-form/forms (e.g. "lc_form.py"), for the export
  pdfName?: string;      // smart forms: the PDF's file name when built (the form file's PDF_NAME)
  logo?: Logo;           // smart forms: a logo in the header of every page
  buttons?: HeaderButtons; // the Check form / Reset form buttons, when edited (no key: as lc-form draws them)
  rule?: RuleEdit;       // the rule under the header row, when edited
  sizes?: HeaderSizes;   // the page-1 header texts' font sizes, when edited
  style?: Style;         // sizes, spacing and colours of the whole form, when edited
  theme?: ThemeName;     // the form's theme: "soft-compact" (rounded cards, pill boxes, labels beside) or "classic" (boxed); absent = no theme (the look the form had before themes)
  profile?: Profile;     // the form's style profile (design tokens); absent = the Classic grid preset
  qrBlock?: Frame;       // a fixed copy: the QR codes and their two buttons sit in this block of a page (where the old form has its paper barcodes) instead of a page of their own
  qrButtons?: QrButtons; // studio: overrides for Save and Print / Generate QR Code / Print Form buttons (omitted when unset)
  ring?: { r: number; x?: number; y?: number }; // a fixed copy: a blank or wrong mandatory text, long, date or drop-down box is outlined in red by a rounded read-only box "<id>__ring" (corner radius r, sticking out x / y points beyond the answer boxes; one outline around the whole box of a combined-lines group) instead of a red border; absent = the red border
  quiet?: boolean;       // a fixed copy: no red box on a blank mandatory question until Check form is pressed (as the old form shows it only on Confirm & Print)
  header?: { copy?: string; date?: boolean }; // a fixed copy's page header: a small label under the title block ("ORIGINAL COPY") and the application date box
}

/** An answer: text, the ticked options of a "tick any" question, or a tick box's true / false. */
export type Value = string | string[] | boolean;
/** All the answers of a form, by question id. */
export type Values = Record<string, Value>;

/** One answer read back out of a filled PDF, with its question. */
export interface Row { section: string; id: string; label: string; value: Value; required?: boolean }
export interface Extracted { template?: Template; rows: Row[]; data: Record<string, unknown> }

/**
 * Answer formats.
 *   bad: the keys refused while typing (the same in the studio and in Acrobat)
 *   ok:  what a whole answer must look like
 *   say: what to tell the person when it doesn't
 */
export const FORMATS = {
  number:  { bad: "[^0-9]",      ok: /^\d+$/,                           say: "should be a whole number" },
  amount:  { bad: "[^0-9.,]",    ok: /^\d{1,3}(,?\d{3})*(\.\d{1,2})?$/,  say: "is not an amount" },
  phone:   { bad: "[^0-9+() -]", ok: /^\+?[\d ()-]*\d[\d ()-]*$/,        say: "is not a phone number (digits, spaces, + - ( ) only)" },
  account: { bad: "[^0-9-]",     ok: /^\d[\d-]*\d$|^\d$/,               say: "is not an account number (digits and - only)" },
  // the smart forms' own (lc-form layout.py FORMATS)
  cif:     { bad: "[^0-9]",       ok: /^\d{7}$/,                          say: "should be your 7-digit C.I.F. number" },
  ref12:   { bad: "[^0-9]",       ok: /^\d{12}$/,                         say: "should be a 12-digit reference number (e.g. 553010012345)" },
  fx8:     { bad: "[^0-9]",       ok: /^\d{8}$/,                          say: "should be an 8-digit FX contract number" },
  fx2:     { bad: "[^0-9]",       ok: /^\d{2}$/,                          say: "should be a 2-digit FX contract sequence" },
  // SWIFT BIC: bank 4 letters, country 2 letters, location 2 letters or digits, optional branch 3; typed letters become capitals
  swift:   { bad: "[^A-Za-z0-9]", ok: /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/, say: "is not a valid SWIFT BIC (8 or 11 characters: bank 4 letters, country 2 letters, location 2, optional branch 3)", upper: true },
  letters: { bad: "[^A-Za-z]",    ok: /^[A-Z]+$/,                         say: "should have letters only (A-Z)", upper: true },
  alnum:   { bad: "[^A-Za-z0-9]", ok: /^[A-Z0-9]+$/,                     say: "should have letters and numbers only (A-Z, 0-9)", upper: true },
} as Record<string, { bad: string; ok: RegExp; say: string; upper?: boolean }>;
/** An amount as text with `decimals` decimals and thousands separators ("1234.5", 2 -> "1,234.50"). Text that is not an amount, or has more decimals than allowed, is returned as it is.
 *  The same as lcAmountText in src/smartform/js/document.js. */
export function amountText(text: string, decimals: number): string {
  const plain = text.replace(/,/g, "");
  if (!/^\d+(\.\d*)?$/.test(plain)) return text;
  const [whole, frac = ""] = plain.split(".");
  if (frac.length > decimals) return text;
  const w = whole.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decimals ? `${w}.${frac.padEnd(decimals, "0")}` : w;
}
/** What is wrong with one typed answer, in the words Check form uses ("" when it is fine or blank): the SWIFT character set, the format, the decimals of a currency amount, the fewest characters.
 *  The same checks as `wrong` in src/smartform/js/document.js, so the Fill step and the PDF agree. `values` holds the other answers (the currency). */
export function answerProblem(f: Field, text: string, values: Values): string {
  if (!text) return "";
  if (f.swiftSet && f.kind !== "date") { const bad = swiftRefused(text, f.kind === "long"); if (bad.length) return swiftSay(bad); }
  const format = f.format && FORMATS[f.format];
  if (format && !(f.currency && f.format === "amount") && !format.ok.test(text)) return format.say;
  if (f.currency) {
    if (!/^\d{1,3}(,?\d{3})*(\.\d+)?$/.test(text)) return FORMATS.amount.say;
    const code = String(values[f.currency] ?? ""), dec = decimalsOf(code), dot = text.indexOf(".");
    if (dot >= 0 && text.length - dot - 1 > dec) return dec ? `has too many decimals: ${code || "an amount"} has ${dec}` : `must be a whole amount: ${code} has no decimals`;
  }
  if (f.min && text.length < f.min) return `must have at least ${f.min} characters (now ${text.length})`;
  return "";
}
export type Format = "number" | "amount" | "phone" | "account" | "cif" | "ref12" | "fx8" | "fx2" | "swift" | "letters" | "alnum";

/** "Funny characters": anything the bank's SWIFT messages can't carry (plus # & @ %, used in unit numbers and company names). */
export const BAD_CHARS = "[^A-Za-z0-9 .,\\-/()':?+#&@%\\r\\n]";
/** The same for a form that has Chinese in it: its plain boxes (no SWIFT set, no format) take Chinese too. Written as \u escapes, so a script holding it stays ASCII. */
export const CHINESE_RANGES = "\\u3000-\\u303f\\u3400-\\u4dbf\\u4e00-\\u9fff\\uff00-\\uffef";
export const BAD_CHARS_ZH = BAD_CHARS.replace(/\]$/, CHINESE_RANGES + "]");
/** The SWIFT character set, for a question with "Enforce SWIFT character set" (no # & @ %). Line breaks only in a paragraph box. */
export const SWIFT_BAD = "[^A-Za-z0-9 .,\\-/()':?+\\r\\n]", SWIFT_BAD_ONE_LINE = "[^A-Za-z0-9 .,\\-/()':?+]";
/** The characters of `text` a SWIFT message cannot carry, each once, in order. */
export const swiftRefused = (text: string, multiline: boolean) => [...new Set(text.match(new RegExp(multiline ? SWIFT_BAD : SWIFT_BAD_ONE_LINE, "g")) ?? [])];
/** What to tell the person about a refused character (and the Check form wording). */
export const swiftSay = (chars: string[]) => `${chars.map(c => (c === "\n" || c === "\r" ? "a line break" : `"${c}"`)).join(" ")} ${chars.length > 1 ? "are" : "is"} not allowed: SWIFT messages carry only letters, digits, space and / - ? : ( ) . , ' +`;

/** The names shown for each kind of question in the studio. */
export const KINDS: Record<Kind, string> = {
  text: "Text", long: "Paragraph", date: "Date", radio: "Pick one", checks: "Tick any", check: "Tick box", select: "Drop-down",
};
export const hasOptions = (k: Kind) => k === "radio" || k === "checks" || k === "select";

// ponytail: standard fonts only cover Latin-1. Embed a Unicode font (pdf-lib + fontkit) if names in other scripts matter.
const PLAIN: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "..." };
/** Text the PDF's standard font can draw: curly quotes and dashes become plain ones, anything else unknown becomes "?". */
export const safe = (s: string) => s.replace(/[^\n\x20-\x7e\xa0-\xff€]/g, c => PLAIN[c] ?? "?");

/** The PDF field name of option i of a "tick any" question: bencert_sent_by__0, bencert_sent_by__1, ... */
export const subId = (id: string, i: number) => `${id}__${i}`;

/** A safe field key from any text: "Applicant Name & Co" becomes "applicant_name_and_co". */
export const slug = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "field";


// ===== from src/form/rules.ts ===================================================================================

// THE RULES: "is this question mandatory right now?" and "does this question apply right now?"
// Used everywhere the form's rules matter: the PDF builder, the studio's on-screen form and the Trade Ops workbench.
// (Inside the PDF, Acrobat runs the same logic in JavaScript: see acrobat-script.ts.)

/** Does this rule hold, given the answers so far? */
const holds = (answers: Values) => (rule: Rule) => {
  const answer = answers[rule.field];
  const hit = Array.isArray(answer)
    ? answer.some(option => rule.values.includes(option))   // "tick any": one of the ticked options matches
    : rule.values.includes(String(answer ?? ""));           // anything else: the answer itself matches
  if (rule.not) return !hit && answer !== undefined && answer !== ""; // "anything else, but answered"
  return hit;
};

/** Mandatory now: always mandatory, or one of its "mandatory when" rules holds. */
export const isRequired = (f: Field, answers: Values) => !!f.required || !!f.requiredIf?.some(holds(answers));

/** The rules that switch a question on. E.g. the boxes under "Bill of lading" are only answerable once it is ticked. */
export const activeRules = (f: Field) => f.activeIf ?? (f.requiredIf ?? []).filter(rule => !rule.not);

/** Applies now: it has no switching rules, or one of them holds. */
export const isActive = (f: Field, answers: Values) => {
  const rules = activeRules(f);
  return !rules.length || rules.some(holds(answers));
};


// ===== from src/repeat.ts (types) ===============================================================================

/** A repeating line ("Customer can add more rows"): the section's own questions `cols` (their ids, in the section's order) are row 1; AcroForm cannot add rows to a page, so `max` rows are drawn and the ones past `min`
 *  are hidden until "+ Add row" is pressed. src/repeat.ts makes row r's question from column c with the id `<c>` (row 1: the question itself, so its answers and QR key stay) or `<c>_<r>` (the QR code's keys:
 *  key, key_2 ...), and a hidden counter `<id>_rows` (the number of rows shown). The QR code carries the shown rows' keys and `<id>_rows`. */
export interface Repeat { id: string; label: string; cols: string[]; min: number; max: number; add?: string; remove?: string; step?: number; addBtn?: string; another?: boolean } // step: a hand-placed group's row spacing in points (default ROW_STEP; Convert to freeform keeps the flowing table's)
/** A group as expandRepeat resolves it (made, never saved): the column questions themselves, where a flowing section draws the table (after this many of the section's other questions), and where the
 *  buttons sit in a hand-placed one (x from the section's left edge). */
export interface RepeatOf extends Omit<Repeat, "cols"> { cols: Field[]; before: number; bx: number; item?: boolean } // item: the "+" is a page item (Repeat.addBtn exists in Template.shapes), not drawn under the rows
export const REPEAT_MAX = 20, REPEAT_COLS = 8, REPEAT_KINDS: Kind[] = ["text", "date", "select"], REPEAT_CAPTION_MAX = 8;


// ===== from src/canvas/lines.ts =================================================================================

// Questions combined into one box with lines: the first question's `lines` lists the ids of the questions after it (each stays its own field).

/** The most questions in one box (the first one and 7 more). */
export const LINES_MAX = 8;
const plain = (f: Field | undefined) => !!f && f.kind === "text" && !f.lines?.length;

/** The ids `fields[i].lines` names, when they really are the questions straight after it (one-line text, not combined themselves); otherwise none. */
export function validLines(fields: Field[], i: number): string[] {
  const f = fields[i], want = f?.lines;
  if (!f || f.kind !== "text" || !Array.isArray(want) || !want.length || want.length >= LINES_MAX) return [];
  return want.every((id, k) => fields[i + 1 + k]?.id === id && plain(fields[i + 1 + k])) ? [...want] : [];
}
/** The ids of the questions that are a later line of another question's box. */
export function followerIds(fields: Field[]): Set<string> {
  return new Set(fields.flatMap((_, i) => validLines(fields, i)));
}
/** A question and the questions that share its box with lines (it alone when it heads none): they select, move, resize, copy and delete together. */
export function boxGroup(t: Template, id: string): Field[] {
  const at = locate(t, id);
  if (!at) return [];
  const fields = t.sections[at.si].fields;
  return [at.field, ...validLines(fields, at.qi).map(i => fields.find(x => x.id === i)!)];
}
/** The place to insert a new question at index `qi` without landing between a box's lines: `qi`, moved past the lines of the box it falls inside (the lines belong to the question above them). */
export function outsideLines(fields: Field[], qi: number): number {
  const later = followerIds(fields);
  while (qi < fields.length && later.has(fields[qi].id)) qi++;
  return qi;
}
/** What "Combine into one box with lines" would take after fields[i]: the "(line N)" questions right after it, else the next question when it is a one-line text with the same width and box. */
export function lineRun(fields: Field[], i: number): string[] {
  const f = fields[i];
  if (!plain(f) || followerIds(fields).has(f.id)) return [];
  const like = (g: Field | undefined) => plain(g) && g!.cols === f.cols && g!.box === f.box;
  const out: string[] = [];
  for (let j = i + 1; j < fields.length && out.length < LINES_MAX - 1 && like(fields[j]) && /\(line \d+\)\s*$/i.test(fields[j].label); j++) out.push(fields[j].id);
  if (!out.length && like(fields[i + 1])) out.push(fields[i + 1].id);
  return out;
}
/** The first question of the box `id` is in: itself, or the question it is a later line of. */
export function leadOf(fields: Field[], id: string): number {
  const i = fields.findIndex((_, k) => validLines(fields, k).includes(id));
  return i >= 0 ? i : fields.findIndex(f => f.id === id);
}
const LINE_PITCH = 10; // a hand-placed line is this many points under the one above it (layout.ts BOXH)
const pitchOf = (fields: Field[], i: number) => { const a = fields[i].at, b = validLines(fields, i).length ? fields[i + 1].at : undefined; return a && b && b.y > a.y ? b.y - a.y : LINE_PITCH; };
/** Joining the box of `id` with the one under it ("below") or over it ("above"): positions of the upper and lower box's first questions, when both are text boxes next to each other in the list,
 *  the lines fit in one box, and (hand-placed) they are stacked: same left edge and width within 3 pt, the lower right under the upper. */
export function joinWith(fields: Field[], id: string, dir: "below" | "above"): { upper: number; lower: number } | undefined {
  const i = leadOf(fields, id), later = followerIds(fields), n = (k: number) => 1 + validLines(fields, k).length;
  if (i < 0) return undefined;
  let upper = i, lower = i + n(i);
  if (dir === "above") { lower = i; upper = i - 1; while (upper >= 0 && later.has(fields[upper].id)) upper--; }
  const U = fields[upper], L = fields[lower];
  if (upper < 0 || U?.kind !== "text" || L?.kind !== "text" || later.has(L.id) || upper + n(upper) !== lower || n(upper) + n(lower) > LINES_MAX) return undefined;
  if (U.at || L.at) {
    const last = fields[lower - 1];
    const ok = U.at && L.at && last.at && Math.abs(U.at.x - L.at.x) <= 3 && Math.abs(U.at.w - L.at.w) <= 3 && L.at.y >= last.at.y && L.at.y - last.at.y <= 2 * LINE_PITCH;
    return ok ? { upper, lower } : undefined;
  }
  return U.cols === L.cols && U.box === L.box ? { upper, lower } : undefined;
}
/** Makes the two boxes one: the upper question heads the lines of both (every key, rule and answer stays); hand-placed, the lower lines move up under the upper ones. */
export function joinBoxes(fields: Field[], upper: number, lower: number) {
  const U = fields[upper], L = fields[lower], pitch = pitchOf(fields, upper), ids = [...validLines(fields, upper), L.id, ...validLines(fields, lower)];
  delete L.lines;
  U.lines = ids;
  if (U.at) ids.forEach((id, k) => { const f = fields.find(x => x.id === id)!; f.at = { ...f.at, x: U.at!.x, w: U.at!.w, lab: U.at!.lab, y: U.at!.y + (k + 1) * pitch }; });
}
/** Gives the box headed by `id` `n` lines (1..8): a new line is a new question after the last line with the next free key (name_2, name_3, ...); fewer drops the last lines (the caller asks first, see lineLoss). */
function setLineCountPlain(t: Template, id: string, n: number) {
  const at = locate(t, id);
  if (!at) return;
  const fields = t.sections[at.si].fields, i = leadOf(fields, id), lead = fields[i], pitch = pitchOf(fields, i);
  if (lead?.kind !== "text") return;
  n = Math.max(1, Math.min(LINES_MAX, n));
  let have = validLines(fields, i);
  while (have.length + 1 > n) { removeField(t, have[have.length - 1]); have = have.slice(0, -1); }
  while (have.length + 1 < n) {
    const base = lead.id.replace(/_\d+$/, ""), taken = new Set(allFields(t).map(f => f.id));
    let k = 2; while (taken.has(`${base}_${k}`) || uniqueId(t, `${base}_${k}`) !== slug(`${base}_${k}`)) k++;
    const nf: Field = { id: `${base}_${k}`, label: "", kind: "text" };
    for (const key of ["max", "line", "cols", "box", "half", "swiftSet", "format"] as const) if (lead[key] !== undefined) (nf as unknown as Record<string, unknown>)[key] = lead[key];
    if (lead.ask) nf.ask = `${lead.ask.replace(/ \(line \d+\)$/, "")} (line ${have.length + 2})`;
    if (lead.at) nf.at = { x: lead.at.x, w: lead.at.w, lab: lead.at.lab, y: lead.at.y + (have.length + 1) * pitch };
    fields.splice(i + 1 + have.length, 0, nf);
    have = [...have, nf.id];
  }
  if (have.length) lead.lines = have; else delete lead.lines;
}
/** setLineCountPlain, and on a form placed by hand it makes room: what lies under the box (questions, printed words and shapes of its section) moves down (or back up) by the lines added (or taken back), and the card
 *  grows (`grow`, which may warn about a neighbour) or shrinks with it. */
export function setLineCount(f: Template, id: string, to: number, grow: (f: Template, s: Section, bottom: number) => void = () => {}) {
  const at = locate(f, id), s = at && f.sections[at.si];
  if (!s) return;
  const i = leadOf(s.fields, id), lead = s.fields[i], a = s.frame;
  if (!a || !lead?.at || lead.kind !== "text") return setLineCountPlain(f, id, to);
  const run = [lead.id, ...validLines(s.fields, i)], last = Math.max(...run.map(x => s.fields.find(q => q.id === x)?.at?.y ?? 0)), pitch = pitchOf(s.fields, i);
  const below = s.fields.filter(q => q.at && !run.includes(q.id) && q.at.y > last + 1);
  const theirs = (x: { frame: Frame }) => f.sections.some(o => o !== s && o.frame && o.frame.page === x.frame.page && x.frame.x >= o.frame.x - 1 && x.frame.x < o.frame.x + o.frame.w && x.frame.y <= o.frame.y && x.frame.y > o.frame.y - o.frame.h); // a header or badge inside another card is that card's, even once this one has grown over it
  const words = [...(f.texts ?? []), ...(f.shapes ?? [])].filter(x => x.frame.page === a.page && x.frame.x >= a.x - 1 && x.frame.x < a.x + a.w && x.frame.y > a.y - a.h && !theirs(x) && a.y - x.frame.y > last + 1);
  setLineCountPlain(f, id, to);
  const dy = (validLines(s.fields, leadOf(s.fields, id)).length + 1 - run.length) * pitch;
  for (const q of below) q.at!.y = Math.round((q.at!.y + dy) * 2) / 2;
  for (const x of words) x.frame.y -= dy;
  if (dy > 0) grow(f, s, a.h + dy);
  else if (dy < 0) a.h = Math.max(a.h + dy, Math.ceil(Math.max(0, ...s.fields.map(q => (q.at ? q.at.y + (q.at.h ?? 10) + 4 : 0)))));
}
/** What dropping the last line of the box of `id` would also lose (its rules, rules of others on it, a fill-in, a check); empty = nothing. */
export function lineLoss(t: Template, id: string): string[] {
  const at = locate(t, id);
  if (!at) return [];
  const fields = t.sections[at.si].fields, f = fields.find(x => x.id === validLines(fields, leadOf(fields, id)).at(-1));
  if (!f) return [];
  return [...(rulesOf(f).length ? ["its rules"] : []), ...(dependents(t, f.id).length ? ["rules of other questions"] : []), ...(f.default !== undefined || f.set?.length ? ["its fill-in"] : []), ...((t.checks ?? []).some(c => c.a === f.id || ("b" in c && c.b === f.id)) ? ["a check"] : [])];
}


// ===== from src/canvas/edit.ts ==================================================================================

// CHANGING A FORM: the few edits the canvas and the design review make (they change the form in place).

/** Where a question is: section index si, position qi. */
export function locate(t: Template, id: string) {
  for (let si = 0; si < t.sections.length; si++) {
    const qi = t.sections[si].fields.findIndex(f => f.id === id);
    if (qi >= 0) return { si, qi, field: t.sections[si].fields[qi] };
  }
  return undefined;
}

export const allFields = (t: Template) => t.sections.flatMap(s => s.fields);
export const rulesOf = (f: Field): Rule[] => [...(f.requiredIf ?? []), ...(f.activeIf ?? [])];
/** The questions whose rules depend on this one. */
export const dependents = (t: Template, id: string) => allFields(t).filter(f => rulesOf(f).some(r => r.field === id));

/** Would `id` depending on `on` make a loop? True when `on` is `id` itself, or already depends on `id` (through any chain of rules). */
export function wouldCycle(t: Template, id: string, on: string) {
  const byId = new Map(allFields(t).map(f => [f.id, f])), seen = new Set<string>(), todo = [on];
  while (todo.length) {
    const x = todo.pop()!;
    if (x === id) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    for (const r of rulesOf(byId.get(x) ?? { id: x, label: "", kind: "text" })) todo.push(r.field);
  }
  return false;
}

/** A key no other question has: "applicant_name", then "applicant_name_2", ... */
export function uniqueId(t: Template, base: string, self?: Field) {
  const taken = new Set([...allFields(t).filter(f => f !== self).map(f => f.id), ...t.sections.flatMap(s => (s.repeat ? rowKeys(s.repeat) : []))]); // (a repeating group's row keys are taken too)
  let id = slug(base), n = 2;
  while (taken.has(id)) id = `${slug(base)}_${n++}`;
  return id;
}

/** Moves a question to section si at position qi (counted before it is taken out). */
export function moveField(t: Template, id: string, si: number, qi: number) {
  const from = locate(t, id);
  if (!from) return;
  const next = t.sections[from.si].fields[from.qi + 1]?.id; // blocks above the question stay with their place: they now sit above the next one
  for (const b of t.sections[from.si].blocks ?? []) if (b.before === id) b.before = next;
  t.sections[from.si].fields.splice(from.qi, 1);
  if (from.si === si && from.qi < qi) qi--;
  t.sections[si].fields.splice(Math.max(0, Math.min(qi, t.sections[si].fields.length)), 0, from.field);
}

/** Changes a question's key, and every rule, check and answer that names it. */
export function renameField(t: Template, field: Field, id: string) {
  const old = field.id;
  field.id = id;
  for (const s of t.sections) for (const b of s.blocks ?? []) if (b.before === old) b.before = id;
  for (const s of t.sections) if (s.repeat) s.repeat.cols = s.repeat.cols.map(c => (c === old ? id : c)); // (a repeating line's question)
  for (const f of allFields(t)) {
    for (const r of rulesOf(f)) if (r.field === old) r.field = id;
    if (f.words) f.words = f.words.map(w => (w === old ? id : w));
    for (const r of f.set ?? []) if (r.from === old) r.from = id;
  }
  for (const c of t.checks ?? []) {
    if (c.a === old) c.a = id;
    if ("b" in c && c.b === old) c.b = id;
  }
}

const pruneRuleList = (rules: Rule[] | undefined, id: string): Rule[] | undefined => {
  if (!rules) return undefined;
  const next = rules.filter(r => r.field !== id);
  return next.length ? next : undefined;
};

/** Cleans every rule, check, lookup, payload, and attach reference pointing at a deleted question id. */
export function cleanupFieldRefs(t: Template, id: string) {
  for (const s of t.sections) {
    if (s.showIf) { s.showIf = pruneRuleList(s.showIf, id); if (!s.showIf) delete s.showIf; }
    if (s.move) { const w = pruneRuleList(s.move.when, id); if (w) s.move.when = w; else delete s.move; }
    for (const f of s.fields) {
      if (f.requiredIf) { f.requiredIf = pruneRuleList(f.requiredIf, id); if (!f.requiredIf) delete f.requiredIf; }
      if (f.activeIf) { f.activeIf = pruneRuleList(f.activeIf, id); if (!f.activeIf && !f.requiredIf) delete f.activeIf; }
      if (f.showIf) { f.showIf = pruneRuleList(f.showIf, id); if (!f.showIf) delete f.showIf; }
      if (f.move) { const w = pruneRuleList(f.move.when, id); if (w) f.move.when = w; else delete f.move; }
      if (f.words) { f.words = f.words.filter(w => w !== id); if (!f.words.length) delete f.words; }
      if (f.lines) { f.lines = f.lines.filter(l => l !== id); if (!f.lines.length) delete f.lines; }
      if (f.currency === id) delete f.currency;
      if (f.needs === id) delete f.needs;
      if (f.with === id) { delete f.with; delete f.total; }
      if (f.optionsBy?.field === id) delete f.optionsBy;
      if (f.oneOf?.includes(id)) { f.oneOf = f.oneOf.filter(x => x !== id); if (f.oneOf.length < 2) delete f.oneOf; }
      if (f.set) {
        f.set = f.set.flatMap(r => {
          if (r.from === id) return [];
          if (!r.when.length) return [r];
          const w = pruneRuleList(r.when, id);
          return w ? [{ ...r, when: w }] : [];
        });
        if (!f.set.length) delete f.set;
      }
    }
  }
  for (const it of t.texts ?? []) {
    if (it.showIf) { it.showIf = pruneRuleList(it.showIf, id); if (!it.showIf) delete it.showIf; }
    if (it.move) { const w = pruneRuleList(it.move.when, id); if (w) it.move.when = w; else delete it.move; }
  }
  if (t.checks) {
    t.checks = t.checks.filter(c => c.a !== id && !("b" in c && c.b === id));
    if (!t.checks.length) delete t.checks;
  }
  if (t.payloadKeys) {
    t.payloadKeys = t.payloadKeys
      .map(pk => ({ ...pk, from: pk.from.filter(k => k !== id) }))
      .filter(pk => pk.from.length > 0);
    if (!t.payloadKeys.length) delete t.payloadKeys;
  }
  if (t.attach?.map) {
    t.attach.map = t.attach.map
      .filter(r => r.from !== id)
      .map(r => (r.need ? { ...r, need: r.need.filter(k => k !== id) } : r));
  }
}

/** Deletes a question, and all rules, checks, and references that named it (they would point at nothing). */
export function removeField(t: Template, id: string) {
  const at = locate(t, id);
  if (!at) return;
  const next = t.sections[at.si].fields[at.qi + 1]?.id;
  for (const b of t.sections[at.si].blocks ?? []) if (b.before === id) b.before = next;
  const prevBtn = t.sections[at.si].repeat?.addBtn;
  t.sections[at.si].fields.splice(at.qi, 1);
  pruneRepeat(t);
  if (prevBtn && !t.sections[at.si].repeat && t.shapes) {
    t.shapes = t.shapes.filter(x => x.id !== prevBtn);
    if (!t.shapes.length) delete t.shapes;
  }
  cleanupFieldRefs(t, id);
}

/** Deletes a section and atomically cleans up every question in it plus any repeat addBtn shape. */
export function removeSection(t: Template, si: number) {
  const sec = t.sections[si];
  if (!sec) return;
  const ids = sec.fields.map(f => f.id);
  const addBtn = sec.repeat?.addBtn;
  t.sections.splice(si, 1);
  for (const id of ids) cleanupFieldRefs(t, id);
  if (addBtn && t.shapes) {
    t.shapes = t.shapes.filter(x => x.id !== addBtn);
    if (!t.shapes.length) delete t.shapes;
  }
}

const allBlocks = (t: Template) => t.sections.flatMap(s => s.blocks ?? []);
/** A key no other block has: "image", then "image_2", ... */
export function uniqueBlockId(t: Template, base: string) {
  const taken = new Set(allBlocks(t).map(b => b.id));
  let id = slug(base), n = 2;
  while (taken.has(id)) id = `${slug(base)}_${n++}`;
  return id;
}

/** Deletes a block. */
export function removeBlock(t: Template, id: string) {
  for (const s of t.sections) if (s.blocks) s.blocks = s.blocks.filter((b: Block) => b.id !== id);
}


/** Copies of questions, each with a fresh key (uniqueId, also among the copies). A rule that names a question copied together with it follows the copy;
 *  a rule that names any other question keeps naming it, and one that names a question the form no longer has is dropped. `map` is old key -> new key. */
export function cloneFields(t: Template, src: Field[]) {
  const made: Field[] = [], map = new Map<string, string>();
  const probe: Template = { ...t, sections: [...t.sections, { title: "", fields: made }] };
  for (const f of src) { const c = structuredClone(f); c.id = uniqueId(probe, f.id); made.push(c); map.set(f.id, c.id); }
  const exists = new Set([...allFields(t), ...made].map(f => f.id));
  for (const c of made) {
    for (const k of ["requiredIf", "activeIf"] as const) {
      if (!c[k]) continue;
      c[k] = c[k]!.map(r => ({ ...r, field: map.get(r.field) ?? r.field })).filter(r => exists.has(r.field));
      if (!c[k]!.length) delete c[k];
    }
    if (c.words) c.words = c.words.map(w => map.get(w) ?? w);
    for (const r of c.set ?? []) if (r.from) r.from = map.get(r.from) ?? r.from;
    if (c.lines) { c.lines = c.lines.map(w => map.get(w)).filter((w): w is string => !!w); if (!c.lines.length) delete c.lines; } // the lines of a copied box are the copies of its lines (none: a plain box)
  }
  return { fields: made, map };
}

/** Copies of sections (with their questions and blocks, all fresh keys). They flow: the hand placement and "start on a new page" are not copied. */
export function cloneSections(t: Template, src: Section[]): Section[] {
  const { fields, map } = cloneFields(t, src.flatMap(s => s.fields));
  const blocks: Block[] = [], probe: Template = { ...t, sections: [...t.sections, { title: "", fields: [], blocks }] };
  let i = 0;
  return src.map(s => {
    const c: Section = { ...structuredClone(s), fields: fields.slice(i, (i += s.fields.length)) };
    delete c.frame; delete c.new_page;
    if (s.blocks) c.blocks = s.blocks.map(b => { const n = { ...structuredClone(b), id: uniqueBlockId(probe, b.id) }; if (b.before) n.before = map.get(b.before) ?? b.before; blocks.push(n); return n; });
    return c;
  });
}

/** A repeating line keeps only questions its section still has (one that was deleted or moved away leaves it); with none left the rule goes. */
export function pruneRepeat(t: Template) {
  for (const s of t.sections) if (s.repeat) { s.repeat.cols = s.repeat.cols.filter(c => s.fields.some(f => f.id === c)); if (!s.repeat.cols.length) delete s.repeat; }
}
