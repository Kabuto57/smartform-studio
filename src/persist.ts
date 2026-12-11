// PERSISTENCE: the working draft (IndexedDB, with localStorage as the fallback and the one-time source) and the template .json file (Export / Import).
// The draft is the form's own JSON (src/model.ts Template), nothing else: pictures are kept by hash in "studio-images" (storage.ts) and are embedded only in the exported file.
// A template file is { app, kind: "template", version, saved, template }; it is read back with the same cleanForm as every form from outside.
import { NS } from "./dom";
import { slug, type Template } from "./model";
import { cleanForm, imageBytes } from "./storage";

/** The old (and fallback) home of the draft. IndexedDB has no size limit worth naming here; localStorage holds about 5 MB. */
export const DRAFT_LS = `${NS}pdf-template-studio`;
const DB = `${NS}studio-draft`, WAIT = 3000;
let dbp: Promise<IDBDatabase | undefined> | undefined;
// ponytail: a database that never answers is given up for this page load (the draft then lives in localStorage); reload to try again
const db = () => (dbp ??= new Promise<IDBDatabase | undefined>(res => {
  const timer = setTimeout(() => res(undefined), WAIT), done = (d?: IDBDatabase) => { clearTimeout(timer); res(d); };
  try {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => done(r.result);
    r.onerror = r.onblocked = () => done();
  } catch { done(); }
}));
/** One request, resolved when its transaction has committed (a write is on disk), rejected if there is no database. */
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  if (!d) throw new Error("no IndexedDB");
  return new Promise<T>((ok, no) => { const t = d.transaction("kv", mode), r = f(t.objectStore("kv")); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); });
}
const ls = (f: () => string | null | void) => { try { return f() ?? null; } catch { return null; } };

/** The saved draft's JSON text, or null. A copy still in localStorage (written by an older version, or by flushDraft, or because IndexedDB failed) is the newest: it is used and moved. */
export async function loadDraft(): Promise<string | null> {
  const old = ls(() => localStorage.getItem(DRAFT_LS));
  if (old !== null) { void saveDraft(old); return old; } // migration: the old key is removed only after IndexedDB took the copy
  try { return (await tx("readonly", s => s.get("draft")))?.json ?? null; } catch { return null; }
}
/** Writes the draft to IndexedDB; if that fails, to localStorage. True if one of them took it. */
export async function saveDraft(json: string): Promise<boolean> {
  try {
    await tx("readwrite", s => s.put({ json, saved: Date.now() }, "draft"));
    ls(() => { if (localStorage.getItem(DRAFT_LS) === json) localStorage.removeItem(DRAFT_LS); }); // (a newer copy flushDraft left there stays)
    return true;
  } catch { return ls(() => { localStorage.setItem(DRAFT_LS, json); return ""; }) !== null; }
}
/** Synchronous, for a page that is closing (IndexedDB may not finish): the next load takes this copy and moves it. */
export const flushDraft = (json: string) => { ls(() => { localStorage.setItem(DRAFT_LS, json); }); };
/** Asks the browser not to clear this site's storage when it is short of room (no effect where a policy clears it on exit). */
export const keepStorage = () => { void navigator.storage?.persist?.().catch(() => {}); };

// ---- The template file
export const APP = "smartform-studio", MAX_FILE = 60 * 1024 * 1024;
type Pic = { img: string; src?: string };
/** Puts every picture's bytes into the form itself (`src`, base64; the file's own bytes if `kept` has them), as a Local form's file does. Throws a sentence if one is missing. */
export async function embedPictures<T extends Template>(f: T, kept?: Map<string, string>): Promise<T> {
  for (const it of [f.logo, ...f.sections.flatMap(x => x.blocks ?? []).filter(x => x.type === "image")] as (Pic | undefined)[]) {
    if (!it?.img) continue;
    let src = kept?.get(it.img);
    if (!src) {
      const im = await imageBytes(it.img);
      if (!im) throw new Error("a picture is not available in this browser");
      src = btoa(Array.from(im.bytes, b => String.fromCharCode(b)).join(""));
    }
    it.src = src; it.img = "";
  }
  return f;
}
/** The template file's text: the whole form, with its pictures inside. */
export async function templateText(t: Template, kept?: Map<string, string>): Promise<string> {
  const template = await embedPictures(structuredClone(t), kept);
  return `${JSON.stringify({ app: APP, kind: "template", version: 1, saved: new Date().toISOString(), template }, null, 1)}\n`;
}
/** <form-slug>-template-YYYY-MM-DD.json (local date) */
export const templateFileName = (t: Template, d = new Date()) => `${slug(t.title).replace(/_/g, "-")}-template-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`;
/** A template file read back and made safe (cleanForm; what is not well-formed is dropped). Throws a sentence. Pictures are still inside it: run withLogo (storage.ts) next. */
export function readTemplate(text: string): Template {
  if (text.length > MAX_FILE) throw new Error("the file is too big");
  let j: unknown;
  try { j = JSON.parse(text, (k, v) => (k === "__proto__" ? undefined : v)); } catch { throw new Error("it is not JSON"); } // (a "__proto__" key would change the form object's prototype when it is copied in)
  const o = j as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || o.app !== APP || o.kind !== "template") throw new Error("it is not a SmartForm Studio template file");
  if (o.version !== 1) throw new Error(`template file version ${String(o.version).slice(0, 20)} is not supported`);
  const f = cleanForm(o.template) as Template & Record<string, unknown>;
  if ("base" in f && !(typeof f.base === "string" && /^[A-Za-z0-9+/]*={0,2}$/.test(f.base))) delete f.base; // an uploaded PDF is base64 or it is not one
  for (const k of ["file", "pdfName"]) if (k in f && !(typeof f[k] === "string" && /^[\w.-]{1,80}$/.test(f[k] as string))) delete f[k]; // (they become file names)
  return f;
}
