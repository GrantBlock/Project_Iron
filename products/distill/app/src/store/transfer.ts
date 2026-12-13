// SPDX-License-Identifier: AGPL-3.0-only
// Share / Make local (T4): a note and its `<note>.assets/` move from one library's store to another's. The copy lands in
// the target first; only then does the note leave the source, so a failure part way never loses a byte.
import { assetsOf } from "./paths";
import { StoreError, type Store } from "./types";

const isNotFound = (e: unknown) => e instanceof StoreError && e.code === "not-found";

/** Every file under `folder` (library-relative), depth first; [] when the folder does not exist. */
async function filesUnder(store: Store, folder: string, depth = 0): Promise<string[]> {
  if (depth > 32) return [];
  let entries;
  try {
    entries = await store.list(folder);
  } catch (e) {
    if (isNotFound(e)) return [];
    throw e;
  }
  const out: string[] = [];
  for (const e of entries) {
    if (e.unsupported) throw new StoreError("bad-path", e.path);
    if (e.kind === "dir") out.push(...(await filesUnder(store, e.path, depth + 1)));
    else out.push(e.path);
  }
  return out;
}

async function taken(store: Store, path: string): Promise<boolean> {
  try {
    await store.read(path);
    return true;
  } catch (e) {
    if (isNotFound(e)) return false;
    throw e;
  }
}

/** Where a Shared source is set aside after a transfer (A): hidden, not in the trash, recoverable on the host. */
export const TRANSFERRED = ".distill/transferred";

/**
 * Move `path` of `from` to `toPath` of `to`, with its `.assets/`. `exists` when the target note or its `.assets/` is
 * there (nothing changes). Then the source leaves: `purge` (Local, A) sends it to the trash and removes it from there,
 * since the note lives on in the other library; `set-aside` (Shared, whose host has no purge yet, ISSUES 22) moves it
 * with its `.assets/` under `.distill/transferred/<date>/`, out of the tree and the Trash list but still on the host.
 */
export async function transferNote(from: Store, path: string, to: Store, toPath: string, opts: { source: "purge" | "set-aside"; date?: string }): Promise<{ path: string }> {
  const { bytes } = await from.read(path);
  const srcAssets = assetsOf(path);
  const dstAssets = assetsOf(toPath);
  const assets = /\.md$/i.test(path) ? await filesUnder(from, srcAssets) : [];
  if (await taken(to, toPath)) throw new StoreError("exists", toPath);
  if ((await filesUnder(to, dstAssets)).length) throw new StoreError("exists", dstAssets);
  const created: string[] = [];
  try {
    for (const a of assets) {
      const dest = dstAssets + a.slice(srcAssets.length);
      await to.create(dest, (await from.read(a)).bytes);
      created.push(dest);
    }
    await to.create(toPath, bytes);
    created.push(toPath);
  } catch (e) {
    // Undo what landed in the target (to its trash): the source is untouched.
    for (const p of created.reverse()) {
      try {
        const { trashPath } = await to.delete(p);
        await to.purge(trashPath).catch(() => undefined);
      } catch {
        /* left in the target; nothing is lost */
      }
    }
    throw e;
  }
  if (opts.source === "purge") {
    const { trashPath } = await from.delete(path);
    await from.purge(trashPath).catch(() => undefined);
    return { path: toPath };
  }
  const base = `${TRANSFERRED}/${opts.date ?? new Date().toISOString().slice(0, 10)}`;
  for (let n = 1; ; n++) {
    const aside = `${base}/${n === 1 ? path : path.replace(/\.md$/i, ` ${n}.md`)}`;
    try {
      await from.move(path, aside);
      break;
    } catch (e) {
      if (!(e instanceof StoreError && e.code === "exists") || n > 99) throw e;
    }
  }
  return { path: toPath };
}
