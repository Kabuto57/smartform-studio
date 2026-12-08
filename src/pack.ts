// TEAM PACK: share the forms and country files with a team as ONE JSON file, and install a teammate's.
//   Export: smartform-pack-v<N>.json = { format, formatVersion, pack {id, version, basedOn, author, date, note}, history [...], forms { "<name>": form with pictures inside },
//   countries { BASE, SG, ... as in countries.json }, defaults { form: { scope: {n, name, time} } } }. N = the installed pack's version + 1.
//   Import: the file is UNTRUSTED (anyone can make a pack). readPack checks all of it before anything is shown or written (size, depth, names, every form through cleanForm,
//   every country through readCountry, every picture through the image intake limits); a diff dialog says what would change; Apply writes through the dev server's
//   existing save endpoint (/__studio/save: the same two path shapes as Save as default, backed up first) or, in the built site, to browser storage only.
//   Nothing in a pack is run, and every word of it is shown with textContent (h()).
// What is kept: the installed pack (its meta and a fingerprint of each form and country as the pack had it) in localStorage and, in dev, in local/pack.json;
//   the state before the last import (for Restore previous pack) in localStorage; in the built site, the pack's forms (nothing else holds a Local form there).
import { NS, download, h } from "./dom";
import { COUNTRY_MATRIX, allCountries, baseChanges, baseText, canon, readCountry, saveBase, saveCountry, type CountryFile } from "./countries";
import { LOCAL_TEXT, MAX_INPUT, MAX_PIXELS, PACK_TEXT, claimedSize, cleanForm, defaultsList, hashHex, isHash, sniff } from "./storage";
import type { Template } from "./model";

export const LIMITS = { bytes: 20 * 1024 * 1024, forms: 50, depth: 100, history: 200, write: 5 * 1024 * 1024 } as const; // write: the dev server's own cap on one save (scripts/dev-save.ts MAX_BYTES)
const DEV = import.meta.env.DEV;
const NAME = /^[A-Za-z0-9_-]{1,64}$/, ID = /^[A-Za-z0-9_-]{8,64}$/, HASH = /^[0-9a-f]{64}$/;
const RESERVED = new Set(["pack", "__proto__", "constructor", "prototype"]); // (pack: local/pack.json is the installed pack's note)
const CODES: readonly string[] = ["BASE", ...COUNTRY_MATRIX];
const K = { author: `${NS}pack-author`, installed: `${NS}pack-installed`, previous: `${NS}pack-previous`, forms: `${NS}pack-forms`, said: `${NS}pack-said` };

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const own = (o: Obj, k: string) => (Object.hasOwn(o, k) ? o[k] : undefined);
/** The key of `keys` that is `name` in any letter case (a Mac or Windows disk treats Foo.json and foo.json as one file, as newLocalForm does). */
const same = (keys: Iterable<string>, name: string) => { const ks = [...keys]; return ks.find(k => k === name) ?? ks.find(k => k.toLowerCase() === name.toLowerCase()); };
const sha = (x: unknown) => hashHex(new TextEncoder().encode(canon(x)));

export interface Entry { id: string; version: number; author: string; date: string; note: string }
export interface Meta extends Entry { basedOn: { id: string; version: number } | null }
export interface Pack { pack: Meta; history: Entry[]; forms: Map<string, Template>; countries: Map<string, CountryFile>; defaults: Obj }
export interface Installed { pack: Meta; history: Entry[]; forms: Record<string, string>; countries: Record<string, string> } // forms, countries: name -> fingerprint of what the pack had

// ===== reading a pack (untrusted) ==================================================================================

function exact(x: unknown, keys: string[], at: string): Obj {
  if (!isObj(x)) throw new Error(`${at} must be an object`);
  for (const k of Object.keys(x)) if (!keys.includes(k)) throw new Error(`${at} has "${k.slice(0, 40)}", which a team pack does not have`);
  return x;
}
function readEntry(x: unknown, at: string, extra: string[] = []): Obj {
  const o = exact(x, ["id", "version", "author", "date", "note", ...extra], at);
  if (typeof o.id !== "string" || !ID.test(o.id)) throw new Error(`${at}.id must be 8 to 64 letters, digits, - or _`);
  if (!Number.isInteger(o.version) || (o.version as number) < 1 || (o.version as number) > 1_000_000) throw new Error(`${at}.version must be a whole number`);
  if (typeof o.author !== "string" || !o.author.trim() || o.author.length > 100) throw new Error(`${at}.author must be a name of up to 100 characters`);
  if (typeof o.date !== "string" || o.date.length > 40 || Number.isNaN(Date.parse(o.date))) throw new Error(`${at}.date must be a date`);
  if (typeof o.note !== "string" || o.note.length > 500) throw new Error(`${at}.note must be text of up to 500 characters`);
  return o;
}
const entry = (o: Obj): Entry => ({ id: o.id as string, version: o.version as number, author: o.author as string, date: o.date as string, note: o.note as string });
function readMeta(x: unknown, at: string): Meta {
  const o = readEntry(x, at, ["basedOn"]);
  let basedOn: Meta["basedOn"] = null;
  if (o.basedOn !== null) {
    const b = exact(o.basedOn, ["id", "version"], `${at}.basedOn`);
    if (typeof b.id !== "string" || !ID.test(b.id) || !Number.isInteger(b.version) || (b.version as number) < 1) throw new Error(`${at}.basedOn must be null or { "id", "version" }`);
    basedOn = { id: b.id, version: b.version as number };
  }
  return { ...entry(o), basedOn };
}
function readHistory(x: unknown): Entry[] {
  if (!Array.isArray(x) || x.length > LIMITS.history) throw new Error(`"history" must be a list of at most ${LIMITS.history} entries`);
  return x.map((e, i) => entry(readEntry(e, `history[${i}]`)));
}

