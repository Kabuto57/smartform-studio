// WHAT THE STUDIO KEEPS: saved versions (and their panel), uploaded pictures, the built-in smart forms and the Local forms, and turning a form that came from outside into one the studio can open.
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/canvas/versions.ts             VERSION HISTORY (browser only): saved snapshots of one form in one scope (All or a country
//   src/canvas/image-store.ts          UPLOADED IMAGES by SHA-256 hash. A form refers to a picture by its hash only; the bytes li
//   src/canvas/images-of.ts            
//   src/canvas/latest.ts               
//   src/canvas/legacy-copy.ts          An older fixed copy kept every piece of printed text as its own section (no title, no ques
//   src/canvas/clean-form.ts           The ONE place a form from outside (the copy saved in this browser, an imported PDF or XFA 
//   src/canvas/forms.ts                The smart forms, copied from the lc-form project by scripts/smartforms.py (rerun it after 
//   src/canvas/open-form.ts            Opening a form that came from outside (a saved copy, an imported PDF, another version): cl
//   src/canvas/version-diff.ts         Plain-words differences between a saved version's form and the working copy, for the Versi
//   src/canvas/versions-panel.ts       The Versions tab (left panel, beside Pages): this form's saved versions in the selected sc

import { NS, h } from "./dom";
import {
  slug, type Template, type Block, type ButtonEdit, type Field, type HeaderButtons, type HeaderSizes, type Logo, type Rule, type RuleEdit, type Section,
  type Values,
} from "./model";
import { validLines, pagesSvg, allFields } from "./editor";
import { H, HEADER_SIZE, W, layout } from "./layout";
import { review } from "./rules-ui";
import { diffForm, canon, COUNTRY_NAMES } from "./countries";
import DATA from "./smartforms.json";

// ===== from src/canvas/versions.ts ==============================================================================

// VERSION HISTORY (browser only): saved snapshots of one form in one scope (All or a country), one of them flagged default.
// A snapshot's `data` is JSON text: for a smart form the changes-file entry for that form and scope (FormChanges), for any other form the cleaned Template.
// It is read back like a file (readCountry / cleanForm): everything here is untrusted, a bad entry is left out and said, never thrown.
// The version list is kept in localStorage under KEY; Git stays the shared history through the changes file.
export interface Version { id: string; scope: string; form: string; time: number; n: number; name?: string; default?: boolean; data: string }

export const KEY = `${NS}studio-versions`;
export const UNREADABLE = `${NS}studio-versions-unreadable`; // a copy of what could not be read, kept before anything is written over it
export const MAX_PER = 50;            // per form + scope; the oldest non-default is dropped first
export const MAX_ONE = 400_000;       // characters of one snapshot
export const MAX_ALL = 3_000_000;     // characters of the whole list (localStorage holds about 5 MB)
export const NAME_MAX = 60;

const isScope = (x: unknown) => x === "" || (typeof x === "string" && /^[A-Z]{2}$/.test(x));
const isVersion = (x: unknown): x is Version => {
  const v = x as Record<string, unknown> | null;
  return !!v && typeof v === "object" && !Array.isArray(v) && typeof v.id === "string" && v.id.length > 0 && v.id.length <= 64 && isScope(v.scope)
    && typeof v.form === "string" && v.form.length > 0 && v.form.length <= 200 && typeof v.time === "number" && Number.isFinite(v.time) && (v.n === undefined || (Number.isInteger(v.n) && (v.n as number) > 0))
    && (v.name === undefined || (typeof v.name === "string" && v.name.length <= NAME_MAX)) && (v.default === undefined || typeof v.default === "boolean")
    && typeof v.data === "string" && v.data.length <= MAX_ONE;
};

/** What the last read left out, in words (empty when all was fine). */
export let problem = "";
/** Everything stored, oldest first. Anything unreadable is left out (a copy of the raw text is kept under UNREADABLE) and `problem` says so. */
function all(): Version[] {
  problem = "";
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { return []; }
  if (raw === null) return [];
  let list: unknown;
  try { list = JSON.parse(raw); } catch { list = undefined; }
  if (!Array.isArray(list)) { keep(raw); problem = "The saved versions in this browser could not be read, so the list starts empty (a copy was kept)."; return []; }
  const ok = list.filter(isVersion); // (isVersion lets an entry without n through: it is numbered just below)
  // numbers: an entry saved before versions were numbered gets the next free one, in time order, per form + scope
  const top = new Map<string, number>();
  for (const v of ok) if (v.n) top.set(`${v.form}\n${v.scope}`, Math.max(top.get(`${v.form}\n${v.scope}`) ?? 0, v.n));
  for (const v of [...ok].sort((a, b) => a.time - b.time)) if (!v.n) { const k = `${v.form}\n${v.scope}`; v.n = (top.get(k) ?? 0) + 1; top.set(k, v.n); }
  // one default per form + scope: the newest flagged one wins
  const seen = new Set<string>();
  for (const v of [...ok].reverse()) if (v.default) { const k = `${v.form}\n${v.scope}`; if (seen.has(k)) delete v.default; else seen.add(k); }
  if (ok.length !== list.length) { keep(raw); problem = `${list.length - ok.length} saved version${list.length - ok.length === 1 ? "" : "s"} could not be read and ${list.length - ok.length === 1 ? "was" : "were"} left out (a copy was kept).`; }
  return ok;
}
function keep(raw: string) { try { if (localStorage.getItem(UNREADABLE) === null) localStorage.setItem(UNREADABLE, raw); } catch { /* not kept */ } }
function write(list: Version[]): string | undefined {
  try { localStorage.setItem(KEY, JSON.stringify(list)); return undefined; } catch { return "Browser storage is full or blocked, so the version was not saved."; }
}
const size = (list: Version[]) => list.reduce((n, v) => n + v.data.length + 160, 0);
const ids = () => `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** The versions of one form in one scope, newest first. */
export const versionsOf = (form: string, scope: string): Version[] => all().filter(v => v.form === form && v.scope === scope).sort((a, b) => b.time - a.time);
export const defaultOf = (form: string, scope: string): Version | undefined => versionsOf(form, scope).find(v => v.default);

/** The number the next version of this form in this scope gets (Version 1, 2, 3 ...). */
export const nextNumber = (form: string, scope: string) => Math.max(0, ...all().filter(v => v.form === form && v.scope === scope).map(v => v.n)) + 1;

/** Saves a snapshot (optionally as the default). Returns the version, or why it was refused. */
export function saveVersion(form: string, scope: string, data: string, opts: { name?: string; makeDefault?: boolean } = {}): { version: Version } | { why: string } {
  if (data.length > MAX_ONE) return { why: "This form is too big to keep a version of in the browser." };
  const list = all();
  const v: Version = { id: ids(), scope, form, time: Date.now(), n: Math.max(0, ...list.filter(o => o.form === form && o.scope === scope).map(o => o.n)) + 1, data, ...(opts.name?.trim() && { name: opts.name.trim().slice(0, NAME_MAX) }) };
  if (opts.makeDefault) { for (const o of list) if (o.form === form && o.scope === scope) delete o.default; v.default = true; }
  list.push(v);
  const drop = (pred: (o: Version) => boolean) => { const i = list.findIndex(o => o !== v && !o.default && pred(o)); if (i >= 0) list.splice(i, 1); return i >= 0; };
  while (list.filter(o => o.form === form && o.scope === scope).length > MAX_PER) if (!drop(o => o.form === form && o.scope === scope)) break; // list is oldest first
  while (size(list) > MAX_ALL) if (!drop(() => true)) return { why: "The saved versions take too much room in the browser: delete some in the Versions tab." };
  const why = write(list);
  return why ? { why } : { version: v };
}
/** Changes one stored version in place (rename, make default); returns why not, or undefined. */
function change(id: string, f: (v: Version, all: Version[]) => string | undefined): string | undefined {
  const list = all(), v = list.find(x => x.id === id);
  if (!v) return "That version is no longer stored.";
  return f(v, list) ?? write(list);
}
export const renameVersion = (id: string, name: string) => change(id, v => { const n = name.trim().slice(0, NAME_MAX); if (n) v.name = n; else delete v.name; return undefined; });
export const makeDefault = (id: string) => change(id, (v, list) => { for (const o of list) if (o.form === v.form && o.scope === v.scope) delete o.default; v.default = true; return undefined; });
export function deleteVersion(id: string): string | undefined {
  const list = all(), v = list.find(x => x.id === id);
  if (!v) return "That version is no longer stored.";
  if (v.default) return "This is the default version: make another one the default first.";
  return write(list.filter(x => x !== v));
}


// ===== from src/canvas/image-store.ts ===========================================================================

// UPLOADED IMAGES by SHA-256 hash. A form refers to a picture by its hash only; the bytes live here, in memory and in this browser's
// IndexedDB ("studio-images"), so they survive a reload. Intake (putImage) treats the file as untrusted: it is sniffed, decoded, shrunk,
// re-encoded (which drops metadata and anything hidden in the file) and capped before it is hashed and stored.
export type Mime = "image/png" | "image/jpeg";
const store = new Map<string, { bytes: Uint8Array; mime: Mime; url?: string }>();

export const MAX_INPUT = 15 * 1024 * 1024, MAX_SIDE = 1600, MAX_STORED = 1.5 * 1024 * 1024, MAX_PIXELS = 100e6;

export const registerImage = (hash: string, bytes: Uint8Array, mime: Mime) => { store.set(hash, { bytes, mime }); };
/** What a hash must look like (SHA-256, lower-case hex). Template files are untrusted: anything else is simply "not found". */
export const isHash = (h: unknown): h is string => typeof h === "string" && /^[0-9a-f]{64}$/.test(h);
export const hasImage = (hash: string) => isHash(hash) && store.has(hash);
export const sniff = (b: Uint8Array): Mime | undefined =>
  b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x) ? "image/png"
    : b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? "image/jpeg" : undefined;
/** The size that fits max on the long side, same shape, never enlarged, never 0. */
export function fitWithin(w: number, h: number, max: number) {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
export const hashHex = async (b: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource))].map(x => x.toString(16).padStart(2, "0")).join("");

// ---- IndexedDB: database studio-images, store "img", key = hash, value = { bytes, mime }
let sessionOnly = false;
let dbp: Promise<IDBDatabase | undefined> | undefined;
const OPEN_WAIT = 3000; // a database that never answers (blocked, or a broken browser profile) must not hold the app up
let handle: IDBDatabase | undefined;
/** The database, or undefined. A hard failure is remembered; a timeout is not: a database that answers late is adopted, and the next call tries again. */
const db = () => (handle ? Promise.resolve(handle) : dbp ??= new Promise<IDBDatabase | undefined>(res => {
  const fail = () => { clearTimeout(timer); sessionOnly = true; res(undefined); };
  const timer = setTimeout(() => { if (handle) return res(handle); sessionOnly = true; dbp = undefined; res(undefined); }, OPEN_WAIT); // (an earlier, slower open may have answered meanwhile)
  try {
    const r = indexedDB.open(`${NS}studio-images`, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("img");
    r.onsuccess = () => {
      clearTimeout(timer);
      if (handle) return r.result.close(); // an earlier open answered first: this one is not needed
      handle = r.result; sessionOnly = false;
      res(handle);
    };
    r.onerror = r.onblocked = fail;
  } catch { fail(); }
}));
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function fromDisk(hash: string) {
  if (!isHash(hash)) return;
  try {
    const d = await db(), got = d && await req(d.transaction("img").objectStore("img").get(hash));
    // the record is believed only if it is what it says: a PNG or JPEG of that type, whose SHA-256 is its key
    if (got?.bytes instanceof Uint8Array && sniff(got.bytes) === got.mime && await hashHex(got.bytes) === hash) store.set(hash, { bytes: got.bytes, mime: got.mime });
  } catch { sessionOnly = true; }
}
/** Whether pictures are kept after this tab closes. Read it after preload or putImage. */
export const storeStatus = () => ({ sessionOnly });
/** Loads the pictures a form needs into memory; call before drawing it. Never throws. */
export const preload = async (hashes: string[]) => { await Promise.all(hashes.filter(h => !store.has(h)).map(fromDisk)); await db(); };

export async function imageBytes(hash: string) {
  if (!isHash(hash)) return undefined;
  if (!store.has(hash)) await fromDisk(hash);
  return store.get(hash);
}
/** A URL the browser can show the image from (a blob URL, made once), or undefined when the image is not known (see preload). */
export function imageUrl(hash: string): string | undefined {
  const e = isHash(hash) ? store.get(hash) : undefined;
  if (!e) return undefined;
  return (e.url ??= URL.createObjectURL(new Blob([e.bytes as BlobPart], { type: e.mime })));
}

// ---- Intake
const NOT_PICTURE = "This is not a PNG or JPG picture.", TOO_LARGE = "This picture is too large to open. Choose a smaller one.";
/** Pixel size read from the file's header, so a tiny file that claims a huge picture is refused before it is decoded. */
// JPEG: a strict whitelist that fails closed. After SOI every segment is FF, any fill FFs, then a marker we know and a length we can check.
// Segments that carry no picture (APPn, COM, DQT, DHT, DRI, DAC) are skipped by their length; a frame header (SOF) is read and returned.
// Anything else before the frame header (00, restart, TEM, SOI, EOI, SOS, reserved markers), a length under 2 or past the end, or a missing FF
// returns undefined, so the picture is refused: a decoder may read such a file differently from this walk, and then the size it checked is not the size it decodes.
const JPEG_SKIP = new Set([...Array.from({ length: 16 }, (_, i) => 0xe0 + i), 0xfe, 0xdb, 0xc4, 0xdd, 0xcc]);
const JPEG_FRAME = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
export function claimedSize(b: Uint8Array, mime: Mime): number[] | undefined {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (mime === "image/png") return b.length >= 24 ? [v.getUint32(16), v.getUint32(20)] : undefined;
  if (b[0] !== 0xff || b[1] !== 0xd8) return undefined;
  for (let i = 2; ;) { // every pass moves i forward by at least 4, and a failed check returns
    if (b[i] !== 0xff) return undefined;
    do i++; while (b[i] === 0xff); // fill: the marker is the first byte after the run of 0xFF
    if (i + 2 >= b.length) return undefined; // no room for a marker and its length
    const m = b[i], len = v.getUint16(i + 1), end = i + 1 + len;
    if (JPEG_FRAME.has(m)) return len >= 8 && end <= b.length ? [v.getUint16(i + 6), v.getUint16(i + 4)] : undefined;
    if (!JPEG_SKIP.has(m) || len < 2 || end > b.length) return undefined;
    i = end;
  }
}

/** Checks, shrinks and stores a picture the user chose. Throws an Error with a short plain message. */
export async function putImage(file: Blob): Promise<{ img: string; mime: Mime; pw: number; ph: number }> {
  if (file.size > MAX_INPUT) throw new Error("This picture is over 15 MB. Choose a smaller one.");
  const raw = new Uint8Array(await file.arrayBuffer()), kind = sniff(raw);
  if (!kind) throw new Error(NOT_PICTURE);
  const claim = claimedSize(raw, kind);
  if (!claim || !claim[0] || !claim[1] || claim[0] * claim[1] > MAX_PIXELS) throw new Error(TOO_LARGE);
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(new Blob([raw as BlobPart], { type: kind }), { imageOrientation: "from-image" }); } catch { throw new Error(NOT_PICTURE); }
  try {
    if (bmp.width * bmp.height > MAX_PIXELS) throw new Error(TOO_LARGE); // the header said less than the picture is
    let { w, h } = fitWithin(bmp.width, bmp.height, MAX_SIDE);
    const probe = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!;
    probe.drawImage(bmp, 0, 0, w, h);
    const px = probe.getImageData(0, 0, w, h).data;
    let alpha = false;
    for (let i = 3; i < px.length; i += 4) if (px[i] < 255) { alpha = true; break; }
    const mime: Mime = alpha ? "image/png" : "image/jpeg";
    // lower the quality first (JPEG only), then the size, until it fits
    let q = 0.85, out: Uint8Array | undefined;
    for (let n = 0; n < 16 && !out; n++) {
      const c = new OffscreenCanvas(w, h);
      c.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
      const b = new Uint8Array(await (await c.convertToBlob({ type: mime, quality: q })).arrayBuffer());
      if (b.length <= MAX_STORED && sniff(b) === mime) out = b;
      else if (mime === "image/jpeg" && q > 0.5) q -= 0.15;
      else ({ w, h } = fitWithin(w, h, Math.max(w, h) * 0.8));
    }
    if (!out) throw new Error("This picture cannot be made small enough. Choose a simpler one.");
    const img = await hashHex(out);
    store.set(img, { ...store.get(img), bytes: out, mime }); // keeps the blob URL already given out for these bytes
    try {
      const d = await db();
      if (!d) throw 0;
      await req(d.transaction("img", "readwrite").objectStore("img").put({ bytes: out, mime }, img));
    } catch { sessionOnly = true; }
    return { img, mime, pw: w, ph: h };
  } finally { bmp.close(); }
}


// ===== from src/canvas/images-of.ts =============================================================================

/** The image hashes a form refers to (its logo and image blocks), each once. */
export function hashesOf(t: Template): string[] {
  const all = [t.logo?.img, ...t.sections.flatMap(s => (s.blocks ?? []).map(b => (b.type === "image" ? b.img : undefined)))];
  return [...new Set(all.filter(isHash))];
}


// ===== from src/canvas/latest.ts ================================================================================

/** For async changes that can overlap (a slow load, then another choice): only the newest one is applied.
 *  `work` runs; if a newer call began meanwhile, nothing is applied and the result is false. Returns true once applied. */
export function latest() {
  let n = 0;
  return async function run<T>(work: () => Promise<T>, apply: (r: T) => void): Promise<boolean> {
    const me = ++n;
    let r: T;
    try { r = await work(); } catch (e) { if (me !== n) return false; throw e; }
    if (me !== n) return false;
    apply(r);
    return true;
  };
}


// ===== from src/canvas/legacy-copy.ts ===========================================================================

// An older fixed copy kept every piece of printed text as its own section (no title, no questions, the words in `note`, placed by `frame`).
// Now such words are `Template.texts`. This turns the old shape into the new one when a form is opened; running it again changes nothing.

export function migrateCopy(t: Template): Template {
  if (!t.sections.length || !t.sections.every(s => s.frame)) return t; // only a fixed copy
  const texts = [...(t.texts ?? [])], keep: Template["sections"] = [];
  for (const s of t.sections) {
    const bare = !s.title && !s.fields.length && !s.bankOnly && !s.ellipse && !s.signoff && !s.blocks?.length && !s.buttons?.length && !(s.frame as { edges?: string }).edges; // draws nothing but its words
    if (!bare) keep.push(s);
    else if (s.note) texts.push({ text: s.note, frame: s.frame!, layer: keep.length, ...(s.showIf && { showIf: s.showIf }), ...(s.move && { move: s.move }) });
    // (no words, nothing drawn: dropped)
  }
  if (!keep.length || keep.length === t.sections.length) return t; // (a form of nothing but words is left alone: it would stop being a fixed copy)
  return { ...t, sections: keep, texts };
}


// ===== from src/canvas/clean-form.ts ============================================================================

// The ONE place a form from outside (the copy saved in this browser, an imported PDF or XFA form, a country file) is made safe for the
// rest of the studio: its logo and blocks are coerced to the shapes review, layout and the PDF writer expect, or dropped. A picture whose
// hash is wrong is kept as it is and simply shows up as "Image not found" in the review. Returns a copy; throws if it is not a form.

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const str = (x: unknown) => (typeof x === "string" ? x : typeof x === "number" || typeof x === "boolean" ? String(x) : ""); // an object or a list is not text
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const optNum = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
const oneOf = <T extends string | number>(x: unknown, ok: readonly T[]) => (ok.includes(x as T) ? (x as T) : undefined);
const mime = (x: unknown) => oneOf(x, ["image/png", "image/jpeg"] as const) ?? "image/png"; // the store knows a stored picture's real type

/** Sets the optional keys that have a valid value and removes those that do not, so a clean form is the same as it was. */
const put = <T extends object>(o: T, more: Obj) => { for (const [k, v] of Object.entries(more)) { if (v !== undefined) (o as Obj)[k] = v; else delete (o as Obj)[k]; } return o; };

export function cleanLogo(x: unknown): Logo | undefined {
  if (!isObj(x)) return undefined;
  return put({ ...x, img: str(x.img), mime: mime(x.mime), pw: num(x.pw), ph: num(x.ph), alt: str(x.alt) } as unknown as Logo,
    { h: optNum(x.h), align: oneOf(x.align, ["left", "right"] as const) });
}

/** The longest button caption (the buttons are 64 pt wide). */
export const CAPTION_MAX = 30;
const within = (x: unknown, lo: number, hi: number) => { const n = optNum(x); return n === undefined ? undefined : Math.min(hi, Math.max(lo, Math.round(n * 100) / 100)); };
const nonZero = (n: number | undefined) => (n ? n : undefined);
/** One header button's edit: the caption capped, the moves kept inside the page, unknown keys dropped, defaults (0, false, "") removed. */
function cleanButton(x: unknown): ButtonEdit | undefined {
  if (!isObj(x)) return undefined;
  const o = put({} as ButtonEdit, { caption: typeof x.caption === "string" && x.caption.trim() ? x.caption.slice(0, CAPTION_MAX) : undefined, dx: nonZero(within(x.dx, -W, W)), dy: nonZero(within(x.dy, -H, H)), hide: x.hide === true ? true : undefined });
  return Object.keys(o).length ? o : undefined;
}
/** The header buttons' edits ("check", "reset"), or undefined when nothing is left. */
export function cleanButtons(x: unknown): HeaderButtons | undefined {
  if (!isObj(x)) return undefined;
  const o = put({} as HeaderButtons, { check: cleanButton(x.check), reset: cleanButton(x.reset) });
  return Object.keys(o).length ? o : undefined;
}
/** The rule's edit: thickness 0.25 to 6 pt, a move inside the page, hidden; unknown keys dropped. */
export function cleanRule(x: unknown): RuleEdit | undefined {
  if (!isObj(x)) return undefined;
  const o = put({} as RuleEdit, { w: within(x.w, 0.25, 6), dy: nonZero(within(x.dy, -H, H)), hide: x.hide === true ? true : undefined });
  return Object.keys(o).length ? o : undefined;
}
/** The header texts' font sizes: each known key a number kept inside its range (title 10-28, the others 7-14), the default size dropped; unknown keys and non-numbers dropped. */
export function cleanSizes(x: unknown): HeaderSizes | undefined {
  if (!isObj(x)) return undefined;
  const o: HeaderSizes = {};
  for (const k of Object.keys(HEADER_SIZE) as (keyof HeaderSizes)[]) { const n = within(x[k], HEADER_SIZE[k].min, HEADER_SIZE[k].max); if (n !== undefined && n !== HEADER_SIZE[k].dflt) o[k] = n; }
  return Object.keys(o).length ? o : undefined;
}

export function cleanBlock(x: unknown): Block | undefined {
  if (!isObj(x)) return undefined;
  const head = { id: str(x.id), ...(x.before !== undefined && { before: str(x.before) }) };
  const align = oneOf(x.align, ["left", "center", "right"] as const);
  switch (x.type) {
    case "image": return put({ ...x, ...head, type: "image", img: str(x.img), mime: mime(x.mime), pw: num(x.pw), ph: num(x.ph), alt: str(x.alt) } as unknown as Block,
      { cols: optNum(x.cols), h: optNum(x.h), align });
    case "heading": return put({ ...x, ...head, type: "heading", text: str(x.text) } as unknown as Block, { size: oneOf(x.size, [10, 12, 14, 18] as const), cols: optNum(x.cols), align });
    case "divider": return put({ ...x, ...head, type: "divider" } as unknown as Block, { weight: oneOf(x.weight, [0.5, 1, 2] as const), cols: optNum(x.cols), align });
    case "spacer": return { ...x, ...head, type: "spacer", h: num(x.h) } as unknown as Block;
    default: return undefined;
  }
}

const MAX_SECTIONS = 200, MAX_FIELDS = 500, MAX_BLOCKS = 500; // far more than any real form; a bigger one is refused, not cut short

function cleanRules(x: unknown): Rule[] | undefined {
  return Array.isArray(x) ? x.filter(isObj).map(r => ({ ...r, field: str(r.field), values: Array.isArray(r.values) ? r.values.map(str) : [] }) as Rule) : undefined;
}
export function cleanField(x: Obj): Field {
  const f = { ...x, id: str(x.id), label: str(x.label), kind: typeof x.kind === "string" ? x.kind : "text" } as unknown as Field;
  return put(f, {
    options: Array.isArray(x.options) ? x.options.map(str) : undefined,
    requiredIf: cleanRules(x.requiredIf), activeIf: cleanRules(x.activeIf),
    cols: optNum(x.cols), max: optNum(x.max), box: optNum(x.box), beside: optNum(x.beside), height: optNum(x.height),
    lines: Array.isArray(x.lines) ? x.lines.filter((i): i is string => typeof i === "string") : undefined,
  });
}

export function cleanForm(raw: unknown): Template {
  if (!isObj(raw) || !Array.isArray(raw.sections)) throw new Error("it is not a form");
  if (raw.sections.length > MAX_SECTIONS) throw new Error(`it has more than ${MAX_SECTIONS} sections`);
  const out = { ...raw, title: str(raw.title), note: str(raw.note) } as unknown as Template;
  for (const k of ["issuer", "formCode"] as const) if (k in raw) out[k] = str(raw[k]);
  if ("checks" in raw) { if (Array.isArray(raw.checks)) out.checks = raw.checks.filter(isObj) as unknown as Template["checks"]; else delete out.checks; }
  out.sections = raw.sections.map((s: unknown) => {
    if (!isObj(s) || !Array.isArray(s.fields)) throw new Error("a section of it is not readable");
    if (s.fields.length > MAX_FIELDS) throw new Error(`a section has more than ${MAX_FIELDS} questions`);
    if (Array.isArray(s.blocks) && s.blocks.length > MAX_BLOCKS) throw new Error(`a section has more than ${MAX_BLOCKS} pictures and blocks`);
    const sec = { ...s, title: str(s.title), fields: s.fields.filter(isObj).map(cleanField) } as unknown as Section;
    if ("note" in s) sec.note = str(s.note);
    sec.fields.forEach((f, i) => { const v = validLines(sec.fields, i); if (v.length) f.lines = v; else delete f.lines; }); // combined lines: only a real run right after the question (unknown ids and gaps dropped)
    put(sec, { cols: optNum(s.cols), min_height: optNum(s.min_height), width: oneOf(s.width, ["full", "half"] as const) });
    if ("blocks" in s) {
      const blocks = Array.isArray(s.blocks) ? s.blocks.map(cleanBlock).filter((b): b is Block => !!b) : undefined;
      if (blocks) sec.blocks = blocks; else delete sec.blocks;
    }
    return sec;
  });
  // a question with no key gets one from its wording (applicant_name, then applicant_name_2 ...); a key that is there is never changed
  const used = new Set(out.sections.flatMap(s => s.fields.map(f => f.id)).filter(Boolean));
  for (const f of out.sections.flatMap(s => s.fields)) {
    if (f.id) continue;
    const base = slug(f.label);
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}_${n}`;
    used.add(id);
    f.id = id;
  }
  for (const [k, clean] of [["buttons", cleanButtons], ["rule", cleanRule], ["sizes", cleanSizes]] as const) { const v = k in raw ? clean(raw[k]) : undefined; if (v) (out as unknown as Obj)[k] = v; else delete out[k]; }
  if ("logo" in raw) { const l = cleanLogo(raw.logo); if (l) out.logo = l; else delete out.logo; }
  if ("texts" in raw) { // a fixed copy's printed words: only the well-formed ones
    const ok = Array.isArray(raw.texts) ? raw.texts.filter((x): x is Obj => isObj(x) && typeof x.text === "string" && isObj(x.frame) && ["page", "x", "y", "w", "h"].every(k => optNum((x.frame as Obj)[k]) !== undefined)) : [];
    if (ok.length) out.texts = ok as unknown as Template["texts"]; else delete out.texts;
  }
  return migrateCopy(out);
}


