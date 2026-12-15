# SmartForm Studio

Design and edit fillable PDF smart forms in the browser. Fill them in, make QR codes, and export PDFs. Everything runs in the browser. Nothing is sent anywhere.

Live: https://kabuto57.github.io/smartform-studio/

## Run it

You need Node 22 or newer.

```
npm install
npm run dev      # open the URL it prints
npm run build    # type-checks, then builds the site into dist/
```

`npm run dev` and `npm run build` first copy pdf.js's standard fonts into `public/standard_fonts/` (the `predev` and `prebuild` steps in package.json). That folder is git-ignored and is recreated each time, so there is nothing to copy by hand.

## How it fits together

Imports go one way only: a file imports from files above it in this list, never below. A script checks that there is no import cycle among the `src/*.ts` files (see the note below the graph).

```
 index.html
     |  loads
     v
 src/app.ts            (top)  two steps: Design / Fill; form menu; country scope; save and export;
     |                        the columns; opening a form safely; Generate QR Code in the Fill step
     v
 src/editor.ts                DESIGN editor: canvas, pages as SVG, snap guides, the column divider
     v
 src/rules-ui.ts              rules in plain words, IF / THEN view, design review
     v
 src/pdf.ts   src/fill.ts   src/countries.ts   src/storage.ts   src/form-file.ts   src/pdf-read.ts
   (every PDF    (in-browser    (country versions,   (saved versions,   (the form as an     (pdf.js; PDFs with
    written or    engine for      the Versions tab)    pictures, the      lc-form Python      no form fields)
    read)         the scripts)                         smart forms)       file; code pane)
     v
 src/layout.ts                where every box goes on the pages (the layout engine)
     v
 src/model.ts                 the form vocabulary, the rules (required? applies?), in-place edits.
     v                        No PDF code
 src/dom.ts   src/lists.ts    import nothing (helpers, storage prefix NS; drop-down lists)
 (src/samples.ts: sample forms and answers; imports only model.ts and lists.ts)
```

Imports of every `src/*.ts` file (file -> files it imports; `(type)` = types only, erased at build; `(dynamic)` = loaded with `import()` when first needed):

```
app.ts        -> editor, rules-ui, storage, layout, model, dom, samples, form-file, countries, smartform/acrobat-js,
                 pdf (dynamic), fill (dynamic, type), pdf-read (dynamic, type)
editor.ts     -> layout, model, storage, dom, form-file, rules-ui, countries, convert, repeat
convert.ts    -> layout, model, repeat, storage
attach.ts     -> storage, model; fill (dynamic)
rules-ui.ts   -> dom, model, layout, storage
pdf.ts        -> model, layout, storage, samples, smartform/acrobat-js, smartform/payload-keys, smartform/qr-objects
fill.ts       -> layout, storage, pdf, repeat, model (type), fill/gen/buttons, virtual:fill-engine (built from src/smartform/js by scripts/fill-engine-plugin.ts)
countries.ts  -> storage, model, layout, dom, smartform/acrobat-js, pdf (type)
storage.ts    -> layout, model, dom
form-file.ts  -> model, storage, dom
pdf-read.ts   -> model, lists
layout.ts     -> model
samples.ts    -> model, lists
model.ts, dom.ts, lists.ts -> (nothing)
```

Inside the middle row of the diagram the order is: `storage` first, then `pdf`, `countries` and `form-file` (each imports `storage`), then `fill` (imports `pdf`); `pdf-read` imports only `model` and `lists`.

Notes on the diagram, checked against the code:

- `app.ts` chooses the PDF writer. A smart form is written by the smart-form writer in `src/pdf.ts` (`buildFormPdf`). An uploaded PDF template is written by the design writer in the same file (`buildPdf`). Every other form on the canvas (a placed-by-hand form, a Blank form, the sample) is written by the smart-form writer, so every download has Check form, Reset form, Generate QR Code and Print Form. `app.ts` reaches `pdf.ts`, `fill.ts` and `pdf-read.ts` only through `import()`, so none of them is in the first script. `editor.ts` never imports them.
- The Fill step is typed on the form itself: `placeFill` in `app.ts` puts a real input over each answer box of the PDF drawn in the preview (box places from pdf.js, `renderWithWidgets` in `pdf-read.ts`). It uses `src/model.ts` for "required" and "applies now". `src/fill.ts` is used by the Generate QR Code step in `app.ts` to run the form's own scripts. A locked box (read-only, e.g. a mapped or inactive answer) is drawn solid there: disabled inputs and selects have opacity 1, so the PDF's own value does not show through under the typed one (#66).
- `src/countries.ts` holds the country-version logic and the Versions tab (the panel and Compare). The editor and `app.ts` use it.
- No file imports a file above it, so there is no import cycle. Check: a script that lists the static `import` lines of `src/*.ts` and looks for a loop found none (the earlier layout had one loop of six files).
- Every merged file starts with a table of contents and keeps each source file's own top comment as a section header (`// ===== from <old file> =====`), so the old file names in the comments point to a section.

### Where data lives

- Browser storage: `localStorage` keys, and the IndexedDB database `smartform-studio:studio-images`. Every key starts with `smartform-studio:` (the prefix is `NS` in `src/dom.ts`), because other GitHub Pages apps share the same address.
- `countries.json`: country versions of the forms, one entry per country. The `BASE` entry holds changes for every country. A country's entry lists only what differs.
  When Base adds or removes questions, raise the form version (Save as default offers it).
- `src/smartforms.json`: the built-in smart forms (14 forms and the shared lists).
- `src/designs/lc-original.json`: the published design "Original Design but with QR Code" (committed with the project; offered under Designs in the form menu, built site included).
- `local/`: forms for the dev server only (and `local/pack.json`, the note of which team pack is installed: not a form). Every file you put in `local/` stays private (git-ignored). See the last section.

### The QR payload (one complete JSON object per code)

Every QR code of a JSON-QR form is a complete JSON object that parses on its own (the pipe-format form is the exception and is unchanged). Each code carries the whole envelope:

```
{"form": "LC-01", "version": "1.0", "saved": "2026-12-11T10:30", "complete": true, "part": "2/3", "data": {"Applicant_Address_1": "...", ...}}
```

`part` is `i/n`: code i of n, right in every code. A form with a long truncation also has `"truncated": [...]` after `complete` in every code, and an attached form's answers sit beside `data` under their code (e.g. `"BE"`).

- **Packing** (`src/smartform/qr-pack.js`, `lcPackQr`): the pairs of `data` are walked in order. Before a pair is added, the candidate code is serialised and measured (envelope included, UTF-8 bytes, at most 2,300 per code). If it fits, the pair goes in. If not, the code is finished and a new one starts with that pair whole. A pair is never split.
- **A value too long for an empty code** (e.g. a 10,000-character Goods Description) is cut into consecutive pieces, one filling each code, all under the SAME key.
- **Merge rule (for readers):** take the codes in `part` order, copy every key of `data`; **a key that appears in several codes is one split value: its string pieces are joined in code order.**
- The QR structured-append header is not used: a reader that joins the bytes of structured-append codes would hand back several objects stuck together, which no JSON parser accepts. `part` gives the order instead.
- At most 16 codes. Long paragraphs are still shortened first (before packing) when the answers are too long for 16 codes, and listed in `truncated`; if packing then needs more than 16 codes, Generate QR Code says so.
- The packing is applied to the document script (src/smartform/js/document.js) by `src/smartform/qr-objects.ts` and to the Fill step's codes by `generateQr` in `app.ts`. Readers outside this repository (the Trade Ops workbench, lc-form-extras `read_qr.py`) must parse each code on its own and merge by the rule above. Local forms (`pdfbuild/scripts.js`) still make one code with no `part`.

Test: `npm test` (Node's built-in runner, `tests/qr-pack.test.mjs`; no dependency). A change to a validation rule or to `document.js` is proved by `tests/rules.test.mjs` (one test per rule of the Validation test form); a new rule type gets a card in `src/designs/validation-test.json`, its answer in `src/samples.ts` and a test there.

### Repeating rows (issue #38): "+ Add row" and "-" like the old bank forms' repeating subforms

A section can hold a **repeating group** (`Section.repeat`, type `Repeat` in `src/model.ts`): up to 8 columns (Text, Date or Drop-down questions: label, mandatory, format ...), `min` rows (1 or more) shown at the start, `max` rows at most (20), the captions of the two buttons (default `+ Add row` and `-`, 8 characters at most when you change them). The editor's Add panel has a "Repeating table" tile (a card with Description and Quantity, 1 to 5 rows); the selected group's properties edit the rows, the columns and the captions.

- **How it works.** AcroForm cannot add rows to a page, so the PDF draws `max` rows and hides the ones past `min` until "+ Add row" is pressed. `src/repeat.ts` `expandRepeat()` turns the group into ordinary questions **before** `layout()` and `rulesTable()` (a form with no group is returned as it is, so every other form builds byte for byte as before): row r of column `c` is the question `<c>_<r>` (row 1 is `<c>_1`), the rows past `min` have a `showIf` rule on a hidden counter `<group>_rows` (`"1"` .. `"max"`). Required, formats, minimum length, currency decimals and the like apply only to the rows shown; Check form ignores a hidden row (the engine clears and skips a question whose `showIf` does not hold).
- **In the editor** (Design step), each column is one question: click its header or row 1 to select it and edit its label, Properties and Rules & checks; rows 2 and up are copies and are not clickable on their own.
- **Buttons.** Labelled buttons at the LEFT, in the PDF and in the Fill step alike: "+ Add row" (under the table, left edge) shows the next row and says "At most N rows." when there is no room. "-" (a small square button, tooltip "Remove this row") at the START of a row removes THAT row: the later rows' values move up one, the last shown row is cleared and hidden. There is no "-" on the first `min` rows, so one row always stays. The scripts are `src/smartform/js/button-add-row.js` and `button-remove-row.js`, which call `lcRepeatAdd` / `lcRepeatRemove` in `src/smartform/js/repeat.js` (added to the document script only for a form that has a group). `repeatCols()` in `src/repeat.ts` is the one place that says where the columns and buttons sit (the columns start after the room for "-"; a hand-placed group shifts right if its card has no room at the left). The Fill step does the same moves with `addRow` / `removeRow` in `src/repeat.ts`.
- **Look.** A flowed form draws the group as a compact table (a header row of column labels, the rows under it); the rows keep the form's look (square boxes, or rounded ones with a soft profile). Hidden rows leave their room blank (AcroForm cannot reflow): with the soft profile the empty slots show as faint rounded boxes. A section placed by hand draws the table from its frame's top left (below its title); its height is the frame's, or what the rows need when the frame's height is 0. The group is one block: it does not split across pages.
- **QR payload (format change, for readers in other repos).** A form with a group adds, to `data`, the keys `<column>_<n>` of the rows SHOWN (`buyer_name_1`, `buyer_name_2` ...; a blank cell is left out as usual; a hidden row has no key) and `<group>_rows`: the number of rows shown, as a JSON NUMBER (`"buyers_rows": 2`; every other value in `data` is text, a tick is `true`). A reader that does not know a group sees extra flat keys and ignores them; to rebuild the table it reads `<group>_rows` and then `<column>_1 .. <column>_n`. The per-code packing (#20) treats them as any other key. Nothing in lc-form-extras or the Trade Ops workbench was changed.
- **Where it is not.** A stock smart form (lc-form's own forms) cannot get a group: their edits are kept as changes files, which do not carry it. The lc-form Python file export leaves a group out (the file says so in a NOTE line). The Validation test form has three: Buyers (up to 10, as on the old export financing form), Settlement (up to 8) and Rollover (up to 5), as on the Settlement and Rollover form of HK / CN / TW / ID.
- **Not checked in Acrobat / Reader** (read from the script; run only against a stub of Acrobat's document): button show and hide, hidden fields, printing with hidden rows.

### Look: sizes, spacing and colours
The form's `style` (Properties, nothing selected: the Style group) holds section heading, label and answer text sizes (6 to 36 pt), the space between sections, between questions and inside a section (0 to 60 pt), and the text, heading band, heading text and border colours (`#RRGGBB` only). A section's own `style` overrides only its heading colours and spacing. One source: `styleOf()` in `src/layout.ts`, so the canvas, the Fill preview and the PDF agree; no style set means the same output as before. The mandatory red is not a style: a text, border or heading band colour near it is refused. Values are checked by `readStyle()` in `src/storage.ts` wherever they come in (the Style controls, form files via `cleanForm`, country files in `src/countries.ts`); a bad one is ignored and listed in Review. The form title size is the existing header font size. Not styled yet: the colour of the answer boxes (border and fill) and of answers, because lc-form's Acrobat scripts repaint every box black and white as the rules run (changing that means changing those scripts). The lc-form Python file does not carry the look (it is saved in the changes files and in this browser).

**Add another (+ button) (issue #70; forms placed by hand).** On a question, Rules & checks, "+ Add rule" offers **Add another (+ button)**: tick it, set the most copies in all (2 to 10, default 10; the question and up to 9 more). It is the repeating-rows machinery above with ONE column (`Section.repeat` with `cols: [the question]`, `min` 1, `max` 2..10, captions `+` and `-`, and `addBtn`: the id of the "+" item), not a second mechanism: the copies are `<id>_2` ... `<id>_10` in the QR code, the Check form and the PDF, each with the question's own rules (mandatory, length, format); a blank copy that is not mandatory is left out of the payload; `<group>_rows` counts the copies. Saving makes the room (what is under the question moves down 16 points per possible copy and the card grows, as for repeating rows) and adds a page item of kind `addbtn` (`PageShape`, `src/model.ts`) just right of the question (the question gives up width if the card has no room). **The "+" is a selectable page item**: click it on the page to move it, resize it (8 handles), type its place and size in Properties, lock it or delete it like any item; its frame is stored in `Template.shapes`. Each added copy's "-" sits where the "+" is, one row step (16 points) lower per copy, the same size, so moving or resizing the "+" moves every "-" with it. "+" goes at the most (hidden in the PDF by `lcRepeat` in `js/repeat.js`, and not drawn in the Fill step; this applies to repeating tables too: they used to say "At most N rows."). Taking the rule off removes the item and gives the room back. **On a flowing (frame-less) form** the rule is offered too (round 2): `Repeat.another: true` with no `addBtn`; the section draws the question as a one-column table (its label above, then the rows) with the "+" right of row 1 and each copy's "-" right of its row, a fixed 18x14 pt each (`repeatCols` / `repeatBits` in `src/repeat.ts` / `src/layout.ts`; no "+ Add row" row under the table). The layout decides where they sit, so they cannot be moved or resized there (the rule panel says so). The room for all copies is reserved under the question, as for tables. Fill, Check form, the QR code and the PDF script behave the same as on a hand-placed form. The copies of a hand-placed question are generated and have no hit box on the canvas (only row 1 is clickable). If the item is deleted on its own, the group falls back to the table's "+ Add row" button under the rows. A moved card does not take its "+" with it (page items have page positions): move the "+" after the card. The `addbtn` item draws nothing itself; `putShapes()` in `src/layout.ts` makes the real buttons (`__add_<group>`, `__rm_<group>_<n>`, the same names and scripts as repeating rows). Not checked in Acrobat / Reader.

### Page items: rectangles, ellipses, lines and text boxes
Any page of any form (flowing or placed by hand) can carry free items: a rectangle, rounded rectangle, ellipse, straight line or text box (`Template.shapes`, one list; type `PageShape` in `src/model.ts`). Add them from the Add tab, Design group (Rectangle, Ellipse, Line, Text box: click, or drag onto the page); change the kind between rectangle / rounded / ellipse in Properties. Properties: X, Y, width, height (points), outline colour and width (0 to 6 pt), fill colour or none, and for a text box the words, size (6 to 36), colour, bold and alignment. No opacity, rotation or gradients. Move by dragging, resize with the 8 handles (a line has 2 end points), arrow keys nudge 1 pt (Shift: 8); Duplicate, Delete, Copy / Paste, Undo / Redo all work.
Layers: each item draws "Behind the form" or "In front of the form", and the list is the stacking order (Bring forward, Send backward, To front, To back; Alt+Up / Alt+Down). **Lock** stops dragging and resizing in the Studio; **Hide** keeps the item in the list but draws it nowhere (not in Preview, the Fill step or the PDF; in Design it shows as a dashed outline). The Layout tab's "Page items (front first)" list selects any item, hidden or locked, and has Hide and Lock on each row. An item in front of the form covers the questions' clicks where they overlap; an item behind it sits under them (select it in the list).
One source: `shapeDraw()` in `src/layout.ts` turns an item into the same drawing shapes the layout uses (`ellipse` and a rounded `rect` are new kinds); the canvas (`pagesSvg`), the Fill preview and the PDF (`opsOf`, content-stream drawing, no form fields) all draw from `Laid.pages`. A form with no items is laid out and written exactly as before. Items are checked by `readShape()` / `readShapes()` in `src/layout.ts` wherever they come in (the panel, form files via `cleanForm`, country files via `applyChanges`): numbers must be finite and are kept on the page, colours are `#RRGGBB` only and never near the mandatory red (outline, fill and text colour), words are cut at 500 characters, at most 200 items a page (49 pages), at most 50 notes (listed in Review for country files). In a country version the whole list is recorded as `shapes` in the changes file (an empty list removes the base's items). The lc-form Python file does not carry page items (it says so in a comment); lc-form does not draw them.

**The logo item (issue #61; forms placed by hand).** The Image / Logo tile adds the bank logo as a page item of kind `logo` (`img` hash, `mime`, `pw`, `ph`, `alt` on the `PageShape`; the picture is the compact LC's own, put in the picture store by `bankLogo()` in `src/storage.ts`, no new upload path). It selects, drags, locks, hides, copies, deletes, aligns and undoes like any item; only the 4 corner handles resize it and the proportions stay. As many as you like; the picture is drawn contained in its box on the canvas, in Fill and in the PDF, and embedded once per PDF. It has no outline, fill or words (Properties: place, size, description, layer). The header logo (`Template.logo`) is unchanged.

### Selecting several items (issue #55; forms placed by hand only)

On a form placed by hand (for example "LC compact, design A"), Shift+click adds a question, card, printed text, page item or the QR code section to the selection, or takes it out again. Dragging on bare page (outside every card) draws a rectangle and selects what it touches; Shift keeps the current selection too. A card is picked only when the rectangle holds all of it; a card it only crosses gives its questions that the rectangle touches. Esc selects nothing.

With several selected: dragging any one of them moves them all (snapping and the dotted guides use the group's outer box; Alt or Cmd drags freely; a card carries its own questions, so a question inside a selected card is not moved twice; locked items stay put), the arrow keys move all of them 1 pt (Shift: 8), and Delete, Duplicate and Lock act on all of them. Properties shows "N items selected" with just those three. Each of these is one Undo step. Printed text and the QR code section are not duplicated; Copy works on one item at a time. Flowing forms still select one item at a time.

### Resize, align and columns (issue #56; forms placed by hand only)

**Resize.** A card, a paragraph box, printed text and a page item (rectangle, ellipse, text box) have all 8 handles (4 sides, 4 corners); a line has its two end points. Dragging a handle snaps the edges it drags to the other items' edges and the page's and card's column edges, with the same dotted guides as a move (Alt or Cmd drags freely). A question never grows out of its card. A one-line question (text, date, drop-down) has all 8 handles too: its height is `at.h` (none set: 10 pt, the layout's `BOXH`; at least 9 pt, i.e. 7 pt text + 2), drawn in the PDF, the Fill step and the canvas alike, and the answer text sits centred in the box. Tick boxes and pick-ones keep the side handles only (no height).

**Align (2 or more selected; Distribute needs 3).** The group's toolbar has icon buttons (each with a tooltip and an aria-label): Align left / centre / right / top / middle / bottom to the selection's outer box, Distribute horizontally / vertically (equal gaps between the outermost items), Match width / Match height (every item takes the first selected item's size; a one-line question and the QR code section keep their height). Each click is one undo step. Locked items stay put (they still count for the outer box). Only the items on the first item's page are moved.

**Columns.** While you drag or resize, the page's 12 columns show faintly (the grid the sections span: from the margin to the margin, `SECTION_GAP` between) and, when the item is a question, its card's own 12 inside it (the flowing grid's column width, `COLUMN_GAP` 4 pt between); the item's edges snap to column edges as well as to neighbours. Only the guide line being snapped to is drawn dotted. "Show columns", next to "Show all conditions", keeps the columns showing when nothing is dragged. Editor only, never in the PDF; the maths is `columnEdges` and `alignDeltas` in `src/editor.ts` (tested in `tests/align-columns.test.mjs`).

**Drag a question on a flowing form (issue #63).** Dropped on a horizontal line (above or below a row) it starts a row of its own: `Field.newRow` is set on it and on the question after it, and the row packer in `layout.ts` (`flush`) closes the row before any question with `newRow`, so Design, Fill and the PDF agree. Dropped on a vertical line (beside a question) it joins that row and `newRow` is cleared. Forms saved without the flag lay out as before; forms placed by hand are unchanged.

### Attached form: Add / Remove Bill of Exchange inside the OBC form
A form can carry a second form in its own PDF (`Template.attach`, type `Attach` in `src/model.ts`; built-in: the OBC application carries `bill_of_exchange_obc_form.py`, the EBLC application `bill_of_exchange_eblc_form.py`). The attached form's question pages are built with `embedded: true` (no separate QR page, no `BE_qrx` template, and no Check / Reset / QR / Print buttons of their own) as hidden templates (`/Type /Template`) named `BE_0` (and `BE_1`, ... if multi-page); its boxes are `BE.currency` and so on, its scripts are renamed with `scoped()`. Two buttons sit under the last page of questions of the OBC/EBLC form, in the same place, one showing at a time: **Add Bill of Exchange** copies the pages in after the main form's pages, fills them, and jumps to the first BE page; **Remove Bill of Exchange** (asks first) deletes them and clears and unlocks their boxes. Both are on the main form, never on the Bill of Exchange pages: a page cannot be deleted while a button on it is running. Pressing Add again only refreshes the mapped values (never a second copy). Reset form removes the pages too. Check form, Generate QR Code, and the warning before saving or printing also list the Bill of Exchange's blank and wrong answers, only while its pages are in the PDF. There is one QR code and one JSON payload: when the BE pages are absent, the payload is byte-identical to an unattached form; when they are present, `lcPayload` adds `"BE": { ... }` (every non-empty BE answer, by BE key without the `"BE."` prefix), `complete` reflects `lcAttachCheck`, extra QR pages go right after the main form's QR page (before the BE pages), and **Print Form** prints the main form, QR pages, and attached BE pages together in one print job.
Besides `map`, the table names the attached form (`form`, `code`), its messages (`label`) and the two button captions (`button`, `removeButton`). The mapping is ONE table, the form's `attach.map` in `src/smartforms.json` (one row per copy), read by ONE script (`pdfbuild/attach.js`). A row: `to` (the attached form's questions) <- `from` (this form's question); `need` (other questions that must be answered, else the row is blank and open); `lock` (read-only while it has a value); `cases` (the answer of `from` picks a text, `{key}` is that question's answer: Sight -> "Sight", Term -> "{term_days} days {term_days_after}"); `decimals` (an amount: no decimals for the listed currencies, else 2). The EBLC form has its own table for `bill_of_exchange_eblc_form.py` (currency and amount, tenor with Sight / Term / Date, credit issue date -> Dated, credit no., beneficiary name -> both "For" lines, draft / invoice no. -> No.). OBC rows today: currency and amount (locked, both needed; JPY, THB and TRY have no decimals), tenor (locked), drawer name -> both "For" lines, drawee -> "To" line 1, application date -> the bill's date (locked). A new attachment is a new `attach` table on that form, not new script code. Where the table comes from outside, `readAttach()` in `src/pdf.ts` refuses any key that is not a real question of the two forms.
While a mapped box is open the person may type over it; it is written again only when the answer it comes from changes. The main-menu PDF does not carry attachments: in it the OBC entry has no Add button, and the Bill of Exchange is its own menu entry. The lc-form Python file does not carry `attach`. The Fill step shows the same thing on screen (below).
**A design's own supplementary form (Properties of the form, nothing selected, group "Supplementary form").** Pick the form to add (the Bill of Exchange forms; "None" removes it), the name used in messages, the two button captions (plain words: letters, digits, spaces, brackets, hyphens), and the table: one row per copy with the attached form's box(es) it fills, the question of this form it reads, "only when also answered" questions, read-only, an amount (decimals follow a currency question, the zero-decimal currencies listed), and optional texts picked by the answer (`{key}` is another answer of this form). It is `Template.attach`, the same data the OBC / EBLC carry; `readAttach()` (`src/attach.ts`) refuses a key that is not a real question, and Review lists a table it refuses. A design with `attach` builds the same Add / Remove buttons and hidden `BE_0` pages in its PDF (`pdfbuild/attach.js` is not changed; the buttons sit under the last page of questions, not inside a card, and the palette's Action button does not add them). It is not recordable in a changes file (Base / country versions switch the group off). The Validation test form's last card is a working example (EBLC Bill of Exchange: currency, amount, tenor and drawer name from questions of the card).
**Fill step.** A form with `attach` (the OBC / EBLC and any design with one) gets its Add button on the page, drawn from the PDF's own button. Add shows the attached form's pages BELOW the main form (after the QR page, as in the PDF), filled by the map (rows with `lock` are read-only while they give a value; the others can be typed over, and a row is written again only when the answer it reads changes, when a box is left). Its answers are `BE.<key>` in the answers, with the flag `__attached`, so Clear, Fill with sample and any new form drop it. Remove asks, then deletes it. Check form lists its blanks and wrong answers as `Bill of Exchange: <question>` (the PDF's own wording); Generate QR Code refuses while it has any and, while it is added, puts `"BE": {...}` after `"data"` in the payload (not when it is not added). Save filled PDF builds the PDF with the attached pages as real pages (no hidden copy of them: Add pressed again after Remove inside that saved PDF needs the form built without the attached form). The row logic is written twice (TypeScript in `src/attach.ts` for the Fill step, JavaScript in `pdfbuild/attach.js` for Acrobat); `tests/attach.test.mjs` runs both on the same answers.

## File map


Every tracked file: 56 files, 3871.5 KB in total (sizes are the real file sizes divided by 1024; a folder total is added from exact bytes, so it can differ by 0.1 from the sum of the rounded rows). "Needed to run?" means:


- **Yes**: the app will not build or run without it.
- **Build only**: needed for `npm run build` (type-checking), not by the browser.
- **Optional**: the app builds and runs without it. The note says what you lose.

Notes on "Optional":

- `countries.json`: without it there are no published country versions (the country buttons still exist).
- `src/fill/gen/<name>_form.ts`: each one is needed only to fill that one form (and make its QR code). Without it, Fill fails for that form. The build still passes.
- `package-lock.json`: recommended, because it pins exact versions. `npm install` recreates it if missing. The GitHub Pages workflow uses `npm ci`, which needs it.
- `.github/workflows/pages.yml`: only for publishing on GitHub Pages.
- `laptop/*` and `scripts/make-laptop-bundle.mjs`: only for copying the project to a laptop by hand.

Totals by folder:

| Folder | Files | KB |
|---|---:|---:|
| Root | 8 | 84.9 |
| .github/workflows | 1 | 0.6 |
| laptop | 4 | 1066.5 |
| pdfbuild | 2 | 23.9 |
| scripts | 3 | 12.8 |
| src | 19 | 1138.6 |
| src/fill/gen | 16 | 1348.9 |
| src/smartform | 8 | 122.8 |
| tests | 1 | 3.1 |
| **All** | **62** | **3799.4** |

Folders that are tracked but not listed: none. `public/standard_fonts/`, `node_modules/`, `dist/` and any file in `local/` are not in git.

### Root

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `.gitignore` | <0.1 | Keeps node_modules, dist, public/standard_fonts, logs and everything in local/ out of git. | Optional |
| `countries.json` | 0.3 | The country versions of the forms: one entry per country (`BASE`, `SG`, `CN`, `HK`, `ID`, `TW`); each lists only what differs. Save as default writes one entry. | Optional |
| `index.html` | 11.9 | The page: toolbar, steps, panels, help text. Loads src/app.ts. | Yes |
| `package-lock.json` | 51.5 | Exact dependency versions. Recommended. `npm install` recreates it if missing (CI uses `npm ci`, which needs it). | Optional |
| `package.json` | 0.8 | Scripts (dev, laptop, build, test, preview) and the 6 dependencies (pdf-lib, @pdf-lib/fontkit, pdfjs-dist, @types/node, typescript, vite). `@pdf-lib/fontkit` is an alias, `npm:fontkit@2.0.4`: the company npm mirror has no `@pdf-lib/fontkit@1.1.1`, and fontkit 2.0.4 gives byte-identical PDFs (checked). `src/cjk.ts` imports it so both 1.x and 2.x work. | Yes |
| `README.md` | 18.7 | This file. | Optional |
| `tsconfig.json` | 0.5 | TypeScript settings. `npm run build` type-checks with it first. | Build only |
| `vite.config.ts` | 1.1 | Vite settings: relative base, build input, and the Content-Security-Policy added to the built page. | Yes |
| **Root: 8 files** | **84.9** | | |

### .github/workflows/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `pages.yml` | 0.6 | Builds the site and publishes it to GitHub Pages on every push to main. | Optional |
| **.github/workflows: 1 file** | **0.6** | | |

### laptop/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `README.md` | 6.8 | Step-by-step guide for the laptop, with the part list and the checksum (written by `npm run laptop`). | Optional |
| `studio-part-1.txt` | 781.3 | GENERATED. First part of the project as text, for copying by hand. Do not edit. | Optional |
| `studio-part-2.txt` | 258.4 | GENERATED. Second part. Do not edit. | Optional |
| `unpack.py` | 19.9 | Checks the parts, writes the project files, then (with `--run`) runs npm ci, npm run build and starts the Studio on 127.0.0.1:8080. | Optional |
| **laptop: 4 files** | **1066.5** | | |

### local/

No files are tracked here any more: `local/` is only for your own forms (dev server only, git-ignored; see the last section).

### pdfbuild/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `scripts.js` | 16.2 | The eight Acrobat scripts written into every PDF (rules, payload, qr, check-form, before-save, reset-form, generate-qr, print-form), one section each, starting at a `// ==== <name> ====` line. Read by name in src/pdf.ts. | Yes |
| `attach.js` | 7.9 | ONE script for every attached form (a second form carried in a form's PDF as hidden pages): Add copies the pages in and fills them from the table, Remove deletes them, a change in a box the table reads refreshes them, Check form also checks them. All that differs between forms is the table (`attach` in the form, see below); filled in by `buildFormPdf` in src/pdf.ts. | Optional (without it the Add / Remove buttons do nothing) |
| **pdfbuild: 2 files** | **23.9** | | |

### scripts/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `check-script-fill.mjs` | 1.6 | `node scripts/check-script-fill.mjs [folder]`: exits 1 if a question label or title in a form file can break or run inside the exported PDF's script. | Optional |
| `dev-save.ts` | 7.0 | Dev server only (used by vite.config.ts, never in the built site): the `/__studio/save` endpoint behind Save as default and the team pack's Apply. Writes only `local/<name>.json` or one country's entry in `countries.json`, same-origin requests only, keeps the old `local/` file in `local/backup/`. | Optional |
| `make-cjk-fonts.py` | 1.6 | Cuts src/fonts from the official Noto Sans SC / TC files (README, "Chinese text"). | Optional |
| `make-merged-font.py` | 2.5 | Builds ArimoNotoSC.ttf / ArimoNotoTC.ttf (Arimo Latin + the Noto cuts) that the PDFs embed. | Optional |
| `make-laptop-bundle.mjs` | 4.2 | `npm run laptop`: packs every tracked file except laptop/, .github/ and tests/ (not needed to build or run; unpack.py refuses them) into laptop/studio-part-*.txt. | Optional |
| **scripts: 4 files** | **14.4** | | |

### src/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `app.ts` | 73.8 | The app: Design / Fill steps, form menu, country scope, save and export, the Form builder / Code / PDF columns, opening a form safely (dry run), and Generate QR Code in the Fill step (runs the form's script, draws the code on the PDF). | Yes |
| `countries.ts` | 84.3 | Country versions: merges a country's entry into the base forms and works out the changes to record; the country list; reads countries.json and the copies edited in this browser; the Versions tab (its panel and the plain-words Compare); the changes files carry the form's page items as `shapes`. | Yes |
| `cjk.ts` | 4.5 | Chinese in PDFs: loads and packs the merged Arimo + Noto fonts whole (only when a form has Chinese), with an embedded Unicode CMap so Acrobat uses them for typed text; draws Chinese labels and the appearance of every Chinese-capable answer box. | Yes |
| `dom.ts` | 1.1 | Small DOM helpers, file download, and the storage prefix NS ("smartform-studio:"). Its own file because every UI file imports it. | Yes |
| `editor.css` | 44.5 | Styles for the Design canvas, panels, inspector and code pane. | Yes |
| `editor.ts` | 217.5 | The Design editor: add/outline/pages panels, drag and resize, inspector, modes; draws the laid-out form as SVG pages (page items too: handles, Layers list, properties); snap guides; the draggable column divider. (The in-place edits to a form and the one-box-with-lines helpers are in model.ts.) | Yes |
| `attach.ts` | 8.5 | The supplementary (attached) form on the studio's side: `readAttach()` (every key must be a real question, every text plain), the map table row by row (`rowText`, `applyMap`, `lockedIds`: the same words as `pdfbuild/attach.js`), the attached form's questions as `BE.<key>`, and its Check form and payload part by its own engine. | Yes |
| `convert.ts` | 9.6 | Convert to freeform and Auto-tidy (issue #60): `convertToFreeform()` turns a flowing design form into a hand-placed one, `autoTidy()` re-flows one hand-placed card onto its 12 columns. | Yes |
| `fill.ts` | 19.0 | The Fill step's engine: a stand-in for Acrobat's document (doc), the runner of one form's own Acrobat scripts (engine), and the engine for an edited smart form (edited). The scripts are src/fill/gen/*.ts. | Yes |
| `form-file.ts` | 23.2 | Writes a form as an lc-form Python form file, reads one back (so editing the code changes the canvas), and the code pane beside the pages. | Yes |
| `layout.ts` | 93.8 | The layout engine: where every section, question and box goes on the pages, the form's look (sizes, spacing, colours), and the page items (rectangles, ellipses, lines, text boxes): their checks (`readShapes`) and drawing (`shapeDraw`). | Yes |
| `lists.ts` | 4.5 | Standard drop-down lists: currency codes and country names. | Yes |
| `fonts/` | 6,000 | ArimoNotoSC.ttf, ArimoNotoTC.ttf (merged: Arimo Latin + the Noto Chinese cut, built by `scripts/make-merged-font.py`; these are the ones embedded), NotoSans{SC,TC}-Subset.ttf (the cut, input of that script) and the licences OFL.txt (Noto) and OFL-Arimo.txt (Arimo), both SIL OFL 1.1. | Yes (only for a form with Chinese) |
| `metrics.json` | 25.9 | Helvetica/Arial character widths, used by layout.ts to measure text; page text is drawn in Arial (not embedded). | Yes |
| `model.ts` | 30.2 | The form model: question, rule, section, template, page items (`PageShape`), answer formats, text helpers, "is this question required / does it apply right now?", and the in-place edits to a form (find, move, rename, remove, copy) with the one-box-with-lines helpers. No PDF code, no drawing. | Yes |
| `repeat.ts` | 3.9 | Repeating rows ("+" / "-"): turns a section's `repeat` group into ordinary questions with a hidden row counter before layout and rules (`expandRepeat`), the id and geometry rules, and the add / remove moves of the Fill step. | Yes |
| `pack.ts` | 35.9 | The team pack: exports the Local forms and the country files as one `smartform-pack-v<N>.json`, reads a teammate's pack as untrusted (size, depth, names, every form, country and picture checked before anything is shown), shows what would change, and installs it through the dev save endpoint (or browser storage only in the built site). Restore previous pack. | Yes |
| `pdf-read.ts` | 15.9 | Reads PDFs with no form fields (pdf.js): text, label/value pairs, blanks. Loaded only when needed. | Yes |
| `pdf.ts` | 142.4 | Every PDF the studio writes or reads (pdf-lib): the design PDF, the smart forms' PDFs with their Acrobat scripts, the main-menu PDF, the page look, dates, red frames, reading a filled PDF back, uploads. | Yes |
| `rules-ui.ts` | 53.8 | Rules in plain words (Optional / Always required / Only if, the IF / THEN cards), grouping rules by the deciding question, and the design review. | Yes |
| `samples.ts` | 28.2 | The hand-built Documentary Credit application form and the guarantee sample, with believable sample answers ("Fill with sample"). | Yes |
| `smartforms.json` | 205.1 | DATA. The 14 built-in smart forms and the shared lists (currencies, countries). Paste whole. | Yes |
| `storage.ts` | 32.9 | What the studio keeps: saved versions (the list), uploaded pictures (by hash, in memory and IndexedDB), the built-in smart forms (and whether a form is still one of them) and the dev-only Local forms, and making a form from outside safe to open (page items included). | Yes |
| `styles.css` | 23.9 | Styles for the page, toolbar, panels and Fill step. | Yes |
| **src: 19 files** | **1138.6** | | |

### src/fill/gen/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `bg_amendment_form.ts` | 79.7 | Acrobat scripts for Amendment to Banker's Guarantee. Owned by this repository: edit it here. | Optional |
| `bg_form.ts` | 92.4 | Acrobat scripts for Banker's Guarantee Application. Owned by this repository: edit it here. | Optional |
| `bill_of_exchange_eblc_form.ts` | 70.6 | Acrobat scripts for Bill of Exchange (Export Documentary Credit). Owned by this repository: edit it here. | Optional |
| `bill_of_exchange_form.ts` | 70.6 | Acrobat scripts for Bill of Exchange (Generic). Owned by this repository: edit it here. | Optional |
| `bill_of_exchange_obc_form.ts` | 70.1 | Acrobat scripts for Bill of Exchange (Export Documentary Collection). Owned by this repository: edit it here. | Optional |
| `buttons.ts` | 22.0 | Scripts of the buttons (Check form, Generate QR Code, ...) shared by the stock forms. Owned by this repository: edit it here. | Yes |
| `eblc_form.ts` | 98.0 | Acrobat scripts for Handling / Financing of Documents under Export Documentary Credit. Owned by this repository: edit it here. | Optional |
| `export_financing_form.ts` | 86.7 | Acrobat scripts for Application for Export Financing. Owned by this repository: edit it here. | Optional |
| `import_financing_form.ts` | 96.0 | Acrobat scripts for Import Financing. Owned by this repository: edit it here. | Optional |
| `lc_amendment_form.ts` | 78.0 | Acrobat scripts for Amendment to Original Documentary Credit. Owned by this repository: edit it here. | Optional |
| `lc_form.ts` | 111.1 | Acrobat scripts for Irrevocable Documentary Credit Application. Owned by this repository: edit it here. | Optional |
| `lc_pipe_form.ts` | 133.6 | Acrobat scripts for the same application with the pipe-delimited QR code. Owned by this repository: edit it here. | Optional |
| `obc_form.ts` | 94.0 | Acrobat scripts for Export Documentary Collection application. Owned by this repository: edit it here. | Optional |
| `sblc_amendment_form.ts` | 79.7 | Acrobat scripts for Amendment to Standby Letter of Credit. Owned by this repository: edit it here. | Optional |
| `sblc_form.ts` | 84.5 | Acrobat scripts for Standby Letter of Credit Application. Owned by this repository: edit it here. | Optional |
| **src/fill/gen: 16 files** | **1348.9** | | |

### src/smartform/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `acrobat-js.ts` | 2.5 | Imports the Acrobat scripts (`src/smartform/js/*.js`, plain JavaScript, the source) as text, and the constants that go with them. Owned by this repository. | Yes |
| `repeat.ts` | 2.6 | Repeating rows' pieces for the PDF's scripts: the library (`js/repeat.js`) added to the document script of a form that has a group, the line after Reset form, and the payload's row counts as numbers. | Yes |
| `own-look.ts` | 1.5 | Patches the document script (applied only to a form with a square box that has its own colours) so `paintActive` puts the box's own border, thickness and fill back after a red or grey state. | Yes |
| `payload-keys.ts` | 1.5 | Applies a form's `payloadKeys` table (the payload's own key names, e.g. the LC original design's master-list key for every answer: a one-box row renames an answer, a several-box row joins them, a row `{key, value, from: []}` is a constant) to the QR payload script. The payload carries no question wording (`labels`) for any form. | Yes |
| `payload-rename.js` | 1.1 | Plain JavaScript (`lcPayloadKeys`): applies the `payloadKeys` table to the payload's `data`. Written into the PDF's payload script and called by the Fill step. | Yes |
| `payload-rename.d.ts` | 0.2 | Types for payload-rename.js. | Build only |
| `payload-checks.js` | 0.6 | Plain JavaScript (`lcPayloadChecks`): applies the form-level `checkValue` setting, `[ticked, not ticked]` (e.g. `["checked", "unchecked"]`), to the payload's `data`: every single tick box is the first word when ticked and the second when not (a value already the first word stays). Default (no `checkValue`): a ticked box is `true` and an unticked one is left out of the payload. Written into the PDF's payload script. | Yes |
| `qr-objects.ts` | 1.9 | Swaps lc-form's byte-slicing of the QR text for `lcPackQr` in the document script of every JSON-QR form (not the pipe form). | Yes |
| `qr-pack.js` | 4.1 | Plain JavaScript (`lcPackQr`): packs the payload into one complete JSON object per QR code (see "The QR payload"). Written into the PDF script, called by the Fill step, run by the unit test. | Yes |
| `qr-pack.d.ts` | 0.1 | Types for qr-pack.js. | Build only |
| **src/smartform: 9 files** | **123.4** | | |

### tests/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `qr-pack.test.mjs` | 3.1 | `npm test`: a payload with a 10,000-character Goods Description is packed into several codes; each parses on its own, is within capacity, and the codes merge back to the answers. | Optional |
| `chinese.test.mjs` | 5 | `npm test`: Chinese on the Validation test form: labels never become "?", fonts embedded and the PDF small, answer boxes take Chinese except the SWIFT / number ones, scripts ASCII, typed Chinese in the QR payload. | Optional |
| `align-columns.test.mjs` | 2.5 | `npm test`: Align / Distribute maths (to the outer box, equal gaps, locked items stay put) and the page's and a card's 12 column edges that dragging and resizing snap to. | Yes |
| `theme.test.mjs` | 5 | `npm test`: the form theme (absent = no theme, classic = absent, soft-compact values, the question's own look wins, `cleanForm` keeps / drops it) and the Acrobat own-colours patch (applied only to a form with such a box; refuses a changed `document.js`). |
| `golden-layout.test.mjs` | 6 | `npm test`: builds every form (14 SmartForms + 2 designs) and compares hashes of its layout, PDF page content, widgets and scripts/stored form with `tests/golden/<form>.json`. A mismatch names the form and the part. | Optional |
| `rules.test.mjs` | 25 | `npm test`: runs every card of `src/designs/validation-test.json` (and range / lengths / the date checks against today, tried on its questions) through the Fill engine, i.e. the same `document.js` as the PDF: a wrong or blank answer is reported by Check form under the right question, a right one clears it, and `requiredIf` / `showIf` / `activeIf` / `set` / `optionsBy` / checks across answers hide, lock, clear and fill as described above, also when only the changed box's rules re-run (the PDF's own event path). The stock forms' copies of the SWIFT BIC pattern are compared with the model's. Not covered: the typing refusals, "needs", the shared limit, the alert on leaving a box and the shown decimals (they are the PDF's keystroke / blur scripts), and anything only Acrobat itself does. | Optional |
| `variants.test.mjs` | 2.5 | `npm test`: a question's own fill, border colour, corner radius and font size reach the laid-out page (hand-placed square and rounded, flowing); a blank mandatory box stays red; a question's own label placement moves only its label. | Optional |
| `attach.test.mjs` | 7 | `npm test`: the Validation test PDF has the hidden `BE_0` page and the Add / Remove buttons; added (Fill) the pages are real and filled; Add pre-fills and locks; the payload has `"BE"` only while added; every map row (OBC, EBLC, the design) gives the same text as `pdfbuild/attach.js`; `readAttach` refuses a bad key. | Optional |
| `convert.test.mjs` | 3.5 | `npm test`: converts `src/designs/validation-test.json` to freeform: every question's id, rules, options, defaults and repeat config identical; Check form on the sample answers still passes and the QR payload keys are the same; each widget within 1 pt (rows past the first of a repeating group listed); refusals; Auto-tidy puts moved fields back on the 12 columns. | Optional |
| `golden/*.json` | 5 | The committed snapshots. | Optional |
| **tests: 6 files** | **47** | | |


## Chinese text

Simplified (简体) and Traditional (繁體) Chinese work in a form's titles, notes and labels, and in the answers a customer types in Acrobat. Today the Validation test form's card "中文 / Chinese" shows it; any form that has Chinese in it behaves the same way.

- **Page text.** Latin text is Arial (not embedded: Arial cannot be shipped; its widths are Helvetica's, so nothing moves). Chinese is drawn with Noto Sans SC or TC, embedded and **subset per exported PDF** (pdf-lib + `@pdf-lib/fontkit`), so a PDF only carries the glyphs it shows (Chinese adds about 20 KB to the Validation test form's PDF). A text uses the Simplified font unless it holds a character only the Traditional font has. A mixed label ("Applicant name 申请人") is drawn in runs. Bold Chinese is the Regular weight with a thin outline. A form with no Chinese embeds no font and its PDF is as before.
- **Layout.** `safe()` keeps Chinese (anything else outside Latin-1 is still "?"). A Chinese character is one em wide, so layout needs no font file; Chinese wraps between any two characters.
- **Answer boxes.** A plain text or paragraph box of a form with Chinese (no SWIFT set, no format) accepts Chinese: its keystroke script, Check form and the Fill step's engine all allow it, and answers are stored as UTF-16 text strings. On a form with Chinese, every Chinese-capable box's `/DA` is `/ANC 0 Tf 0 g` (`/ANT` when the box's own question or answer holds a character only Traditional has): ANC / ANT are the merged fonts, Arimo's Latin (Arial's metrics) plus Noto Sans SC / TC, with Arimo's line metrics, so one box takes English, Chinese and a mix on one line, English looks like Arial, the text sits centred, and the customer needs no Asian font pack. Tested in Acrobat (#65): it uses the embedded font for typed text because it is embedded whole as Type0 with an embedded Unicode CMap as `/Encoding` (2-byte UCS-2 code to glyph), an untagged `BaseFont`, Nonsymbolic flags and a ToUnicode map (an Identity-H, Symbolic, randomly tagged embed was replaced by a system font). A pre-filled box's saved appearance is drawn in the same font, auto size (12 pt in a 16 pt field), centred on Arimo's ascent and descent. The same fonts draw the Chinese runs of labels (they replaced the older FSC / FTC Noto-only fonts with no visual change: those runs are Chinese glyphs only). They are packed WHOLE (a form with Chinese is about 3.4 MB; a form without Chinese is unchanged). Every one-line answer box on a form with Chinese stays 18 pt high instead of 13 (16 for the field inside the box ring on the rounded styles). Boxes that do not take Chinese (SWIFT, number, date, select) stay Helvetica (Arial). A box with a SWIFT set or a format (number, date, ...) still refuses Chinese and names the character.
- **QR payload.** Typed Chinese goes into the payload as UTF-8 (`lcBytes` in `document.js` counts bytes).
- **Acrobat scripts stay ASCII.** `jsJson` writes Chinese as `\uXXXX` escapes; building a script that still holds a character beyond Latin-1 throws.
- **Studio UI.** CSS font stack: Arial, Helvetica, then Noto Sans SC/TC, Microsoft YaHei / JhengHei, PingFang.

**Font files** (`src/fonts/`; licences `OFL.txt` for Noto, Copyright 2014-2021 Adobe, and `OFL-Arimo.txt` for Arimo, Copyright The Arimo Project Authors; both SIL Open Font License 1.1, no Reserved Font Name on Arimo). Cut from the official Google Fonts files, Regular weight, to the common characters so the laptop bundle stays small: Simplified = GB2312 level 1 (3,755 characters), Traditional = Big5 level 1 (5,401 characters). A character outside those draws as a blank box in a label (not in an answer box). `python3 scripts/make-cjk-fonts.py <folder> src/fonts` redoes the cut (needs fontTools; the bytes differ from the committed ones only by the font's own date). The script pads the glyph data to 4 bytes: without it pdf-lib's per-PDF subset draws blank glyphs. The embedded fonts are the merged ones: `python3 scripts/make-merged-font.py <Arimo-Regular.ttf, from github.com/googlefonts/Arimo fonts/ttf> src/fonts` builds ArimoNotoSC.ttf / ArimoNotoTC.ttf from the two cuts (Arimo's Basic Latin, Latin-1 and common punctuation scaled to 1000 units per em replace Noto's Latin; Arimo's vertical metrics; clean names; needs fontTools).

| Source (google/fonts, commit 2894aab, 2022-12-09) | SHA-256 of the downloaded file |
|---|---|
| https://github.com/google/fonts/raw/main/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf | `a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da` |
| https://github.com/google/fonts/raw/main/ofl/notosanstc/NotoSansTC%5Bwght%5D.ttf | `864727d210d54f2537bbe23b3a839436c3992af72de9322af5270897246bd44f` |

| Committed file | SHA-256 | Size |
|---|---|---:|
| `src/fonts/NotoSansSC-Subset.ttf` | `5ece693f39ce8f8f8b55e2aa46958fe00abf12e313ba2007b4060dca49c2dd57` | 1.1 MB |
| `src/fonts/NotoSansTC-Subset.ttf` | `6621b113e22f95b9d903c63337c8846aac3f027242add2f1a20ce4450a7df738` | 1.9 MB |

Not verified in a real Acrobat Reader yet: that the work laptop's Reader accepts and draws typed Chinese in the Arial (Helvetica `/DA`) boxes. Test it there before relying on it.

## Copy to a laptop by hand

For a laptop that cannot download files or use git, but can open github.com and has Node.js and Python: `laptop/` holds the whole project as a few big text parts plus `unpack.py`. You copy each one from GitHub's Raw view into Notepad, then one command (`py unpack.py --run`) rebuilds the project, installs it and starts the Studio on `http://localhost:8080/`. Step by step: `laptop/README.md`.

After you change any tracked file, run `npm run laptop` and commit the new `laptop/studio-part-*.txt` (and the checksum line it writes into `laptop/README.md`) before you push. The parts are generated: never edit them by hand.

## Copying to another computer by hand

The manual route, file by file. (The bundle above does all of this for you.) Copy in this order.

1. Root files: `package.json`, `package-lock.json` (optional), `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`.
2. `pdfbuild/scripts.js`, `pdfbuild/attach.js` and `countries.json` (optional).
3. `src/` top-level files: `app.ts`, `editor.ts`, `layout.ts`, `rules-ui.ts`, `storage.ts`, `countries.ts`, `form-file.ts`, `model.ts`, `pdf.ts`, `pdf-read.ts`, `fill.ts`, `samples.ts`, `dom.ts`, `lists.ts`, `styles.css`, `editor.css`, and the two data files `smartforms.json` and `metrics.json`.
4. `src/smartform/` (`acrobat-js.ts`, `payload-keys.ts`).
5. `src/fill/gen/`.

Folders you must create: `pdfbuild`, `src/fill/gen`, `src/smartform`. Also create `local/` if you want your own forms (optional, dev server only). Do not create `public/`, `node_modules/` or `dist/`; they are made when needed. (`.github/workflows/pages.yml` is only for publishing on GitHub Pages.)

The 10 biggest files (the long pastes):

1. `src/editor.ts` - 225 KB
2. `src/smartforms.json` - 205 KB
3. `src/fill/gen/lc_pipe_form.ts` - 134 KB
4. `src/pdf.ts` - 129 KB
5. `src/smartform/acrobat-js.ts` - 112 KB
6. `src/fill/gen/lc_form.ts` - 111 KB
7. `src/fill/gen/eblc_form.ts` - 98 KB
8. `src/fill/gen/import_financing_form.ts` - 96 KB
9. `src/fill/gen/obc_form.ts` - 94 KB
10. `src/fill/gen/bg_form.ts` - 92 KB

`src/fill/gen/*.ts`, `src/smartform/acrobat-js.ts`, `src/smartform/js/*.js` and `src/smartforms.json` started as data generated by scripts in the lc-form project. They are this repository's own source now (see "The rules engine" below): edit them here. Paste them whole when copying by hand.

Check after copying:

```
npm install && npm run build
```

It must finish with no errors. If it prints a type error naming a file, that file was probably pasted short or wrong. Compare its size with the table above.

## Your own forms

The published design "Original Design but with QR Code" is `src/designs/lc-original.json`, committed with the project; it is in the built site's form menu under Designs (read-only: edits stay in the browser, and it never reads `local/`). Its QR payload names every answer by the master key list (e.g. `Applicant_Address_1`, `Add_value`, `Special_Paragraph_Bills_of_Lading`, `3rd_Party_Name`) through the form's one `payloadKeys` table: one row per renamed box (`{key, from: [box id]}`; a tick stays `true`, a pick stays its words). The field names inside the PDF are unchanged, and a box with no master key stays in the payload under its own id (`invoice_originals`, `origin_country`, `mode_of_advising`). The price basis key is `Price_Basis_Incoterm` and the HS code key is `hs_code`. The three beneficiary-certificate ticks (`bencert_faxed` / `_mailed` / `_couriered`) stay on the form but are not in the QR (a row with no `key` removes them). The payload also carries `sf_code`, always `SG-LC`: the form-level setting `sfCode` (Studio: Form panel, "Form code in QR (sf_code)"), built in rather than a table row. `"sf_code"` is the first key of `data` in the FIRST QR code of a form (part 1/n, or the only code); when the payload is split into several codes, parts 2 to n do not repeat it. `lcPackQr` packs it first, so it counts toward the first code's size cap only; the PDF script and the Fill step behave alike. Every form has one: the 14 stock forms and the designs carry their old smart form's own barcode value (`SG-LC`, `SG-LCA`, `SG-EBLC`, `SG-OBC`, `SG-IF`, `SG-SBLC`, `SG-SBLCA`, `SG-BG`, `SG-BGA`, `SG-ARF`; the three Bills of Exchange have no old code and use `SG-BEEBLC`, `SG-BEOBC`, `SG-BE`: provisional, to be confirmed), the validation test design uses `TEST`; a form with no code still writes `"sf_code": ""`. A pipe-format form's codes are pipe records and carry no `sf_code`. Country versions keep the base form's (Singapore) code. Any form can have one (letters, digits, hyphens, up to 20). A draft of a built-in form (a stock bank form, matched by its file name, or a design) saved before it had a code takes it from the built-in when it is restored; the Review panel tips a JSON-QR form with no code ("This form has no sf_code: set Form code in QR (sf_code) in the Form panel."); for any other old draft, type the code in the Form panel (or Reset to Default). The master keys `Drafts_Percent`, `term_prepay`, `Checkbox_All_Bank_Charges_Outside_Issuing` and `Special_Paragraph_Other_Documents` have no box on this form. The shipment area is four stacked blocks of two line boxes each, one key per line: Port of Loading / Airport of Departure (`Port_Of_Loading`, `_2`), Port of Discharge / Airport of Destination (`Port_Of_Destination`, `_2`), Place of Taking in Charge / Place of Receipt / Dispatch From (`Place_Of_Receipt`, `_2`) and Place of Final Destination / Place of Delivery / For Transportation To (`Place_Of_Destination`, `_2`). The invoice, packing list, weight note, certificate of origin and other-documents rows start page 2. Fill with sample fills every box that can show together.

Put your own forms as JSON files in `local/` (for example `local/my-form.json`). They show up in the form picker in the dev server (`npm run dev`) only. Every file you put in `local/` is git-ignored, so it stays private and is not in the laptop bundle. None of it is in the built site (`npm run build`). On the laptop, `unpack.py --update` never removes your own files in `local/`; it never overwrites anything there.

**Save as default writes the file.** When you run `npm run dev`, Save as default also writes the form to disk: a Local form goes back to its own `local/<name>.json` (the old copy is kept in `local/backup/`, which is git-ignored; logo and pictures are stored inside the file, so it is complete on another computer), and a smart form's changes go to that country's entry in `countries.json` (`BASE` for All). Next time you start the Studio, picking the form from the menu opens that file. A smart form's copy kept in this browser still wins over the file until you clear it. The built site (`npm run build`, GitHub Pages) has no such endpoint and never writes files.

## Sharing forms with your team (team pack)

A team pack is one file that holds all your Local forms (with their pictures) and the country files (`countries.json`). Anyone on the team can make one, and anyone can install one. The packs are numbered (v1, v2, v3 ...) so you can see which is newer.

**Make a pack to share**

1. Open the Studio and press **Save & Export** (top right).
2. At the bottom, press **Export team pack**.
3. Type your name (the Studio remembers it) and, if you like, a short note, such as "new wording for the guarantee form".
4. Press **Export**. A file such as `smartform-pack-v3.json` is downloaded. The number is one more than the pack you have installed (v1 if you have none). Your pack now counts as the one you have installed.
5. Send the file to your team (email, shared drive).

**Install a pack from a teammate**

1. Save the file somewhere on your computer. Do not open it in another program first.
2. In the Studio press **Save & Export**, then **Import team pack**, then choose the file.
3. The Studio checks the whole file first. If anything is wrong (too big, not a team pack, a picture that is not safe), it says so and changes nothing.
4. You then see a list of what would change: who made the pack and when, "You have v13 / this is v14", and for each form and each country: **new here**, **changed** (with how many rules, wording, layout, style and page-item settings differ) or **same as yours**. Nothing has changed yet.
5. Read the yellow warnings, if there are any:
   - **Older pack** ("You have v13; this is v12. Install anyway?"): you are about to go back to an older state. Tick the box to go on, or press Cancel.
   - **Parallel pack** ("made from the same version as yours by Dana"): the pack is not an update of yours; two people changed the same version. Installing it puts their forms over yours.
   - **You changed this here since the last import**: the form (or country) on your computer is not what the pack you installed had. For each changed form you can choose **Take theirs** or **Keep mine**; a form you changed here starts on Keep mine.
6. Press **Apply**. The Studio reloads when it is done.
7. Made a mistake? **Save & Export > Import team pack > Restore previous pack** (click it twice) puts back what you had before the last import. It goes back one import only, and a form the pack added is not deleted (remove its file in `local/` yourself).

**Where it is written.** On the dev server (`npm run dev`) Apply writes the files in `local/` and `countries.json`; every old file is copied to `local/backup/` first. In the built site (GitHub Pages, `npm run build`) Apply changes this browser's storage only and says so; no file on your disk is written, and Local forms are not offered there. The pack you have installed is noted in `local/pack.json` (dev) and in the browser; delete `local/pack.json` to forget it.

**Safe to open.** A pack is treated like any file from outside: the Studio refuses anything over 20 MB, more than 50 forms, odd form names, a picture that is not a normal PNG or JPG, and a file that is not a team pack. Nothing in a pack is run; its words are only shown. The list of default versions inside a pack is shown but not installed (saved versions stay in each browser).

## Keeping your edits: the saved draft and template files

**Auto-save.** The form on screen is saved in this browser's IndexedDB (`src/persist.ts`) 500 ms after your last change, and put back when the page opens. The top bar says "Draft saved locally at HH:MM". The draft is the form's whole JSON (`Template` in `src/model.ts`): every section and question with its place and size, page items, QR block, logo, texts, field keys and types, rules, styling and any uploaded PDF (`base`). Pictures stay in the browser's picture store (`studio-images`) and the draft refers to them by fingerprint. An older copy in localStorage is moved to IndexedDB on the first load, and removed only after IndexedDB took it. If IndexedDB is not available the draft stays in localStorage. Country files and saved versions (Save as default) still live in localStorage. A restored draft counts as edited (#67): after a reload, opening another form asks "Replace the current form?" first, even if you changed nothing in the restored draft.

**Template menu** (the page icon in the top bar):
- **Export Template (.json)** downloads `<form-slug>-template-YYYY-MM-DD.json`: `{ app, kind: "template", version, saved, template }`, with the pictures inside (`src`, base64). Nothing is left out.
- **Import Template (.json)** reads such a file with the same `cleanForm` check as every form from outside (what is not well-formed is dropped; a file that is not a template, is not JSON, or is over 60 MB is refused and nothing changes), then replaces the form on screen. A smart form is applied as one undoable edit and recorded in the selected country's file like any other edit, so what a country file cannot hold is undone with a message. The draft is updated.
- **Reset to Default** asks first (an in-page dialog), then goes back to the default version of the first selected country, else to lc-form's original. It is one undoable edit. A form that is not a smart form and has no saved default says so and changes nothing.

**Why "Save as default" can be lost.** It is kept in this browser's storage for this address (scheme, host and port). A new port (the dev server moves to another one when its port is busy), another browser, a private window, or a browser set to clear site data on exit starts empty. Only the dev server (`npm run dev`) also writes a file (`local/*.json`, `countries.json`); the built site and the laptop's static server cannot write files. To keep an edit for certain, use Export Template (.json) and keep the file.


## The rules engine, and where its source is

The Acrobat scripts and the Fill step's engine are **this repository's source now**. They are no longer generated from lc-form (`pdf-template-studio/scripts/fill-engine.py` is not used any more), and nothing in them says "do not edit".

| Where | What |
|---|---|
| `src/smartform/js/document.js` | The rules engine of a smart-form PDF (`lcRules`: required, shown/hidden, formats, checks across answers, cascading drop-downs, amounts in words, QR payload, QR encoder). Plain JavaScript for Acrobat: `var` and `function` only (ES3/ES5), ASCII only (`pdf.ts` refuses anything else). |
| `src/smartform/js/pipe.js`, `button-*.js`, `repeat.js`, `menu.js` | The pipe-format QR records, the button scripts (`button-add-row.js`, `button-remove-row.js` for repeating rows), the repeating rows' library (`repeat.js`), the main-menu PDF's script. |
| `src/smartform/acrobat-js.ts` | Imports those files as text (`?raw`) and holds the constants (formats made from `model.ts`, the menu list, function names that are renamed per form in the joined PDF). |
| `scripts/fill-engine-plugin.ts` | A vite plugin: the Fill step's engine (`virtual:fill-engine`) is made from the **same** `document.js` and `pipe.js`, so the PDF and the Fill step cannot drift. (The browser build forbids `eval`, so it is written out as a module at build time.) |
| `src/fill/gen/*_form.ts`, `buttons.ts` | The stock forms' own scripts for the Fill step (an unedited smart form runs these). A change to a rule that a stock form uses has to be made here too: the SWIFT BIC pattern is (`bg_form.ts`, `import_financing_form.ts`, `sblc_form.ts`). |

The QR payload format is not changed by any of the settings below (no new keys; the LC pipe form is untouched).

### How to add a rule (issue #35)

Click a question, then the **Rules & checks** tab of Properties (the **Field** tab keeps its wording, look, size and data key). Every rule on the question is one plain sentence with Edit and Delete; "+ Add rule" offers only the rules that fit that kind of question. A small **R** on the page marks a question that has rules (editor only, never in the PDF): hover to read them, click to open the tab. Nothing new is stored: the tab writes the same `requiredIf`, `showIf`, `activeIf`, `set`, `optionsBy`, `min`/`max`, `format`, `swiftSet`, `currency`, `checks` ... as before.

**Fill in with** (`set`: `{ when, value, blank?, from? }`). Choose **words** (a tick, for a tick box; `value`) or **the answer to...** (`from`: the key of another question of this form). Words: when the condition starts to hold, the answer is set once and the person may change it. **The answer to...** links the two boxes: while the condition holds (`when` empty = always, the default when you add one), this box is **locked** (read-only, greyed; Fill step: disabled input; PDF: `readonly`) and always holds the source's current answer, a blank one included (text, paragraph, drop-down, pick-one, date: the text; a tick box: its tick, only onto another tick box). When the condition stops holding, the box unlocks and keeps the last copied answer. `blank` does not apply to it. Check form treats the locked box like any answer (mandatory and the source blank: it is listed as missing under its own name). Questions in a repeating group or in an attached form are not offered as the source (a rule in the file naming one is ignored). Three places run it, with the same behaviour: the Fill step (`applyCopy` in `src/app.ts`, which works on the answers, not on the script, and keeps the set of locked questions `copyLocked`), the exported PDF, and `src/fill.ts` Check form. In the PDF the rule is the 4th item of the rule in the rules table (`[when, words, onlyIfBlank, from]`; the source key goes in as JSON data through `MODEL`, and the source is added to `DEPS` so a change in it re-runs the rule), and `src/smartform/js/document.js` copies it and locks the box (the same `readonly` write as "Locked until", with a locked look that keeps the answer). The 14 stock-form copies in `src/fill/gen/*_form.ts` carry the identical lines (edited by hand: they are not generated, so a change to this part of the engine has to be made in all 15 files). Renaming the source question follows it; deleting it removes the rule. Such a rule is listed on its own question only, not in the IF/THEN cards of the deciding question.

Example, a branch list that follows the bank chosen above:

1. Add a drop-down "Bank" and type its choices in the Field tab, one per line (Singapore bank, China bank, ...).
2. Under the choices press **+ Add a drop-down that depends on this**. A new drop-down appears beside it and its Rules & checks tab opens.
3. There is one block per bank. Type that bank's branches in its box, one per line. An empty block means the drop-down shows its own list. A dashed line and a "depends on Bank" pill show the link on the page.
4. Or, on an existing drop-down: Rules & checks, **+ Add rule**, **Choices depend on**, pick the question.

The same blocks show on the parent's tab (and "Make another drop-down depend on this" links an existing one). Renaming a choice of the parent keeps its list; removing one asks first.

### Validation settings (all in the form model, `src/model.ts`; set in the question's Rules & checks tab, no JSON)

- **Format** drop-down: SWIFT BIC (strict `^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$`, letters become capitals as typed), Letters only (A-Z), Letters and numbers (A-Z, 0-9), Numbers only (0-9) (`number`), and the older ones.
- **Fewest characters** (`min`): checked when the box is left and by Check form, never per key; a blank answer is for Mandatory.
- **Enforce SWIFT character set** (`swiftSet`): only letters, digits, space and `/ - ? : ( ) . , ' +` (and line breaks in a paragraph box); the refused character is named. Off by default; a question without it keeps the older set (which also allows `# & @ %`).
- **Validate as currency amount** (`currency` = the id of the currency question): the amount has that currency's ISO 4217 decimals, from one table, `CURRENCY_DECIMALS` in `src/lists.ts` (BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF 0; BHD IQD JOD KWD LYD OMR TND 3; CLF UYW 4; others, including IDR, 2; no currency picked yet: 2). Too many decimals is wrong; on leaving the box the amount is shown with its decimals and thousands separators. "Decimals shown" stays for amounts not linked to a currency. (The Bill of Exchange attach rule `decimals: {of, zero}` in `pdfbuild/attach.js` still has its own list, JPY THB TRY: left as it was.)
- **Checks across answers**: Date is on or after / after / on or before / before another date, or "Today's date" (the local date when checked, in the PDF and in the Fill step). Older `order` checks are unchanged.
- **Choices depend on** (`optionsBy: { field, lists: { "<parent answer>": [choices] } }`, a drop-down only): the choices follow a drop-down or pick-one above. With no answer above, or an answer the table does not list, it shows its own `options` (nothing if it has none). A pick that is not in the new list is cleared, and the rules that read it re-run. The Banker's Guarantee's issuing branch follows its entity; the stored branch values and the QR key are unchanged.

Values that cannot be read are dropped when a form is loaded (`cleanForm`, `src/storage.ts`) and listed in the Review tab ("Not accepted when the form was read"). Settings travel in Export / Import template, in the draft, and, for added questions and for "Fewest characters", in the country files. The Python form file written by the `</>` button does not carry the new settings (lc-form's format has no place for them).
## Style profiles (design tokens)

A form has one **style profile**: the look every section and question follows, so a question, drop-down, tick group or section you add looks like the rest of the form. Nothing is copied into the new item: it follows the profile *by reference*, so changing the profile restyles every item that has no override of its own. Select nothing and open **Style profile** in Properties (below Style): a preset (**Classic grid** or **Soft cards**) and the tokens.

| Group | Tokens (blank = the preset's value) |
|---|---|
| Section container | fill, border colour, border width (0 to 3 pt), corner radius (0 to 16 pt), soft shadow |
| Answer boxes | fill, border colour, border thickness (0.25 to 3 pt), corner radius (0 to 8 pt), height (0 = by the answer text; 0 to 40 pt) |
| Typography | section heading bold, label beside its box (not above), label colour |
| Tick boxes and pick-ones | size (6 to 10 pt; drawn centred on the same 8 pt slot), border colour |

- **Classic grid** is the look before profiles (every token at its old value). A form with no profile draws exactly as it did: the PDF of every built-in form is byte-identical (page content, field appearances and field dictionaries hashed before and after).
- **Soft cards**: rounded light-grey cards (`#f4f5f7`, soft shadow), rounded boxes with a light border, 15 pt boxes. It is a starting point; every token can still be changed.
- Section and question sizes of text stay in **Style** (section heading, label and answer sizes, gaps, text / band / border colours); the profile adds the container, the answer box, label placement and ticks. Arial throughout (the PDF uses Helvetica metrics, as before).
- **Overrides.** A section or a question has a **Look** group in Properties with the tokens that do not change the layout (a section: its container and box tokens; a question: its box and tick colours, border and corner radius, label colour). **Reset to profile** removes them. Height, tick size, heading weight and label placement are form-wide only.
- **Rules that never change.** The mandatory red is not a token: a colour near it is refused, and a blank mandatory box is always outlined in red. A form placed by hand (the LC original design) keeps the bank's own look and ignores the profile. Label placement "beside" applies to short one-line labels of text, date and list questions in the grid; long labels, paragraphs and ruled groups keep the label above.
- **Where it is stored.** `Template.profile` (the form), `Section.look` and `Field.look` (overrides), all in the template `.json` (Export / Import Template) and, for the built-in smart forms, in the changes files as `form.profile`, `sections[...].look`, `change[...].look` and in a new section's / added question's `look`. Every reader (`readProfile` in `src/storage.ts`) clamps numbers into their ranges, accepts colours only as `#RRGGBB`, refuses colours near the mandatory red and drops unknown keys; Review lists what was ignored.
- **One source.** `styleProfile` in `src/layout.ts` resolves preset, form profile, section look, question look (later wins); the canvas, the Fill preview and the PDF all draw what the layout says. Answer-box corners and border colour are in the widget's appearance (`Look.r`, `border`, `bg`).
- **Acrobat and Reader.** Studio's document script repaints the answer boxes black and white every time the rules run (`paintActive`, `paintGrey` in `src/smartform/js/document.js`), so in Acrobat (read from the script; not checked in Acrobat) a profile's box colour, thickness and fill held only until the first run: see Themes, a square box now keeps them; rounded corners are not something Acrobat draws for a field's border. The section cards, labels, heading, ticks (colour at open) and the Studio canvas, Fill preview and saved PDF's first view follow the profile. 

### Themes (issue #59)
A form's `theme` is one word for its whole look: `"soft-compact"` or `"classic"` (`Template.theme`; absent = no theme, the form draws exactly as it did before, which is why every stock form and design is unchanged). Pick it in Properties (nothing selected) > Style > Theme: Soft Compact | Classic boxed. Switching repaints the canvas, Fill and the PDF together and is one undo step; it also clears the form's own profile tokens (a section's or question's own look stays, and wins). The value is kept by `cleanForm` / `cleanLooks` (anything else is dropped), the saved draft, the exported template and the team pack. New forms (New / Blank form, Blank soft-cards form) start Soft Compact; a card or question added from the Add panel follows the form's theme, so on a Classic form it stays classic.

All values are in ONE table, `THEMES` in `src/layout.ts` (next to `PRESETS`; a theme replaces the form's preset, the form's own profile keys then a section's and a question's `look` layer over it). Soft Compact, with the design spec's px turned into points (1 px = 0.75 pt):

| Spec | Points | Profile key |
|---|---|---|
| input height 24-28 px | 19 pt (25 px) | `boxHeight` |
| inline label 11 px, beside its box | 8.25 pt | `labelSize`, `labelBeside` |
| input fill #FFFFFF | same | `boxFill` |
| border 1 px solid #D1D5DB | 0.75 pt | `boxBorder`, `boxBorderW` |
| pill-soft input | corner radius 8 pt (the largest the profile takes; a 19 pt box is rounded to nearly a pill) | `boxRadius` |
| card #F4F5F7, rounded, 8 px | 6 pt, no border or shadow | `secFill`, `secRadius`, `secBorderW`, `secShadow` |

The card's optional number and title are the Soft card block's own (`NN TITLE`); the theme does not add them. `labelSize` is a new form-level profile key (6 to 36 pt; the form's Style label size wins; a hand-placed form's labels are placed by hand, so it does not apply there).

Acrobat: the document script used to repaint every square answer box black and white whenever the rules ran. A form with a square box that has colours of its own (the profile's or a question's `look`; not the rounded boxes, which the page draws) now carries them in the rules table (`own` = border, thickness, fill) and `paintActive` puts them back after a red or grey state. This is a small patch of the script template applied only to such forms (`src/smartform/own-look.ts`, like the rounded outline's `ring.ts`), so `document.js` and every other form's script stay byte-identical (the golden snapshots); `tests/theme.test.mjs` checks it. Not checked in Acrobat itself.

## The design "LC compact, design A (soft cards)"

`src/designs/lc-compact-a.json` is a second published design of the same application form: two A4 pages, soft grey cards (`#F4F5F7`) with numbered badges (01 APPLICANT ... 12 ADDITIONAL CONDITIONS), white rounded answer boxes with thin grey borders, red outlines on the mandatory ones, Arial (the PDF's standard Helvetica) throughout. It is a hand-placed copy like `lc-original.json` (every section has a `frame`, every question an `at`; the cards, boxes, dividers and badge numbers are the form's `shapes`, the printed words its `texts`). It is registered in `src/storage.ts` next to `design:lc-original` and appears under Designs in the form menu as "Irrevocable Documentary Credit Application (LC compact, design A: soft cards)". The wording on it is the repo's anonymised wording: "Demo Bank Ltd · Trade Services · Singapore" and the placeholder line "Co. Reg. No. 000000000X · Form LC-02 · v1.0 · Dec 2026".

- **Keys.** A box's id is its master key wherever the id rules allow (`Applicant_Address_1`, `Price_Basis_Incoterms`, `Checkbox_Drafts`, `DC_Tenor`, `Special_Paragraph_Bills_of_Lading`, ...), so the QR payload needs no renaming except `3rd_Party_*` (ids `third_party_*`, one `payloadKeys` row each, as in lc-original). The mode of advising is `mode_of_advising`. `HS_Code` and `Special_Paragraph_Certificate_Of_Origin_Country` are as in lc-original's latest table. Four boxes have no master key and follow their neighbours' naming: `Special_Paragraph_Commercial_Invoice_Originals` (next to `Special_Paragraph_Commercial_Invoice_Copies`) and `Special_Paragraph_Beneficiary_Certificate_Faxed` / `_Mailed` / `_Couriered`. The document count / country boxes (`Special_Paragraph_{Commercial_Invoice,Packing_List,Weight_Note,Certificate_Of_Origin}_{Originals,Copies}`, `Special_Paragraph_Certificate_Of_Origin_Country`) keep the old smart form's `Special_Paragraph_` prefix (Pascal_Snake cased); tick boxes stay `Checkbox_<Answer>`. The master keys `Special_Paragraph_Other_Documents` and `bank_charges` have no box (the Other documents tick is `doc_other`; the bank-charges tick is `Checkbox_All_Bank_Charges_Outside_Issuing`).
- **Rules.** Always mandatory: `application_date`, `mode_of_advising`, `applicant_name`, `Applicant_Address_1`, `applicant_town`, `applicant_country`, `contact_name`, `contact_tel`, `Beneficiary_Name`, `Beneficiary_Address_1`, `currency`, `amount`, `Price_Basis_Incoterms`, `Partial_Shipment`, `Transhipment`, `Expiry_Date`, `Goods_Description`, `All_Bank_Charges_Outside_Issuing`, `authorised_person`. Everything else that depends on a tick or a choice (the Others box of the price basis, the back-to-back boxes, the drafts boxes, each document's boxes, confirmation charges, the account numbers, the financing boxes) is mandatory and open only while its tick or choice holds, and is greyed and locked otherwise (`requiredIf` / `activeIf`, never `showIf`: the white answer boxes are page items and cannot hide). `Drafts_Percent`, `Presentation_Period`, `bencert_days` and every originals / copies count take digits only; `Drafts_Percent` must be 1 to 100; the latest shipment date cannot be before the application date and the expiry date cannot be before the latest shipment date.
- **Shipment** is four stacked two-line routes (`Port_Of_Loading`, `Port_Of_Destination`, `Place_Of_Receipt`, `Place_Of_Destination`, each with `_2`), no From / To drop-downs. **Beneficiary** has `Beneficiary_Postal_Code`, `Beneficiary_Town`, `Beneficiary_Country` under the address, like 01 and 02.
- **Page 2** starts with the last row of section 10 (Other documents) and 11 GOODS DESCRIPTION: with the four routes and the three new beneficiary boxes, page 1 has no room left for them. The QR section is the engine's own (400 x 445 pt, one "Save and Print" button that makes the QR code and then opens printing), with a grey fill and a white square drawn behind it.
- **Fill with sample** uses the master-key entries added to `LC_SAMPLE` in `src/samples.ts` (another form with the same title takes only the ids it has). The branches that exclude each other stay empty: `price_basis_other`, `DC_Tenor_Date`, `forward_contract_no`.

## LC original design: the master-key boxes added (issue #26)

`src/designs/lc-original.json` now has the boxes it lacked, placed by hand in its own style (page 1: the drafts line is "Drafts for [ ] % invoice value at", and an "If term LC:" pick-one sits under it; everything below the drafts block moved down 22 pt, the outer box and the bills-of-lading box grew by the same amount).

- **`Drafts_Percent`** (whole number, 3 digits, 1 to 100): open and mandatory while the Drafts tick is on. **`term_prepay`** (prepay / not prepay the acceptance): open and mandatory while `drafts_at` = Term. Both use their master key as box id and the compact design's wording and rules.
- **Other documents** and **All Bank Charges** already had a tick box in the design and in the PDF (`doc_other`, `bank_charges`); only their QR keys changed, through `payloadKeys`.
- **QR keys that changed** (this supersedes the "no box" sentence in the compact design's Keys paragraph above):

| Design | Old key | New key |
|---|---|---|
| lc-original | `doc_other` | `Special_Paragraph_Other_Documents` |
| lc-original | `bank_charges` | `Checkbox_All_Bank_Charges_Outside_Issuing` |
| lc-compact-a | `doc_other` (box id; the id was the key) | `Special_Paragraph_Other_Documents` (box id renamed; `other_documents_1` / `_2` follow it) |

`bank_charges_for` still gives `All_Bank_Charges_Outside_Issuing` in lc-original; lc-compact-a already used `Checkbox_All_Bank_Charges_Outside_Issuing` / `All_Bank_Charges_Outside_Issuing`. `date_of_advising` stays replaced by `mode_of_advising`.

## Rounded answer boxes as one thing, card sections, alignment guides (issue #28)

**A rounded box is a look of the field.** Set `boxRadius` above 0 (form `profile`, a section's `look`, or one question's `look`) and a text, paragraph, date or drop-down box is drawn as ONE rounded entity. The studio generates everything from that setting:

- in the PDF: a static rounded background (`boxFill`, `boxBorder`, `boxBorderW`) under the field, light rules inside a box of several lines (`boxRule`), and the #27 red outline `<id>__ring` while a mandatory answer is blank or wrong;
- the field widget itself is transparent (no border, no fill, no `/MK`), so Acrobat has nothing to redraw as a square; it sits 2 pt (flowed forms) or 3 pt across and 0.75 pt up and down (hand-placed forms) inside the shape, so Acrobat's own field highlight stays inside the rounded box;
- in the canvas: the same drawing, from the field; the box and its field select, move, resize, copy and delete together (a box with lines is the first question and the questions after it: they go as one).

Settable per question (inspector group **Box**: Rounded on/off, radius, fill, border, thickness, inner rules, **Reset to profile**). A flowed form (the grid) follows its profile, so the preset **Soft cards** gives rounded boxes and card sections to every new section and question. A hand-placed form (every section has a `frame`) opts in by having a `profile` (a toggled **Rounded box** adds `{ "boxRadius": 0 }`); a form with none draws exactly as before. A question with `look: { "boxRadius": 0 }` keeps a plain box, a line to write on.

**Card sections.** `secCard` (profile or a section's `look`; inspector **Card**) draws the section as a rounded light container (`secRadius`, `secFill`, `secBorder`; default 8 pt, #f4f5f7). On a hand-placed form the card is drawn from the section's `frame`, so it moves and resizes with the section. `secCard: false` makes a section plain. Preset **Soft cards** turns cards and rounded boxes on: on a Blank form choose it under Style profile, add a Section, then drag in Text, Paragraph, Date, Drop-down or Tick box fields; no shapes are drawn by hand.

**Alignment guides.** Dragging or resizing a question, section, printed text, page item or the QR section on a page shows dotted lines where its left, centre, right, top or bottom lines up with another item on the page (any section), a section's edge, or the page margins, and snaps to them within 5 pt. Hold Alt or Cmd to drag freely. The functions are `snapBox`, `targets`, `snap` in `src/editor.ts`.

**`src/designs/lc-compact-a.json`** now has `profile` (soft cards, radius 3 boxes) and no answer-box shapes, light-rule shapes or section-card shapes (23 cards became the sections' own look; a different fill is a section `look.secFill`). Field ids, keys, rules, `payloadKeys` and positions are unchanged; `ring` stays for any mandatory box without a rounded look.

### Golden snapshots

A change that intends to alter a form's output must update its golden file in the same commit: run `GOLDEN_UPDATE=1 npm test` (it rewrites `tests/golden/` and prints which forms and parts changed), check the list is what you meant, and commit the files. Today's date is frozen inside the test, so the hashes do not change from day to day. `GOLDEN_SRC=<folder>` builds from another copy of the project against these snapshots.

## Add panel (issue #57)

The left **Add** tab shows 13 items in three groups, above them the label box ("Label, or Label: option, option", for a Dropdown or Radio group the options after a colon) and a **Mandatory \*** tick; both feed the next item. Each item works by click (placed where you are: in the selected card, after the selected question, else the free room on the page in view; like an added question) and by drag (placed at the drop point; the card under the pointer takes it). The new item is selected. Logic in `src/blocks.ts` (the makers; `blocks.flowing` drops the hand positions on a flowing form); the panel and drop hook are in `src/editor.ts` (`palette`, `addPiece`, `addFlowing`).

| Group | Item | Makes |
| --- | --- | --- |
| Containers | Soft card | numbered half-width card "NN TITLE" (compact design's sizes). Properties: **Card size** Half / Full (a form placed by hand; on a flowing form the section's Width) |
| | Repeating table | a card with a repeating group (`Section.repeat`): 2 Text columns, 1 row shown, up to 5, "+ Add row" / "-" (rows and captions in Properties) |
| Form fields | Text input / Dropdown / Date picker | label left, rounded box right (drop right of another row to sit beside it); Dropdown options from the label box |
| | Checkbox | one tick box with its name (the name is the label on a flowing form) |
| | Radio group | label plus pick-one options on one line |
| | Action button | the first of Check form / Reset form / Generate QR Code / Print Form the card lacks (drop on a card, or click with a card selected) |
| Layout & elements | Text / Heading | printed text on a form placed by hand; a heading line on a flowing form |
| | Line / Divider | a line (page item) on a form placed by hand; a divider across the section on a flowing form |
| | Shape | a rectangle page item (any form); Properties switches it to Rounded or Ellipse |
| | Image / Logo | a flowing form: a picture after the selected question (Shift-click: the header logo); a form placed by hand: the bank logo (the one "LC compact, design A" carries) as a page item, where you click or drop it (the header logo is still set in Properties) |
| | QR code | the QR code section (forms placed by hand; one per form: the tile is off, with a tooltip, once the form has one, and on a flowing form, which has its own QR page) |

Not in the panel any more (but the makers live on in `src/blocks.ts`, tested by `tests/blocks-flow.test.mjs`, and are reused or waiting for the Properties variants of phase 4): the Soft-cards blocks Text / Whole number / Currency amount / Date / Drop-down rows, 2 / 3 / 4-line boxes, Pick-one and Tick-any strips, Sentence row, Document row, Declaration + signature, and the Bank use / Signature section tiles. **Blank soft-cards form** in the form picker still gives the starting page (compact design's profile, header, small Check / Reset buttons, Date box, QR block on page 2).

## Convert to freeform and Auto-tidy (issue #60)

**Convert to freeform** (Properties of the form, nothing selected, button under Reset header; and at the top of the Layout tab). A flowing (laid-out) design form becomes a hand-placed one, so every card and box can be dragged and resized. A confirm dialog says it is one way (Undo, one step, puts the flowing form back). Not offered on the stock smart forms (`file`, `pipe`, `qrFormat`, `attach`), an uploaded PDF, a form already placed by hand, or a country version; `whyNotConvert()` (`src/convert.ts`) gives the reason as the button's tooltip.

How: `layout()` says where everything is now, and `convertToFreeform()` writes that down: each section gets a `frame`, each question an `at` (label beside, above or none; a radio or tick-any gets `spots`), a heading block becomes a printed text, a divider a line, a spacer nothing. The page header (issuer, title, instructions, rule, running title, footers with the page number) becomes page items, because a hand-placed form draws none of them itself. Each card's heading (number chip, title, band, rule) becomes page items too and the card gets `headed` (the heading's height: the title is kept as the card's name but not drawn again, and the note starts under it). The label of a question with a `showIf` becomes printed words (a hand-placed form hides such a label with its question, a flowing one printed it always) and the question's own label is switched off the way **Label placement: None** does it (`ask` keeps the name, `was` the wording). A box that ran past its card in the flowing form (the Validation test form's Amount in words) is cut back to the card. A repeating group gets `repeat.step`, the flowing table's row spacing (19 pt; absent = `ROW_STEP` 16 pt, which is what every existing hand-placed form uses). The boxes are then matched to the flowing form's PDF widget rectangles by measuring and correcting three times, so they land within 1 pt. Ids, rules, options, defaults, repeat configs, `profile`, `theme`, `look`s, checks and the QR keys are not touched; only layout-only keys (`half`, `cols`, `box`, `beside`, `height`, section `width`, `span`, `new_page`, `min_height`, `cols`, `blocks`) are dropped.

What does not carry over (the button refuses, or the result differs):
- Refused: a signature block, a picture block (a hand-placed form holds only the header logo), section buttons (smart forms only), the `application_date` question (drawn in the page header of a flowing form), a section that runs over two pages.
- The hidden row counter of a group sits at the card's top (it draws nothing).
- The heading's letter spacing is lost (page items have none); its colours and sizes are kept. A required star beside a `showIf` label is printed black (a page item may not be the mandatory red).
- Notes start 4 pt further left and wrap to the card's width.
- A drop-down draws its own arrow; a box's label is 7 pt (6.5 pt flowing). The payload lists a group's row counter before its rows, not after (JSON key order only).
- A radio or tick-any with a `showIf` still hides its choice words with the question.
- Not covered by the test: a combined-lines box (`lines`) with rounded boxes, a form with section `style` bands.

**Auto-tidy** (Properties of a selected hand-placed card, group Tidy). The card's questions are taken in reading order (top to bottom; those whose tops overlap a row's lowest edge share the row; left to right in a row), each width is snapped to whole columns of the card's 12-column grid (gap 10 pt: `COLUMN_GAP` plus the 3 pt a rounded box grows on each side), a row that needs more than 12 columns starts another, rows are 6 pt apart, and the card grows or shrinks to the last row. One Undo step. A card with repeating rows is left alone. Printed texts and page items inside the card do not move. This is its own simple packing: the flowing layout's row packing is built into `layOnce` and cannot be called on one section.

## Properties: Type, label placement, per-question style (issue #58)

A selected question's **Field** tab has these controls. Each is one choice over settings that already existed; nothing new is needed in `document.js`, the QR code or the changes files. The key (the JSON key and QR key), wording, Mandatory and the rules that still apply stay when you switch.

- **Type** (Basics, under Answer type; a Text or Paragraph question that heads its box). `Standard text` | `Stacked SWIFT lines` | `Whole number` | `Currency amount` | `Paragraph`.
  - *Stacked SWIFT lines* gives a **Lines** choice (1 line, 2, 3, 4): the existing "lines in one box" mechanism (`Field.lines`, the extra lines are real questions `key_2`, `key_3`, `key_4`; `setLineCount` in `src/model.ts`, which on a form placed by hand also moves what lies under the box and grows the card). It turns on "Enforce SWIFT character set" and a 35-character limit (unless a limit is set). Going back to 1 line (or to another type) removes the extra lines, after a confirmation that lists them, any answers typed in them in the draft, and rules they carry.
  - *Whole number* = `format: "number"` (letters are refused while typing and by Check form). *Currency amount* = `format: "amount"` with **Decimals follow** the form's currency question (`Field.currency`, ISO 4217 decimals as in Rules & checks), or "Fixed: 2 decimals". *Paragraph* = kind `long`.
  - Settings that do not apply to the new type (an answer format other than the type's own on a number, amount or paragraph; the shared limit and "answer another first" on a paragraph) are listed and removed only after you confirm; Cancel changes nothing. In a country version the control follows "Answer type": locked there.
- **Label placement** (Label group; replaces the old "Show label" tick and "Label position"). `Left` | `Top` | `None`. *None* hides the words on the page; the wording stays as the question's name for Check form, the Fill step's aria-label and the QR (`Field.ask`/`was`, as the old tick did); the Wording box still shows it. On a form placed by hand it is the spot's label flags as before (Left, Top = above; a question that has the old form's Auto, Right or Below shows that as an extra choice). On a flowing form *Left* puts the label beside the box (one-line Text, Date, Drop-down; a Paragraph has Top and None only) by setting the question's own `look.labelBeside`; Top removes it, or sets it false when the form's profile has labels beside. Pick-one and Tick-any have `Shown` | `None`. A tick box keeps its name beside the box.
- **Per-question style** (the Colours and borders group): **Fill**, **Border colour**, **Border thickness**, **Corner radius** and **Font size of the answer** (6 to 36 pt, `look.textSize`; a box on a flowing form grows to hold a bigger size, a hand-placed box keeps its height: drag its edge). They are the question's own `look` (above the section's and the form's profile). A mandatory blank box keeps its red outline whatever the border colour. On a form placed by hand, fill, colour and thickness work as soon as set (a square, plain box); a corner radius above 0 opts the form in to rounded boxes (it adds a `profile`, as the Rounded box tick does). Drawn by `layout.ts` (`styleProfile`, `txtOf`, `fieldLook`), so canvas, Fill and the PDF agree. Tested by `tests/variants.test.mjs`.