/** Brackets nested deeper than `max` (counted outside strings): the file is refused before it is parsed or walked. */
export function tooDeep(s: string, max: number): boolean {
  let d = 0, str = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (str) { if (c === 92) i++; else if (c === 34) str = false; } // backslash, quote
    else if (c === 34) str = true;
    else if (c === 123 || c === 91) { if (++d > max) return true; }
    else if (c === 125 || c === 93) d--;
  }
  return false;
}
/** No object anywhere has a "__proto__" key (JSON makes it an ordinary key, but nothing here should ever meet one). Depth is already bounded. */
function noProto(x: unknown): boolean {
  if (Array.isArray(x)) return x.every(noProto);
  if (!isObj(x)) return true;
  return !Object.hasOwn(x, "__proto__") && Object.values(x).every(noProto);
}

/** Every picture of a form (its logo and image blocks carry the bytes as base64 `src`) through the image intake limits: a PNG or JPEG, a header that agrees, no more pixels than putImage takes. */
function checkPictures(f: Template, at: string) {
  const items = [f.logo, ...f.sections.flatMap(s => s.blocks ?? []).filter(b => b.type === "image")] as ({ src?: unknown; img?: unknown } | undefined)[];
  for (const it of items) {
    if (!it) continue;
    if (it.img !== "" && it.img !== undefined && !isHash(it.img)) throw new Error(`${at}: a picture's reference is not a fingerprint`);
    if (it.src === undefined) continue;
    const s = it.src;
    if (typeof s !== "string" || s.length > MAX_INPUT * 1.4 || s.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error(`${at}: a picture is not readable`);
    const b = Uint8Array.from(atob(s), c => c.charCodeAt(0)), kind = sniff(b), size = kind && claimedSize(b, kind);
    if (!kind) throw new Error(`${at}: a picture is not a PNG or JPG`);
    if (b.length > MAX_INPUT) throw new Error(`${at}: a picture is over 15 MB`);
    if (!size || !size[0] || !size[1] || size[0] * size[1] > MAX_PIXELS) throw new Error(`${at}: a picture is too large (or its size cannot be read)`);
  }
}
const bytes = (s: string) => new TextEncoder().encode(s).length;
const tooBig = (w: Write) => bytes(JSON.stringify(w)) > LIMITS.write;

/** The text of one form's file: as Save as default writes it. */
export const formText = (f: Template) => `${JSON.stringify(f, (k, v) => (k === "was" ? undefined : v), 1)}\n`; // (`was`: the studio's own note of a hidden label)
export const countryText = (code: string, c: CountryFile) => (code === "BASE" ? baseText(c) : `${JSON.stringify(c, null, 2)}\n`);

/** Reads a pack from text. Throws one plain sentence naming the first thing wrong; nothing is written or shown before this has passed. */
export function readPack(text: string): Pack {
  if (text.length > LIMITS.bytes) throw new Error("The file is over 20 MB.");
  if (tooDeep(text, LIMITS.depth)) throw new Error("The file is nested far deeper than a team pack ever is.");
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error("This is not a team pack: the file is not JSON."); }
  if (!noProto(raw)) throw new Error('The file has a "__proto__" key, which a team pack never has.');
  if (!isObj(raw) || raw.format !== "smartform-pack") throw new Error('This is not a team pack: it does not say "format": "smartform-pack".');
  if (raw.formatVersion !== 1) throw new Error("This team pack is in a newer format than this Studio reads.");
  exact(raw, ["format", "formatVersion", "pack", "history", "forms", "countries", "defaults"], "the file");
  const pack = readMeta(raw.pack, "pack"), history = readHistory(raw.history ?? []);
  // forms: names are the only thing that becomes a file name, and only after this check
  const fr = raw.forms ?? {};
  if (!isObj(fr)) throw new Error('"forms" must be an object of form files by name.');
  const names = Object.keys(fr);
  if (names.length > LIMITS.forms) throw new Error(`The pack has ${names.length} forms; at most ${LIMITS.forms} are accepted.`);
  const forms = new Map<string, Template>(), lower = new Set<string>();
  for (const name of names) {
    if (lower.has(name.toLowerCase())) throw new Error(`The pack has two forms named "${name.slice(0, 40)}" apart from letter case; a disk holds only one of them.`);
    lower.add(name.toLowerCase());
    if (!NAME.test(name) || RESERVED.has(name)) throw new Error(`"${name.slice(0, 40)}" is not an allowed form name (letters, digits, - and _, up to 64).`);
    let f: Template;
    try { f = cleanForm(fr[name]); checkPictures(f, `Form "${name}"`); } catch (e) { throw new Error((e as Error).message.startsWith("Form ") ? (e as Error).message : `Form "${name}" cannot be read: ${(e as Error).message}.`); }
    if (tooBig({ path: `local/${name}.json`, content: formText(f) })) throw new Error(`Form "${name}" is too big to save (over 5 MB).`);
    forms.set(name, f);
  }
  // countries: BASE and the studio's countries only; each through readCountry
  const cr = raw.countries ?? {};
  if (!isObj(cr)) throw new Error('"countries" must be an object like countries.json.');
  const countries = new Map<string, CountryFile>();
  for (const code of Object.keys(cr)) {
    if (!CODES.includes(code)) throw new Error(`"${code.slice(0, 40)}" is not a country this Studio has (${CODES.join(", ")}).`);
    let c: CountryFile;
    try { c = readCountry(cr[code], code === "BASE"); if (code !== "BASE" && c.country !== code) throw new Error('"country" must match its entry'); } catch (e) { throw new Error(`Country ${code} cannot be read: ${(e as Error).message}.`); }
    if (tooBig({ path: "countries.json", country: code, content: countryText(code, c) })) throw new Error(`Country ${code} is too big to save (over 5 MB).`);
    countries.set(code, c);
  }
  // defaults: only listed (versions live in each browser), but still shape-checked
  const d = raw.defaults ?? {};
  if (!isObj(d) || Object.keys(d).length > 200) throw new Error('"defaults" must be { form: { scope: { n, time } } }.');
  for (const [form, by] of Object.entries(d)) {
    if (form.length > 200 || !isObj(by) || Object.keys(by).length > 10) throw new Error('"defaults" must be { form: { scope: { n, time } } }.');
    for (const v of Object.values(by)) { const o = exact(v, ["n", "name", "time"], '"defaults" entry'); if (!Number.isInteger(o.n) || typeof o.time !== "number" || (o.name !== undefined && (typeof o.name !== "string" || o.name.length > 60))) throw new Error('"defaults" must be { form: { scope: { n, time } } }.'); }
  }
  return { pack, history, forms, countries, defaults: d };
}

