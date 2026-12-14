// SPDX-License-Identifier: AGPL-3.0-only
// Rename / move with link updates as one batch, and its Undo (T6, test/T6-CONTRACT.md "Rename and move"). The plan is the
// pure `planRename` over every note of the note's own library, read fresh; each rewritten note is written once with the
// rev just read. Other libraries are never touched.
import type { Platform } from "../platform/types";
import type { AppIndex } from "./appIndex";
import { eachLimited, READ_CONCURRENCY } from "./limit";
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
  /**
   * Rewritten notes: their path (after the move), the bytes before and after, and the rev the file has now. `undone`:
   * the file holds `before` (an Undo that stopped part-way and could not put everything back leaves some undone).
   */
  edits: { path: string; before: Uint8Array; after: Uint8Array; rev: string; undone: boolean }[];
  /** The moved note's rev once the batch was done. */
  movedRev: string | null;
}
/** `skipped`: notes with a link to the moved note that were not rewritten because they are not valid UTF-8. */
export interface BatchResult { path: string; batch: LinkBatch | null; stopped: Stop | null; skipped: string[] }
/** Why a batch stopped: the note it stopped at, and whether it changed meanwhile or could not be written. */
export interface Stop { note: string; reason: "changed" | "error"; detail?: string }

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { ignoreBOM: true });
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const stem = (p: string) => baseName(p).replace(/\.md$/i, "");
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const codeOf = (e: unknown) => errText(e).split(":")[0];
/** Every note of the library, read now: text by path, and the rev and bytes it was read at. */
async function readAll(host: BatchHost, library: string) {
  const paths = new Set([...host.notes(library), ...(host.index.index(library)?.notes().map((n) => n.path) ?? [])]);
  const texts: Record<string, string> = {};
  const read = new Map<string, { bytes: Uint8Array; rev: string; safe: boolean }>();
  await eachLimited([...paths], READ_CONCURRENCY, async (p) => {
    try {
      const { bytes, rev } = await host.platform.store.read(library, p);
      const text = dec.decode(bytes);
      texts[p] = text;
      // A file that is not valid UTF-8 would not write back the same bytes: it is never rewritten.
      read.set(p, { bytes, rev, safe: same(enc.encode(text), bytes) });
    } catch {
      /* gone meanwhile */
    }
  });
  return { texts, read };
}

/**
 * `perform` renames or moves the note in the store (a refusal rejects and nothing is written). Then every link to it in
 * its library is rewritten. A note that changed since it was read (or cannot be written) stops the batch (A): what was
 * written stays, Undo can take it back. A note that is not valid UTF-8 is skipped and named in `skipped`.
 */
