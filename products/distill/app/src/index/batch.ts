// SPDX-License-Identifier: AGPL-3.0-only
// Rename / move with link updates as one batch, and its Undo (T6, test/T6-CONTRACT.md "Rename and move"). The plan is the
// pure `planRename` over every note of the note's own library, read fresh; each rewritten note is written once with the
// rev just read. Other libraries are never touched.
import type { Platform } from "../platform/types";
import type { AppIndex } from "./appIndex";
import { planRename } from "./rename";

export interface BatchHost {
  platform: Platform;
  index: AppIndex;
  /** Save every open tab of the library first (unsaved typing is kept). */
  flushLibrary(library: string): Promise<void>;
  /** The batch wrote a note: its open tabs take the new text. */
  applied(library: string, path: string, bytes: Uint8Array, rev: string): void;
  /** The note paths of a library as `libraries()` last listed them. */
  notes(library: string): string[];
}

export interface LinkBatch {
  library: string;
  from: string;
  to: string;
  links: number;
  notes: number;
  /** Rewritten notes: their path (after the move), the bytes before and the rev the batch's write gave them. */
  edits: { path: string; before: Uint8Array; rev: string }[];
  /** The moved note's rev once the batch was done. */
  movedRev: string | null;
}
export interface BatchResult { path: string; batch: LinkBatch | null; stopped: string | null }

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { ignoreBOM: true });
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const stem = (p: string) => baseName(p).replace(/\.md$/i, "");

/** Every note of the library, read now: text by path, and the rev and bytes it was read at. */
async function readAll(host: BatchHost, library: string) {
  const paths = new Set([...host.notes(library), ...(host.index.index(library)?.notes().map((n) => n.path) ?? [])]);
  const texts: Record<string, string> = {};
  const read = new Map<string, { bytes: Uint8Array; rev: string; safe: boolean }>();
  await Promise.all(
    [...paths].map(async (p) => {
      try {
        const { bytes, rev } = await host.platform.store.read(library, p);
        const text = dec.decode(bytes);
        texts[p] = text;
        // A file that is not valid UTF-8 would not write back the same bytes: it is never rewritten.
        read.set(p, { bytes, rev, safe: same(enc.encode(text), bytes) });
      } catch {
        /* gone meanwhile */
      }
    }),
  );
  return { texts, read };
}

/**
 * `perform` renames or moves the note in the store (a refusal rejects and nothing is written). Then every link to it in
 * its library is rewritten. A note that changed since it was read stops the batch (A): what was written stays, Undo can
 * take it back.
 */
export async function renameWithLinks(host: BatchHost, library: string, from: string, perform: () => Promise<{ path: string }>): Promise<BatchResult> {
  await host.flushLibrary(library);
  const { texts, read } = await readAll(host, library);
  const { path: to } = await perform();
  host.index.moved(library, from, library, to);
  if (!(from in texts) || to === from) return { path: to, batch: null, stopped: null };
  const plan = planRename(texts, from, to);
  const batch: LinkBatch = { library, from, to, links: 0, notes: 0, edits: [], movedRev: null };
  let stopped: string | null = null;
  for (const e of plan.edits) {
    const src = read.get(e.path === to ? from : e.path);
    if (!src || !src.safe) continue;
    let rev = src.rev;
    if (e.path === to) {
      try {
        const now = await host.platform.store.read(library, to);
        if (!same(now.bytes, src.bytes)) throw new Error("changed");
        rev = now.rev;
      } catch {
        stopped = stem(to);
        break;
      }
    }
    const bytes = enc.encode(e.after);
    let r;
    try {
      r = await host.platform.store.write(library, e.path, bytes, { baseRev: rev });
    } catch {
      stopped = stem(e.path);
      break;
    }
    if (!r.ok) {
      stopped = stem(e.path);
      break;
    }
    batch.edits.push({ path: e.path, before: src.bytes, rev: r.rev });
    batch.links += e.changes;
    batch.notes++;
    host.index.saved(library, e.path, bytes);
    host.applied(library, e.path, bytes, r.rev);
  }
  try {
    batch.movedRev = (await host.platform.store.read(library, to)).rev;
  } catch {
    batch.movedRev = null;
  }
  return { path: to, batch: batch.edits.length ? batch : null, stopped };
}

export type UndoResult = { ok: true } | { ok: false; changed: string };

/** Undo a batch, all or nothing: refused (nothing changes) when a rewritten note or the moved note changed since. */
export async function undoBatch(host: BatchHost, b: LinkBatch): Promise<UndoResult> {
  const { library, from, to } = b;
  await host.flushLibrary(library);
  const moved = b.edits.find((e) => e.path === to);
  for (const e of b.edits) {
    try {
      const { rev } = await host.platform.store.read(library, e.path);
      if (rev !== e.rev) return { ok: false, changed: stem(e.path) };
    } catch {
      return { ok: false, changed: stem(e.path) };
    }
  }
  if (!moved) {
    try {
      const { rev } = await host.platform.store.read(library, to);
      if (b.movedRev !== null && rev !== b.movedRev) return { ok: false, changed: stem(to) };
    } catch {
      return { ok: false, changed: stem(to) };
    }
  }
  for (const e of b.edits) {
    const r = await host.platform.store.write(library, e.path, e.before, { baseRev: e.rev });
    if (!r.ok) return { ok: false, changed: stem(e.path) };
    host.index.saved(library, e.path, e.before);
    if (e.path !== to) host.applied(library, e.path, e.before, r.rev);
  }
  let at = to;
  if (baseName(at) !== baseName(from)) at = (await host.platform.store.rename(library, at, baseName(from))).path;
  if (dirOf(at) !== dirOf(from)) at = (await host.platform.store.move(library, at, from)).path;
  host.index.moved(library, to, library, at);
  return { ok: true };
}