// ===== what this browser holds ======================================================================================

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };

function readInstalled(raw: unknown): Installed | null {
  try {
    if (!isObj(raw) || !isObj(raw.forms) || !isObj(raw.countries)) return null;
    const fp = (o: Obj): Record<string, string> => Object.fromEntries(Object.entries(o).filter(([k, v]) => typeof v === "string" && HASH.test(v) && (NAME.test(k) || CODES.includes(k))) as [string, string][]);
    return { pack: readMeta(raw.pack, "pack"), history: readHistory(raw.history), forms: fp(raw.forms), countries: fp(raw.countries) };
  } catch { return null; }
}
/** The installed pack: in dev, local/pack.json (it sits with the forms it describes), else this browser's note. */
export function installed(): Installed | null {
  for (const t of [DEV ? PACK_TEXT : undefined, get(K.installed) ?? undefined]) { if (t === undefined) continue; try { const i = readInstalled(JSON.parse(t)); if (i) return i; } catch { /* next */ } }
  return null;
}
const installedText = (i: Installed | null) => (i ? JSON.stringify(i, null, 1) : "{}") + "\n";

/** The forms as this computer holds them, cleaned: dev, the Local files on disk; the built site, the pack's forms kept in this browser. `broken`: what could not be read. */
function currentForms(): { forms: Map<string, Template>; broken: string[] } {
  const forms = new Map<string, Template>(), broken: string[] = [];
  const src: [string, unknown][] = [];
  if (DEV) for (const [name, text] of Object.entries(LOCAL_TEXT)) { if (!NAME.test(name) || RESERVED.has(name)) continue; try { src.push([name, JSON.parse(text)]); } catch { broken.push(`${name}: not JSON`); } }
  else { try { const s = JSON.parse(get(K.forms) ?? "{}"); if (isObj(s)) src.push(...Object.entries(s).filter(([n]) => NAME.test(n))); } catch { /* none */ } }
  for (const [name, raw] of src) { try { forms.set(name, cleanForm(raw)); } catch (e) { broken.push(`${name}: ${(e as Error).message}`); } }
  return { forms, broken };
}
/** The countries as the Studio has them now (this browser's copy where there is one, else the file): BASE as the plain entry, the others whole. */
const plain = (code: string, c: CountryFile): CountryFile => { if (code !== "BASE") return c; const { country: _c, name: _n, ...rest } = c; return rest as unknown as CountryFile; };
function currentCountries(): Map<string, CountryFile> {
  const all = allCountries(), out = new Map<string, CountryFile>([["BASE", baseChanges()]]);
  for (const cc of COUNTRY_MATRIX) if (Object.hasOwn(all, cc)) out.set(cc, all[cc]);
  return out;
}
async function fingerprints(forms: Map<string, Template>, countries: Map<string, CountryFile>) {
  return { forms: Object.fromEntries(await Promise.all([...forms].map(async ([n, f]) => [n, await sha(f)]))), countries: Object.fromEntries(await Promise.all([...countries].map(async ([c, v]) => [c, await sha(plain(c, v))]))) };
}

