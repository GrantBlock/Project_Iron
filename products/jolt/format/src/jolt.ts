// SPDX-License-Identifier: Apache-2.0
// readJolt, writeJolt, addEntries: .jolt bytes in, .jolt bytes out. Nothing is extracted to disk.
import { JoltFormatError, checkWriteLimits, limitsOf, type Limits } from "./errors";
import { ManifestSchema, isIsoDate, type Manifest, type ManifestItem } from "./manifest";
import { MANIFEST_PATH, baseName, checkPath, checkUnique } from "./paths";
import { crc32, readZip, writeZip } from "./zip";

export interface Entry {
  path: string;
  size: number;
  bytes?: Uint8Array;
}

export interface ReadOptions {
  /** The file name (`holiday.zip`), used as the title of a plain zip. */
  name?: string;
  limits?: Partial<Limits>;
}

export interface ReadResult {
  manifest: Manifest;
  entries: Entry[];
}

const dec = new TextDecoder("utf-8", { fatal: true });

/** readJolt plus `isJolt`: true for a real .jolt (a valid manifest.json), false for a plain zip with a synthesised manifest. */
export function readArchive(bytes: Uint8Array, opts: ReadOptions = {}): ReadResult & { isJolt: boolean } {
  const raw = readZip(bytes, limitsOf(opts.limits));
  const files = raw.filter((r) => !r.folder);
  const manifestFile = files.find((r) => r.name === MANIFEST_PATH);
  if (manifestFile?.bytes) {
    let json: unknown;
    try {
      json = JSON.parse(dec.decode(manifestFile.bytes));
    } catch {
      json = undefined;
    }
    const parsed = ManifestSchema.safeParse(json);
    if (parsed.success) {
      return {
        isJolt: true,
        manifest: parsed.data,
        entries: files.filter((r) => r !== manifestFile).map((r) => ({ path: r.name, size: r.size, bytes: r.bytes! })),
      };
    }
  }
  const stamps = files.map((r) => r.mtime).filter((t): t is string => !!t).sort();
  const when = stamps[stamps.length - 1] ?? "1980-01-01T00:00:00.000Z";
  const title = (opts.name ?? "").replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "") || "Untitled";
  const manifest = ManifestSchema.parse({
    formatVersion: 1,
    id: `zip-${crc32(bytes).toString(16).padStart(8, "0")}`,
    title,
    sourceDevice: "unknown",
    created: stamps[0] ?? when,
    modified: when,
    version: 1,
    items: [],
  });
  return { isJolt: false, manifest, entries: files.map((r) => ({ path: r.name, size: r.size, bytes: r.bytes! })) };
}

/** Reads a .jolt, or a plain zip as a generic one. Throws JoltFormatError (bad_zip, unsafe_path, duplicate_path, too_large, too_many_entries). */
export function readJolt(bytes: Uint8Array, opts: ReadOptions = {}): ReadResult {
  const { manifest, entries } = readArchive(bytes, opts);
  return { manifest, entries };
}

export interface WriteInput {
  manifest: Manifest;
  entries: { path: string; bytes: Uint8Array }[];
  /** Refuse (too_large / too_many_entries) what readJolt with these limits would refuse; DEFAULT_LIMITS otherwise. */
  limits?: Partial<Limits>;
}

/** Writes `manifest.json` first, then the entries in the order given. Same input, same bytes. */
export function writeJolt(input: WriteInput): Uint8Array {
  const parsed = ManifestSchema.safeParse(input?.manifest);
  if (!parsed.success) throw new JoltFormatError("bad_manifest", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const entries = input.entries ?? [];
  for (const e of entries) {
    checkPath(e?.path);
    if (!(e.bytes instanceof Uint8Array)) throw new JoltFormatError("missing_bytes", `entry ${JSON.stringify(e.path)} has no bytes`);
  }
  checkUnique(entries.map((e) => e.path));
  const json = new TextEncoder().encode(JSON.stringify(parsed.data, null, 2));
  checkWriteLimits([json.length, ...entries.map((e) => e.bytes.length)], input.limits);
  return writeZip([{ name: MANIFEST_PATH, bytes: json }, ...entries.map((e) => ({ name: e.path, bytes: e.bytes }))]);
}

export interface NewFile {
  path: string;
  bytes: Uint8Array;
  kind?: string;
  title?: string;
}

/** Adds files to a .jolt: old entries kept byte for byte, `modified` set, `version` + 1, one item per new `assets/` file. */
export function addEntries(bytes: Uint8Array, files: NewFile[], opts: { modified: string; limits?: Partial<Limits> }): Uint8Array {
  if (!isIsoDate(opts?.modified)) throw new JoltFormatError("bad_manifest", "modified is not an ISO 8601 date-time");
  const old = readArchive(bytes, { limits: opts.limits });
  if (!old.isJolt) throw new JoltFormatError("not_jolt", "a plain zip has no manifest to update");
  for (const f of files) {
    checkPath(f?.path);
    if (!(f.bytes instanceof Uint8Array)) throw new JoltFormatError("missing_bytes", `file ${JSON.stringify(f.path)} has no bytes`);
  }
  const taken = checkUnique(old.entries.map((e) => e.path));
  checkUnique(files.map((f) => f.path), taken);
  const items: ManifestItem[] = [...old.manifest.items];
  for (const f of files) {
    if (!f.path.startsWith("assets/")) continue;
    const item: ManifestItem = { path: f.path };
    if (f.kind !== undefined) item.kind = f.kind;
    item.title = f.title ?? baseName(f.path);
    item.addedAt = opts.modified;
    items.push(item);
  }
  const manifest: Manifest = { ...old.manifest, modified: opts.modified, version: old.manifest.version + 1, items };
  return writeJolt({
    manifest,
    limits: opts.limits,
    entries: [...old.entries.map((e) => ({ path: e.path, bytes: e.bytes! })), ...files.map((f) => ({ path: f.path, bytes: f.bytes }))],
  });
}

