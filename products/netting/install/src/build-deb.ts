// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Pure-Node .deb builder (NT14, A): ar archive with debian-binary, control.tar.gz, data.tar.gz.
 * No dpkg needed. Output is reproducible: fixed mtime, root:root ownership, sorted entries.
 * NR1: the host package also carries the core bundle (esbuild, offline) and the speech sources.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const NETTING = join(ROOT, "..");
/** Fixed mtime for reproducible builds (2026-01-01T00:00:00Z) unless SOURCE_DATE_EPOCH is set. */
const MTIME = Number(process.env.SOURCE_DATE_EPOCH ?? 1767225600);

export interface BuildOptions { version: string; outDir: string }
export interface BuildResult { path: string }

interface FileSpec { dest: string; src: string; mode: number }

const HOST_FILES: FileSpec[] = [
  { dest: "lib/systemd/system/netting-core.service", src: "host/systemd/netting-core.service", mode: 0o644 },
  { dest: "lib/systemd/system/netting-speech.service", src: "host/systemd/netting-speech.service", mode: 0o644 },
  { dest: "lib/systemd/system/netting-speech.path", src: "host/systemd/netting-speech.path", mode: 0o644 },
  { dest: "lib/systemd/system/netting-headscale-key.service", src: "host/systemd/netting-headscale-key.service", mode: 0o644 },
  { dest: "usr/lib/netting/netting-core-start", src: "host/bin/netting-core-start", mode: 0o755 },
  { dest: "usr/lib/netting/netting-headscale-key", src: "host/bin/netting-headscale-key", mode: 0o755 },
  { dest: "etc/systemd/system/radicale.service", src: "host/systemd/radicale.service", mode: 0o644 },
  { dest: "etc/systemd/system/headscale.service.d/override.conf", src: "host/systemd/headscale.service.d/override.conf", mode: 0o644 },
  { dest: "etc/netting/headscale-acl.json", src: "host/headscale/acl.json", mode: 0o644 },
  { dest: "usr/share/netting/headscale-config.yaml.template", src: "host/headscale/config.yaml.template", mode: 0o644 },
  { dest: "etc/fail2ban/jail.d/netting.conf", src: "host/fail2ban/jail.d/netting.conf", mode: 0o644 },
  { dest: "etc/fail2ban/filter.d/netting-headscale.conf", src: "host/fail2ban/filter.d/netting-headscale.conf", mode: 0o644 },
  { dest: "etc/fail2ban/filter.d/netting-tls-flood.conf", src: "host/fail2ban/filter.d/netting-tls-flood.conf", mode: 0o644 },
  { dest: "etc/modules-load.d/netting-nvidia.conf", src: "host/modules-load.d/netting-nvidia.conf", mode: 0o644 },
  { dest: "usr/share/doc/netting-host/GUIDE.md", src: "GUIDE.md", mode: 0o644 },
];

const AGENT_FILES: FileSpec[] = [
  { dest: "usr/lib/systemd/user/netting-agent.service", src: "agent/linux/systemd/netting-agent.service", mode: 0o644 },
];

// ---- tar (ustar) ----

interface TarItem { path: string; mode: number; data?: Buffer }

function octal(n: number, width: number): string {
  return n.toString(8).padStart(width - 1, "0") + "\0";
}

function tarHeader(path: string, mode: number, size: number, type: "0" | "5"): Buffer {
  const h = Buffer.alloc(512);
  let name = path, prefix = "";
  if (Buffer.byteLength(name) > 100) {
    const i = path.lastIndexOf("/", 155);
    if (i <= 0 || Buffer.byteLength(path.slice(i + 1)) > 100) throw new Error(`tar path too long: ${path}`);
    prefix = path.slice(0, i); name = path.slice(i + 1);
  }
  h.write(name, 0, 100, "utf8");
  h.write(octal(mode, 8), 100, "latin1");
  h.write(octal(0, 8), 108, "latin1"); // uid
  h.write(octal(0, 8), 116, "latin1"); // gid
  h.write(octal(size, 12), 124, "latin1");
  h.write(octal(MTIME, 12), 136, "latin1");
  h.write("        ", 148, "latin1"); // checksum placeholder
  h.write(type, 156, "latin1");
  h.write("ustar\0", 257, "latin1");
  h.write("00", 263, "latin1");
  h.write("root", 265, "latin1");
  h.write("root", 297, "latin1");
  h.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "latin1");
  return h;
}