// ===== writing ======================================================================================================

interface Write { path: string; content: string; country?: string }
async function send(w: Write): Promise<string | undefined> {
  try {
    const r = await fetch("/__studio/save", { method: "POST", headers: { "X-Studio-Save": "1", "Content-Type": "application/json" }, body: JSON.stringify(w) });
    const j = await r.json().catch(() => ({})) as { ok?: boolean; error?: string };
    return r.ok && j.ok ? undefined : (j.error ?? `the dev server said ${r.status}`);
  } catch { return "the dev server did not answer"; }
}
/** Sends every write at once (the dev server handles them one at a time, each backed up first). The dev server reloads the page when a file changes, so none must wait for another. */
async function burst(ws: Write[]): Promise<string[]> {
  const errs = await Promise.all(ws.map(send));
  return errs.flatMap((e, i) => (e ? [`${ws[i].country ?? ws[i].path}: ${e}`] : []));
}
const writesFor = (forms: Map<string, Template>, countries: Map<string, CountryFile>, now: Installed | null): Write[] => [
  ...[...forms].map(([n, f]) => ({ path: `local/${n}.json`, content: formText(f) })),
  ...[...countries].map(([c, v]) => ({ path: "countries.json", country: c, content: countryText(c, v) })),
  { path: "local/pack.json", content: installedText(now) },
];
/** Browser storage: the countries (where the Studio reads edited ones), the installed note, and in the built site the forms. Returns why not. */
function toBrowser(forms: Map<string, Template>, countries: Map<string, CountryFile>, now: Installed | null, drop: string[] = []): string | undefined {
  if (!DEV && (forms.size || drop.length)) {
    let kept: Obj = {};
    try { const s = JSON.parse(get(K.forms) ?? "{}"); if (isObj(s)) kept = s; } catch { /* start again */ }
    const next = new Map(Object.entries(kept)); for (const [n, f] of forms) next.set(n, f as never);
    for (const n of drop) next.delete(n); // (the built site holds the pack's forms itself, so a form the pack added can go again)
    if (!put(K.forms, JSON.stringify(Object.fromEntries(next)))) return "There is not enough room in this browser for the pack's forms.";
  }
  if (!put(K.installed, installedText(now))) return "There is not enough room in this browser to note which pack is installed.";
  for (const [c, v] of countries) { if (c === "BASE") saveBase({ ...v, country: "" }); else saveCountry(v); }
  return undefined;
}

// ===== the diff =====================================================================================================

