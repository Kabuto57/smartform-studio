import { NS } from "../dom";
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
