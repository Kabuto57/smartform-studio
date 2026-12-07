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

```
 index.html
     |  loads
     v
 src/main.ts   two steps: Design / Fill; form menu; country scope; save and export
     |
     +--> src/canvas/       DESIGN editor: layout.ts (where boxes go), canvas.ts (editing),
     |                      conditions.ts (rules in plain words), review.ts (design review),
     |                      versions*.ts (saved versions), forms.ts (loads the built-in forms)
     |
     +--> src/form/         form model (types.ts, rules.ts) and PDF writer (build.ts, pdf-lib)
     |    (via src/pdf.ts)  Acrobat scripts come from pdfbuild/js/*.js (acrobat-script.ts)
     |
     +--> src/smartform/    smart-form PDFs and the main-menu PDF (pdf-lib);
     |                      script texts in acrobat-js.ts
     |
     +--> src/studio-qr.ts  Generate QR Code in the Fill step
     |        |
     |        v
     |    src/fill/         in-browser form engine: runs the forms' own Acrobat scripts
     |                      on a stand-in for Acrobat's document (doc.ts);
     |                      scripts are src/fill/gen/*.ts
     |
     +--> src/text.ts       pdf.js: reads PDFs that have no form fields (loaded only when needed)
```

Notes on the diagram, checked against the code:

- `main.ts` chooses the PDF writer. A smart form is written by `src/smartform/form-pdf.ts`. An uploaded PDF template is written by `src/form/build.ts`. Every other form on the canvas (a placed-by-hand form, a Blank form, the sample) is written by the same smart-form writer, so every download has Check form, Reset form, Generate QR Code, Print Form and the scripts.
- The Fill step uses `src/form/rules.ts` for "required" and "applies now". `src/fill/` is used by `studio-qr.ts` to run the form's own scripts for Generate QR Code.
- `src/countries/` holds the country-version logic (`merge.ts`, `store.ts`). The canvas and `main.ts` use it.

### Where data lives

- Browser storage: `localStorage` keys, and the IndexedDB database `smartform-studio:studio-images`. Every key starts with `smartform-studio:` (the prefix is `NS` in `src/dom.ts`), because other GitHub Pages apps share the same address.
- `countries/*.json`: country versions of the forms. `BASE.json` holds changes for every country. A country file lists only what differs.
- `src/canvas/smartforms.json`: the built-in smart forms (14 forms and the shared lists).
- `local/`: forms for the dev server only. `local/sg-lc.json` (the Local LC form) is tracked and included; any other file you put in `local/` stays private (git-ignored). See the last section.

## File map

Every tracked file: 105 files, 3887.8 KB in total (sizes are the real file sizes divided by 1024; a folder total is added from exact bytes, so it can differ by 0.1 from the sum of the rounded rows). "Needed to run?" means:

- **Yes**: the app will not build or run without it.
- **Build only**: needed for `npm run build` (type-checking), not by the browser.
- **Optional**: the app builds and runs without it. The note says what you lose.

Notes on "Optional":

- `countries/*.json`: without them there are no published country versions (the country buttons still exist).
- `src/fill/gen/<name>_form.ts`: each one is needed only to fill that one form (and make its QR code). Without it, Fill fails for that form. The build still passes.
- `package-lock.json`: recommended, because it pins exact versions. `npm install` recreates it if missing. The GitHub Pages workflow uses `npm ci`, which needs it.
- `.github/workflows/pages.yml`: only for publishing on GitHub Pages.
- `laptop/*` and `scripts/make-laptop-bundle.mjs`: only for copying the project to a laptop by hand.

Totals by folder:

| Folder | Files | KB |
|---|---:|---:|
| Root | 7 | 87.9 |
| .github/workflows | 1 | 0.6 |
| countries | 6 | 0.2 |
| laptop | 4 | 1092.6 |
| local | 1 | 134.1 |
| pdfbuild/js | 8 | 15.6 |
| scripts | 2 | 9.9 |
| src | 11 | 151.4 |
| src/canvas | 26 | 699.8 |
| src/countries | 2 | 71.7 |
| src/fill | 3 | 18.1 |
| src/fill/gen | 16 | 1348.9 |
| src/form | 10 | 91.9 |
| src/smartform | 8 | 165.0 |
| **All** | **105** | **3887.8** |

Folders that are tracked but not listed: none. `public/standard_fonts/`, `node_modules/`, `dist/` and any file in `local/` other than `sg-lc.json` are not in git.

