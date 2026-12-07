// The one change an EDITED smart form makes to lc-form's payload script (lcPayload): the answers' questions travel in the QR code
// too ("labels": answered question id -> its wording), so a reader that has never seen the edited form can still show them.
// Plain JavaScript with no imports: src/smartform/rules.ts (the PDF's script, placeholders already filled) and scripts/dynamic-engine.mjs
// (the studio's own copy, placeholders still in) both use it. A form that is not edited never gets it, so its QR code is exactly lc-form's.
const PAYLOAD_LINE = /var out = \{"form": [^\n]*"data": data\};/;
/** The script text with the labels added; `labels` is JavaScript for the table of every question's wording (id -> label). */
export const withLabels = (script, labels) => {
  if (!PAYLOAD_LINE.test(script)) throw new Error("lcPayload changed: the labels patch (src/smartform/labels-patch.js) no longer fits");
  return script.replace(PAYLOAD_LINE, line => line + "\n  var LABELS = " + labels + ", shown = {}, labelKey;\n  for (labelKey in data) if (LABELS[labelKey]) shown[labelKey] = LABELS[labelKey];\n  out.labels = shown;");
};
