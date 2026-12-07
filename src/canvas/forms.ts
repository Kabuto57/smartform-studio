// The smart forms, copied from the lc-form project by scripts/smartforms.py (rerun it after the forms change there).
import DATA from "./smartforms.json";
import type { Template, Values } from "../model";
import { putImage } from "./image-store";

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
const LOCAL_GLOB = import.meta.env.DEV ? import.meta.glob<Template>("../../local/*.json", { eager: true, import: "default" }) : {}; // (read again every time the dev server starts)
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
