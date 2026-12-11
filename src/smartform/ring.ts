// The rounded red outline of a form with `ring` (Template.ring): the document script template with four small changes, applied only to such forms
// (every other form's script is the template untouched). The outline is a read-only box "<id>__ring" (layout.ts) that the rules engine shows while the
// question has a problem (blank mandatory or wrong) and hides otherwise; the answer box itself is never painted red (Acrobat cannot round a border),
// and is not marked Required (Acrobat would outline that in a sharp red rectangle). `tint == 2` in the rules table: no border, no fill.
const SWAPS: [string, string][] = [
  ["    else if (tint) { field.lineWidth = 0; field.strokeColor = color.transparent; field.fillColor = OLD_GREY_FILL; }",
   "    else if (tint == 2) { field.lineWidth = 0; field.strokeColor = color.transparent; field.fillColor = color.transparent; }\n    else if (tint) { field.lineWidth = 0; field.strokeColor = color.transparent; field.fillColor = OLD_GREY_FILL; }"],
  ["    if (problem) {\n      field.borderStyle = \"solid\";",
   "    if (tint == 2) {\n      field.lineWidth = 0;\n      field.strokeColor = color.transparent;\n      field.fillColor = color.transparent;\n    } else if (problem) {\n      field.borderStyle = \"solid\";"],
  ["if (question.hasRule && question.kind != \"checks\") field.required",
   "if (question.hasRule && question.kind != \"checks\" && !question.ring) field.required"],
  ["          else paintGrey(field, question.kind, boxName, question.underlined, question.tint);\n        }\n",
   "          else paintGrey(field, question.kind, boxName, question.underlined, question.tint);\n        }\n" +
   "        if (question.ring) {   // the rounded red outline: shown while there is a problem, hidden otherwise\n" +
   "          field = d.getField(id + \"__ring\");\n" +
   "          boxName = applies && shownNow && problem ? display.visible : display.hidden;\n" +
   "          if (field && state.st[id + \"__ring\"] !== boxName) { state.st[id + \"__ring\"] = boxName; field.display = boxName; }\n" +
   "        }\n"],
];
/** The document script template with the rounded outline added (before the script is filled in or renamed for the menu PDF). */
export const withRing = (script: string): string => {
  for (const [from] of SWAPS) if (script.split(from).length !== 2) throw new Error(`document.js changed: the rounded outline patch (src/smartform/ring.ts) no longer fits: ${from.slice(0, 50)}`);
  return SWAPS.reduce((s, [from, to]) => s.replace(from, () => to), script);
};