// ===== from src/canvas/forms.ts =================================================================================

// The smart forms, copied from the lc-form project by scripts/smartforms.py (rerun it after the forms change there).

export interface SmartForm { file: string; form: Template; defaults: Values; pdfName: string | null }
const data = DATA as unknown as { lists: Record<"CURRENCIES" | "COUNTRIES" | "ISO_COUNTRIES", string[]>; forms: SmartForm[] };

export const SMART_FORMS = data.forms;
/** lc_form.py's shared lists: an exported form file names them instead of writing 160 currencies out again. */
export const LISTS = data.lists;

/** The dropdown's categories, as the old smart form's menu (lc-form build_all.py MENU). */
const CATEGORIES: [string, string[]][] = [
  ["Import", ["lc_form.py", "lc_pipe_form.py", "lc_amendment_form.py"]],
  ["Export", ["eblc_form.py", "bill_of_exchange_eblc_form.py", "obc_form.py", "bill_of_exchange_obc_form.py", "bill_of_exchange_form.py"]],
  ["Loans", ["import_financing_form.py", "export_financing_form.py"]],
  ["Guarantees", ["bg_form.py", "sblc_form.py", "bg_amendment_form.py", "sblc_amendment_form.py"]],
];

/** Smart forms grouped for the dropdown; a form in no category lands in a last "More smart forms" group, never dropped. */
export function groupSmartForms(forms: SmartForm[]): { label: string; forms: SmartForm[] }[] {
  const listed = new Set(CATEGORIES.flatMap(([, files]) => files));
  const groups = CATEGORIES.map(([label, files]) => ({
    label,
    forms: files.flatMap(file => forms.filter(f => f.file === file)),
  }));
  groups.push({ label: "More smart forms", forms: forms.filter(f => !listed.has(f.file)) });
  return groups.filter(g => g.forms.length);
}