### Root

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `.gitignore` | 0.1 | Keeps node_modules, dist, public/standard_fonts, logs and everything in local/ except local/sg-lc.json out of git. | Optional |
| `README.md` | 22.1 | This file. | Optional |
| `index.html` | 11.9 | The page: toolbar, steps, panels, help text. Loads src/main.ts. | Yes |
| `package-lock.json` | 51.5 | Exact dependency versions. Recommended. `npm install` recreates it if missing (CI uses `npm ci`, which needs it). | Optional |
| `package.json` | 0.8 | Scripts (dev, laptop, build, preview) and the 5 dependencies (pdf-lib, pdfjs-dist, @types/node, typescript, vite). | Yes |
| `tsconfig.json` | 0.5 | TypeScript settings. `npm run build` type-checks with it first. | Build only |
| `vite.config.ts` | 1.1 | Vite settings: relative base, build input, and the Content-Security-Policy added to the built page. | Yes |
| **Root: 7 files** | **86.9** | | |

### .github/workflows/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `pages.yml` | 0.6 | Builds the site and publishes it to GitHub Pages on every push to main. | Optional |
| **.github/workflows: 1 files** | **0.6** | | |

### countries/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `BASE.json` | <0.1 | Changes to the built-in forms that apply to every country. Empty ({}) now. | Optional |
| `CN.json` | <0.1 | Country file for China (name only: no changes yet). | Optional |
| `HK.json` | <0.1 | Country file for Hong Kong (name only: no changes yet). | Optional |
| `ID.json` | <0.1 | Country file for Indonesia (name only: no changes yet). | Optional |
| `SG.json` | <0.1 | Country file for Singapore (name only: no changes yet). | Optional |
| `TW.json` | <0.1 | Country file for Taiwan (name only: no changes yet). | Optional |
| **countries: 6 files** | **0.2** | | |

### laptop/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `README.md` | 6.8 | Step-by-step guide for the laptop, with the part list and the checksum (written by `npm run laptop`). | Optional |
| `studio-part-1.txt` | 781.3 | GENERATED. First part of the project as text, for copying by hand. Do not edit. | Optional |
| `studio-part-2.txt` | 284.6 | GENERATED. Second part. Do not edit. | Optional |
| `unpack.py` | 19.9 | Checks the parts, writes the project files, then (with `--run`) runs npm ci, npm run build and starts the Studio on 127.0.0.1:8080. | Optional |
| **laptop: 4 files** | **1086.7** | | |

### local/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `sg-lc.json` | 134.1 | The Local LC form (a copy of a bank's LC application form). Offered in the form menu by the dev server only (`npm run dev`), never in the built site. `unpack.py --update` overwrites it with this version and never removes other files in `local/`. | Optional |
| **local: 1 files** | **134.1** | | |

### pdfbuild/js/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `before-save.js` | 0.6 | Acrobat script: warns about blank or wrong answers before the PDF is saved. | Yes |
| `check-form.js` | 0.8 | Acrobat script for the Check form button: lists what is blank or wrong. | Yes |
| `generate-qr.js` | 1.1 | Acrobat script for the Generate QR Code button (checks first, then draws the code). | Yes |
| `payload.js` | 1.6 | Acrobat script lcPayload: collects the answers into the text that goes in the QR code. | Yes |
| `print-form.js` | 0.5 | Acrobat script for Print: asks for a fresh QR code if the answers changed. | Yes |
| `qr.js` | 4.5 | Acrobat script: draws a version 40 QR code with text fields (no barcode feature needed). | Yes |
| `reset-form.js` | 0.2 | Acrobat script for the Reset button (asks first, then clears the answers). | Yes |
| `rules.js` | 6.2 | Acrobat script lcRules: required, greyed-out and red-outline rules, run on every change. | Yes |
| **pdfbuild/js: 8 files** | **15.6** | | |

### scripts/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `check-script-fill.mjs` | 1.7 | `node scripts/check-script-fill.mjs [folder]`: exits 1 if a question label or title in a form file can break or run inside the exported PDF's script. | Optional |
| `dev-save.ts` | 5.7 | Dev server only (used by vite.config.ts, never in the built site): the `/__studio/save` endpoint behind Save as default. Writes only `local/<name>.json` or `countries/<CC>.json`, same-origin requests only, keeps the old `local/` file in `local/backup/`. | Optional |
| `make-laptop-bundle.mjs` | 4.2 | `npm run laptop`: packs every tracked file except laptop/ and .github/ into laptop/studio-part-*.txt. | Optional |
| **scripts: 3 files** | **11.6** | | |

