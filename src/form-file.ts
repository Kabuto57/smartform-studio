// THE FORM FILE: exporting a form as a file for lc-form, reading one back (and checking it), and the code pane that shows it.
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/canvas/form-file.ts            THE FORM AS AN lc-form FORM FILE: forms/<name>_form.py, built with `python build.py <name>
//   src/canvas/read-form-file.ts       READING AN lc-form FORM FILE BACK (the studio's code editor): the Python the studio writes
//   src/canvas/code-pane.ts            THE CODE PANE (canvas, like Overleaf): the form file beside the pages. Edits on the canvas

import { slug, type Check, type Field, type Rule, type Section, type Template, type Values, type Kind } from "./model";
import { LISTS } from "./storage";
import { h } from "./dom";

// ===== from src/canvas/form-file.ts =============================================================================

// THE FORM AS AN lc-form FORM FILE: forms/<name>_form.py, built with `python build.py <name>_form.py`.
// Written the way the hand-made form files are: one line per question, the rule helpers (ticked, when, answered),
// and lc_form.py's CURRENCIES / COUNTRIES named instead of written out.

/** A value as Python source. JSON strings are valid Python strings. */
const py = (v: unknown): string =>
  typeof v === "string" ? JSON.stringify(v)
  : typeof v === "boolean" ? (v ? "True" : "False")
  : typeof v === "number" ? String(v)
  : Array.isArray(v) ? list(v)
  : v && typeof v === "object" ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${py(x)}`).join(", ")}}`
  : "None";
const list = (v: unknown[]) => {
  for (const [name, items] of Object.entries(LISTS)) if (v.length === items.length && v.every((x, i) => x === items[i])) return name;
  return `[${v.map(py).join(", ")}]`;
};

/** One rule with the form files' helpers: ticked("x"), answered("x"), when("x", "A", "B"). */
const rule = (r: Rule) =>
  !r.not && r.values.length === 1 && r.values[0] === "true" ? `ticked(${py(r.field)})`
  : r.not && r.values.length === 1 && r.values[0] === "" ? `answered(${py(r.field)})`
  : !r.not ? `when(${[r.field, ...r.values].map(py).join(", ")})`
  : py([r]); // "anything but these values": no helper, written as the rule itself
/** Several rules ("any one is enough"): the helpers return lists, so they join with +. */
const rules = (rs: Rule[]) => (rs.length ? rs.map(rule).join(" + ") : "[]");

const ORDER = ["required", "requiredIf", "activeIf", "max", "format", "cols", "box", "beside", "words", "height"] as const;
/** The question options lc-form knows; studio-only ones (placed-by-hand spots) are left out. */
function question(f: Field) {
  const args = [py(f.id), py(f.label)];
  if (f.kind === "radio") args.push(py(f.options ?? []));
  else if (f.options && (f.kind === "checks" || f.kind === "select")) args.push(`options=${py(f.options)}`);
  for (const k of ORDER) {
    const v = f[k];
    if (v === undefined || v === false) continue;
    args.push(`${k}=${k === "requiredIf" || k === "activeIf" ? rules(v as Rule[]) : py(v)}`);
  }
  // text() sets half=True itself; anything else keeps the half flag only when it was set
  if (f.kind === "text" ? f.half === false : f.half !== undefined) args.push(`half=${py(f.half)}`);
  return `${f.kind}(${args.join(", ")})`;
}

function section(s: Section) {
  const opts: string[] = [];
  if (s.note) opts.push(`note=${py(s.note)}`);
  if (s.width) opts.push(`width=${py(s.width)}`);
  if (s.new_page) opts.push("new_page=True");
  if (s.bankOnly) opts.push("bankOnly=True");
  if (s.signoff) opts.push("signoff=True");
  if (s.min_height) opts.push(`min_height=${py(s.min_height)}`);
  if (s.buttons?.length) opts.push(`buttons=${py(s.buttons)}`);
  return [`        section(${[py(s.title), ...opts, "fields=["].join(", ")}`, ...s.fields.map(f => `            ${question(f)},`), "        ]),"];
}

const check = (c: Check) =>
  c.t === "order" ? `${c.s ? "after" : "not_before"}(${[c.a, c.b, c.m].map(py).join(", ")})`
  : c.t === "cmp" ? py(c) // studio-only (lc-form's form file has no such check): written as the check itself
  : c.t === "range" ? `in_range(${[c.a, c.lo, c.hi, c.m].map(py).join(", ")})`
  : `account_length(${[c.a, c.b, c.by, c.m].map(py).join(", ")})`;

/** The file's name: "Irrevocable Documentary Credit Application" -> irrevocable_documentary_credit_application_form.py */
export const formFileName = (t: Template) => `${slug(t.title).slice(0, 48).replace(/_$/, "")}_form.py`;

/** The whole form file. `pdfName`: the PDF's file name in out/ (default: from the title). */
export function formFile(t: Template, defaults: Values = {}, pdfName?: string, file = formFileName(t)): string {
  const body = [
    "FORM = {",
    `    "title": ${py(t.title)},`,
    `    "note": ${py(t.note ?? "")},`,
    ...(t.issuer ? [`    "issuer": ${py(t.issuer)},`] : []),
    ...(t.formCode ? [`    "formCode": ${py(t.formCode)},`] : []),
    `    "sections": [`,
    ...t.sections.flatMap(section),
    "    ],",
    ...(t.qrFormat ? [`    "qrFormat": ${py(t.qrFormat)},`] : []),
    ...(t.pipe ? [`    "pipe": ${py(t.pipe)},`] : []),
    ...(t.checks?.length ? [`    "checks": [`, ...t.checks.map(c => `        ${check(c)},`), "    ],"] : []),
    "}",
    "",
    `DEFAULTS = {${Object.entries(defaults).filter(([, v]) => v !== "" && v !== undefined).map(([k, v]) => `\n    ${py(k)}: ${py(v)},`).join("")}${Object.keys(defaults).length ? "\n" : ""}}`,
    "",
    ...(pdfName ? [`PDF_NAME = ${py(pdfName)}`] : []),
  ].join("\n");

  const used = (name: string) => new RegExp(`\\b${name}\\(`).test(body);
  const helpers = ["section", "text", "long", "date", "radio", "checks", "check", "select", "when", "ticked", "answered",
    "not_before", "after", "in_range", "account_length"].filter(used).sort();
  const lists = Object.keys(LISTS).filter(n => new RegExp(`\\b${n}\\b`).test(body));
  const self = file === "lc_form.py"; // lc_form.py is where the lists live (the other forms import both)
  const header = [
    `"""${t.title.toUpperCase()}${t.formCode ? ` (${t.formCode.split(" · ")[0]})` : ""}.`,
    "",
    `Build it:   python build.py ${file}${pdfName ? `     -> out/${pdfName}` : ""}`,
    "",
    "Made in PDF Template Studio (canvas). Every option a form file can use is listed in build.py, section 1.",
    '"""',
    ...(t.sections.some(s => s.repeat) ? ["# NOTE: repeating rows (+ / -) are not in this file: lc-form has no such group"] : []),
    ...(t.logo || t.sections.some(s => s.blocks?.length) ? ["# NOTE: design blocks and the logo (images, headings) are not in this file"] : []),
    ...(t.shapes?.length ? ["# NOTE: the page items (rectangles, ellipses, lines, text boxes) are not in this file"] : []),
    ...(t.buttons || t.rule || t.sizes || t.style || t.profile || t.sections.some(x => x.style || x.look || x.fields.some(q => q.look)) ? ["# NOTE: the moved or renamed Check form / Reset form buttons, the header rule, the header font sizes and the look (sizes, spacing, colours) are not in this file"] : []),
    `from build import ${helpers.join(", ")}`,
    ...(lists.length && !self ? [`from lc_form import ${lists.join(", ")}`] : []),
    ...(self ? Object.keys(LISTS).map(n => `${n} = [${LISTS[n as keyof typeof LISTS].map(py).join(", ")}]`) : []),
    "",
  ];
  return `${[...header, body].join("\n")}\n`;
}


// ===== from src/canvas/read-form-file.ts ========================================================================

// READING AN lc-form FORM FILE BACK (the studio's code editor): the Python the studio writes (form-file.ts), and
// hand-written form files in the same style, give back the form, so editing the code changes the canvas.
// It understands what form files use: `from ... import ...`, assignments (FORM = {...}, DEFAULTS, PDF_NAME and
// any list or text constant), the helpers of build.py section 1 (section, text ... select, when, ticked, answered,
// not_before, after, in_range, account_length), strings (also triple-quoted and side by side), numbers,
// True / False / None, lists, dicts, `+` and list[index]; an `assert ...` guard (one statement) is skipped. Loops and functions (`for`, `def`) are refused with the
// line they are on: build those forms with lc-form, or write their questions out one per line.

type Tok = { t: "name" | "num" | "str" | "p"; v: string; line: number; end?: number; cont?: boolean }; // end: the line a text ends on; cont: the line is carried on from the one before (a \ at its end)
export interface ReadForm { template: Template; defaults: Values; pdfName?: string }

function tokens(src: string): Tok[] {
  const all: Tok[] = [];
  let i = 0, line = 1, carried = false;
  const out = { push: (t: Tok) => { all.push({ ...t, end: line, cont: carried }); carried = false; } };
  const fail = (msg: string): never => { throw new Error(`Line ${line}: ${msg}`); };
  const ESC: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", '"': '"', "'": "'", "\n": "" };
  while (i < src.length) {
    const c = src[i];
    if (c === "\n") { line++; i++; carried = false; continue; } // a line break not right after a backslash ends the carrying on
    if (/\s/.test(c)) { i++; continue; }
    if (c === "#") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "\\" && src[i + 1] === "\n") { i += 2; line++; carried = true; continue; } // a line carried on
    const name = /^[A-Za-z_]\w*/.exec(src.slice(i, i + 80));
    if (name && !(/^[rbfuRBFU]{1,2}$/.test(name[0]) && /["']/.test(src[i + name[0].length]))) {
      out.push({ t: "name", v: name[0], line }); i += name[0].length; continue;
    }
    if (name) { // a string prefix: r"..." is read as is; f"..." can't be read
      if (/f/i.test(name[0])) fail('f-strings (f"...") are not supported here: write the text out');
      i += name[0].length;
      continue;
    }
    const num = /^\d+(\.\d+)?/.exec(src.slice(i, i + 40));
    if (num) { out.push({ t: "num", v: num[0], line }); i += num[0].length; continue; }
    if (c === '"' || c === "'") {
      const triple = src.startsWith(c.repeat(3), i), end = triple ? c.repeat(3) : c, start = line;
      let j = i + end.length, text = "";
      while (j < src.length && !src.startsWith(end, j)) {
        if (src[j] === "\n") { if (!triple) fail("a text in quotes isn't closed"); line++; }
        if (src[j] !== "\\") { text += src[j++]; continue; }
        const e = src[j + 1];
        if (e === "u" && /^[0-9a-fA-F]{4}$/.test(src.slice(j + 2, j + 6))) { text += String.fromCharCode(parseInt(src.slice(j + 2, j + 6), 16)); j += 6; }
        else { text += ESC[e] ?? `\\${e}`; if (e === "\n") line++; j += 2; }
      }
      if (j >= src.length) { line = start; fail("a text in quotes isn't closed"); }
      out.push({ t: "str", v: text, line: start });
      i = j + end.length;
      continue;
    }
    if ("()[]{},=:+.-*!<>".includes(c)) { out.push({ t: "p", v: c, line }); i++; continue; }
    fail(`unexpected "${c}"`);
  }
  return all;
}

type Call = { fn: string; args: unknown[]; kw: Record<string, unknown>; line: number };

/** The form file's FORM, DEFAULTS and PDF_NAME. Throws an Error ("Line 12: ...") at the first thing it can't read. */
export function readFormFile(src: string): ReadForm {
  const toks = tokens(src);
  const env: Record<string, unknown> = { ...LISTS };
  let k = 0;
  const peek = (n = 0) => toks[k + n];
  const line = () => (toks[k] ?? toks[toks.length - 1])?.line ?? 1;
  const fail = (msg: string): never => { throw new Error(`Line ${line()}: ${msg}`); };
  const is = (v: string, n = 0) => peek(n)?.v === v && peek(n)?.t !== "str";
  const eat = (v: string) => { if (!is(v)) fail(`expected "${v}"${peek() ? ` but found "${peek()!.v}"` : " at the end"}`); k++; };
  const list = <T>(close: string, item: () => T) => {
    const out: T[] = [];
    while (peek() && !is(close)) { out.push(item()); if (is(",")) k++; else break; }
    eat(close);
    return out;
  };

  const atom = (): unknown => {
    const tok = toks[k++];
    if (!tok) return fail("the code ends too early");
    if (tok.t === "str") { let s = tok.v; while (peek()?.t === "str") s += toks[k++].v; return s; }
    if (tok.t === "num") return Number(tok.v);
    if (tok.v === "-" && peek()?.t === "num") return -Number(toks[k++].v);
    if (tok.v === "[") return list("]", expr);
    if (tok.v === "(") { const items = list(")", expr); return items.length === 1 && toks[k - 2]?.v !== "," ? items[0] : items; }
    if (tok.v === "{") return Object.fromEntries(list("}", () => { const key = expr(); eat(":"); return [String(key), expr()]; }));
    if (tok.t !== "name") return fail(`unexpected "${tok.v}"`);
    if (tok.v === "True") return true;
    if (tok.v === "False") return false;
    if (tok.v === "None") return null;
    if (!is("(")) return tok.v in env ? structuredClone(env[tok.v]) : fail(`unknown name "${tok.v}"`);
    k++;
    const call: Call = { fn: tok.v, args: [], kw: {}, line: tok.line };
    list(")", () => {
      if (is("*")) { k++; const v = expr(); if (!Array.isArray(v)) fail("* spreads a list"); call.args.push(...(v as unknown[])); return; }
      if (peek()?.t === "name" && is("=", 1)) { const key = toks[k].v; k += 2; call.kw[key] = expr(); }
      else if (Object.keys(call.kw).length) fail("a value without a name follows a named one (e.g. required=True)");
      else call.args.push(expr());
    });
    return helper(call);
  };
  const term = (): unknown => {
    let v = atom();
    while (is("[")) {
      k++;
      if (!Array.isArray(v)) fail("only a list can be looked up with [...]");
      const from = is(":") ? 0 : expr();
      if (is(":")) { // a slice: list[1:], list[:2], list[1:3]
        k++;
        const to = is("]") ? undefined : expr();
        eat("]");
        if (typeof from !== "number" || (to !== undefined && typeof to !== "number")) fail("a slice takes numbers, like [1:]");
        v = (v as unknown[]).slice(from as number, to as number | undefined);
        continue;
      }
      eat("]");
      if (typeof from !== "number") fail("only list[number] can be looked up");
      const arr = v as unknown[], i = from as number;
      v = arr[i < 0 ? arr.length + i : i];
      if (v === undefined) fail(`there is no item ${i} in that list`);
    }
    return v;
  };
  const expr = (): unknown => {
    let v = term();
    while (is("+")) {
      k++;
      const w = term();
      if (Array.isArray(v) && Array.isArray(w)) v = [...v, ...w];
      else if (typeof v === "string" && typeof w === "string") v += w;
      else if (typeof v === "number" && typeof w === "number") v += w;
      else fail("+ joins two lists or two texts");
    }
    return v;
  };

  while (peek()) {
    const tok = peek()!;
    if (tok.t === "str") { atom(); continue; } // the docstring
    if (tok.t === "name" && (tok.v === "from" || tok.v === "import")) { // nothing to do: the helpers are built in
      const dotted = () => { do { if (peek()?.t !== "name") fail("expected a name"); k++; } while (is(".") && ++k); };
      k++;
      if (tok.v === "from") { dotted(); eat("import"); }
      const paren = is("(") && ++k;
      do { if (is(",")) k++; if (paren && is(")")) break; dotted(); } while (is(","));
      if (paren) eat(")");
      continue;
    }
    if (tok.t === "name" && tok.v === "assert") { // a guard on a list (lc_form.py's ISO_COUNTRIES): lc-form's build runs it, the editor does not; skip exactly that one statement
      let depth = 0;
      k++;
      while (peek()) { // the statement ends at the first line break outside brackets that is not carried on with a backslash
        const t = peek()!, before = toks[k - 1];
        if (depth === 0 && t.line > before.end! && !t.cont) break;
        if (t.t === "p") depth += "([{".includes(t.v) ? 1 : ")]}".includes(t.v) ? -1 : 0;
        k++;
      }
      continue;
    }
    if (tok.t === "name" && is("=", 1)) { k += 2; env[tok.v] = expr(); continue; }
    if (tok.t === "name" && ["def", "for", "while", "if", "class", "lambda"].includes(tok.v))
      fail(`"${tok.v}" is not supported in the studio's editor. Write the questions out one per line (the studio's Form file does), or build this form with lc-form.`);
    fail(`can't read "${tok.v}" here: a form file only holds imports and NAME = ... lines`);
  }

  const form = env.FORM as (Template & Record<string, unknown>) | undefined;
  if (!form || typeof form !== "object" || Array.isArray(form)) throw new Error('No "FORM = {...}" in the code.');
  if (typeof form.title !== "string") throw new Error('FORM has no "title".');
  if (!Array.isArray(form.sections)) throw new Error('FORM has no "sections": [...].');
  const defaults = (env.DEFAULTS ?? {}) as Values;
  if (typeof defaults !== "object" || Array.isArray(defaults)) throw new Error("DEFAULTS must be {...}.");
  return { template: form, defaults, ...(typeof env.PDF_NAME === "string" ? { pdfName: env.PDF_NAME } : {}) };
}

const KINDS: Kind[] = ["text", "long", "date", "radio", "checks", "check", "select"];

/** build.py's helpers: what each returns, the same dicts and lists as in Python. */
function helper({ fn, args, kw, line }: Call): unknown {
  const fail = (msg: string): never => { throw new Error(`Line ${line}: ${fn}(): ${msg}`); };
  const str = (v: unknown, what: string) => (typeof v === "string" ? v : fail(`${what} must be text in quotes`));
  const count = (n: number) => { if (args.length !== n) fail(`takes ${n} value${n === 1 ? "" : "s"} before the named ones, not ${args.length}`); };
  if (KINDS.includes(fn as Kind)) {
    count(fn === "radio" ? 3 : 2);
    const f: Record<string, unknown> = { id: str(args[0], "the id"), label: str(args[1], "the label"), kind: fn };
    if (fn === "text") f.half = true;
    if (fn === "radio") f.options = args[2];
    return { ...f, ...kw } as unknown as Field;
  }
  if (fn === "section") {
    count(1);
    return { title: str(args[0], "the title"), ...kw } as Section;
  }
  if (Object.keys(kw).length) fail(`takes no named values (${Object.keys(kw)[0]}=)`);
  const rule = (r: Rule) => [r];
  switch (fn) {
    case "when": return rule({ field: str(args[0], "the question's id"), values: args.slice(1).map(v => str(v, "each value")) });
    case "ticked": count(1); return rule({ field: str(args[0], "the question's id"), values: ["true"] });
    case "answered": count(1); return rule({ field: str(args[0], "the question's id"), values: [""], not: true });
    case "not_before": case "after": count(3);
      return { t: "order", a: str(args[0], "the later date"), b: str(args[1], "the earlier date"), s: fn === "after" ? 1 : 0, m: str(args[2], "the message") } as Check;
    case "in_range": count(4); return { t: "range", a: str(args[0], "the id"), lo: args[1], hi: args[2], m: str(args[3], "the message") } as Check;
    case "account_length": count(4); return { t: "lengths", a: str(args[0], "the id"), b: args[1] as string, by: args[2], m: str(args[3], "the message") } as Check;
  }
  return fail(`unknown: use section, ${KINDS.join(", ")}, when, ticked, answered, not_before, after, in_range or account_length`);
}


// ===== from src/canvas/code-pane.ts =============================================================================

// THE CODE PANE (canvas, like Overleaf): the form file beside the pages. Edits on the canvas rewrite the code;
// typing in the code redraws the canvas once it reads (read-form-file.ts), and a line it can't read is named
// under the editor (the canvas keeps the last form that read). Clicking a question's line selects it.

export interface CodeHost {
  /** The code read: replace the form with it. Throws if it can't be read. */
  apply(code: string): void;
  /** The cursor is on a question's line (its id) or a section's line (its title). */
  pick(what: { id?: string; title?: string }): void;
}

let host: CodeHost, input: HTMLTextAreaElement, gutter: HTMLElement, colours: HTMLElement, status: HTMLElement, timer = 0;
let dirty = false; // typed since the code was last written from the form

export function codePane(h_: CodeHost): HTMLElement {
  host = h_;
  gutter = h("pre", { className: "cp-gutter", "aria-hidden": "true" });
  input = h("textarea", {
    className: "cp-input", spellcheck: false, wrap: "off", "aria-label": "Form file (Python)",
    oninput: () => { dirty = true; numbers(); paint(); clearTimeout(timer); timer = window.setTimeout(read, 350); },
    onscroll: () => { gutter.scrollTop = colours.scrollTop = input.scrollTop; colours.scrollLeft = input.scrollLeft; },
    onclick: () => cursorMoved(), onkeyup: (e: KeyboardEvent) => e.key.startsWith("Arrow") && cursorMoved(),
    onkeydown: (e: KeyboardEvent) => { // Tab indents, as in a code editor
      if (e.key !== "Tab") return;
      e.preventDefault();
      input.setRangeText("    ", input.selectionStart, input.selectionEnd, "end");
      input.dispatchEvent(new Event("input"));
    },
  });
  status = h("p", { className: "cp-status", role: "status" });
  colours = h("pre", { className: "cp-colours", "aria-hidden": "true" });
  return h("section", { className: "cp", "aria-label": "Code" },
    h("div", { className: "cp-body" }, gutter, h("div", { className: "cp-text" }, colours, input)),
    status);
}

/** Shows the code written from the form, unless the person is typing in it. */
export function showCode(code: string) {
  if (!input || (dirty && document.activeElement === input)) return;
  if (input.value === code) return;
  const top = input.scrollTop;
  input.value = code;
  dirty = false;
  numbers();
  paint();
  input.scrollTop = top;
  say("");
}

/** Marks a question's (or section's) line and scrolls it into view. */
export function markLine(find?: RegExp) {
  gutter.querySelectorAll(".on").forEach(el => el.classList.remove("on"));
  if (!find || !input) return;
  const lines = input.value.split("\n"), i = lines.findIndex(l => find.test(l));
  if (i < 0) return;
  gutter.children[i]?.classList.add("on");
  const lineH = parseFloat(getComputedStyle(input).lineHeight) || 18;
  if (document.activeElement !== input) {
    const y = i * lineH;
    if (y < input.scrollTop || y > input.scrollTop + input.clientHeight - lineH * 2) input.scrollTop = y - input.clientHeight / 3;
  }
}

// Colours: the textarea's text is transparent over a copy of it with each kind of word coloured.
const WORDS = /("""[\s\S]*?"""|"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)|(#.*)|\b(from|import|True|False|None)\b|\b(section|text|long|date|radio|checks|check|select|when|ticked|answered|not_before|after|in_range|account_length)(?=\()|\b(\d+(?:\.\d+)?)\b|\b([A-Z][A-Z0-9_]+)\b/g;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
function paint() {
  let html = "", last = 0;
  for (const m of input.value.matchAll(WORDS)) {
    const kind = ["str", "note", "key", "fn", "num", "name"][m.slice(1).findIndex(x => x !== undefined)];
    html += `${esc(input.value.slice(last, m.index))}<span class="cp-${kind}">${esc(m[0])}</span>`;
    last = m.index! + m[0].length;
  }
  colours.innerHTML = `${html}${esc(input.value.slice(last))}\n`;
}

function read() {
  try {
    host.apply(input.value);
    dirty = false;
    say("");
  } catch (e) {
    say((e as Error).message, true);
  }
}

function numbers() {
  const n = input.value.split("\n").length;
  if (gutter.children.length !== n) gutter.replaceChildren(...Array.from({ length: n }, (_, i) => h("span", {}, String(i + 1))));
}

function say(msg: string, bad = false) {
  status.textContent = msg || "Edit the code or the page: each follows the other.";
  status.classList.toggle("bad", bad);
  gutter.querySelectorAll(".bad").forEach(el => el.classList.remove("bad"));
  const line = bad && /^Line (\d+)/.exec(msg);
  if (line) gutter.children[+line[1] - 1]?.classList.add("bad");
}

function cursorMoved() {
  const before = input.value.slice(0, input.selectionStart), from = before.lastIndexOf("\n") + 1;
  const end = input.value.indexOf("\n", from), text = input.value.slice(from, end < 0 ? undefined : end);
  const q = /^\s*(?:text|long|date|radio|checks|check|select)\(\s*"(\w+)"/.exec(text);
  const s = /^\s*section\(\s*"((?:[^"\\]|\\.)*)"/.exec(text);
  if (q) host.pick({ id: q[1] });
  else if (s) host.pick({ title: JSON.parse(`"${s[1]}"`) });
}