/** Option text: the title, except the pipe-delimited LC shares its title with lc_form.py. */
export const smartFormLabel = (f: SmartForm) => (f.file === "lc_pipe_form.py" ? `${f.form.title} (pipe-delimited QR)` : f.form.title);

/** Forms copied from a bank's own files, kept in the git-ignored local/ folder: offered in the dev server only (a build or the laptop bundle never holds them). */
const LOCAL_GLOB = import.meta.env.DEV ? import.meta.glob<Template>("../local/*.json", { eager: true, import: "default" }) : {}; // (read again every time the dev server starts)
export const LOCAL_FORMS: Template[] = Object.values(LOCAL_GLOB);
/** The file name (sg-lc.json) of each Local form, in the same order: where Save as default writes it back. */
export const LOCAL_FILES: string[] = Object.keys(LOCAL_GLOB).map(k => k.split("/").pop()!);
export const LOCAL_WARNING = "This form holds bank content: keep it on this computer.";
/** A Local form carries its pictures inside the file (`src`, base64, on the logo and on image blocks): store each picture and refer to it by its hash, as an uploaded one is.
 *  `kept` (optional) remembers each picture's base64 by hash, so Save as default can write the file's own bytes back. */
export async function withLogo(t: Template, kept?: Map<string, string>): Promise<Template> {
  const items = [t.logo, ...t.sections.flatMap(s => s.blocks ?? []).filter(b => b.type === "image")] as (({ src?: string; img: string; mime: string; pw: number; ph: number }) | undefined)[];
  for (const it of items) {
    if (!it?.src) continue;
    const src = it.src, bytes = Uint8Array.from(atob(src), c => c.charCodeAt(0)), put = await putImage(new Blob([bytes], { type: "image/jpeg" }));
    delete it.src;
    Object.assign(it, { img: put.img, mime: put.mime, pw: put.pw, ph: put.ph });
    kept?.set(put.img, src);
  }
  return t;
}


