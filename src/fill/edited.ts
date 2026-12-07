// AN EDITED SMART FORM IN THE FILL ENGINE. The same scripts as the stock forms (lc-form's document script and button scripts), but
// filled in from the form as edited (country version, changes-file edits, new questions and sections, rules), the way the exported
// PDF's own script is (smartform/rules.ts scriptData): so its Generate QR Code checks, text and codes are the PDF's. Loaded only when
// a form has been edited (studio-qr.ts), since it carries the rules builder.
import type { Template, Values } from "../form/types";
import { rulesTable, scriptData } from "../smartform/rules";
import { Engine, type FormScripts } from "./engine";
import { document } from "./gen/dynamic";

const run = document as unknown as (this: unknown, ...args: unknown[]) => ReturnType<FormScripts["document"]>; // (generated JavaScript: its types are guesses)

export function openEdited(t: Template, values: Values): Engine {
  const d = scriptData(t, rulesTable(t));
  const scripts: FormScripts = {
    document(this: unknown, app, color, display, console) {
      return run.call(this, app, color, display, console, d.model, d.deps, d.checks, d.dates, Object.fromEntries(d.groups), d.long, d.form, d.version, d.labels, t.pipe);
    },
    keys: {}, ruleEvents: {}, sectionButtons: {}, // keystroke / blur scripts are the Fill page's own; the QR path needs only the document script
  };
  return new Engine({ file: t.file ?? "", form: t, defaults: values, pdfName: null }, scripts);
}