### src/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `dom.ts` | 1.1 | Small DOM helpers, file download, and the storage prefix NS ("smartform-studio:"). | Yes |
| `lc.ts` | 18.6 | The hand-built Documentary Credit application form and its sample answers. | Yes |
| `lists.ts` | 4.5 | Standard drop-down lists: currency codes and country names. | Yes |
| `main.ts` | 62.1 | The app: Design / Fill steps, form menu, country scope, save and export. | Yes |
| `panes.ts` | 2.8 | The Form builder / Code / PDF columns and their collapse buttons. | Yes |
| `pdf.ts` | 1.6 | Table of contents for src/form/: one place the rest of the app imports from. | Yes |
| `resizer.ts` | 5.3 | One draggable divider for every resizable column (mouse and keyboard). | Yes |
| `sample.ts` | 9.0 | Sample forms and believable sample answers ("Fill with sample"). | Yes |
| `studio-qr.ts` | 6.6 | Generate QR Code in the Fill step: runs the form's script, draws the code on the PDF. | Yes |
| `styles.css` | 23.9 | Styles for the page, toolbar, panels and Fill step. | Yes |
| `text.ts` | 15.9 | Reads PDFs with no form fields (pdf.js): text, label/value pairs, blanks. Loaded only when needed. | Yes |
| **src: 11 files** | **148.0** | | |