// ===== from src/canvas/open-form.ts =============================================================================

// Opening a form that came from outside (a saved copy, an imported PDF, another version): cleanForm makes it safe, its pictures are loaded,
// a dry run draws it and reviews it, and only then is it swapped in together with whatever `apply` sets with it. Any failure leaves the previous form; the newest of
// overlapping opens wins, so a slow older one that finishes later changes nothing.

export interface OpenerDeps {
  load: (t: Template) => Promise<void>; // reads the form's pictures
  set: (t: Template) => void;           // makes it the open form
  fail: (message: string) => void;      // tells the person; the caller puts the selectors back
  check?: (t: Template) => void;        // proves the form can be drawn; throws if not (default: dryRun)
  newest?: ReturnType<typeof latest>;   // the ordering to share with other changes that must not be overtaken by (or overtake) an open
}
/** Draws the form the way the canvas will (layout, review, the page drawings) without showing it; throws if any step cannot.
 *  (The PDF writer is left out: it takes about 100 ms on the largest form and only refuses things the review already names, like repeated keys.) */
export function dryRun(t: Template) {
  const laid = layout(t, {});
  review(t, laid);
  pagesSvg(laid);
}
/** Returns open(form, apply?): true when this call opened its form, false when it failed or a newer open took over. */
export function opener({ load, set, fail, check = dryRun, newest = latest() }: OpenerDeps) {
  return async (next: Template, apply: () => void = () => {}): Promise<boolean> => {
    try {
      const clean = cleanForm(next);
      return await newest(async () => { await load(clean); check(clean); }, () => { set(clean); apply(); });
    } catch (err) {
      fail((err as Error).message);
      return false;
    }
  };
}


