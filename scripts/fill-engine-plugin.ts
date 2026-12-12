// The Fill step's copy of the Acrobat rules engine, made from the SAME files the PDF's document script is (src/smartform/js/document.js and pipe.js), so the PDF
// and the Fill step cannot drift apart. The browser build forbids eval (CSP), so the function is written out as a module at build time:
//   import { document } from "virtual:fill-engine";   // document(app, color, display, console, MODEL, DEPS, CHECKS, DATES, GROUPS, LONG, FORM, VERSION, PIPE, CURDEC) -> the library
// In the PDF the __NAMES__ are filled in as text (pdf.ts documentScript); here they are the function's parameters, so `{__GROUPS__}` (a list of "id": [...] pairs
// in the PDF) is simply `__GROUPS__` (an object).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const ID = "virtual:fill-engine", RESOLVED = "\0" + ID;
const JS = (name: string) => fileURLToPath(new URL(`../src/smartform/js/${name}`, import.meta.url));
const PARAMS = ["app", "color", "display", "console", "__MODEL__", "__DEPS__", "__CHECKS__", "__DATES__", "__GROUPS__", "__LONG__", "__FORM__", "__VERSION__", "__PIPE__", "__CURDEC__", "__ZH__"];
const LIBRARY = ["lcRules", "lcPayload", "lcDrawQr", "lcDates", "lcQrMatrix", "lcWords"], OPTIONAL = ["lcFirst", "lcLastPage", "lcPagesFor", "lcPipeStoredMatches", "lcPipeText", "lcQrCheck", "lcState"];

/** The module's text: the function that runs document.js and pipe.js on the form's data and returns the library the Fill step calls. */
export function engineSource(): string {
  const body = (readFileSync(JS("document.js"), "utf8") + "\n" + readFileSync(JS("pipe.js"), "utf8")).replaceAll("{__GROUPS__}", "__GROUPS__")
    .replace("%\\\\r\\\\n]\";", "%\\\\r\\\\n]\"; if (__ZH__) OTHER_CHARACTERS = OTHER_CHARACTERS.replace(/\\]$/, \"\\u3000-\\u303f\\u3400-\\u4dbf\\u4e00-\\u9fff\\uff00-\\uffef]\"); // a form with Chinese: its plain boxes take it (pdf.ts documentScript does the same)");
  const lib = [...LIBRARY.map(n => `${n}: ${n}`), ...OPTIONAL.map(n => `${n}: typeof ${n} != "undefined" ? ${n} : undefined`)].join(", ");
  return `// @ts-nocheck: the Acrobat JavaScript of src/smartform/js, as a function of the form's data (made by scripts/fill-engine-plugin.ts)\nexport const document = function (${PARAMS.join(", ")}) {\n${body}\nreturn { ${lib} };\n};\n`;
}

export const fillEngine = (): Plugin => ({
  name: "fill-engine",
  resolveId: id => (id === ID ? RESOLVED : undefined),
  load(id) {
    if (id !== RESOLVED) return undefined;
    this.addWatchFile(JS("document.js")); this.addWatchFile(JS("pipe.js"));
    return engineSource();
  },
});
