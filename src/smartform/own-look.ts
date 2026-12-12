// A box that has its own colours (the form's profile, a question's `look`): the document script template with four small changes, applied only to a form with such a box
// (every other form's script is the template untouched). The rules table gives the question `own` = [stroke colour, line width, fill colour], as layout.ts / pdf.ts wrote the box,
// and paintActive puts those back when it repaints the box after a red or grey one, instead of the black outline and white fill.
const SWAPS: [string, string][] = [
  ["function paintActive(field, underlined, problem, tint) {", "function paintActive(field, underlined, problem, tint, own) {"],
  ["    } else if (underlined) {\n      field.borderStyle = \"underline\";",
   "    } else if (own) {\n      field.borderStyle = \"solid\";\n      field.lineWidth = own[1];\n      field.strokeColor = [\"RGB\"].concat(own[0]);\n      field.fillColor = [\"RGB\"].concat(own[2]);\n    } else if (underlined) {\n      field.borderStyle = \"underline\";"],
  ["if (applies) paintActive(field, question.underlined, problem, question.tint);", "if (applies) paintActive(field, question.underlined, problem, question.tint, question.own);"],
];
/** The document script template with the box's own colours kept (before the script is filled in or renamed for the menu PDF). Throws when document.js has moved on from these anchors. */
export const withOwnLook = (script: string): string => {
  for (const [from] of SWAPS) if (script.split(from).length !== 2) throw new Error(`document.js changed: the own-colours patch (src/smartform/own-look.ts) no longer fits: ${from.slice(0, 50)}`);
  return SWAPS.reduce((s, [from, to]) => s.replace(from, () => to), script);
};