// ===== from src/canvas/version-diff.ts ==========================================================================

// Plain-words differences between a saved version's form and the working copy, for the Versions tab's Compare. Reuses diffForm (countries/merge.ts):
// what it would record to turn the version into the working copy is read out as a list.

const KEYS: Record<string, string> = { label: "wording", required: "mandatory", max: "most characters", options: "options", cols: "width", box: "answer box length", height: "paragraph height", beside: "label beside the box" };
const HEAD: Record<string, string> = { title: "form title", note: "instructions", issuer: "issuer", code: "form code", buttons: "header buttons", rule: "header rule" };

/** What differs in the working copy compared with the version's form (empty: nothing). */
export function compareForms(version: Template, working: Template): string[] {
  const d = diffForm(version, working), name = new Map([...allFields(version), ...allFields(working)].map(f => [f.id, f.label || f.id]));
  const out: string[] = [];
  for (const id of d.hide ?? []) out.push(`Hidden in the working copy: ${name.get(id) ?? id}`);
  for (const a of d.add ?? []) out.push(`Added in the working copy: ${a.question.label || a.question.id}`);
  for (const [id, c] of Object.entries(d.change ?? {})) out.push(`${name.get(id) ?? id}: ${Object.keys(c).map(k => KEYS[k] ?? k).join(", ")} differ${Object.keys(c).length === 1 ? "s" : ""}`);
  if (d.move?.length) out.push(`Moved: ${d.move.map(m => name.get(m.id) ?? m.id).join(", ")}`);
  for (const k of Object.keys(d.sections ?? {})) out.push(`Section "${k}": width or minimum height differs`);
  for (const k of Object.keys(d.form ?? {})) out.push(`Header: ${HEAD[k] ?? k} differs`);
  if ("logo" in d) out.push("Header logo differs");
  if (d.blocks) out.push(`Design blocks differ (${Object.keys(d.blocks).length})`);
  return out;
}