type Count = "rules" | "wording" | "layout" | "style" | "shapes";
const RULES = new Set(["requiredIf", "activeIf", "showIf", "checks"]), STYLE = new Set(["style", "sizes", "buttons", "rule"]);
const WORDS = new Set(["label", "title", "note", "text", "options", "alt", "formCode", "issuer", "caption", "name"]);
const kindOf = (segs: string[]): Count => (segs.includes("shapes") ? "shapes" : segs.some(s => RULES.has(s)) ? "rules" : segs.some(s => STYLE.has(s)) ? "style" : segs.some(s => WORDS.has(s)) ? "wording" : "layout");
function flat(x: unknown, path: string[], out: Map<string, string>) {
  if (Array.isArray(x)) x.forEach((v, i) => flat(v, [...path, isObj(v) && typeof v.id === "string" && v.id ? `[${v.id}]` : String(i)], out)); // (a question is followed by its key, not its position)
  else if (isObj(x)) for (const k of Object.keys(x)) flat(x[k], [...path, k], out);
  else out.set(path.join("\u0001"), JSON.stringify(x));
}
/** How many settings differ, by kind: a page item and a question's rule count once each (not once per detail); a new or removed setting counts too. */
export function countChanges(a: unknown, b: unknown): Record<Count, number> {
  const A = new Map<string, string>(), B = new Map<string, string>(), seen = new Set<string>(), n: Record<Count, number> = { rules: 0, wording: 0, layout: 0, style: 0, shapes: 0 };
  flat(a, [], A); flat(b, [], B);
  for (const k of new Set([...A.keys(), ...B.keys()])) {
    if (A.get(k) === B.get(k)) continue;
    const segs = k.split("\u0001"), kind = kindOf(segs), at = kind === "shapes" ? segs.indexOf("shapes") + 2 : kind === "rules" ? segs.findIndex(s => RULES.has(s)) + 1 : segs.length, one = `${kind}\u0001${segs.slice(0, at).join("\u0001")}`;
    if (!seen.has(one)) { seen.add(one); n[kind]++; }
  }
  return n;
}
const say = (n: Record<Count, number>) => (Object.entries(n).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ") || "no settings");

export interface Item { kind: "form" | "country"; key: string; status: "added" | "changed" | "unchanged"; counts?: string; local: boolean; edited: boolean; choice: "theirs" | "mine" }
export interface Compare { items: Item[]; have: Installed | null; older: boolean; parallel: boolean; same: boolean; broken: string[] }

/** What installing `p` would do here. `local`: the item exists here; `edited`: and differs from what the installed pack had (the person changed it since). */
export async function compare(p: Pack): Promise<Compare> {
  const have = installed(), cur = currentForms(), cc = currentCountries(), items: Item[] = [];
  for (const [name, f] of p.forms) {
    const at = same(cur.forms.keys(), name), mine = at === undefined ? undefined : cur.forms.get(at), unchanged = mine && canon(mine) === canon(f);
    const wasAt = have ? same(Object.keys(have.forms), name) : undefined, was = have && wasAt !== undefined ?own(have.forms, wasAt) : undefined, edited = !!mine && !!was && (await sha(mine)) !== was;
    items.push({ kind: "form", key: name, status: !mine ? "added" : unchanged ? "unchanged" : "changed", counts: mine && !unchanged ? say(countChanges(mine, f)) : undefined, local: !!mine, edited, choice: edited ? "mine" : "theirs" });
  }
  for (const [code, c] of p.countries) {
    const mine = cc.get(code), same = mine && canon(plain(code, mine)) === canon(plain(code, c));
    const was = have ? own(have.countries, code) : undefined, edited = !!mine && !!was && (await sha(plain(code, mine))) !== was;
    items.push({ kind: "country", key: code, status: !mine ? "added" : same ? "unchanged" : "changed", local: !!mine, edited, choice: edited ? "mine" : "theirs" });
  }
  const older = !!have && p.pack.version < have.pack.version && p.pack.id !== have.pack.id;
  const parallel = !!have && p.pack.id !== have.pack.id && canon(p.pack.basedOn) === canon(have.pack.basedOn);
  return { items, have, older, parallel, same: !!have && p.pack.id === have.pack.id, broken: cur.broken };
}

// ===== export / apply / restore =====================================================================================

const rid = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, "0")).join("");
export const packFile = (n: number) => `smartform-pack-v${n}.json`;
export const nextVersion = () => (installed()?.pack.version ?? 0) + 1;

/** Makes the pack of what is here now (as text), checks it reads back, and makes it the installed one. Does not download. Throws a sentence. */
export async function buildPack(author: string, note: string): Promise<{ text: string; version: number; done: () => Promise<string[]> }> {
  author = author.trim(); note = note.trim();
  if (!author || author.length > 100) throw new Error("Type your name (up to 100 characters).");
  if (note.length > 500) throw new Error("The note is over 500 characters.");
  const have = installed(), cur = currentForms();
  if (cur.broken.length) throw new Error(`These forms cannot be read, so no pack was made: ${cur.broken.join("; ")}`);
  const countries = currentCountries();
  const meta: Meta = { id: rid(), version: (have?.pack.version ?? 0) + 1, basedOn: have ? { id: have.pack.id, version: have.pack.version } : null, author, date: new Date().toISOString(), note };
  const history = have ? [...have.history, entry(have.pack as unknown as Obj)].slice(-LIMITS.history) : [];
  const text = `${JSON.stringify({
    format: "smartform-pack", formatVersion: 1, pack: meta, history,
    forms: Object.fromEntries(cur.forms), countries: Object.fromEntries([...countries].map(([c, v]) => [c, plain(c, v)])), defaults: defaultsList(),
  }, null, 1)}\n`;
  const back = readPack(text); // (what is made must be what can be read)
  const fp = await fingerprints(back.forms, back.countries);
  const now: Installed = { pack: meta, history, ...fp };
  return { text, version: meta.version, done: async () => {
    const why = toBrowser(new Map(), new Map(), now);
    if (why) return [why];
    return DEV ? burst([{ path: "local/pack.json", content: installedText(now) }]) : [];
  } };
}

