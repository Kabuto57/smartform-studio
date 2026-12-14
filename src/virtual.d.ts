// The Fill step's rules engine, built from src/smartform/js by scripts/fill-engine-plugin.ts (the same text the PDF's document script is).
declare module "virtual:fill-engine" {
  export const document: (...args: unknown[]) => Record<string, unknown>;
}
// fontkit 2.x (the alias in package.json) ships no types; src/cjk.ts reads it as any.
declare module "@pdf-lib/fontkit";
