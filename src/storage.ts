// WHAT THE STUDIO KEEPS: saved versions (the list, not its panel), uploaded pictures, the built-in smart forms and the Local forms, and turning a form that came from outside into one the studio can open.
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/canvas/versions.ts             VERSION HISTORY (browser only): saved snapshots of one form in one scope (All or a country
//   src/canvas/image-store.ts          UPLOADED IMAGES by SHA-256 hash. A form refers to a picture by its hash only; the bytes li
//   src/canvas/images-of.ts            
//   src/canvas/latest.ts               
//   src/canvas/legacy-copy.ts          An older fixed copy kept every piece of printed text as its own section (no title, no ques
//   src/canvas/clean-form.ts           The ONE place a form from outside (the copy saved in this browser, an imported PDF or XFA 
//   src/canvas/forms.ts                The smart forms, copied from the lc-form project by scripts/smartforms.py (rerun it after 
//   src/smartform/edited.ts            IS THIS FORM STILL THE SMART FORM IT CAME FROM? An edited form (a country version, edits i

import { NS } from "./dom";
import { H, HEADER_SIZE, PRESETS, PROFILE_COLORS, PROFILE_FLAGS, PROFILE_RANGE, PROFILE_SCOPE, STYLE_DEFAULT, STYLE_RANGE, W, hexRGB, readShapes, tooRed } from "./layout";
import {
  BUTTONS, slug, validLines, followerIds, REPEAT_CAPTION_MAX, REPEAT_COLS, REPEAT_KINDS, REPEAT_MAX, type ButtonName, type QrButtons, type Repeat, type Template, type Block, type ButtonEdit, type Field, type HeaderButtons, type HeaderSizes, type Logo, type Rule, type RuleEdit, type Section,
  type Style, type Values,
} from "./model";
import type { Profile } from "./model";
import { rowKeys } from "./repeat";
import DATA from "./smartforms.json";
import LC_ORIGINAL from "./designs/lc-original.json";
import LC_COMPACT_A from "./designs/lc-compact-a.json";
import LC_AMENDMENT_A from "./designs/lc-amendment-a.json";
import EBLC_A from "./designs/eblc-a.json";
import OBC_A from "./designs/obc-a.json";
import BE_OBC_A from "./designs/be-obc-a.json";
import BE_EBLC_A from "./designs/be-eblc-a.json";
import BE_GENERIC_A from "./designs/be-generic-a.json";
import DBRP_A from "./designs/dbrp-a.json";
import SBLC_A from "./designs/sblc-a.json";
import SBLCA_A from "./designs/sblca-a.json";
import BG_A from "./designs/bg-a.json";
import BGA_A from "./designs/bga-a.json";
import EXPORT_A from "./designs/export-a.json";
import VALIDATION_TEST from "./designs/validation-test.json";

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
/** Which saved version is the default, per form and scope (the numbers only, not the text): what a team pack lists. */
export function defaultsList(): Record<string, Record<string, { n: number; name?: string; time: number }>> {
  const by = new Map<string, Map<string, { n: number; name?: string; time: number }>>();
  for (const v of all()) if (v.default) { const m = by.get(v.form) ?? new Map(); m.set(v.scope || "All", { n: v.n, ...(v.name && { name: v.name }), time: v.time }); by.set(v.form, m); } // (Maps: a form named "__proto__" is only a key)
  return Object.fromEntries([...by].map(([f, m]) => [f, Object.fromEntries(m)]));
}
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
const cleanColor = (v: unknown) => (hexRGB(v) && !tooRed(v) ? (v as string).toLowerCase() : undefined);
/** One button's edit: caption capped, moves/sizes kept inside the page, #RRGGBB colours (never mandatory red), unknown keys dropped, defaults removed. */
export function cleanButton(x: unknown): ButtonEdit | undefined {
  if (!isObj(x)) return undefined;
  const o = put({} as ButtonEdit, {
    caption: typeof x.caption === "string" && x.caption.trim() ? x.caption.slice(0, CAPTION_MAX) : undefined,
    dx: nonZero(within(x.dx, -W, W)),
    dy: nonZero(within(x.dy, -H, H)),
    hide: x.hide === true ? true : undefined,
    size: within(x.size, 6, 18),
    w: within(x.w, 20, W),
    h: within(x.h, 10, 120),
    bg: cleanColor(x.bg),
    border: cleanColor(x.border),
    color: cleanColor(x.color),
    r: x.r !== undefined ? within(x.r, 0, 20) : undefined,
  });
  return Object.keys(o).length ? o : undefined;
}
/** The header buttons' edits ("check", "reset"), or undefined when nothing is left. */
export function cleanButtons(x: unknown): HeaderButtons | undefined {
  if (!isObj(x)) return undefined;
  const o = put({} as HeaderButtons, { check: cleanButton(x.check), reset: cleanButton(x.reset) });
  return Object.keys(o).length ? o : undefined;
}
/** QR buttons' edits ("save", "generate", "print"), or undefined when nothing is left. */
export function cleanQrButtons(x: unknown): QrButtons | undefined {
  if (!isObj(x)) return undefined;
  const o = put({} as QrButtons, { save: cleanButton(x.save), generate: cleanButton(x.generate), print: cleanButton(x.print) });
  return Object.keys(o).length ? o : undefined;
}
/** Section action button edits, or undefined when nothing is left. */
export function cleanButtonEdits(x: unknown): Section["buttonEdits"] {
  if (!isObj(x)) return undefined;
  const o: Partial<Record<ButtonName, ButtonEdit>> = {};
  for (const k of Object.keys(BUTTONS) as ButtonName[]) { const b = cleanButton(x[k]); if (b) o[k] = b; }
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

/** The keys of a Style, and the ones a section may set itself. */
const STYLE_COLORS = ["textColor", "bandColor", "bandText", "borderColor"] as const;
const NOTES_MAX = 50; // the most Review notes one style object gives
const SECTION_STYLE = ["bandColor", "bandText", "sectionPad", "questionGap"];
/** A look (see Style) read from anywhere (the UI, a form file, a changes file): sizes and spacing clamped (6..36, 0..60 points), colours only "#RRGGBB" (kept in lower case),
 *  colours near the mandatory red refused, a value equal to the default dropped, other keys dropped. `notes` says what was ignored, in words, for the Review list. */
export function readStyle(x: unknown, section = false): { style?: Style; notes: string[] } {
  const notes: string[] = [];
  if (x === undefined || x === null) return { notes };
  if (!isObj(x)) return { notes: ["the style is not an object, so it was ignored"] };
  const o: Style = {};
  for (const k of Object.keys(x)) {
    const v = x[k];
    if (section && !SECTION_STYLE.includes(k)) { notes.push(`"${k.slice(0, 40)}" cannot be set for a section (only header colours and spacing), so it was ignored`); continue; }
    if (Object.hasOwn(STYLE_RANGE, k)) { // (own keys only: "constructor" or "__proto__" in a file is just an unknown setting)
      const [lo, hi] = STYLE_RANGE[k as keyof typeof STYLE_RANGE];
      if (typeof v !== "number" || !Number.isFinite(v)) { notes.push(`${k} must be a number from ${lo} to ${hi}, so it was ignored`); continue; }
      const n = Math.min(hi, Math.max(lo, Math.round(v * 100) / 100));
      if (n !== v) notes.push(`${k} ${v} was kept within ${lo} to ${hi} (now ${n})`);
      if (section || !Object.hasOwn(STYLE_DEFAULT, k) || n !== STYLE_DEFAULT[k as keyof typeof STYLE_DEFAULT]) (o as Obj)[k] = n; // (a section's own number stays even when it is the default: it may be undoing the form's)
    } else if ((STYLE_COLORS as readonly string[]).includes(k)) {
      if (!hexRGB(v)) { notes.push(`${k} must be a colour like #1a2b3c, so it was ignored`); continue; }
      if (tooRed(v)) { notes.push(`${k} ${v} is too close to the red that means mandatory, so it was ignored`); continue; }
      (o as Obj)[k] = (v as string).toLowerCase();
    } else notes.push(`"${k.slice(0, 40)}" is not a style setting, so it was ignored`);
  }
  if (notes.length > NOTES_MAX) notes.splice(NOTES_MAX, notes.length, `... and ${notes.length - NOTES_MAX} more`);
  return { style: Object.keys(o).length ? o : undefined, notes };
}
export const cleanStyle = (x: unknown, section = false) => readStyle(x, section).style;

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
/** A question's `was` (what Show label off hid): the wording within its cap and only the label flags of a spot; anything else, none. */
function cleanWas(x: unknown): Field["was"] {
  if (!isObj(x) || typeof x.label !== "string" || x.label.length > 1000) return undefined;
  const at: Record<string, number | true> = {}, a = isObj(x.at) ? x.at : {};
  if (typeof a.lab === "number" && Number.isFinite(a.lab) && a.lab > 0 && a.lab <= 600) at.lab = a.lab;
  for (const k of ["after", "below", "above", "left"]) if (a[k] === true) at[k] = true;
  return { label: x.label, ...(x.made === true && { made: true }), ...(x.on === true && { on: true }), ...(Object.keys(at).length && { at }) };
}
const DATE_OPS = ["ge", "gt", "le", "lt"];
/** A drop-down's `optionsBy` as far as it can be read on its own: a parent id and a table of parent answer -> choices (text, within the caps); anything else is dropped, said in `notes`. */
function readOptionsBy(x: unknown, notes: string[], id: string): Field["optionsBy"] {
  if (x === undefined) return undefined;
  if (!isObj(x) || typeof x.field !== "string" || !x.field || x.field.length > 200 || !isObj(x.lists)) { notes.push(`${id}: "Choices depend on" is not a parent question with a table, so it was dropped`); return undefined; }
  const lists: Record<string, string[]> = {}, entries = Object.entries(x.lists);
  if (entries.length > 200) notes.push(`${id}: "Choices depend on" has more than 200 rows; the rest were dropped`);
  for (const [k, v] of entries.slice(0, 200)) {
    if (k.length > 500 || !Array.isArray(v)) { notes.push(`${id}: the row "${k.slice(0, 40)}" of "Choices depend on" is not a list of choices, so it was dropped`); continue; }
    lists[k] = v.filter((o): o is string => typeof o === "string" && o.length <= 500).slice(0, 500);
  }
  return { field: x.field, lists };
}
export function cleanField(x: Obj, notes: string[] = []): Field {
  const f = { ...x, id: str(x.id), label: str(x.label), kind: typeof x.kind === "string" ? x.kind : "text" } as unknown as Field;
  const at = str(x.id) || "a question";
  const min = optNum(x.min), cur = x.currency;
  if (x.min !== undefined && !(min !== undefined && Number.isInteger(min) && min >= 1 && min <= 100000)) notes.push(`${at}: "Fewest characters" must be a whole number from 1, so it was dropped`);
  if (x.swiftSet !== undefined && x.swiftSet !== true) notes.push(`${at}: "Enforce SWIFT character set" must be on or off, so it was dropped`);
  if (cur !== undefined && !(typeof cur === "string" && cur && cur.length <= 200)) notes.push(`${at}: "Validate as currency amount" must name a currency question, so it was dropped`);
  return put(f, {
    min: min !== undefined && Number.isInteger(min) && min >= 1 && min <= 100000 ? min : undefined,
    swiftSet: x.swiftSet === true ? true : undefined,
    currency: typeof cur === "string" && cur && cur.length <= 200 ? cur : undefined,
    optionsBy: readOptionsBy(x.optionsBy, notes, at),
    options: Array.isArray(x.options) ? x.options.map(str) : undefined,
    requiredIf: cleanRules(x.requiredIf), activeIf: cleanRules(x.activeIf),
    cols: optNum(x.cols), max: optNum(x.max), box: optNum(x.box), beside: optNum(x.beside), height: optNum(x.height), was: cleanWas(x.was),
    colsOffset: (n => (n !== undefined && Number.isInteger(n) && n >= 1 && n <= 11 ? n : undefined))(optNum(x.colsOffset)),
    align: oneOf(x.align, ["center", "right"] as const),
    lines: Array.isArray(x.lines) ? x.lines.filter((i): i is string => typeof i === "string") : undefined,
  });
}

/** A section's repeating group (Section.repeat) as far as it can be read: an id, 1 to REPEAT_COLS columns that are questions of the section (Text, Date or Drop-down, one line, shown always), rows from 1 to the most
 *  (at most REPEAT_MAX), captions of at most REPEAT_CAPTION_MAX characters. The rows it would make must fit MAX_FIELDS with the section's own questions. Anything else is dropped (the group, or the part), said in `notes`.
 *  (A group saved by the first version had the columns' questions inside it: they become questions of the section.) */
export function readRepeat(x: unknown, notes: string[], sec: Section): Repeat | undefined {
  if (x === undefined) return undefined;
  const at = `${sec.title || "a section"}: "Customer can add more rows"`, name = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
  if (!isObj(x) || typeof x.id !== "string" || !name.test(x.id) || !Array.isArray(x.cols)) { notes.push(`${at} is not a group with a key and columns, so it was dropped`); return undefined; }
  const ids = x.cols.slice(0, 50).map(c => { // (an old group: the question moves into the section, after the others)
    if (!isObj(c) || typeof c.id !== "string") return c;
    if (!sec.fields.some(f => f.id === c.id)) { const f = cleanField(c, notes); for (const k of ["showIf", "row", "auto", "at", "half", "cols", "lines", "set", "move", "words", "spots", "captions"] as const) delete f[k]; sec.fields.push(f); }
    return c.id;
  });
  const cols: string[] = [];
  for (const id of sec.fields.map(f => f.id).filter(i => ids.includes(i))) { // (in the section's order)
    const f = sec.fields.find(q => q.id === id)!;
    if (cols.includes(id) || !REPEAT_KINDS.includes(f.kind) || f.lines?.length || f.showIf?.length || followerIds(sec.fields).has(id)) { notes.push(`${at}: "${f.label || id}" cannot repeat (Text, Date or Drop-down, on one line, always shown), so it was left out`); continue; }
    if (cols.length >= REPEAT_COLS) { notes.push(`${at} has more than ${REPEAT_COLS} questions; the rest were left out`); break; }
    cols.push(id);
  }
  if (!cols.length) { notes.push(`${at} has no usable question, so it was dropped`); return undefined; }
  const whole = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const max = whole(x.max, 1, REPEAT_MAX, 5), min = whole(x.min, 1, max, 1);
  if (sec.fields.length + 1 + cols.length * (max - 1) > MAX_FIELDS) { notes.push(`${at} would make more than ${MAX_FIELDS} questions, so it was dropped`); return undefined; }
  const cap = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length <= REPEAT_CAPTION_MAX ? v : undefined);
  return put({ id: x.id, label: str(x.label).slice(0, 200), cols, min, max } as Repeat, { add: cap(x.add), remove: cap(x.remove), addBtn: typeof x.addBtn === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(x.addBtn) ? x.addBtn : undefined, another: x.another === true || typeof x.addBtn === "string" ? true : undefined });
}

/** Reconciles a fixed/hand-placed form so every section and field has valid coordinates within page bounds. */
export function reconcileCanvas(t: Template): Template {
  if (!t.sections.some(s => s.frame)) return t;
  const M_DEFAULT = 24;
  for (const s of t.sections) {
    if (!s.frame) {
      const prev = t.sections.find(x => x.frame)?.frame;
      const w = Math.min(280, W - 2 * M_DEFAULT), h = Math.max(24, 18 + s.fields.length * 16);
      s.frame = { page: prev?.page ?? 0, x: M_DEFAULT, y: H - 40, w, h };
    }
    const f = s.frame;
    if (!Number.isFinite(f.page) || f.page < 0 || f.page > 49) f.page = Math.max(0, Math.min(49, Math.trunc(Number.isFinite(f.page) ? f.page : 0)));
    if (!Number.isFinite(f.w) || f.w < 20 || f.w > W) f.w = Math.max(20, Math.min(W, Number.isFinite(f.w) ? f.w : 200));
    if (!Number.isFinite(f.x) || f.x < 0 || f.x + f.w > W) f.x = Math.max(0, Math.min(W - f.w, Number.isFinite(f.x) ? f.x : M_DEFAULT));
    if (!Number.isFinite(f.h) || f.h < 0) f.h = 0;
    const minH = Math.max(20, f.h);
    if (!Number.isFinite(f.y) || f.y > H) f.y = H;
    if (f.y - minH < 0) f.y = Math.min(H, minH);
    for (const q of s.fields) {
      if (!q.at) continue;
      if (!Number.isFinite(q.at.w) || q.at.w < 1) q.at.w = 80;
      if (q.at.w > W) q.at.w = W;
      if (!Number.isFinite(q.at.x) || f.x + q.at.x < 0 || f.x + q.at.x >= W) q.at.x = Math.max(0, Math.min(W - f.x - Math.min(q.at.w, 40), Number.isFinite(q.at.x) ? q.at.x : 0));
      const qh = q.at.h ?? 10;
      if (!Number.isFinite(q.at.y) || f.y - q.at.y > H || f.y - q.at.y - qh < 0) q.at.y = Math.max(0, Math.floor(Math.min(f.y - qh, Number.isFinite(q.at.y) ? q.at.y : 0)));
    }
    for (const q of s.fields) {
      if (q.at) continue;
      const low = s.fields.reduce((a, o) => (o.at ? Math.max(a, o.at.y + (o.at.h ?? 10) + 4) : a), 16);
      const hh = q.kind === "long" ? 50 : 12;
      q.at = { x: 4, y: Math.min(low, Math.max(0, Math.floor(f.y - hh))), w: Math.min(180, Math.max(40, f.w - 8)), ...(q.kind === "long" ? { h: 50 } : {}) };
      if (f.h > 0 && q.at.y + hh + 4 > f.h) f.h = Math.min(H, q.at.y + hh + 4);
    }
  }
  for (const it of t.texts ?? []) {
    const fr = it.frame;
    if (fr.page < 0 || fr.page > 49) fr.page = Math.max(0, Math.min(49, Math.trunc(fr.page)));
    if (fr.x < 0 || fr.x > W) fr.x = Math.max(0, Math.min(W - Math.min(fr.w, W), fr.x));
    if (fr.y < 0 || fr.y > H) fr.y = Math.max(Math.min(H, Math.max(8, fr.h)), Math.min(H, fr.y));
  }
  return t;
}

/** What cleanForm dropped from the form it returned (a setting that was not valid), in words: the Review list shows them. */
export const READ_NOTES = new WeakMap<object, string[]>();
export function cleanForm(raw: unknown): Template {
  if (!isObj(raw) || !Array.isArray(raw.sections)) throw new Error("it is not a form");
  if (raw.sections.length > MAX_SECTIONS) throw new Error(`it has more than ${MAX_SECTIONS} sections`);
  const out = { ...raw, title: str(raw.title), note: str(raw.note) } as unknown as Template;
  for (const k of ["issuer", "formCode"] as const) if (k in raw) out[k] = str(raw[k]);
  if (typeof raw.sfCode !== "string" || !/^[A-Za-z0-9-]{1,20}$/.test(raw.sfCode)) delete out.sfCode; // the form's code in the QR payload (sf_code): letters, digits, hyphen
  const notes: string[] = [];
  if ("checks" in raw) {
    if (Array.isArray(raw.checks)) {
      out.checks = raw.checks.filter(isObj).filter(c => {
        if (c.t !== "cmp") return true;
        const ok = typeof c.a === "string" && typeof c.b === "string" && DATE_OPS.includes(c.op as string) && typeof c.m === "string";
        if (!ok) notes.push("a date check is not complete (a question, a date or \"today\", one of the four choices and a message), so it was dropped");
        return ok;
      }) as unknown as Template["checks"];
    } else delete out.checks;
  }
  out.sections = raw.sections.map((s: unknown) => {
    if (!isObj(s) || !Array.isArray(s.fields)) throw new Error("a section of it is not readable");
    if (s.fields.length > MAX_FIELDS) throw new Error(`a section has more than ${MAX_FIELDS} questions`);
    if (Array.isArray(s.blocks) && s.blocks.length > MAX_BLOCKS) throw new Error(`a section has more than ${MAX_BLOCKS} pictures and blocks`);
    const sec = { ...s, title: str(s.title), fields: s.fields.filter(isObj).map(x => cleanField(x, notes)) } as unknown as Section;
    if ("note" in s) sec.note = str(s.note);
    sec.fields.forEach((f, i) => { const v = validLines(sec.fields, i); if (v.length) f.lines = v; else delete f.lines; }); // combined lines: only a real run right after the question (unknown ids and gaps dropped)
    put(sec, { cols: optNum(s.cols), min_height: optNum(s.min_height), width: oneOf(s.width, ["full", "half"] as const), span: oneOf(s.span, [3, 4, 5, 7, 8, 9, 10, 11] as const) });
    { const be = "buttonEdits" in s ? cleanButtonEdits(s.buttonEdits) : undefined; if (be) sec.buttonEdits = be; else delete sec.buttonEdits; }
    { const st = cleanStyle(s.style, true); if (st) sec.style = st; else delete sec.style; }
    delete sec.repeatOf; // (made by expandRepeat, never read)
    { const r = readRepeat(s.repeat, notes, sec); if (r) sec.repeat = r; else delete sec.repeat; }
    if ("blocks" in s) {
      const blocks = Array.isArray(s.blocks) ? s.blocks.map(cleanBlock).filter((b): b is Block => !!b) : undefined;
      if (blocks) sec.blocks = blocks; else delete sec.blocks;
    }
    return sec;
  });
  { // a group's rows must have keys of their own (<column>_<row>, <group>_rows): a clash with another question drops the group
    const used = new Set(out.sections.flatMap(s => s.fields.map(f => f.id)));
    for (const s of out.sections) if (s.repeat) {
      const mine = rowKeys(s.repeat);
      if (mine.some(id => used.has(id)) || new Set(mine).size !== mine.length) { notes.push(`${s.title || "a section"}: "Customer can add more rows" would make a key another question already has, so it was dropped`); delete s.repeat; } else mine.forEach(id => used.add(id));
    }
  }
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
  { // settings that point at another question: the question must be there (and be the right kind), else the setting is dropped and said in Review
    const all = out.sections.flatMap(s => s.fields), byId = new Map(all.map(f => [f.id, f]));
    for (const f of all) {
      if (f.currency !== undefined && !(f.kind === "text" && byId.has(f.currency) && f.currency !== f.id && (f.format === undefined || f.format === "amount"))) { notes.push(`${f.id}: "Validate as currency amount" needs a text question without another format, and a currency question that exists, so it was dropped`); delete f.currency; }
      else if (f.currency !== undefined && !f.format) f.format = "amount";
      if (f.optionsBy) {
        const p = byId.get(f.optionsBy.field);
        if (f.kind !== "select" || !p || p === f || !(p.kind === "select" || p.kind === "radio")) { notes.push(`${f.id}: "Choices depend on" needs a drop-down and a drop-down or pick-one parent that exists, so it was dropped`); delete f.optionsBy; }
      }
    }
    for (const f of all) { // a loop of parents (A depends on B depends on A) is cut
      for (let p = f.optionsBy && byId.get(f.optionsBy.field), n = 0; p && n < all.length + 1; p = p.optionsBy && byId.get(p.optionsBy.field), n++)
        if (p === f) { notes.push(`${f.id}: "Choices depend on" goes round in a circle, so it was dropped`); delete f.optionsBy; break; }
    }
  }
  for (const [k, clean] of [["buttons", cleanButtons], ["qrButtons", cleanQrButtons], ["rule", cleanRule], ["sizes", cleanSizes]] as const) { const v = k in raw ? clean(raw[k]) : undefined; if (v) (out as unknown as Obj)[k] = v; else delete out[k]; }
  { const st = cleanStyle(raw.style); if (st) out.style = st; else delete out.style; }
  { const r = isObj(raw.ring) ? raw.ring : undefined, n = (v: unknown, hi: number) => { const x = optNum(v); return x !== undefined && x >= 0 && x <= hi ? x : 0; }; if (r && n(r.r, 8) > 0) out.ring = { r: n(r.r, 8), x: n(r.x, 8), y: n(r.y, 8) }; else delete out.ring; } // a fixed copy's rounded mandatory outline: corner radius and how far it sticks out of the answer boxes, in points
  cleanLooks(out, raw);
  if ("shapes" in raw) { const r = readShapes(raw.shapes).shapes; if (r.length) out.shapes = r; else delete out.shapes; } // page items: only the well-formed ones, in range, capped per page
  if ("payloadKeys" in raw) { // the QR payload's key names: rows of a key (letters, digits, _; none = just remove the boxes) and the box ids it takes, else dropped
    const rows = Array.isArray(raw.payloadKeys) ? raw.payloadKeys.filter((r): r is Obj => isObj(r) && (r.key === undefined || (typeof r.key === "string" && /^\w{1,60}$/.test(r.key))) && Array.isArray(r.from) && (r.from.length > 0 || (typeof r.key === "string" && typeof r.value === "string")) && r.from.length <= 20 && r.from.every(i => typeof i === "string") && (r.value === undefined || (typeof r.value === "string" && r.value.length <= 200))).slice(0, 200) : [];
    if (rows.length) out.payloadKeys = rows.map(r => ({ ...(r.key !== undefined && { key: r.key as string }), ...(r.value !== undefined && { value: r.value as string }), from: r.from as string[] })); else delete out.payloadKeys;
  } else delete out.payloadKeys;
  if (!(Array.isArray(raw.checkValue) && raw.checkValue.length === 2 && raw.checkValue.every(v => typeof v === "string" && /^\w{1,20}$/.test(v)) && raw.checkValue[0] !== raw.checkValue[1])) delete out.checkValue; // a tick box's two answers in the QR payload
  if ("logo" in raw) { const l = cleanLogo(raw.logo); if (l) out.logo = l; else delete out.logo; }
  if ("texts" in raw) { // a fixed copy's printed words: only the well-formed ones; validate optional color (#RRGGBB, not tooRed) and align ("center" | "right")
    const ok = Array.isArray(raw.texts) ? raw.texts.filter((x): x is Obj => isObj(x) && typeof x.text === "string" && isObj(x.frame) && ["page", "x", "y", "w", "h"].every(k => optNum((x.frame as Obj)[k]) !== undefined)).map(x => {
      if (!("color" in x) && !("align" in x)) return x;
      const item: Obj = { ...x };
      const c = cleanColor(x.color); if (c) item.color = c; else delete item.color;
      const a = oneOf(x.align, ["center", "right"] as const); if (a) item.align = a; else delete item.align;
      return item;
    }) : [];
    if (ok.length) out.texts = ok as unknown as Template["texts"]; else delete out.texts;
  }
  if ("qrBlock" in raw) { // a fixed copy's QR code section: finite numbers (layout.ts sets its size), else dropped (the form gets its own QR page)
    const b = raw.qrBlock;
    if (isObj(b) && ["page", "x", "y", "w", "h"].every(k => optNum(b[k]) !== undefined) && (b.page as number) >= 0 && (b.page as number) <= 49 && [b.x, b.y].every(v => Math.abs(v as number) <= 10000)) out.qrBlock = { page: b.page as number, x: b.x as number, y: b.y as number, w: b.w as number, h: b.h as number }; else delete out.qrBlock;
  }
  const done = reconcileCanvas(migrateCopy(out));
  if (notes.length) READ_NOTES.set(done, notes.slice(0, 50));
  return done;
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
const LOCAL_GLOB = import.meta.env.DEV ? import.meta.glob<Template>(["../local/*.json", "!../local/pack.json"], { eager: true, import: "default" }) : {}; // (read again every time the dev server starts; pack.json is the installed team pack's note, not a form)
/** The same files as text, by name without .json (the team pack reads and writes them as they are on disk), and local/pack.json's text (see pack.ts). Dev server only. */
const LOCAL_RAW = import.meta.env.DEV ? import.meta.glob<string>(["../local/*.json", "!../local/pack.json"], { eager: true, query: "?raw", import: "default" }) : {};
export const LOCAL_TEXT: Record<string, string> = Object.fromEntries(Object.entries(LOCAL_RAW).map(([k, v]) => [k.split("/").pop()!.slice(0, -5), v]));
export const PACK_TEXT: string | undefined = Object.values(import.meta.env.DEV ? import.meta.glob<string>("../local/pack.json", { eager: true, query: "?raw", import: "default" }) : {})[0];
export const LOCAL_FORMS: Template[] = Object.values(LOCAL_GLOB);
/** The file name (for example my-form.json) of each Local form, in the same order: where Save as default writes it back. */
export const LOCAL_FILES: string[] = Object.keys(LOCAL_GLOB).map(k => k.split("/").pop()!);
export const LOCAL_WARNING = "This form holds bank content: keep it on this computer.";
/** Designs published with the site (read-only like the smart forms; edits stay in the browser). lc-original.json is a committed file, so the build never reads local/. */
const LC_ORIGINAL_FORM = cleanForm(LC_ORIGINAL); // cleaned once at load, so the menu path and the picker both use the cleaned form
const LC_COMPACT_A_FORM = cleanForm(LC_COMPACT_A);
const VALIDATION_TEST_FORM = cleanForm(VALIDATION_TEST);
const EXTRA_DESIGNS = ([
  ["be-eblc-a", BE_EBLC_A],
  ["be-generic-a", BE_GENERIC_A],
  ["be-obc-a", BE_OBC_A],
  ["bg-a", BG_A],
  ["bga-a", BGA_A],
  ["dbrp-a", DBRP_A],
  ["eblc-a", EBLC_A],
  ["export-a", EXPORT_A],
  ["lc-amendment-a", LC_AMENDMENT_A],
  ["obc-a", OBC_A],
  ["sblc-a", SBLC_A],
  ["sblca-a", SBLCA_A],
] as const).map(([slugName, raw]) => {
  const form = cleanForm(raw);
  return { file: `design:${slugName}`, label: `${form.title} (Design A: soft cards)`, form };
});
export const DESIGNS: { file: string; label: string; form: Template }[] = [
  { file: "design:lc-original", label: `${LC_ORIGINAL_FORM.title} (Original Design but with QR Code)`, form: LC_ORIGINAL_FORM },
  { file: "design:lc-compact-a", label: `${LC_COMPACT_A_FORM.title} (LC compact, design A: soft cards)`, form: LC_COMPACT_A_FORM },
  ...EXTRA_DESIGNS,
  { file: "design:validation-test", label: "Validation test form (every rule)", form: VALIDATION_TEST_FORM },
];
/** A restored draft of a built-in form (a stock bank form or a design) that has no `sfCode` (saved before it had one) takes it from the built-in: by its file key (`lc_form.py`, `design:lc-original`), else, for a design, by the same title. */
export function withDesignCode(t: Template): Template {
  if (t.sfCode) return t;
  const f = typeof t.file === "string" ? t.file : "", code = SMART_FORMS.find(x => x.file === f)?.form.sfCode ?? DESIGNS.find(x => x.file === f)?.form.sfCode ?? DESIGNS.find(x => x.form.title === t.title)?.form.sfCode;
  return code ? { ...t, sfCode: code } : t;
}
/** The bank logo the compact LC carries, put in the picture store (so it has the hash that form's header logo has): what the palette's Image / Logo tile places on a form placed by hand. */
export async function bankLogo() {
  const l = LC_COMPACT_A.logo as { src: string; alt: string };
  return { ...(await putImage(new Blob([Uint8Array.from(atob(l.src), c => c.charCodeAt(0))], { type: "image/jpeg" }))), alt: l.alt };
}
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


// ===== from src/smartform/edited.ts =============================================================================

// IS THIS FORM STILL THE SMART FORM IT CAME FROM? An edited form (a country version, edits in a changes file, added questions or
// sections, rules) is any smart form whose description differs from the one copied from lc-form (canvas/smartforms.json).

/** JSON with the keys of every object sorted: equal whatever order the keys were added in. */
export const canonical = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));