interface Before { time: number; installed: Installed | null; forms: [string, unknown][]; countries: [string, unknown][] }
/** Installs a pack: `take` are the items to write (the others are kept as they are here). Returns what to tell the person; throws a sentence when nothing was changed. */
export async function apply(p: Pack, take: Set<string>): Promise<string> {
  const cur = currentForms(), cc = currentCountries();
  const forms = new Map([...p.forms].filter(([n]) => take.has(`form:${n}`)).map(([n, f]) => [same(cur.forms.keys(), n) ?? n, f] as const)), // (a form here under another letter case keeps its own name)
     countries = new Map([...p.countries].filter(([c]) => take.has(`country:${c}`)));
  const fp = await fingerprints(p.forms, p.countries); // (what the pack had: a kept item still counts as "edited here" next time)
  const now: Installed = { pack: p.pack, history: p.history, ...fp };
  const writes = writesFor(forms, countries, now);
  if (DEV && writes.some(tooBig)) throw new Error("Something in the pack is too big to save here.");
  // the state now, so Restore previous pack can put it back (without room for it, nothing is changed)
  const before: Before = { time: Date.now(), installed: installed(), forms: [...forms.keys()].map(n => [n, cur.forms.get(n) ?? null]), countries: [...countries.keys()].map(c => [c, cc.has(c) ? plain(c, cc.get(c)!) : null]) };
  if (!put(K.previous, JSON.stringify(before))) throw new Error("There is not enough room in this browser to keep a copy of what you have now (Restore previous pack needs it), so nothing was changed. Delete old saved versions in the Versions tab and try again.");
  const lines = `${forms.size} form${forms.size === 1 ? "" : "s"} and ${countries.size} countr${countries.size === 1 ? "y" : "ies"}`;
  const where = DEV ? `Installed team pack v${p.pack.version}: ${lines} written to local/ and countries.json (the old copies are in local/backup/).` : `Installed team pack v${p.pack.version}: ${lines} updated in this browser only (this is the built site: no file on disk was written).`;
  put(K.said, where); // (the dev server reloads the page when a file changes: the page says it again after the reload)
  const why = toBrowser(forms, countries, now);
  if (why) { try { localStorage.removeItem(K.previous); localStorage.removeItem(K.said); } catch { /* nothing to remove */ } throw new Error(`${why} Nothing was changed.`); }
  if (!DEV) return where;
  const errs = await burst(writes);
  if (errs.length) { put(K.said, `Installing the team pack stopped: ${errs.join("; ")}. Use Restore previous pack to go back.`); throw new Error(`Some files could not be written: ${errs.join("; ")}. Use Restore previous pack to go back.`); }
  return where;
}

export const hasPrevious = (): number | undefined => { try { const b = JSON.parse(get(K.previous) ?? "null"); return isObj(b) && typeof b.time === "number" ? b.time : undefined; } catch { return undefined; } };
/** Undoes the last import from the copy kept before it. */
export async function restorePrevious(): Promise<string> {
  let b: Obj;
  try { b = JSON.parse(get(K.previous) ?? "null"); } catch { b = {}; }
  if (!isObj(b) || !Array.isArray(b.forms) || !Array.isArray(b.countries)) throw new Error("There is no earlier pack state to go back to.");
  const forms = new Map<string, Template>(), countries = new Map<string, CountryFile>(), gone: string[] = [];
  for (const [n, f] of b.forms as [string, unknown][]) { if (!NAME.test(n) || RESERVED.has(n)) continue; if (f === null) gone.push(n); else forms.set(n, cleanForm(f)); }
  for (const [c, v] of b.countries as [string, unknown][]) if (CODES.includes(c) && v !== null) countries.set(c, readCountry(v, c === "BASE"));
  const was = readInstalled(b.installed), writes = writesFor(forms, countries, was);
  if (DEV && writes.some(tooBig)) throw new Error("Something in the earlier state is too big to save here.");
  const msg = `Went back to the state before the last import${was ? ` (team pack v${was.pack.version})` : " (no team pack installed)"}.${gone.length && DEV ? ` ${gone.length} form${gone.length === 1 ? "" : "s"} the pack added (${gone.join(", ")}) stay${gone.length === 1 ? "s" : ""}: delete the file in local/ if not wanted.` : ""}${DEV ? "" : " This is the built site: browser storage only."}`;
  put(K.said, msg);
  const why = toBrowser(forms, countries, was, DEV ? [] : gone);
  if (why) throw new Error(`${why} Nothing was restored.`);
  if (DEV) { const errs = await burst(writes); if (errs.length) throw new Error(`Some files could not be written: ${errs.join("; ")}.`); }
  try { localStorage.removeItem(K.previous); } catch { /* stays */ }
  return msg;
}

