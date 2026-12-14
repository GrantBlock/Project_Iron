// Jolt Shared: kinds, names and the reads the Files screens need (H5). Everything goes through the H2 client:
// listings through the as-of cache, file bodies through the LRU body cache, the token only in the header.
import type { ZodType } from "zod";
import { Clip, FileEntry, Page } from "@hoard/netting-api";
import { isTransient } from "@hoard/netting-client";
import { getClient } from "../client";

export const ROOT = "/Shared";
export type RowKind = "folder" | "file" | "archive";
export type Listing = { items: FileEntry[]; asOf: number; fromCache: boolean };

const ARCHIVE = /\.(jolt|zip)$/i;
export const extOf = (name: string) => (/\.([^./]+)$/.exec(name)?.[1] ?? "").toLowerCase();
export const rowKind = (f: Pick<FileEntry, "kind" | "name">): RowKind => (f.kind === "folder" ? "folder" : ARCHIVE.test(f.name) ? "archive" : "file");
export const kindLabel = (f: Pick<FileEntry, "kind" | "name">) => (f.kind === "folder" ? "DIR" : extOf(f.name).toUpperCase().slice(0, 4) || "FILE");
export const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/")) || ROOT;

/** Breadcrumb parts of a full path: [{ name: "Shared", path: "/Shared" }, ...]. */
export function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split("/").filter(Boolean);
  return parts.map((name, i) => ({ name, path: "/" + parts.slice(0, i + 1).join("/") }));
}

/** Folders first, then everything else, each by name. */
export const sortEntries = (items: FileEntry[]) =>
  [...items].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.kind === "folder" ? -1 : 1));

const MAX_PAGES = 10;

async function allPages<I, T>(first: string, schema: ZodType<Page<I>>, map: (x: I) => T): Promise<T[]> {
  const c = getClient();
  const out: T[] = [];
  let cursor: string | null = null;
  for (let n = 0; n < MAX_PAGES; n++) {
    const path: string = cursor ? `${first}&cursor=${encodeURIComponent(cursor)}` : first;
    const page: Page<I> = await c.request({ path, schema });
    out.push(...page.items.map(map));
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  return out;
}

const sharedUrl = (path: string, q: string) => {
  const p = new URLSearchParams({ path, limit: "200" });
  if (q) p.set("q", q);
  return `/jolt/shared?${p.toString()}`;
};

/** Listings seen this session, by path: a folder opens at once from here while it is read again (H5). */
const recent = new Map<string, Listing>();
const MAX_RECENT = 200;
const PREFETCH = 12;

export const recentListing = (path: string) => recent.get(path) ?? null;
export const forgetListings = () => recent.clear();

function remember(path: string, l: Listing) {
  recent.delete(path);
  recent.set(path, l);
  if (recent.size > MAX_RECENT) recent.delete(recent.keys().next().value as string);
}

const readFolder = async (path: string, q: string) => sortEntries(await allPages(sharedUrl(path, q), Page(FileEntry), (x) => x));

/** A folder (or an archive's entries); with `q`, the search in that folder (not cached). Without a search the answer
 *  is kept "as of" in the client's cache (written in the background) and used when Netting does not answer. */
export async function listFolder(path: string, q = ""): Promise<Listing> {
  if (q) return { items: await readFolder(path, q), asOf: Date.now(), fromCache: false };
  const cache = getClient().cache;
  const key = `jolt/shared${path}`;
  try {
    const items = await readFolder(path, "");
    const l = { items, asOf: Date.now(), fromCache: false };
    remember(path, l);
    void cache.putJson(key, items).catch(() => undefined);
    return l;
  } catch (e) {
    const hit = isTransient(e) ? await cache.getJson<FileEntry[]>(key).catch(() => undefined) : undefined;
    if (!hit) throw e;
    return { items: hit.data, asOf: hit.asOf, fromCache: true };
  }
}

/** Read the folders and archives inside a listing ahead of a tap, so the next level shows at once. */
export function prefetchChildren(items: FileEntry[]) {
  for (const f of items.filter((x) => rowKind(x) !== "file").slice(0, PREFETCH)) {
    if (!recent.has(f.path)) void listFolder(f.path).catch(() => undefined);
  }
}

/** A file's bytes: the LRU body cache first (keyed by id and version), else GET /jolt/files/{id}. */
export async function fileBytes(f: Pick<FileEntry, "id" | "etag">): Promise<Uint8Array> {
  const c = getClient();
  const key = `${f.id}@${f.etag}`;
  const hit = await c.cache.getBody(key).catch(() => undefined);
  if (hit) return hit;
  const bytes = await c.request<Uint8Array>({ path: `/jolt/files/${encodeURIComponent(f.id)}`, as: "bytes" });
  await c.cache.putBody(key, bytes).catch(() => false);
  return bytes;
}

/** A clip as the app keeps it: a masked clip has no text at all (the server's `preview` is dropped on arrival, so it
 *  never reaches the DOM, the state hook, the console or the cache). */
export type SafeClip = { id: string; sourcePC: string; sourceApp: string; createdAt: string; pinned: boolean } & ({ masked: true } | { masked: false; text: string });

export function safeClip(c: Clip): SafeClip {
  const base = { id: c.id, sourcePC: c.sourcePC, sourceApp: c.origin, createdAt: c.createdAt, pinned: c.pinned };
  return c.masked ? { ...base, masked: true } : { ...base, masked: false, text: c.preview };
}

/** Pinned and recent clips, newest first; cached "as of" (masked text is never stored). */
export async function listClips(): Promise<{ items: SafeClip[]; asOf: number; fromCache: boolean }> {
  const r = await getClient().cache.readThrough("jolt/clips-safe", async () =>
    (await allPages("/jolt/clips?scope=shared&limit=200", Page(Clip), safeClip)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  );
  return { items: r.data, asOf: r.asOf, fromCache: r.fromCache };
}

export type ViewKind = "image" | "pdf" | "markdown" | "text" | "none";
const TEXT_EXT = new Set(["txt", "log", "csv", "tsv", "json", "yml", "yaml", "toml", "ini", "xml", "html", "css", "js", "ts", "tsx", "jsx", "py", "sh", "ps1", "sql"]);
const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "heic", "heif"]);

export function viewKind(f: Pick<FileEntry, "name" | "mime">): ViewKind {
  const ext = extOf(f.name);
  const mime = f.mime.toLowerCase();
  if (ext === "md" || ext === "markdown" || mime === "text/markdown") return "markdown";
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (IMAGE_EXT.has(ext) || (mime.startsWith("image/") && mime !== "image/svg+xml")) return "image";
  if (TEXT_EXT.has(ext) || mime.startsWith("text/") || mime === "application/json") return "text";
  return "none";
}

/** The type a Blob of this file gets (so an <img> or the PDF viewer reads it). */
export function blobType(f: Pick<FileEntry, "name" | "mime">): string {
  const v = viewKind(f);
  if (v === "pdf") return "application/pdf";
  if (v === "image" && f.mime.startsWith("image/")) return f.mime;
  if (v === "image") return extOf(f.name) === "png" ? "image/png" : "image/jpeg";
  return f.mime || "application/octet-stream";
}
