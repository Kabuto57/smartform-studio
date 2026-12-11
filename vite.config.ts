import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { devSave } from "./scripts/dev-save";
import { fillEngine } from "./scripts/fill-engine-plugin";

// Nothing loads or is sent anywhere except the site itself; the preview is drawn on canvases.
const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'", "img-src 'self' blob: data:",
  "font-src 'self' data: blob:", "connect-src 'self'", "base-uri 'none'", "form-action 'none'",
].join("; ");
const csp = (): Plugin => ({
  name: "csp",
  apply: "build", // the dev server needs inline scripts and a websocket
  transformIndexHtml: html => html.replace("<head>", `<head>\n  <meta http-equiv="Content-Security-Policy" content="${CSP}">`),
});

export default defineConfig({
  base: "./",
  plugins: [csp(), devSave(), fillEngine()],
  optimizeDeps: { include: ["pdf-lib", "pdfjs-dist"] },
  build: {
    target: "es2022", chunkSizeWarningLimit: 1500,
    rollupOptions: { input: { index: fileURLToPath(new URL("index.html", import.meta.url)) } },
  }, // pdf.js is ~1 MB, loaded only when a PDF needs it
});
