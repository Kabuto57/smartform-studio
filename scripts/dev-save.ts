// DEV SERVER ONLY (vite.config.ts uses it through configureServer; `vite build` never loads it, so the built site has no way to write files).
// POST /__studio/save {path, content, country?}: "Save as default" in the Studio writes local/<name>.json, or one country's entry in countries.json (path "countries.json",
// country BASE or two capitals; the file is read, that one entry replaced, and written back).
// Checks, in order: header X-Studio-Save: 1 (a page on another origin cannot send it without a CORS preflight, which is never answered), the Host and Origin are this
// server's own localhost, the path is one of two exact shapes, the body is under the cap, the content is a JSON object, no link is followed, the old local/ file is
// copied to local/backup/ first, and the write is a temp file + rename.
import { copyFileSync, constants, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, join } from "node:path";
import type { Plugin } from "vite";

export const MAX_BYTES = 5 * 1024 * 1024;
const PATH = /^(local\/[A-Za-z0-9_-]{1,64}\.json|countries\.json)$/;
const COUNTRY = /^(?:BASE|[A-Z]{2})$/;

const isDir = (p: string) => { try { const s = lstatSync(p); return s.isDirectory() && !s.isSymbolicLink(); } catch { return false; } };
const stamp = () => { const d = new Date(), z = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`; }; // local time

/** Copies `target` to local/backup/<name>.<stamp>.json (local/ sits in `dir`, or under it for root files); returns the relative path. */
function backupTo(dir: string, target: string, file: string): string {
  const ldir = basename(dir) === "local" ? dir : join(dir, "local"), bdir = join(ldir, "backup");
  if (!lstatSyncOrNull(ldir)) mkdirSync(ldir);
  if (!isDir(ldir)) throw new Error("local is not a plain folder");
  if (!lstatSyncOrNull(bdir)) mkdirSync(bdir);
  if (!isDir(bdir)) throw new Error("local/backup is not a plain folder");
  for (let n = 0; ; n++) {
    const name = `${file.slice(0, -5)}.${stamp()}${n ? `-${n}` : ""}.json`;
    try { copyFileSync(target, join(bdir, name), constants.COPYFILE_EXCL); return `local/backup/${name}`; } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST" || n > 20) throw e; }
  }
}

/** Writes `content` to `rel` under `root` (already validated shape); for countries.json, `content` replaces the entry of `country` (already validated) and the rest is kept.
 *  Returns the backup's relative path, if one was made. Throws a sentence. */
export function save(root: string, rel: string, content: string, country?: string): string | undefined {
  const [dirName, file] = rel.includes("/") ? rel.split("/") : [".", rel];
  const realRoot = realpathSync(root), dir = dirName === "." ? root : join(root, dirName);
  if (dirName !== "." && (!isDir(dir) || realpathSync(dir) !== join(realRoot, dirName))) throw new Error(`${dirName}/ is not a plain folder`);
  const target = join(dir, file);
  let backup: string | undefined;
  const old = lstatSyncOrNull(target); // (lstat: a link, even a dangling one, is seen as a link)
  if (old) {
    const s = old;
    if (!s.isFile() || s.isSymbolicLink()) throw new Error(`${rel} is not a plain file`);
    if (dirName === "." && country) {
      let all: unknown;
      try { all = JSON.parse(readFileSync(target, "utf8")); } catch { throw new Error(`${rel} is not JSON`); }
      if (!all || typeof all !== "object" || Array.isArray(all)) throw new Error(`${rel} is not a JSON object`);
      content = JSON.stringify({ ...all, [country]: JSON.parse(content) }, null, 2);
    }
    if (dirName === "." && country) backup = backupTo(dir, target, file);
    if (dirName === "local") backup = backupTo(dir, target, file);
  }
  if (dirName === "." && country && !old) throw new Error(`${rel} does not exist`); // (an entry is only replaced in the file that is there)
  const tmp = join(dir, `.${file}.${process.pid}.tmp`);
  try { writeFileSync(tmp, content.endsWith("\n") ? content : `${content}\n`, { flag: "wx" }); renameSync(tmp, target); } catch (e) { try { unlinkSync(tmp); } catch { /* none made */ } throw e; }
  return backup;
}
const lstatSyncOrNull = (p: string) => { try { return lstatSync(p); } catch { return null; } };

/** Why a request is refused (status + sentence), or undefined when it may go on. `port` is the dev server's own. */
export function refuse(req: Pick<IncomingMessage, "method" | "headers">, port: number): [number, string] | undefined {
  const h = req.headers, host = h.host ?? "", own = [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`];
  if (req.method !== "POST") return [405, "POST only"];
  if (h["x-studio-save"] !== "1") return [403, "missing X-Studio-Save header"];
  if (!own.includes(host) || h.origin !== `http://${host}`) return [403, "not from this server's own page"];
  if (h["sec-fetch-site"] && h["sec-fetch-site"] !== "same-origin") return [403, "not from this server's own page"];
  return undefined;
}

export const devSave = (): Plugin => ({
  name: "studio-dev-save",
  apply: "serve",
  config: () => ({ server: { cors: false } }), // vite's own CORS answer (it would answer the preflight) is off: this endpoint is same-origin only
  configureServer(server) {
    server.middlewares.use("/__studio/save", (req: IncomingMessage, res: ServerResponse) => {
      const say = (code: number, body: object) => { res.statusCode = code; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); }; // (no CORS headers, ever)
      const addr = server.httpServer?.address();
      const no = refuse(req, typeof addr === "object" && addr ? addr.port : -1);
      if (no) return say(no[0], { ok: false, error: no[1] });
      let size = 0; const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BYTES + 1024) { say(413, { ok: false, error: "too big" }); req.destroy(); return; }
        chunks.push(c);
      });
      req.on("end", () => {
        if (res.writableEnded) return;
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { path?: unknown; content?: unknown; country?: unknown };
          if (typeof body.path !== "string" || !PATH.test(body.path)) return say(400, { ok: false, error: "path not allowed" });
          if (body.path === "countries.json" && !(typeof body.country === "string" && COUNTRY.test(body.country))) return say(400, { ok: false, error: "country not allowed" });
          if (body.path !== "countries.json" && body.country !== undefined) return say(400, { ok: false, error: "country not allowed" });
          if (typeof body.content !== "string" || Buffer.byteLength(body.content) > MAX_BYTES) return say(400, { ok: false, error: "content missing or too big" });
          let parsed: unknown;
          try { parsed = JSON.parse(body.content); } catch { return say(400, { ok: false, error: "content is not JSON" }); }
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return say(400, { ok: false, error: "content must be a JSON object" });
          if (body.path === "countries.json" && "country" in parsed && (parsed as { country: unknown }).country !== body.country) return say(400, { ok: false, error: "content is for another country" });
          const backup = save(server.config.root, body.path, body.content, body.country as string | undefined);
          say(200, { ok: true, path: body.path, country: body.country, backup });
        } catch (e) { say(400, { ok: false, error: (e as Error).message }); }
      });
    });
  },
});
