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
export type UploadRow = { id: string; name: string; state: UploadState; progress: number; folder: string; note: string | null; error: string | null };
export type JoltView = {
  path: string;
  segment: Segment;
  /** The file open in S2a, or null. */
  preview: FileEntry | null;
  /** S2c is open. */
  uploading: boolean;
  /** Destination folder for new photos; null = the default (this month's folder). */
  dest: string | null;
  uploads: UploadRow[];
};

const initial = (): JoltView => ({ path: ROOT, segment: "files", preview: null, uploading: false, dest: null, uploads: [] });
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

export const openFolder = (path: string) => set({ path, preview: null });
export const setSegment = (segment: Segment) => set({ segment });
export const openPreview = (f: FileEntry) => set({ preview: f });
export const closePreview = () => set({ preview: null });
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

const HEIC = /\.(heic|heif)$/i;

/** Add picked photos to the queue (after removing their location) and start sending. */
export async function addPhotos(files: File[]): Promise<void> {
  const folder = currentDest();
  for (const file of files) {
    const id = globalThis.crypto.randomUUID();
    const mime = file.type || (HEIC.test(file.name) ? "image/heic" : "application/octet-stream");
    const row: UploadRow = { id, name: file.name || "photo.jpg", state: "queued", progress: 0, folder, note: null, error: null };
    set({ uploads: [...state.uploads, row] });
    try {
      const raw = new Uint8Array(await file.arrayBuffer());
      const r = stripLocation(raw);
      if (r.kind !== "jpeg" && (HEIC.test(file.name) || /hei[cf]/i.test(mime))) {
        // HEIC kept as uploaded (A): its location is not removed in Run 1; logged for the Collide team.
        console.info("Hoard: a HEIC photo was uploaded as is (location not removed; Run 1 assumption).");
        patchRow(id, { note: "HEIC sent as is" });
      }
      jobs.set(id, { bytes: r.bytes, mime, key: `jolt-upload-${id}` });
    } catch (e) {
      patchRow(id, { state: "failed", error: e instanceof ExifError ? "Location could not be removed, so this photo was not sent." : "This photo could not be read." });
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
    await client.request({
      method: "POST",
      path: "/jolt/files",
      body: { folder: row.folder, name: row.name, uploadId: up.uploadId },
      idempotencyKey: `${job.key}:place`,
      schema: FileEntry,
    });
    await forgetUpload(client.storage, job.key).catch(() => undefined);
    if (!live()) return;
    jobs.delete(row.id);
    patchRow(row.id, { state: "done", progress: 100 });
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