function tar(items: TarItem[]): Buffer {
  const parts: Buffer[] = [];
  for (const it of items) {
    const isDir = it.data === undefined;
    const data = it.data ?? Buffer.alloc(0);
    parts.push(tarHeader(isDir ? `./${it.path}${it.path ? "/" : ""}` : `./${it.path}`, it.mode, data.length, isDir ? "5" : "0"));
    if (data.length) {
      parts.push(data);
      const pad = (512 - (data.length % 512)) % 512;
      if (pad) parts.push(Buffer.alloc(pad));
    }
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

/** Files plus every parent directory (0755), sorted so parents come first. */
function withDirs(files: { path: string; mode: number; data: Buffer }[]): TarItem[] {
  const dirs = new Set<string>([""]);
  for (const f of files) {
    const segs = f.path.split("/");
    for (let i = 1; i < segs.length; i++) dirs.add(segs.slice(0, i).join("/"));
  }
  const items: TarItem[] = [...dirs].map((d) => ({ path: d, mode: 0o755 })).concat(files);
  return items.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

// ---- ar ----

function arMember(name: string, data: Buffer): Buffer {
  const h = Buffer.alloc(60, " ");
  h.write(name, 0, 16, "latin1");
  h.write(String(MTIME), 16, 12, "latin1");
  h.write("0", 28, 6, "latin1");
  h.write("0", 34, 6, "latin1");
  h.write("100644", 40, 8, "latin1");
  h.write(String(data.length), 48, 10, "latin1");
  h.write("`\n", 58, "latin1");
  return Buffer.concat(data.length % 2 ? [h, data, Buffer.from("\n")] : [h, data]);
}

function ar(members: [string, Buffer][]): Buffer {
  return Buffer.concat([Buffer.from("!<arch>\n", "latin1"), ...members.map(([n, d]) => arMember(n, d))]);
}

// ---- package ----

interface PackageSpec {
  name: string;
  debianDir: string;
  scripts: string[];
  conffiles: boolean;
  files: FileSpec[];
  /** Generated files (already in memory), e.g. the core bundle. */
  extra?: DataFile[];
}

interface DataFile { path: string; mode: number; data: Buffer }

// ---- NR1: core bundle and speech sources ----

const CORE_DEST = "usr/lib/netting/core";
const SPEECH_DEST = "usr/lib/netting/speech";

/**
 * Bundles core/src/main.ts and its dependencies (fastify, zod, @netting/api) into one ESM file with esbuild,
 * so the package needs no node_modules. main.js is the entry the host wrapper runs; it calls start() from dist.
 */
async function coreBundle(): Promise<DataFile[]> {
  const r = await build({
    entryPoints: [join(NETTING, "core/src/main.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    write: false,
    outfile: "dist/main.js",
    sourcemap: false,
    legalComments: "none",
    logLevel: "silent",
    // CommonJS dependencies (fastify) call require() for node builtins; give the ESM bundle one.
    banner: { js: 'import { createRequire as __nettingCreateRequire } from "node:module";\nconst require = __nettingCreateRequire(import.meta.url);' },
  });
  if (r.errors.length) throw new Error(`core bundle failed: ${r.errors.map((e) => e.text).join("; ")}`);
  const js = r.outputFiles.filter((f) => f.path.endsWith(".js"));
  if (js.length !== 1) throw new Error(`core bundle: expected one output file, got ${js.length}`);
  const pkg = JSON.parse(src("../core/package.json").toString("utf8")) as { version: string };
  const manifest = { name: "@netting/core", version: pkg.version, private: true, license: "AGPL-3.0-only", type: "module", main: "main.js" };
  const main = [
    "// SPDX-License-Identifier: AGPL-3.0-only",
    "// Netting core entry (NR1). Built by install/src/build-deb.ts; the code is in dist/main.js.",
    'import { start } from "./dist/main.js";',
    "start();",
    "",
  ].join("\n");
  return [
    { path: `${CORE_DEST}/main.js`, mode: 0o644, data: Buffer.from(main) },
    { path: `${CORE_DEST}/package.json`, mode: 0o644, data: Buffer.from(JSON.stringify(manifest, null, 2) + "\n") },
    { path: `${CORE_DEST}/dist/main.js`, mode: 0o644, data: Buffer.from(js[0]!.contents) },
  ];
}

/** Every .py under speech/netting_speech (no caches or tests) plus pyproject.toml, byte for byte. */
function speechSources(): DataFile[] {
  const base = join(NETTING, "speech");
  const skip = new Set(["__pycache__", "tests", "test", "node_modules"]);
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) =>
      skip.has(e.name) ? [] : e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".py") ? [join(dir, e.name)] : []);
  const files = walk(join(base, "netting_speech")).map((f) => ({
    path: `${SPEECH_DEST}/${relative(base, f).split(sep).join("/")}`, mode: 0o644, data: readFileSync(f),
  }));
  files.push({ path: `${SPEECH_DEST}/pyproject.toml`, mode: 0o644, data: readFileSync(join(base, "pyproject.toml")) });
  return files;
}

const src = (rel: string) => readFileSync(join(ROOT, rel));

function buildPackage(spec: PackageSpec, opts: BuildOptions): BuildResult {
  if (!/^[0-9][A-Za-z0-9.+~-]*$/.test(opts.version)) throw new Error(`invalid Debian version: ${opts.version}`);
  const data = [...spec.files.map((f) => ({ path: f.dest, mode: f.mode, data: src(f.src) })), ...(spec.extra ?? [])];
  const installedKb = Math.ceil(data.reduce((n, f) => n + f.data.length, 0) / 1024);
  const control = src(join(spec.debianDir, "control")).toString("utf8")
    .replace("@VERSION@", opts.version)
    .replace(/^(Architecture:.*)$/m, `$1\nInstalled-Size: ${installedKb}`);
  if (!control.endsWith("\n")) throw new Error("control must end with a newline");
  const md5sums = data.map((f) => `${createHash("md5").update(f.data).digest("hex")}  ${f.path}\n`).join("");

  const ctl: { path: string; mode: number; data: Buffer }[] = [
    { path: "control", mode: 0o644, data: Buffer.from(control) },
    { path: "md5sums", mode: 0o644, data: Buffer.from(md5sums) },
  ];
  if (spec.conffiles) ctl.push({ path: "conffiles", mode: 0o644, data: src(join(spec.debianDir, "conffiles")) });
  for (const s of spec.scripts) ctl.push({ path: s, mode: 0o755, data: src(join(spec.debianDir, s)) });

  const deb = ar([
    ["debian-binary", Buffer.from("2.0\n")],
    ["control.tar.gz", gzipSync(tar(withDirs(ctl)), { level: 9 })],
    ["data.tar.gz", gzipSync(tar(withDirs(data)), { level: 9 })],
  ]);
  mkdirSync(opts.outDir, { recursive: true });
  const path = join(opts.outDir, `${spec.name}_${opts.version}_amd64.deb`);
  writeFileSync(path, deb);
  return { path };
}

/** Host package `netting-host_<version>_amd64.deb` (core bundle, speech sources, units, Headscale, ACL, fail2ban). */
export async function buildDeb(opts: BuildOptions): Promise<BuildResult> {
  const extra = [...(await coreBundle()), ...speechSources()];
  return buildPackage({ name: "netting-host", debianDir: "host/debian", scripts: ["postinst", "prerm"], conffiles: true, files: HOST_FILES, extra }, opts);
}

/** Linux Agent package `netting-agent_<version>_amd64.deb` (per-user unit; files under /usr only). */
export async function buildAgentDeb(opts: BuildOptions): Promise<BuildResult> {
  return buildPackage({ name: "netting-agent", debianDir: "agent/linux/debian", scripts: ["postinst", "prerm", "postrm"], conffiles: false, files: AGENT_FILES }, opts);
}
