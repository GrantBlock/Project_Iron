// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

export const installRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
export const nettingRoot = join(installRoot, "..");
export const p = (...parts: string[]) => join(installRoot, ...parts);
export const read = (...parts: string[]) => readFileSync(p(...parts), "utf8");

/** systemd / fail2ban style INI. Repeated keys collect; indented continuation lines join with "\n". */
export function parseIni(text: string): Record<string, Record<string, string[]>> {
  const out: Record<string, Record<string, string[]>> = {};
  let sec = "";
  let last: string[] | undefined;
  const cont: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (/^\s*[#;]/.test(line) || line.trim() === "") { if (line.trim() === "") last = undefined; continue; }
    const s = /^\[([^\]]+)\]\s*$/.exec(line);
    if (s) { sec = s[1]!; out[sec] ??= {}; last = undefined; continue; }
    if (/^\s/.test(line) && last) { last[last.length - 1] += "\n" + line.trim(); continue; }
    const kv = /^([A-Za-z0-9_.-]+)\s*=\s*(.*)$/.exec(line);
    if (kv && sec) { const sect = (out[sec] ??= {}); (sect[kv[1]!] ??= []).push(kv[2]!); last = sect[kv[1]!]; }
  }
  void cont;
  return out;
}

export function walkFiles(dir: string, skip = new Set(["node_modules", "dist", "test"])): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    skip.has(e.name) ? [] : e.isDirectory() ? walkFiles(join(dir, e.name), skip) : [join(dir, e.name)],
  );
}

/** Minimal ar reader (common format, as used by .deb). */
export function readAr(buf: Buffer): Map<string, Buffer> {
  if (buf.subarray(0, 8).toString("latin1") !== "!<arch>\n") throw new Error("not an ar archive");
  const out = new Map<string, Buffer>();
  let off = 8;
  while (off + 60 <= buf.length) {
    const name = buf.subarray(off, off + 16).toString("latin1").trim().replace(/\/$/, "");
    const size = parseInt(buf.subarray(off + 48, off + 58).toString("latin1").trim(), 10);
    if (buf.subarray(off + 58, off + 60).toString("latin1") !== "`\n") throw new Error("bad ar header");
    out.set(name, buf.subarray(off + 60, off + 60 + size));
    off += 60 + size + (size % 2);
  }
  return out;
}

export interface TarEntry { path: string; mode: number; type: string; data: Buffer }

/** Minimal ustar reader with GNU long-name ('L') support. Paths are normalised without a leading "./". */
export function readTar(buf: Buffer): TarEntry[] {
  const out: TarEntry[] = [];
  let off = 0;
  let longName: string | undefined;
  const str = (b: Buffer) => b.toString("utf8").replace(/\0.*$/s, "");
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((x) => x === 0)) break;
    let path = str(h.subarray(0, 100));
    const prefix = str(h.subarray(345, 500));
    if (prefix) path = prefix + "/" + path;
    const mode = parseInt(str(h.subarray(100, 108)).trim() || "0", 8);
    const size = parseInt(str(h.subarray(124, 136)).trim() || "0", 8);
    const type = String.fromCharCode(h[156] || 48);
    const data = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "L") { longName = str(data); continue; }
    if (longName) { path = longName; longName = undefined; }
    out.push({ path: path.replace(/^\.\//, "").replace(/^\.$/, ""), mode, type, data });
  }
  return out;
}

export interface Deb { control: TarEntry[]; data: TarEntry[]; controlText: string; members: string[] }

export function readDeb(file: string): Deb {
  const members = readAr(readFileSync(file));
  const names = [...members.keys()];
  if (names[0] !== "debian-binary") throw new Error("debian-binary must be the first member");
  if (members.get("debian-binary")!.toString() !== "2.0\n") throw new Error("debian-binary must be 2.0");
  const find = (prefix: string) => names.find((n) => n.startsWith(prefix));
  const c = find("control.tar"), d = find("data.tar");
  if (!c || !d) throw new Error("missing control.tar or data.tar");
  if (!c.endsWith(".gz") || !d.endsWith(".gz")) throw new Error("expected gzip members (A)");
  const control = readTar(gunzipSync(members.get(c)!));
  const data = readTar(gunzipSync(members.get(d)!));
  const ctl = control.find((e) => e.path === "control");
  return { control, data, controlText: ctl ? ctl.data.toString("utf8") : "", members: names };
}

export function controlField(text: string, field: string): string | undefined {
  const m = new RegExp("^" + field + ":[ \\t]*(.*(?:\\n[ \\t].*)*)", "mi").exec(text);
  return m ? m[1]!.trim() : undefined;
}

/** Shared safety guard (NR5): a postinst run in a test needs BOTH NETTING_ROOT and NETTING_TEST_ROOT_OK=1, else it could touch the real filesystem. */
export function simEnv(root: string, extra: Record<string, string>): Record<string, string> {
  const env = { ...extra, NETTING_ROOT: root, NETTING_TEST_ROOT_OK: "1" };
  if (!env.NETTING_ROOT || env.NETTING_TEST_ROOT_OK !== "1") throw new Error("refusing to run postinst without NETTING_ROOT and NETTING_TEST_ROOT_OK=1");
  return env;
}