let stock: Map<string, (typeof SMART_FORMS)[number]> | undefined;
/** The smart form `t` still is (the same description, whatever its file and pdfName say), or undefined for an edited or other form. */
export function stockForm(t: Template) {
  stock ??= new Map(SMART_FORMS.map(f => [canonical(f.form), f]));
  return stock.get(canonical({ ...t, file: undefined, pdfName: undefined }));
}

// ---- THE STYLE PROFILE (design tokens): a form's `profile`, a section's or a question's `look`
/** A profile read from anywhere (the UI, a template file, a changes file): numbers clamped into their ranges, colours only "#RRGGBB" (lower case) and never near the mandatory red, flags true / false,
 *  the preset one of the known names; a value equal to the preset's is kept (the preset may change later), other keys dropped. `scope`: a section's or a question's `look` may only set the keys
 *  that do not change the layout. `notes` says what was ignored, for the Review list. */
export function readProfile(x: unknown, scope: "form" | "section" | "question" = "form"): { profile?: Profile; notes: string[] } {
  const notes: string[] = [];
  if (x === undefined || x === null) return { notes };
  if (!isObj(x)) return { notes: ["the style profile is not an object, so it was ignored"] };
  const o: Obj = {}, allowed = scope === "form" ? undefined : (PROFILE_SCOPE[scope] as readonly string[]);
  for (const k of Object.keys(x)) {
    const v = x[k], name = k.slice(0, 40);
    if (k === "preset") {
      if (scope !== "form") notes.push(`"preset" is the form's, so it was ignored here`);
      else if (typeof v === "string" && Object.hasOwn(PRESETS, v)) { if (v !== "classic") o.preset = v; }
      else notes.push(`preset must be one of ${Object.keys(PRESETS).join(", ")}, so it was ignored`);
      continue;
    }
    const isNum = Object.hasOwn(PROFILE_RANGE, k), isCol = (PROFILE_COLORS as readonly string[]).includes(k), isFlag = (PROFILE_FLAGS as readonly string[]).includes(k);
    if (!isNum && !isCol && !isFlag) { notes.push(`"${name}" is not a style profile setting, so it was ignored`); continue; }
    if (allowed && !allowed.includes(k)) { notes.push(`${k} cannot be set for ${scope === "section" ? "a section" : "a question"} (it changes the layout), so it was ignored`); continue; }
    if (isNum) {
      const [lo, hi] = PROFILE_RANGE[k as keyof typeof PROFILE_RANGE];
      if (typeof v !== "number" || !Number.isFinite(v)) { notes.push(`${k} must be a number from ${lo} to ${hi}, so it was ignored`); continue; }
      const n = Math.min(hi, Math.max(lo, Math.round(v * 100) / 100));
      if (n !== v) notes.push(`${k} ${v} was kept within ${lo} to ${hi} (now ${n})`);
      o[k] = n;
    } else if (isCol) {
      if (!hexRGB(v)) { notes.push(`${k} must be a colour like #1a2b3c, so it was ignored`); continue; }
      if (tooRed(v)) { notes.push(`${k} ${v} is too close to the red that means mandatory, so it was ignored`); continue; }
      o[k] = (v as string).toLowerCase();
    } else if (typeof v === "boolean") o[k] = v;
    else notes.push(`${k} must be true or false, so it was ignored`);
  }
  if (notes.length > NOTES_MAX) notes.splice(NOTES_MAX, notes.length, `... and ${notes.length - NOTES_MAX} more`);
  return { profile: Object.keys(o).length ? (o as Profile) : undefined, notes };
}
export function cleanProfile(x: unknown, scope: "form" | "section" | "question" = "form") { return readProfile(x, scope).profile; } // (a function: cleanForm runs at load, before a const here would exist)
/** Cleans the profile, every section's `look` and every question's `look` of a form read from outside (in place). */
export function cleanLooks(f: Template, raw: Obj) {
  const set = (o: { look?: Profile }, v: unknown, scope: "section" | "question") => { const p = cleanProfile(v, scope); if (p) o.look = p; else delete o.look; };
  for (const s of f.sections) { set(s, (s as unknown as Obj).look, "section"); for (const q of s.fields) set(q, (q as unknown as Obj).look, "question"); }
  const p = cleanProfile(raw.profile); if (p) f.profile = p; else delete f.profile;
  const th = oneOf(raw.theme, ["soft-compact", "classic"] as const); if (th) f.theme = th; else delete f.theme; // the form's theme (anything else is dropped)
}
