// UPLOADED IMAGES by SHA-256 hash. A form refers to a picture by its hash only; the bytes live here, in memory and in this browser's
// IndexedDB ("studio-images"), so they survive a reload. Intake (putImage) treats the file as untrusted: it is sniffed, decoded, shrunk,
// re-encoded (which drops metadata and anything hidden in the file) and capped before it is hashed and stored.
import { NS } from "../dom";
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
