// SPDX-License-Identifier: AGPL-3.0-only
// Share / Make local (T4): a note and its `<note>.assets/` move from one library's store to another's. The copy lands in
// the target first and is read back; the source is read again and must still be what was copied; only then does the
// note leave the source. A failure or a change part way rolls the target back and leaves the source as it is.
import { assetsOf } from "./paths";
import { StoreError, type Store } from "./types";

const isNotFound = (e: unknown) => e instanceof StoreError && e.code === "not-found";
/** Folders below a note's `.assets/` that a transfer still copies (review r1 should-fix 4: deeper is refused, not cut). */
const MAX_DEPTH = 32;

/**
 * Every file under `folder` (library-relative), depth first; [] when the folder does not exist. `bad-path` for anything
 * a transfer cannot copy whole (Planner (A), T4 review r1 question 2): an unsupported name, a symlink or other
 * non-regular entry, or folders nested deeper than `MAX_DEPTH`.
 */
async function filesUnder(store: Store, folder: string, depth = 0): Promise<string[]> {
  if (depth > MAX_DEPTH) throw new StoreError("bad-path", `${folder}: folders nested deeper than ${MAX_DEPTH} levels`);
  let entries;
  try {
    entries = await store.list(folder, { links: true });
  } catch (e) {
    if (isNotFound(e)) return [];
    throw e;
  }
  const out: string[] = [];
  for (const e of entries) {
    if (e.link) throw new StoreError("bad-path", `${e.path}: a link (symlink) Distill does not copy`);
    if (e.unsupported) throw new StoreError("bad-path", `${e.path}: not a name Distill can use`);
    if (e.kind === "dir") out.push(...(await filesUnder(store, e.path, depth + 1)));
    else out.push(e.path);
  }
  return out;
}

