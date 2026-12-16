// S2: the pure file rules of a Collide tab, shared by the page (CollideTab, the ?fake door) and main
// (src/native/collide/files.ts). No Node or Electron imports: `path` is passed in where it is needed.
// Contract: ../../../tickets/S2-CONTRACT.md section 2.

export type CollideFormat = "collide" | "png" | "markdown";

/** What a Collide tab opens, by extension (case-insensitive): .collide, .png, .md; anything else null. */
export function fileKind(name: string): CollideFormat | null {
  if (typeof name !== "string") return null;
  const base = baseName(name);
  const m = /^(.+)\.(collide|png|md)$/i.exec(base);
  if (!m) return null;
  const ext = m[2].toLowerCase();
  return ext === "collide" ? "collide" : ext === "png" ? "png" : "markdown";
}

/** The last part of a path, with either separator. */
export function baseName(file: string): string {
  return file.split(/[\\/]/).pop() ?? file;
}

/**
 * Where Save writes `file`, and in which format: a .collide to itself (a package), a .md to itself (Markdown), a PNG snip
 * to the .collide of the same name beside it (Collide's rule for snips; the PNG is never written). Separators kept as given.
 */
export function saveTarget(file: string): { file: string; format: "collide" | "markdown" } | null {
  const kind = fileKind(file);
  if (kind === "collide") return { file, format: "collide" };
  if (kind === "markdown") return { file, format: "markdown" };
  if (kind === "png") return { file: file.replace(/\.png$/i, ".collide"), format: "collide" };
  return null;
}

/** Frag's thread key of a Collide tab: `collide:<file name>` (S2.md default 4). */
export function collideThreadKey(file: string): string {
  return `collide:${baseName(file)}`;
}

type PathLike = { resolve(...p: string[]): string; relative(from: string, to: string): string; isAbsolute(p: string): boolean; sep: string };

/**
 * True when `target` is a file strictly below `root` once both are resolved (`..` first). The folder itself, a sibling that
 * shares a prefix, another drive, a UNC path outside it, a relative or empty path: false. Windows paths compare without case.
 * Symbolic links are main's second check (realpath).
 */
export function isInsideFolder(path: PathLike, root: string, target: string): boolean {
  if (typeof root !== "string" || typeof target !== "string" || !root || !target) return false;
  if (!path.isAbsolute(root) || !path.isAbsolute(target)) return false;
  const win = path.sep === "\\";
  const fold = (p: string) => (win ? p.toLowerCase() : p);
  const r = fold(path.resolve(root));
  const t = fold(path.resolve(target));
  const rel = path.relative(r, t);
  if (!rel || path.isAbsolute(rel)) return false;
  return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !(win && rel.startsWith("../"));
}

/** The file a clip opens as a Collide tab, by its type and file names: snip -> source.png, markdown -> its .md, file -> its .collide. */
export function clipSource(type: string, names: readonly string[]): string | null {
  if (type === "snip") return names.find((n) => n.toLowerCase() === "source.png") ?? null;
  if (type === "markdown") return names.find((n) => fileKind(n) === "markdown") ?? null;
  if (type === "file") return names.find((n) => fileKind(n) === "collide") ?? null;
  return null;
}

/** True for a clip the Clipboard row offers `Open in Collide` on (contract section 4). */
export function opensAsCollide(c: { type: string; pullOnly: boolean; files: readonly { name: string }[] }): boolean {
  if (c.pullOnly) return false;
  if (c.type === "snip" || c.type === "markdown") return true;
  return c.type === "file" && c.files.some((f) => fileKind(f.name) === "collide");
}

const isZip = (b: Uint8Array): boolean => {
  if (b.length < 22 || b[0] !== 0x50 || b[1] !== 0x4b || b[2] !== 0x03 || b[3] !== 0x04) return false;
  // The end-of-central-directory record (PK 5 6) is in the last 22 + 65535 bytes.
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) return true;
  }
  return false;
};

/** Checks the bytes Save is about to write: a zip package for `collide`, never a package for `markdown`. Throws the cause and the fix. */
export function checkSaveBytes(format: "collide" | "markdown", bytes: unknown, file: string): Uint8Array {
  if (!isBytes(bytes)) throw new Error(`Shatter could not read what to save into ${baseName(file)}. Save again.`);
  if (format === "collide" && !isZip(bytes)) throw new Error(`${baseName(file)} was not saved: the editor did not give a complete package. Save again; if it keeps failing, reopen the file.`);
  if (format === "markdown" && bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    throw new Error(`${baseName(file)} is a Markdown file, so Shatter saves it as Markdown text, not as a package. Save again from its tab.`);
  }
  return bytes;
}

/** A Uint8Array from any realm (the page's, jsdom's, a Node Buffer). */
function isBytes(v: unknown): v is Uint8Array {
  return Object.prototype.toString.call(v) === "[object Uint8Array]";
}