### src/canvas/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `canvas.css` | 44.5 | Styles for the Design canvas, panels, inspector and code pane. | Yes |
| `canvas.ts` | 203.2 | The Design editor: add/outline/pages panels, drag and resize, inspector, modes. | Yes |
| `clean-form.ts` | 8.8 | Makes a form from outside (saved copy, imported PDF, country file) safe, or drops bad parts. | Yes |
| `code-pane.ts` | 5.0 | The code pane beside the pages: shows the form file, reads edits back. | Yes |
| `conditions.ts` | 36.4 | Rules in plain words: Optional / Always required / Only if, and the IF / THEN cards. | Yes |
| `edit.ts` | 6.6 | The few in-place edits to a form (find a question, who depends on it, avoid rule loops). | Yes |
| `form-file.ts` | 5.9 | Writes a form as an lc-form Python form file (forms/<name>_form.py). | Yes |
| `forms.ts` | 3.5 | Loads the built-in forms (smartforms.json) and, in dev only, the forms in local/ (with their file names, and the pictures stored inside them). | Yes |
| `guides.ts` | 1.9 | Alignment guides and snapping while a box is dragged or resized. | Yes |
| `if-then.ts` | 6.5 | Groups rules by the question that decides them (the IF / THEN view). | Yes |
| `image-store.ts` | 8.7 | Stores uploaded pictures by SHA-256 hash in memory and IndexedDB; cleans each file on the way in. | Yes |
| `images-of.ts` | 0.4 | Lists the picture hashes a form uses. | Yes |
| `latest.ts` | 0.5 | Helper: when async jobs overlap, only the newest one is applied. | Yes |
| `layout.ts` | 80.6 | The layout engine: where every section, question and box goes on the pages. | Yes |
| `legacy-copy.ts` | 1.2 | Converts an older saved form shape to the current one when it is opened. | Yes |
| `lines.ts` | 1.7 | Several one-line questions combined in one box ("lines"). | Yes |
| `metrics.json` | 25.9 | Helvetica/Arial character widths, used by layout.ts to measure text. | Yes |
| `open-form.ts` | 2.0 | Safe opening of an outside form: clean, load pictures, dry-run, then swap in. | Yes |
| `read-form-file.ts` | 11.5 | Reads a form file (Python) back into a form, so editing the code changes the canvas. | Yes |
| `render.ts` | 5.6 | Draws the laid-out form as SVG pages. | Yes |
| `review.ts` | 10.3 | Design review: problems and tips about a form. | Yes |
| `smartforms.json` | 204.5 | DATA. The 14 built-in smart forms and the shared lists (currencies, countries). Paste whole. | Yes |
| `version-diff.ts` | 1.9 | Plain-words differences between a saved version and the working copy. | Yes |
| `versions-panel.ts` | 9.9 | The Versions tab: save, restore, rename, delete, make default (in the dev server, make default also writes the form's file). | Yes |
| `versions.ts` | 7.0 | Saved versions of a form (browser storage), with size caps and safe reading. | Yes |
| **src/canvas: 26 files** | **685.5** | | |

### src/countries/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `merge.ts` | 67.2 | Country versions: merges a country file into the base forms, and works out the changes to record. | Yes |
| `store.ts` | 4.6 | Country list; reads countries/*.json and the copies edited in this browser. | Yes |
| **src/countries: 2 files** | **71.7** | | |

### src/fill/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `doc.ts` | 7.7 | A stand-in for Acrobat's document (fields, getField, etc.) so the forms' scripts can run in the browser. | Yes |
| `edited.ts` | 1.4 | Fill engine for an edited smart form: builds the script from the edited form's data. | Yes |
| `engine.ts` | 9.0 | Runs one form's own Acrobat scripts against doc.ts (events, calculate, buttons). | Yes |
| **src/fill: 3 files** | **18.1** | | |

### src/fill/gen/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `bg_amendment_form.ts` | 79.7 | GENERATED. Acrobat scripts for Amendment to Banker's Guarantee. Do not edit. | Optional |
| `bg_form.ts` | 92.4 | GENERATED. Acrobat scripts for Banker's Guarantee Application. Do not edit. | Optional |
| `bill_of_exchange_eblc_form.ts` | 70.6 | GENERATED. Acrobat scripts for Bill of Exchange (Export Documentary Credit). Do not edit. | Optional |
| `bill_of_exchange_form.ts` | 70.6 | GENERATED. Acrobat scripts for Bill of Exchange (Generic). Do not edit. | Optional |
| `bill_of_exchange_obc_form.ts` | 70.1 | GENERATED. Acrobat scripts for Bill of Exchange (Export Documentary Collection). Do not edit. | Optional |
| `buttons.ts` | 22.0 | GENERATED. Scripts of the buttons (Check form, Generate QR Code, ...) shared by all forms. Do not edit. | Yes |
| `dynamic.ts` | 81.9 | GENERATED. The rules script as a function of the form's data, used for edited forms. Do not edit. | Yes |
| `eblc_form.ts` | 98.0 | GENERATED. Acrobat scripts for Handling / Financing of Documents under Export Documentary Credit. Do not edit. | Optional |
| `export_financing_form.ts` | 86.7 | GENERATED. Acrobat scripts for Application for Export Financing. Do not edit. | Optional |
| `import_financing_form.ts` | 96.0 | GENERATED. Acrobat scripts for Import Financing. Do not edit. | Optional |
| `lc_amendment_form.ts` | 78.0 | GENERATED. Acrobat scripts for Amendment to Original Documentary Credit. Do not edit. | Optional |
| `lc_form.ts` | 111.1 | GENERATED. Acrobat scripts for Irrevocable Documentary Credit Application. Do not edit. | Optional |
| `lc_pipe_form.ts` | 133.6 | GENERATED. Acrobat scripts for the same application with the pipe-delimited QR code. Do not edit. | Optional |
| `obc_form.ts` | 94.0 | GENERATED. Acrobat scripts for Export Documentary Collection application. Do not edit. | Optional |
| `sblc_amendment_form.ts` | 79.7 | GENERATED. Acrobat scripts for Amendment to Standby Letter of Credit. Do not edit. | Optional |
| `sblc_form.ts` | 84.5 | GENERATED. Acrobat scripts for Standby Letter of Credit Application. Do not edit. | Optional |
| **src/fill/gen: 16 files** | **1348.9** | | |

### src/form/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `acrobat-script.ts` | 13.5 | Writes the checks into the PDF as Acrobat JavaScript (loads pdfbuild/js/*.js). | Yes |
| `build.ts` | 35.9 | Builds a fillable PDF (pdf-lib) from a form description; stores the description inside it. | Yes |
| `dates.ts` | 3.9 | Date questions: drop-down of real dates plus Acrobat's calendar box. | Yes |
| `look.ts` | 2.7 | Page size, margins, colours and drawing helpers for the PDF. | Yes |
| `read.ts` | 4.0 | Reads a filled PDF back: every answer with its question. | Yes |
| `red-frames.ts` | 7.2 | Red frames and grey shading that work without JavaScript (tick-box copies). | Yes |
| `rules.ts` | 1.5 | "Is this question required / does it apply right now?" in TypeScript. | Yes |
| `stored-template.ts` | 1.7 | Stores the form description inside its PDF and reads it out again. | Yes |
| `types.ts` | 15.4 | The vocabulary: question, rule, section, template, answer formats, text helpers. | Yes |
| `upload.ts` | 6.1 | Turns an uploaded PDF into a form description. | Yes |
| **src/form: 10 files** | **91.9** | | |

### src/smartform/

| File | KB | What it does | Needed to run? |
|---|---:|---|---|
| `acrobat-js.ts` | 112.0 | GENERATED. Acrobat script texts and the menu script used when writing smart-form PDFs. Paste whole. | Yes |
| `edited.ts` | 1.0 | Tells whether a smart form still equals the built-in one or has been edited. | Yes |
| `form-pdf.ts` | 25.2 | Writes one smart form as a fillable PDF with its Acrobat scripts (pdf-lib). | Yes |
| `labels-patch.d.ts` | 0.1 | Type declaration for labels-patch.js. | Build only |
| `labels-patch.js` | 1.1 | Adds the questions' wording to the QR payload script for edited forms. | Yes |
| `menu-pdf.ts` | 12.6 | Writes the main-menu PDF: one menu page plus every form. | Yes |
| `rules.ts` | 11.3 | Fills in the rules table and document script for one form. | Yes |
| `text.ts` | 1.7 | Small number/text helpers shared by the PDF writers. | Yes |
| **src/smartform: 8 files** | **165.0** | | |

## Copy to a laptop by hand

For a laptop that cannot download files or use git, but can open github.com and has Node.js and Python: `laptop/` holds the whole project as a few big text parts plus `unpack.py`. You copy each one from GitHub's Raw view into Notepad, then one command (`py unpack.py --run`) rebuilds the project, installs it and starts the Studio. Step by step, with the checksum to compare: [laptop/README.md](laptop/README.md).

After you change any tracked file, run `npm run laptop` and commit the new `laptop/studio-part-*.txt` (and the checksum line it writes into `laptop/README.md`) before you push. The parts are generated: never edit them by hand.

## Copying to another computer by hand

The manual route, file by file. (The bundle above does all of this for you.) Copy in this order.

1. Root files: `package.json`, `package-lock.json` (optional), `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`.
2. `pdfbuild/js/` (8 small files).
3. `countries/` (6 tiny files; optional).
4. `src/` top-level files: `main.ts`, `dom.ts`, `pdf.ts`, `panes.ts`, `resizer.ts`, `sample.ts`, `lc.ts`, `lists.ts`, `studio-qr.ts`, `text.ts`, `styles.css`.
5. `src/form/`, `src/countries/`, `src/smartform/`.
6. `src/canvas/` (includes the two data files `smartforms.json` and `metrics.json`).
7. `src/fill/` (`doc.ts`, `edited.ts`, `engine.ts`), then `src/fill/gen/`.

Folders you must create: `pdfbuild/js`, `countries`, `src/canvas`, `src/countries`, `src/fill/gen`, `src/form`, `src/smartform`. Also create `local/` and copy `local/sg-lc.json` into it (optional: the Local LC form, dev server only). Do not create `public/`, `node_modules/` or `dist/`; they are made when needed. (`.github/workflows/pages.yml` is only for GitHub Pages; skip it on a work laptop.)

The 10 biggest files (the long pastes):

1. `src/canvas/smartforms.json` - 205 KB
2. `src/canvas/canvas.ts` - 193 KB
3. `src/fill/gen/lc_pipe_form.ts` - 134 KB
4. `src/smartform/acrobat-js.ts` - 112 KB
5. `src/fill/gen/lc_form.ts` - 111 KB
6. `src/fill/gen/eblc_form.ts` - 98 KB
7. `src/fill/gen/import_financing_form.ts` - 96 KB
8. `src/fill/gen/obc_form.ts` - 94 KB
9. `src/fill/gen/bg_form.ts` - 92 KB
10. `src/fill/gen/export_financing_form.ts` - 87 KB

`src/fill/gen/*.ts`, `src/smartform/acrobat-js.ts` and `src/canvas/smartforms.json` are generated data. Paste them whole. Do not edit them. They are produced by scripts in the lc-form project, which is not in this repo, so a damaged copy cannot be regenerated here: copy again from the original.

Check after copying:

```
npm install && npm run build
```

It must finish with no errors. If it prints a type error naming a file, that file was probably pasted short or wrong. Compare its size with the table above.

## Your own forms

Put your own forms as JSON files in `local/` (for example `local/my-form.json`). They show up in the form picker in the dev server (`npm run dev`) only. Only `local/sg-lc.json` (the Local LC form) is committed and included in the laptop bundle; every other file you put in `local/` is git-ignored, so it stays private. None of it is in the built site (`npm run build`). On the laptop, `unpack.py --update` never removes your own files in `local/`; it only overwrites `local/sg-lc.json` with the bundled version.

**Save as default writes the file.** When you run `npm run dev`, Save as default also writes the form to disk: a Local form goes back to its own `local/<name>.json` (the old copy is kept in `local/backup/`, which is git-ignored; logo and pictures are stored inside the file, so it is complete on another computer), and a smart form's changes go to `countries/<CC>.json` (`BASE.json` for All). Next time you start the Studio, picking the form from the menu opens that file. A smart form's copy kept in this browser still wins over the file until you clear it. The built site (`npm run build`, GitHub Pages) has no such endpoint and never writes files.