async function readOrNull(store: Store, path: string): Promise<Uint8Array | null> {
  try {
    return (await store.read(path)).bytes;
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

const same = (a: Uint8Array | null, b: Uint8Array | null): boolean => {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** Where a Shared source is set aside after a transfer (A): hidden, not in the trash, recoverable on the host. */
export const TRANSFERRED = ".distill/transferred";

const changed = (path: string) => new StoreError("invalid", `“${path}” changed while it was being copied; nothing was moved`);
const mismatch = (path: string) => new StoreError("invalid", `${path}: the copy in the other library does not match; nothing was moved`);

/**
 * Undo what this transfer created in the target (`created`, in the order created). A Local target deletes and purges it;
 * a Shared one (the host has no purge yet, ISSUES 22) moves it under `.distill/transferred/<date>/rolled-back/<stamp>/`,
 * hidden from the tree and the Trash list. Best effort: what cannot be reached stays, and a retry carries it on over if
 * its bytes match (see `transferNote`).
 */
async function rollBack(to: Store, created: string[], date: string): Promise<void> {
  let local = false;
  try {
    local = (await to.status()) === "local";
  } catch {
    /* treat as Shared: nothing is purged */
  }
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  for (const p of [...created].reverse()) {
    try {
      if (local) {
        const { trashPath } = await to.delete(p);
        await to.purge(trashPath);
      } else {
        await to.move(p, `${TRANSFERRED}/${date}/rolled-back/${stamp}/${p}`);
      }
    } catch {
      /* already gone with its note (an `.assets/` file), or unreachable: left in the target, nothing of the source is lost */
    }
  }
}

/**
 * Move `path` of `from` to `toPath` of `to`, with its `.assets/`.
 * - `exists` when the target note is there, or the target `.assets/` holds a file the source does not have with the same
 *   bytes (nothing changes; the message names the `.assets` folder). A target `.assets/` with no note whose files all
 *   match the source byte for byte (left by an earlier failed try) is carried on over (A).
 * - `bad-path` before anything is copied when the `.assets/` cannot be copied whole (see `filesUnder`).
 * - `invalid` ("changed") when the source note or an attachment changed while it was copied, and `invalid` when the
 *   target does not read back what was written: the target is rolled back, the source is untouched.
 * Then the source leaves: `trash` (Local, Planner (A)) puts it in its library's trash, restorable; `purge` also removes it
 * from there; `set-aside` (Shared, whose host has no purge yet, ISSUES 22) moves it with its `.assets/` under
 * `.distill/transferred/<date>/`, out of the tree and the Trash list but still on the host. The copy that left is read
 * once more: had a save slipped in just before, it is put back and the target rolled back (`invalid`, "changed").
 */
export async function transferNote(
  from: Store,
  path: string,
  to: Store,
  toPath: string,
  opts: { source: "trash" | "purge" | "set-aside"; date?: string },
): Promise<{ path: string }> {
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  const { bytes } = await from.read(path);
  const isNote = /\.md$/i.test(path);
  const srcAssets = assetsOf(path);
  const dstAssets = assetsOf(toPath);
  const destOf = (a: string) => dstAssets + a.slice(srcAssets.length);
  const assetPaths = isNote ? await filesUnder(from, srcAssets) : [];
  const copied = new Map<string, Uint8Array>();
  for (const a of assetPaths) copied.set(a, (await from.read(a)).bytes);

  if ((await readOrNull(to, toPath)) !== null) throw new StoreError("exists", toPath);
  // A stray target `.assets/` (A): carried on over only if every file in it is the source's, byte for byte.
  const carried = new Set<string>();
  const bySrc = new Map(assetPaths.map((a) => [destOf(a), a]));
  for (const t of isNote ? await filesUnder(to, dstAssets) : []) {
    const src = bySrc.get(t);
    if (!src || !same(await readOrNull(to, t), copied.get(src)!)) throw new StoreError("exists", dstAssets);
    carried.add(t);
  }

  const created: string[] = [];
  const undo = async (e: unknown): Promise<never> => {
    await rollBack(to, created, date);
    throw e;
  };
  try {
    for (const a of assetPaths) {
      const dest = destOf(a);
      if (carried.has(dest)) continue;
      await to.create(dest, copied.get(a)!);
      created.push(dest);
    }
    await to.create(toPath, bytes);
    created.push(toPath);
  } catch (e) {
    return undo(e);
  }

  // Must-fix 1: the source must still be what was copied (the note, and the same attachments with the same bytes).
  try {
    if (!same(await readOrNull(from, path), bytes)) throw changed(path);
    const now = isNote ? await filesUnder(from, srcAssets) : [];
    if (now.length !== assetPaths.length || now.some((a) => !copied.has(a))) throw changed(path);
    for (const a of assetPaths) if (!same(await readOrNull(from, a), copied.get(a)!)) throw changed(path);
    // Should-fix 4: the target holds what was written.
    if (!same(await readOrNull(to, toPath), bytes)) throw mismatch(toPath);
    for (const a of assetPaths) if (!same(await readOrNull(to, destOf(a)), copied.get(a)!)) throw mismatch(destOf(a));
  } catch (e) {
    return undo(e);
  }

  // The source leaves; the copy that left is read once more.
  if (opts.source === "set-aside") {
    const base = `${TRANSFERRED}/${date}`;
    let aside: string;
    for (let n = 1; ; n++) {
      const p = `${base}/${n === 1 ? path : path.replace(/\.md$/i, ` ${n}.md`)}`;
      try {
        aside = (await from.move(path, p)).path;
        break;
      } catch (e) {
        if (!(e instanceof StoreError && e.code === "exists") || n > 99) return undo(e);
      }
    }
    if (!same(await readOrNull(from, aside).catch(() => null), bytes)) {
      await from.move(aside, path).catch(() => undefined);
      return undo(changed(path));
    }
    return { path: toPath };
  }
  let trashPath: string;
  try {
    trashPath = (await from.delete(path)).trashPath;
  } catch (e) {
    return undo(e);
  }
  if (!same(await readOrNull(from, trashPath).catch(() => null), bytes)) {
    await from.restore(trashPath).catch(() => undefined);
    return undo(changed(path));
  }
  if (opts.source === "purge") await from.purge(trashPath).catch(() => undefined);
  return { path: toPath };
}
