// Jolt tab state (H5), kept outside React so the folder, the segment and the upload queue survive leaving the tab.
// `joltHookState()` is what `__hoard.state().jolt` shows: paths, the segment and upload ids/states/progress only,
// never file names, clip text, tokens or EXIF.
import { FileEntry } from "@hoard/netting-api";
import { forgetUpload, uploadFile } from "@hoard/netting-client";
import { getClient } from "../client";
import { ExifError, stripLocation } from "./exif";
import { forgetListings, ROOT } from "./files";

export type Segment = "files" | "clipboard";
export type UploadState = "queued" | "uploading" | "done" | "failed";
export type UploadRow = {
  id: string;
  name: string;
  state: UploadState;
  progress: number;
  folder: string;
  note: string | null;
  error: string | null;
  /** The location was removed (JPEG, PNG, WebP); false for HEIC (sent as is). */
  removed: boolean;
  /** Failed for good (the photo could not be cleaned or read): no Retry. */
  fatal?: boolean;
};
export type JoltView = {
  path: string;
  segment: Segment;
  /** The file open in S2a, or null. */
  preview: FileEntry | null;
  /** S2b, the Markdown editor (H8): the file and where Back goes ("preview" = its S2a, "folder" = the list). */
  editor: { file: FileEntry; from: "preview" | "folder" } | null;
  /** S2c is open. */
  uploading: boolean;
  /** Destination folder for new photos; null = the default (this month's folder). */
  dest: string | null;
  uploads: UploadRow[];
};

const initial = (): JoltView => ({ path: ROOT, segment: "files", preview: null, editor: null, uploading: false, dest: null, uploads: [] });
let state: JoltView = initial();
const listeners = new Set<() => void>();

function set(patch: Partial<JoltView>) {
  state = { ...state, ...patch };
  for (const fn of [...listeners]) fn();
}

export const jolt = {
  get: () => state,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

export const joltHookState = () => ({
  path: state.path,
  segment: state.segment,
  uploads: state.uploads.map((u) => ({ id: u.id, state: u.state, progress: u.progress })),
});

export const openFolder = (path: string) => set({ path, preview: null, editor: null });
export const setSegment = (segment: Segment) => set({ segment });
export const openPreview = (f: FileEntry) => set({ preview: f });
export const closePreview = () => set({ preview: null });
/** Open S2b on a Markdown file (from its preview, or a new file from the folder list). */
export const openEditor = (file: FileEntry, from: "preview" | "folder") => set({ editor: { file, from }, preview: from === "preview" ? file : null });
/** Leave S2b: back to the preview of `file` (the version last saved there), or to the folder. */
export const closeEditor = (file: FileEntry) => set({ editor: null, preview: state.editor?.from === "preview" ? file : null });
export const openUpload = () => set({ uploading: true });
export const closeUpload = () => set({ uploading: false });
export const setDest = (dest: string) => set({ dest });

/** The default photo folder: Shared/Hoard/Photos/YYYY-MM (the phone's local month) (A). */
export function defaultDest(d = new Date()): string {
  return `${ROOT}/Hoard/Photos/${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export const currentDest = () => state.dest ?? defaultDest();

// ---- upload queue ----

/** Bytes (location already removed) and the stable key of each row; only in memory. */
const jobs = new Map<string, { bytes: Uint8Array; mime: string; key: string }>();
let generation = 0;
let running = false;

function patchRow(id: string, patch: Partial<UploadRow>) {
  set({ uploads: state.uploads.map((u) => (u.id === id ? { ...u, ...patch } : u)) });
}

/** A name Netting accepts: no slashes, backslashes or control characters, not "." or "..", at most 200 chars. */
export function uploadName(name: string): string {
  const clean = [...name].map((ch) => (ch === "/" || ch === "\\" || ch.charCodeAt(0) < 32 ? "_" : ch)).join("").trim().slice(-200);
  return !clean || clean === "." || clean === ".." ? "photo.jpg" : clean;
}

const MIME: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic" };

/** Add picked photos to the queue (after removing their location) and start sending. */
export async function addPhotos(files: File[]): Promise<void> {
  const folder = currentDest();
  for (const file of files) {
    const id = globalThis.crypto.randomUUID();
    const row: UploadRow = { id, name: uploadName(file.name || "photo.jpg"), state: "queued", progress: 0, folder, note: null, error: null, removed: false };
    set({ uploads: [...state.uploads, row] });
    try {
      const r = stripLocation(new Uint8Array(await file.arrayBuffer()));
      if (r.kind === "heic") {
        // HEIC kept as uploaded (A, ISSUES): its location is NOT removed in Run 1, and the row says so.
        console.info("Hoard: a HEIC photo was uploaded as is (location not removed; Run 1 assumption).");
        patchRow(id, { note: "Location not removed (HEIC)" });
      } else {
        patchRow(id, { removed: true });
      }
      jobs.set(id, { bytes: r.bytes, mime: MIME[r.kind], key: `jolt-upload-${id}` });
    } catch (e) {
      patchRow(id, { state: "failed", fatal: true, error: e instanceof ExifError ? `${e.message} Not sent.` : "This photo could not be read. Not sent." });
    }
  }
  void pump();
}

/** Try a failed row again: the same key, so confirmed parts are not sent again. */
export function retryUpload(id: string) {
  const row = state.uploads.find((u) => u.id === id);
  if (!row || row.state !== "failed" || !jobs.has(id)) return;
  patchRow(id, { state: "queued", error: null });
  void pump();
}

/** One upload at a time, in pick order. */
async function pump() {
  if (running) return;
  running = true;
  const gen = generation;
  try {
    for (;;) {
      const next = state.uploads.find((u) => u.state === "queued" && jobs.has(u.id));
      if (!next || gen !== generation) return;
      await send(next, gen);
    }
  } finally {
    running = false;
    if (gen !== generation) void pump();
  }
}

async function send(row: UploadRow, gen: number) {
  const job = jobs.get(row.id)!;
  const live = () => gen === generation;
  patchRow(row.id, { state: "uploading" });
  const client = getClient();
  try {
    const up = await uploadFile(
      client,
      { name: row.name, mime: job.mime, data: job.bytes },
      {
        key: job.key,
        onProgress: ({ confirmed, total }) => live() && patchRow(row.id, { progress: Math.min(95, Math.round((confirmed / total) * 95)) }),
      },
    );
    const placed = await client.request({
      method: "POST",
      path: "/jolt/files",
      body: { folder: row.folder, name: row.name, uploadId: up.uploadId },
      idempotencyKey: `${job.key}:place`,
      schema: FileEntry,
    });
    await forgetUpload(client.storage, job.key).catch(() => undefined);
    if (!live()) return;
    jobs.delete(row.id);
    patchRow(row.id, { state: "done", progress: 100, name: placed.name }); // "name (2).jpg" when the name was taken
  } catch {
    if (live()) patchRow(row.id, { state: "failed", error: "Upload stopped. Retry carries on from where it got to." });
  }
}

/** Forget or revoke: drop everything (queue, bytes, folder). */
export function resetJolt() {
  generation++;
  jobs.clear();
  forgetListings();
  state = initial();
  for (const fn of [...listeners]) fn();
}
