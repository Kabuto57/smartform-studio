// Check: text from a form file (title, question wording) must never be read as a script placeholder or run as script.
// Usage: node scripts/check-script-fill.mjs [project folder]   (exits 1 on failure; the folder lets it run on another checkout)
import { resolve } from "node:path";
import { createRequire } from "node:module";
const root = resolve(process.argv[2] ?? ".");
const { createServer } = createRequire(resolve(root, "package.json"))("vite");
const server = await createServer({ root, logLevel: "silent", server: { middlewareMode: true }, appType: "custom" });
let bad = 0;
try {
  const { documentScript, rulesTable } = await server.ssrLoadModule("/src/smartform/rules.ts");
  const { GUARANTEE } = await server.ssrLoadModule("/src/sample.ts");
  const attempts = {
    "title + __FORM__ label": ["+(globalThis.PWN='injected via title')+", "Name __FORM__"],
    "__DEPS__ label": [GUARANTEE.title, "Name __DEPS__ x"],
  };
  for (const [name, [title, label]] of Object.entries(attempts)) {
    const form = structuredClone(GUARANTEE);
    form.title = title;
    form.sections[0].fields.find(q => q.kind === "text").label = label;
    delete globalThis.PWN;
    try {
      const js = documentScript(form, rulesTable(form));
      const fn = new Function(js); // a SyntaxError here means a label broke the script
      try { fn.call({}); } catch { /* Acrobat's objects are missing here: only whether the title ran matters */ }
      if (globalThis.PWN) throw new Error("PWN defined");
      console.log("ok  ", name);
    } catch (e) { bad++; console.log("FAIL", name, "-", String(e.message ?? e).slice(0, 100)); }
  }
} finally { await server.close(); }
process.exit(bad ? 1 : 0);