export async function renameWithLinks(host: BatchHost, library: string, from: string, perform: () => Promise<{ path: string }>): Promise<BatchResult> {
  await host.flushLibrary(library);
  const { texts, read } = await readAll(host, library);
  const { path: to } = await perform();
  host.index.moved(library, from, library, to);
  if (!(from in texts) || to === from) return { path: to, batch: null, stopped: null, skipped: [] };
  const plan = planRename(texts, from, to);
  const batch: LinkBatch = { library, from, to, links: 0, notes: 0, edits: [], movedRev: null };
  let stopped: Stop | null = null;
  const skipped: string[] = [];
  for (const e of plan.edits) {
    const src = read.get(e.path === to ? from : e.path);
    if (!src) continue;
    if (!src.safe) {
      skipped.push(baseName(e.path));
      continue;
    }
    if (stopped) continue;
    let rev = src.rev;
    if (e.path === to) {
      try {
        const now = await host.platform.store.read(library, to);
        if (!same(now.bytes, src.bytes)) throw new Error("changed");
        rev = now.rev;
      } catch {
        stopped = { note: stem(to), reason: "changed" };
        continue;
      }
    }
    const bytes = enc.encode(e.after);
    let r;
    try {
      r = await host.platform.store.write(library, e.path, bytes, { baseRev: rev });
    } catch (err) {
      stopped = { note: stem(e.path), reason: "error", detail: errText(err) };
      continue;
    }
    if (!r.ok) {
      stopped = { note: stem(e.path), reason: "changed" };
      continue;
    }
    batch.edits.push({ path: e.path, before: src.bytes, after: bytes, rev: r.rev, undone: false });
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
  return { path: to, batch: batch.edits.length ? batch : null, stopped, skipped };
}

/**
 * - `ok`: everything is back (texts and path).
 * - `refused`: nothing was written, renamed or moved; `why` says what is in the way. Undo can be tried again.
 * - `rolledBack`: a step failed part-way and everything already done was put back: the library is as before the Undo.
 * - `partly`: a step failed and putting things back failed too; `left` names the notes not as they should be.
 */
export type UndoResult =
  | { ok: true }
  | { ok: false; kind: "refused"; why: "changed" | "taken" | "unchecked"; note: string; detail?: string }
  | { ok: false; kind: "rolledBack"; note: string; detail: string }
  | { ok: false; kind: "partly"; note: string; detail: string; left: string[] };

/** Is `path` free in the library? true / false, or the read error that says neither. */
async function isFree(host: BatchHost, library: string, path: string): Promise<boolean | Error> {
  try {
    await host.platform.store.read(library, path);
    return false;
  } catch (e) {
    return codeOf(e) === "not-found" ? true : e instanceof Error ? e : new Error(String(e));
  }
}

/**
 * Undo a batch, all or nothing (review r1 must-fix 3). Before any write: every rewritten note and the moved note must be
 * as the batch left them, and the old path must be free. Then the texts go back one by one and the note goes back to its
 * path; when a step fails, whatever was done is put back (the batch keeps the revs, so Undo can be tried again).
 */
export async function undoBatch(host: BatchHost, b: LinkBatch): Promise<UndoResult> {
  const { library, from, to } = b;
  await host.flushLibrary(library);
  const moved = b.edits.find((e) => e.path === to);
  for (const e of b.edits) {
    try {
      const { rev } = await host.platform.store.read(library, e.path);
      if (rev !== e.rev) return { ok: false, kind: "refused", why: "changed", note: stem(e.path) };
    } catch {
      return { ok: false, kind: "refused", why: "changed", note: stem(e.path) };
    }
  }
  if (!moved) {
    try {
      const { rev } = await host.platform.store.read(library, to);
      if (b.movedRev !== null && rev !== b.movedRev) return { ok: false, kind: "refused", why: "changed", note: stem(to) };
    } catch {
      return { ok: false, kind: "refused", why: "changed", note: stem(to) };
    }
  }
  // The places the note goes through on its way back must be free (a note made there since the rename).
  const renamed = baseName(to) !== baseName(from);
  const mid = renamed ? (dirOf(to) ? `${dirOf(to)}/${baseName(from)}` : baseName(from)) : to;
  for (const p of new Set([mid, from])) {
    if (p.toLowerCase() === to.toLowerCase()) continue; // the same file on a case-insensitive disk
    const free = await isFree(host, library, p);
    if (free === false) return { ok: false, kind: "refused", why: "taken", note: p };
    if (free !== true) return { ok: false, kind: "refused", why: "unchecked", note: p, detail: free.message };
  }

  /** Write one edit's `before` (undo) or `after` (put back); the batch keeps the new rev. */
  const put = async (e: LinkBatch["edits"][number], undo: boolean) => {
    const bytes = undo ? e.before : e.after;
    const r = await host.platform.store.write(library, e.path, bytes, { baseRev: e.rev });
    if (!r.ok) throw new Error(`conflict: “${stem(e.path)}” changed meanwhile`);
    e.rev = r.rev;
    e.undone = undo;
    host.index.saved(library, e.path, bytes);
    host.applied(library, e.path, bytes, r.rev);
  };
  /** Put back every text already undone; the notes that could not be are returned. */
  const rollBack = async (): Promise<string[]> => {
    const left: string[] = [];
    for (const e of b.edits.filter((x) => x.undone)) {
      try {
        await put(e, false);
      } catch {
        left.push(stem(e.path));
      }
    }
    return left;
  };
  const failed = async (e: LinkBatch["edits"][number] | null, err: unknown): Promise<UndoResult> => {
    const note = e ? stem(e.path) : stem(to);
    const left = await rollBack();
    if (left.length) return { ok: false, kind: "partly", note, detail: errText(err), left };
    return { ok: false, kind: "rolledBack", note, detail: errText(err) };
  };

  for (const e of b.edits) {
    if (e.undone) continue;
    try {
      await put(e, true);
    } catch (err) {
      return failed(e, err);
    }
  }
  let at = to;
  try {
    if (renamed) at = (await host.platform.store.rename(library, at, baseName(from))).path;
  } catch (err) {
    return failed(null, err);
  }
  if (dirOf(at) !== dirOf(from)) {
    try {
      at = (await host.platform.store.move(library, at, from)).path;
    } catch (err) {
      // The rename went through: take it back first, then the texts.
      if (at !== to) {
        try {
          at = (await host.platform.store.rename(library, at, baseName(to))).path;
        } catch {
          host.index.moved(library, to, library, at);
          const left = await rollBack();
          return { ok: false, kind: "partly", note: stem(to), detail: errText(err), left: [stem(to), ...left] };
        }
      }
      return failed(null, err);
    }
  }
  host.index.moved(library, to, library, at);
  return { ok: true };
}