// ===== from src/canvas/versions-panel.ts ========================================================================

// The Versions tab (left panel, beside Pages): this form's saved versions in the selected scope, newest first, with Make default, Save version and Reset to default,
// and per row Restore, Make default, Rename and Delete (the second click confirms: no browser dialogs). The studio (main.ts) supplies what a version is and how it is loaded.

export interface VersionsDeps {
  /** The open form's key, or undefined when nothing can be versioned. */
  form(): string | undefined;
  /** The scopes being edited ("" is All). The list shows the first one's versions; Make default and Save version make one version for each. */
  scopes(): string[];
  /** The working copy's snapshot for one scope (JSON text). */
  snapshot(scope: string): string;
  /** Puts a snapshot in the working copy, undoable (undefined: the lc-form original). Throws a sentence if it cannot be read. */
  load(data: string | undefined): Promise<void>;
  /** Whether "no default" can mean the lc-form original (smart forms only). */
  hasOriginal(): boolean;
  notify(message: string, error?: boolean): void;
  /** Make default: opens the dialog (name, form version) and saves from there. */
  askDefault(): void;
  /** The differences between a version and the working copy, in words. Throws a sentence if the version cannot be read. */
  compare(v: Version): string[];
  /** Dev server only: writes the form to its file on disk after Save as default. Resolves to a sentence about what was written ("" when there was nothing to write); rejects with why not. */
  toDisk?(): Promise<string>;
  /** Called whenever the tab draws: the top bar's chip and button follow the stored versions. */
  refresh(): void;
}

