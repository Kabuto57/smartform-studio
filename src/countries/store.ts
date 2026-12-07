// THE COUNTRIES THE STUDIO KNOWS (the same two places as the workbench's forms, form-registry.ts)
//   1. the repo file countries.json (one entry per country, "BASE" first; published with the site),
//   2. country files edited in this browser (localStorage). The browser's copy wins: it is the one being worked on;
//      "Download country file" turns it into the entry to put in countries.json.
import { NS } from "../dom";
import { readCountry, type CountryFile } from "./merge";
import COUNTRIES_JSON from "../../countries.json";

/** The countries the studio offers, in this order (the smart-form matrix). A stray file or browser copy of another country is not offered. */
export const COUNTRY_MATRIX = ["SG", "CN", "HK", "ID", "TW"] as const;
export const COUNTRY_NAMES: Record<string, string> = { SG: "Singapore", CN: "China", HK: "Hong Kong", ID: "Indonesia", TW: "Taiwan" };
/** Country codes in the order of the country buttons (SG CN HK ID TW): the first selected one is the one the form shows. */
export const inButtonOrder = (codes: Iterable<string>) => [...new Set(codes)].sort((a, b) => (COUNTRY_MATRIX as readonly string[]).indexOf(a) - (COUNTRY_MATRIX as readonly string[]).indexOf(b));
/** "Singapore, Indonesia, Taiwan" ("All" for none). */
export const countryNames = (codes: string[]) => (codes.length ? codes.map(c => COUNTRY_NAMES[c] ?? c).join(", ") : "All");
const STORE = `${NS}studio-countries`; // localStorage: { "HK": CountryFile, ... }
const { BASE: baseEntry, ...files } = COUNTRIES_JSON as Record<string, unknown>; // { "BASE": changes for every country, "SG": ..., "HK": ... }
const BASE_STORE = `${NS}studio-base`; // localStorage: the Base file's changes, as one CountryFile with country ""

/** The country files in the repo, by country code. A file that cannot be read is left out (see problems()). */
export function publishedCountries(): Record<string, CountryFile> {
  return Object.fromEntries(Object.values(read(files, "countries.json").ok).map(c => [c.country, c]));
}
/** What is wrong with each unreadable file, in words. */
export const problems = (): string[] => [...read(files, "countries.json").bad, ...read(saved()).bad, ...badBase()];
function badBase() {
  const out: string[] = [];
  if (baseEntry !== undefined) try { readCountry(baseEntry, true); } catch (e) { out.push(`countries.json (BASE): ${(e as Error).message}`); }
  try { const mine = localStorage.getItem(BASE_STORE); if (mine) readCountry(JSON.parse(mine), true); } catch (e) { out.push(`Base (this browser): ${(e as Error).message}`); }
  return out;
}

function read(raw: Record<string, unknown>, where = "") {
  const ok: CountryFile[] = [], bad: string[] = [];
  for (const [name, json] of Object.entries(raw)) {
    try { ok.push(readCountry(json)); } catch (e) { bad.push(`${where ? `${where} (${name})` : name}: ${(e as Error).message}`); }
  }
  return { ok, bad };
}
function saved(): Record<string, unknown> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? "{}"); } catch { return {}; }
}

/** Every country: the browser's copy where there is one, else the repo's. */
export function allCountries(): Record<string, CountryFile> {
  return { ...publishedCountries(), ...Object.fromEntries(read(saved()).ok.map(c => [c.country, c])) };
}
export const editedHere = (cc: string) => cc in saved();
export function saveCountry(c: CountryFile) {
  try { localStorage.setItem(STORE, JSON.stringify({ ...saved(), [c.country]: c })); } catch { /* not remembered */ }
}

// ---- The Base file: changes to lc-form's forms made in the Studio, under every country ("BASE" in countries.json; {} = none)
/** Base's changes: this browser's copy where there is one, else the repo's file, else none. A file that cannot be read is left out (see problems()). */
export function baseChanges(): CountryFile {
  try { const mine = localStorage.getItem(BASE_STORE); if (mine) return readCountry(JSON.parse(mine), true); } catch { /* unreadable: the repo's file */ }
  try { if (baseEntry !== undefined) return readCountry(baseEntry, true); } catch { /* reported by problems() */ }
  return { country: "" };
}
export const baseEditedHere = () => { try { return localStorage.getItem(BASE_STORE) !== null; } catch { return false; } };
export function saveBase(c: CountryFile) {
  const { country: _none, name: _name, ...rest } = c;
  try { localStorage.setItem(BASE_STORE, JSON.stringify(rest)); } catch { /* not remembered */ }
}
/** The Base file as text, to commit as the "BASE" entry of countries.json. */
export const baseText = (c: CountryFile) => { const { country: _none, name: _name, ...rest } = c; return `${JSON.stringify(rest, null, 2)}\n`; };
