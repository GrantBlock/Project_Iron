// SPDX-License-Identifier: AGPL-3.0-only
// T9b: .jolt and .zip files open like folders (test/T9b-CONTRACT.md section 1). Pure: what an open archive holds, the rows of
// one of its folders, the names Add photos / Add snip give, and why an archive was refused. Every read, write, add and merge is
// @netting/jolt-format's (the package in ../../format, imported by relative path like the client kit; it imports nothing of Jolt).
import type { Item } from "../contract";
import { JoltFormatError, kindOf, readArchive, type JoltKind } from "../../../format/src/index";
import { keepBothName } from "./clash";
import { extensionOf } from "./merge";

export const JOLT_MIME = "application/vnd.netting.jolt+zip";

/** A Shared file Jolt opens like a folder: `*.jolt` and `*.zip` (A: any case). */
export const isArchiveName = (name: string): boolean => /\.(jolt|zip)$/i.test(name);

/** Most bytes Jolt reads into memory to open an archive (A: the format's own default total cap). */
export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;

/** An image Add photos / Add snip takes (A: by extension; the page's input also says `accept="image/*"`). */
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "bmp"] as const;
export const isImageName = (name: string): boolean => (IMAGE_EXTENSIONS as readonly string[]).includes(extensionOf(name));
/** At most this many bytes per added image (A). */
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

export interface ArchiveSummary {
  path: string;
  kind: JoltKind;
  writable: boolean;
}

export interface OpenArchive {
  /** The Shared path of the file (`/dir/session.jolt`). */
  path: string;
  /** The Item of the folder's last listing it was opened from (sourceDevice, sourceApp, dates for the rows). */
  item: Item;
  /** The bytes of exactly `version` on the core: the base of a merge. */
  bytes: Uint8Array;
  version: number | undefined;
  kind: JoltKind;
  /** A valid manifest.json (a real .jolt); false: a plain zip, read with a synthesised manifest. */
  isJolt: boolean;
  /** Only an app-session .jolt (ownerApp collide or frag) is written (A, Run 1). */
  writable: boolean;
  modified: string;
  files: Map<string, Uint8Array>;
}

/** Reads the bytes with the format package. Throws its JoltFormatError for a refused archive (refused whole). */
export function openArchiveBytes(item: Item, bytes: Uint8Array, version: number | undefined): OpenArchive {
  const r = readArchive(bytes, { name: item.name });
  const kind = r.isJolt ? kindOf(r.manifest) : "generic";
  return {
    path: item.path,
    item,
    bytes,
    version,
    kind,
    isJolt: r.isJolt,
    writable: r.isJolt && kind === "app-session",
    modified: r.manifest.modified,
    files: new Map(r.entries.map((e) => [e.path, e.bytes!])),
  };
}

/** The new state after a save of `bytes` that the core answered with `version`. */
export function withBytes(a: OpenArchive, bytes: Uint8Array, version: number | undefined): OpenArchive {
  const next = openArchiveBytes(a.item, bytes, version);
  return { ...next, item: a.item };
}

const LAYOUT = ["content", "assets"];

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  csv: "text/csv",
  json: "application/json",
  jolt: JOLT_MIME,
  zip: "application/zip",
};
export const mimeOf = (name: string): string => MIME[extensionOf(name)] ?? "application/octet-stream";

/**
 * The rows of the folder `inner` ("" = the root) of an archive, as Items whose `path` is the Shared path through the archive
 * (`/dir/session.jolt/content/notes.md`). A .jolt's root always shows `content` and `assets` (A); a plain zip shows only its own
 * entries. Null when the folder is not in the archive.
 */
export function archiveItems(a: OpenArchive, inner: string): Item[] | null {
  const prefix = inner ? `${inner}/` : "";
  const folders = new Set<string>();
  const files: [string, Uint8Array][] = [];
  let found = inner === "";
  for (const [p, bytes] of a.files) {
    if (!p.startsWith(prefix)) continue;
    found = true;
    const rest = p.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash >= 0) folders.add(rest.slice(0, slash));
    else files.push([rest, bytes]);
  }
  if (inner === "" && a.isJolt) for (const f of LAYOUT) folders.add(f);
  if (!found) return null;
  const at = a.item.modifiedAt;
  const base = {
    scope: "shared" as const,
    sha256: "",
    sourceDevice: a.item.sourceDevice,
    sourceApp: a.item.sourceApp,
    createdAt: a.item.createdAt,
    modifiedAt: at,
    trashed: false,
    tags: [],
    format: "plain" as const,
  };
  const own = (name: string) => `${a.path}/${prefix}${name}`;
  return [
    ...[...folders].map((name): Item => ({ ...base, id: `archive:${own(name)}`, name, kind: "folder", mime: "", size: 0, path: own(name) })),
    ...files.map(([name, bytes]): Item => ({ ...base, id: `archive:${own(name)}`, name, kind: "file", mime: mimeOf(name), size: bytes.byteLength, path: own(name) })),
  ];
}

/** The archive a location is in, and the path inside it ("" = its root). */
export function locate(archives: ReadonlyMap<string, OpenArchive>, loc: string): { archive: OpenArchive; inner: string } | null {
  for (const [path, archive] of archives) {
    if (loc === path) return { archive, inner: "" };
    if (loc.startsWith(`${path}/`)) return { archive, inner: loc.slice(path.length + 1) };
  }
  return null;
}

/** `assets/<name>` for each picked file; a name already in `assets/` or earlier in the batch becomes `name (2).ext` (A). */
export function assetPaths(a: OpenArchive, names: readonly string[]): string[] {
  const taken = [...a.files.keys()].filter((p) => p.startsWith("assets/") && !p.slice(7).includes("/")).map((p) => p.slice(7));
  return names.map((n) => {
    const name = taken.some((t) => t.toLowerCase() === n.toLowerCase()) ? keepBothName(n, taken) : n;
    taken.push(name);
    return `assets/${name}`;
  });
}

/** A picked file's name as an entry name: its last segment, with characters an entry path refuses replaced (A). */
export function cleanName(name: string): string {
  const last = name.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const clean = last.replace(/[\u0000-\u001f:]/g, "_").trim();
  return clean === "" || clean === "." || clean === ".." ? "image.png" : clean;
}

/** Why an archive was refused, for the alert. */
export function refusalText(name: string, e: unknown): string {
  const why =
    e instanceof JoltFormatError
      ? {
          bad_zip: "it is not a valid zip file",
          bad_manifest: "its manifest is not valid",
          unsafe_path: "it holds an unsafe path (such as ../), so it is refused",
          duplicate_path: "it holds the same path twice, so it is refused",
          too_large: "it unpacks to more than Jolt reads at once, so it is refused",
          too_many_entries: "it holds more files than Jolt reads at once, so it is refused",
          missing_bytes: "a file in it has no data",
          not_jolt: "it is not a .jolt file",
          id_mismatch: "the two versions are different sessions",
          bad_name: "a device name cannot name a copy",
        }[e.code]
      : e instanceof Error
        ? e.message
        : String(e);
  return `Jolt can't open ${name}: ${why}.`;
}