let comparing: string | undefined, armed: string | undefined, renaming: string | undefined, armTimer: ReturnType<typeof setTimeout> | undefined;
const when = (t: number) => new Date(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const scopeName = (s: string) => (s ? COUNTRY_NAMES[s] ?? s : "All");

/** The label of the Save as default button (top bar and panel): "Make default", or "Make default for HK" / "for HK, ID". */
export const makeDefaultLabel = (scopes: string[]) => { const named = scopes.filter(Boolean); return named.length ? `Save as default for ${named.join(", ")}` : "Save as default"; };

/** Saves a snapshot of the working copy for each selected scope, flagged default or not. */
export function saveNow(d: VersionsDeps, asDefault: boolean, name?: string) {
  const form = d.form();
  if (!form) return;
  const done: string[] = [];
  for (const s of d.scopes()) {
    const r = saveVersion(form, s, d.snapshot(s), { makeDefault: asDefault, name });
    if ("why" in r) return d.notify(r.why, true);
    done.push(`Version ${r.version.n} for ${scopeName(s)}`);
  }
  const said = asDefault ? `Saved ${done.join(", ")} and made ${done.length > 1 ? "them the defaults" : "it the default"}.` : `Saved ${done.join(", ")}.`;
  d.notify(said);
  if (asDefault && d.toDisk) d.toDisk().then(m => m && d.notify(`${said} ${m}`), (e: Error) => d.notify(`${said} The file on disk was NOT changed: ${e.message}`, true)); // the browser save stays either way
}
/** Reset to default: the default version of the first scope, else the lc-form original. */
export async function resetToDefault(d: VersionsDeps) {
  const form = d.form(), s = d.scopes()[0];
  if (!form || s === undefined) return;
  const v = defaultOf(form, s);
  if (!v && !d.hasOriginal()) return d.notify("There is no default version yet: use Save as default first.", true);
  await run(d, v?.data, v ? `Reset to the default version of ${scopeName(s)}.` : `No default yet, so reset to lc-form's original for ${scopeName(s)}.`);
}
async function run(d: VersionsDeps, data: string | undefined, said: string) {
  try { await d.load(data); d.notify(`${said} Undo (Ctrl/Cmd+Z) brings back what you had.`); } catch (e) { d.notify(`That version could not be loaded, so nothing changed: ${(e as Error).message}`, true); }
}

/** Draws the tab into `el`. `again` redraws it (after a change here). */
export function drawVersions(el: HTMLElement, d: VersionsDeps) {
  const again = () => drawVersions(el, d);
  d.refresh();
  const focus = document.activeElement instanceof HTMLElement && el.contains(document.activeElement) ? document.activeElement.id : "";
  const form = d.form(), scopes = d.scopes(), s = scopes[0] ?? "";
  if (!form) { el.replaceChildren(h("p", { className: "cv-intro" }, "Versions are kept for forms on the canvas.")); return; }
  const list = versionsOf(form, s), def = defaultOf(form, s);
  const say = (why: string | undefined) => { if (why) d.notify(why, true); again(); };
  const disarm = () => { armed = undefined; clearTimeout(armTimer); };
  const row = (v: Version) => {
    const id = (a: string) => `cvV-${a}-${v.id}`;
    const edit = renaming === v.id;
    return h("li", { className: `cv-ver${v.default ? " is-default" : ""}`, "data-id": v.id },
      h("div", { className: "cv-ver-top" },
        edit
          ? h("input", { id: id("name"), className: "cv-ver-name", value: v.name ?? "", maxLength: NAME_MAX, placeholder: "Name this version", "aria-label": "Version name",
            onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { renaming = undefined; again(); } e.stopPropagation(); },
            onblur: (e: FocusEvent) => { if (renaming !== v.id) return; renaming = undefined; say(renameVersion(v.id, (e.target as HTMLInputElement).value)); } })
          : h("span", { className: "cv-ver-name", title: v.name ?? "" }, `Version ${v.n}`, v.name ? ` · ${v.name}` : ""),
        v.default ? h("span", { className: "cv-badge" }, "Default") : null),
      h("small", {}, `${when(v.time)} · ${scopeName(v.scope)}`),
      h("div", { className: "cv-ver-acts" },
        h("button", { type: "button", id: id("restore"), className: "cv-small", onclick: () => { disarm(); void run(d, v.data, `Restored the version from ${when(v.time)}.`); } }, "Restore"),
        v.default ? null : h("button", { type: "button", id: id("default"), className: "cv-small", onclick: () => { disarm(); say(makeDefault(v.id)); } }, "Make default"),
        h("button", { type: "button", id: id("compare"), className: "cv-small", "aria-expanded": String(comparing === v.id), onclick: () => { disarm(); comparing = comparing === v.id ? undefined : v.id; again(); } }, "Compare"),
        h("button", { type: "button", id: id("rename"), className: "cv-small", onclick: () => { disarm(); renaming = v.id; again(); document.getElementById(id("name"))?.focus(); } }, "Rename"),
        h("button", { type: "button", id: id("delete"), className: `cv-small danger${armed === v.id ? " armed" : ""}`, disabled: !!v.default, title: v.default ? "This is the default version: make another one the default first." : "",
          onclick: () => {
            if (armed !== v.id) { disarm(); armed = v.id; armTimer = setTimeout(() => { armed = undefined; if (el.isConnected) again(); }, 4000); return again(); }
            disarm();
            say(deleteVersion(v.id));
          } }, armed === v.id ? "Click again to delete" : "Delete")),
      comparing === v.id ? diffBox(v) : null);
  };
  const diffBox = (v: Version) => {
    let lines: string[], bad = "";
    try { lines = d.compare(v); } catch (e) { lines = []; bad = `This version could not be read: ${(e as Error).message}`; }
    return h("div", { className: "cv-diff", id: `cvV-diff-${v.id}`, role: "region", "aria-label": `Version ${v.n} compared with the working copy` },
      h("b", {}, `Version ${v.n} compared with the working copy`),
      bad ? h("p", { className: "cv-hint", role: "alert" }, bad) : lines.length ? h("ul", {}, ...lines.map(l => h("li", {}, l))) : h("p", { className: "cv-hint" }, "No differences: the working copy is this version."));
  };
  let edited = true;
  if (def) try { edited = canon(JSON.parse(d.snapshot(def.scope))) !== canon(JSON.parse(def.data)); } catch { /* shown as edited */ }
  const where = scopes.length ? scopes.map(scopeName).join(", ") : "All";
  const state = !def ? `Editing: ${where} · no default yet` : `Editing: v${def.n} · ${where} · ${edited ? "not default" : "Default"}`;
  const make = h("button", { type: "button", id: "cvVMake", className: "cv-small primary", onclick: () => d.askDefault() }, makeDefaultLabel(scopes));
  const save = h("button", { type: "button", id: "cvVSave", className: "cv-small", onclick: () => { saveNow(d, false); again(); } }, "Save version");
  const reset = h("button", { type: "button", id: "cvVReset", className: "cv-small", disabled: !def && !d.hasOriginal(), title: def ? `Back to the default version saved ${when(def.time)}` : d.hasOriginal() ? "No default yet: back to lc-form's original" : "No default version yet",
    onclick: () => void resetToDefault(d).then(again) }, "Reset to default");
  el.replaceChildren(
    h("p", { className: "cv-intro" }, `Versions of this form in ${scopes.length ? scopes.map(scopeName).join(", ") : "All"}${scopes.length > 1 ? `. The list shows ${scopeName(s)}; Restore and Reset to default are edits like any other, so they reach every selected country` : ""}.`),
    h("p", { className: `cv-vstate${def && !edited ? " is-def" : ""}`, id: "cvVState", role: "status" }, state),
    h("div", { className: "cv-ver-bar" }, make, save, reset),
    ...(problem ? [h("p", { className: "cv-hint", role: "alert" }, problem)] : []),
    list.length ? h("ul", { className: "cv-vers", id: "cvVersions" }, ...list.map(row)) : h("p", { className: "cv-hint", id: "cvVersions" }, "No versions saved yet. Save as default saves one now."),
    h("p", { className: "cv-hint" }, "Versions stay in this browser. Git is the shared history: commit the changes file (Help > Developer files)."));
  if (focus) document.getElementById(focus)?.focus();
}
