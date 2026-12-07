// The Versions tab (left panel, beside Pages): this form's saved versions in the selected scope, newest first, with Make default, Save version and Reset to default,
// and per row Restore, Make default, Rename and Delete (the second click confirms: no browser dialogs). The studio (main.ts) supplies what a version is and how it is loaded.
import { h } from "../dom";
import { canon } from "../countries/merge";
import { COUNTRY_NAMES } from "../countries/store";
import { defaultOf, deleteVersion, makeDefault, NAME_MAX, problem, renameVersion, saveVersion, versionsOf, type Version } from "./versions";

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