// ===== the dialog ===================================================================================================

const when = (s: string | number) => new Date(s).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const STATUS = { added: "new here", changed: "changed", unchanged: "same as yours" };

/** Wires the two buttons of the Save & Export dialog and the dialog itself. `notify` shows a message under the header. */
export function initPack(notify: (message: string, error?: boolean) => void) {
  const dialog = document.getElementById("packDialog") as HTMLDialogElement, body = document.getElementById("packBody")!, title = document.getElementById("packTitle")!;
  let applied = false;
  dialog.addEventListener("close", () => { if (applied) location.reload(); }); // the Studio reads its files and storage when the page loads
  const open = (t: string, ...kids: (Node | string | null)[]) => { title.textContent = t; body.replaceChildren(...kids.filter((k): k is Node | string => k !== null)); if (!dialog.open) dialog.showModal(); };
  const closeBtn = (text = "Close") => h("button", { type: "button", onclick: () => dialog.close() }, text);
  const problem = (msg: string) => h("p", { className: "pack-err", role: "alert" }, msg);

  const said = get(K.said);
  if (said) { try { localStorage.removeItem(K.said); } catch { /* shown again next time */ } notify(said, /stopped/.test(said)); }

  // ---- export
  function showExport(err = "") {
    const name = h("input", { id: "packAuthor", maxLength: 100, autocomplete: "name", value: get(K.author) ?? "" }), note = h("input", { id: "packNote", maxLength: 500, autocomplete: "off", placeholder: "For example: new wording for the guarantee form" });
    const go = h("button", { type: "button", id: "packExportGo", className: "primary" }, "Export");
    go.onclick = async () => {
      go.disabled = true;
      try {
        const pack = await buildPack((name as HTMLInputElement).value, (note as HTMLInputElement).value);
        put(K.author, (name as HTMLInputElement).value.trim());
        download(pack.text, packFile(pack.version), "application/json");
        const errs = await pack.done();
        applied = false;
        open("Export team pack", h("p", { id: "packDone" }, `Saved ${packFile(pack.version)}. Send it to your team; they use Import team pack.`), ...(errs.length ? [problem(`This computer could not note the pack: ${errs.join("; ")}`)] : []), h("div", { className: "pack-foot" }, closeBtn()));
      } catch (e) { go.disabled = false; showExport((e as Error).message); }
    };
    open("Export team pack",
      h("p", {}, `This makes one file with all your Local forms (pictures included) and the country files. It will be version ${nextVersion()}.`),
      h("label", { className: "mkd-f" }, "Your name", name), h("label", { className: "mkd-f" }, "Short note (optional)", note),
      err ? problem(err) : null, h("div", { className: "pack-foot" }, closeBtn("Cancel"), go));
    name.focus();
  }

  // ---- import
  function showPick(err = "") {
    const input = h("input", { type: "file", id: "packFile", accept: ".json,application/json" });
    input.onchange = () => { const f = (input as HTMLInputElement).files?.[0]; if (f) void read(f); };
    const prev = hasPrevious(), restore = h("button", { type: "button", id: "packRestore" }, "Restore previous pack");
    let armed = false;
    restore.onclick = async () => {
      if (!armed) { armed = true; restore.textContent = "Click again to restore"; return; }
      try { const m = await restorePrevious(); applied = true; open("Restore previous pack", h("p", { id: "packDone" }, m), h("div", { className: "pack-foot" }, closeBtn("Close and reload"))); } catch (e) { showPick((e as Error).message); }
    };
    open("Import team pack",
      h("p", {}, "Choose a team pack file from a teammate. Nothing changes until you have seen what is in it and pressed Apply."),
      h("label", { className: "mkd-f" }, "Team pack file", input), err ? problem(err) : null,
      prev ? h("p", { className: "mkd-note" }, `The last import was on ${when(prev)}. Restore puts back what you had before it.`) : null,
      h("div", { className: "pack-foot" }, prev ? restore : "", closeBtn("Cancel")));
  }
  async function read(file: File) {
    if (file.size > LIMITS.bytes) return showPick("The file is over 20 MB, so it is not a team pack.");
    try { await show(readPack(await file.text())); } catch (e) { showPick((e as Error).message); }
  }
  async function show(p: Pack) {
    const c = await compare(p), { pack } = p, ack = h("input", { type: "checkbox", id: "packAck" }), need = c.older || c.parallel;
    const radios: [Item, HTMLInputElement[]][] = [];
    const row = (i: Item, n: number) => {
      const pick = (v: Item["choice"], label: string) => h("label", { className: "cmi" }, h("input", { type: "radio", name: `pack-${n}`, value: v, checked: i.choice === v }), label);
      const li = h("li", { className: `pack-item is-${i.status}` }, h("b", {}, `${i.kind === "form" ? "Form" : "Country"} ${i.key}`), `: ${STATUS[i.status]}`, i.counts ? ` (${i.counts})` : "",
        i.edited ? h("span", { className: "pack-flag" }, " You changed this here since the last import.") : null);
      if (i.status === "changed" && i.local) { const a = pick("theirs", "Take theirs"), b = pick("mine", "Keep mine"); li.append(h("div", { className: "pack-choice" }, a, b)); radios.push([i, [a.firstElementChild as HTMLInputElement, b.firstElementChild as HTMLInputElement]]); }
      return li;
    };
    const apply_ = h("button", { type: "button", id: "packApply", className: "primary", disabled: need }, "Apply");
    ack.onchange = () => { (apply_ as HTMLButtonElement).disabled = !(ack as HTMLInputElement).checked; };
    apply_.onclick = async () => {
      const mine = new Set(radios.filter(([, [, b]]) => b.checked).map(([i]) => `${i.kind}:${i.key}`));
      const take = new Set(c.items.filter(i => i.status !== "unchanged" && !mine.has(`${i.kind}:${i.key}`)).map(i => `${i.kind}:${i.key}`));
      (apply_ as HTMLButtonElement).disabled = true;
      try { const m = await apply(p, take); applied = true; open("Import team pack", h("p", { id: "packDone" }, m), h("div", { className: "pack-foot" }, closeBtn("Close and reload"))); } catch (e) { (apply_ as HTMLButtonElement).disabled = false; open("Import team pack", problem((e as Error).message), h("div", { className: "pack-foot" }, closeBtn())); }
    };
    const warn = (id: string, msg: string) => h("p", { className: "pack-warn", id, role: "alert" }, msg);
    open("Import team pack",
      h("p", { id: "packMeta" }, `Team pack v${pack.version} by ${pack.author}, ${when(pack.date)}.`, pack.note ? ` Note: ${pack.note}` : ""),
      h("p", { id: "packHave" }, c.have ? `You have v${c.have.pack.version} (by ${c.have.pack.author}); this is v${pack.version}.` : `You have no team pack installed; this is v${pack.version}.`),
      c.same ? h("p", { className: "mkd-note", id: "packSame" }, "This pack is the one you already have installed.") : null,
      c.older ? warn("packOlder", `You have v${c.have!.pack.version}; this is v${pack.version}. Install anyway?`) : null,
      c.parallel ? warn("packParallel", `This pack was made from the same version as yours${pack.basedOn ? ` (v${pack.basedOn.version})` : " (neither is based on an earlier pack)"} by ${pack.author}: it is not an update of yours. Installing it puts their forms over yours; use Keep mine where you want to keep yours.`) : null,
      c.broken.length ? warn("packBroken", `These forms here cannot be read and are not compared: ${c.broken.join("; ")}`) : null,
      c.items.length ? h("ul", { className: "pack-items", id: "packItems" }, ...c.items.map(row)) : h("p", {}, "The pack holds no forms and no countries."),
      p.defaults && Object.keys(p.defaults).length ? h("p", { className: "mkd-note" }, `It also lists the default versions of ${Object.keys(p.defaults).length} form${Object.keys(p.defaults).length === 1 ? "" : "s"}; versions stay in each browser, so those are not installed.`) : null,
      h("p", { className: "mkd-note", id: "packWhere" }, DEV ? "Apply writes the files in local/ and countries.json; the old copies go to local/backup/." : "This is the built site: Apply updates this browser's storage only. No file on your disk is written."),
      need ? h("label", { className: "cmi" }, ack, "I have read the warning above and want to install this pack") : null,
      h("div", { className: "pack-foot" }, closeBtn("Cancel"), apply_));
  }

  document.getElementById("packExport")!.onclick = () => { (document.getElementById("exportDialog") as HTMLDialogElement).close(); showExport(); };
  document.getElementById("packImport")!.onclick = () => { (document.getElementById("exportDialog") as HTMLDialogElement).close(); showPick(); };
  document.getElementById("packClose")!.onclick = () => dialog.close();
}
