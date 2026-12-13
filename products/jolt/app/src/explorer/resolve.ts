// SPDX-License-Identifier: AGPL-3.0-only
// T3: what the conflict window's buttons do (SPEC "Conflicts", ISSUES 4; test/T3-CONTRACT.md section 8). Shared by the
// page (Add files answered 409) and the main process (resolveConflict, src/native/conflict.ts).
//   Save as a copy: mine as `<name> (<this pc>).<ext>` in the same folder, a new file; the other version is untouched.
//   Merge (text/Markdown): merge3(base, mine, theirs) written with ifVersion = the other version's version.
//   Overwrite: the other version goes to Trash, then mine is written to the path as a new file.
//   Cancel: nothing is written.
import type { Item } from "../contract";
import { ApiError, type SharedApi } from "./api";
import { copyName } from "./format";
import { canMerge, lineDiff, merge3 } from "./merge";
import { join, nameOf, parentOf } from "./paths";

export type ConflictChoice = "copy" | "merge" | "overwrite" | "cancel" | "update";
/** The choices of a plain file (resolveConflict over IPC); a .jolt's window (T9b, the page only) offers update, merge and cancel. */
export const CONFLICT_CHOICES: readonly ConflictChoice[] = ["copy", "merge", "overwrite", "cancel"];

/** One side as the window shows it. */
export interface ConflictSide {
  name: string;
  size: number;
  /** ISO date. */
  modifiedAt: string;
  /** "<pc> · <app>". */
  from: string;
  /** The text, for a file Merge can handle (the diff preview). */
  text?: string;
}

/** What the Conflict window shows. */
export interface ConflictView {
  path: string;
  mine: ConflictSide;
  theirs: ConflictSide;
  /** Merge is possible, or why not (the reason mentions binary). */
  merge: { ok: true } | { ok: false; reason: string };
  diff?: { op: "=" | "-" | "+"; text: string }[];
  /** T9b: a .jolt (ISSUES 4): the window offers Update, Merge and Cancel only, and shows no text diff. */
  jolt?: boolean;
}

export interface ConflictCase {
  /** The Shared path both versions are for. */
  path: string;
  mine: Uint8Array;
  /** The other version's bytes. */
  theirs: Uint8Array;
  /** The version of exactly the `theirs` bytes: Merge writes with ifVersion = this, Overwrite trashes only this version. */
  theirsVersion: number;
  /** The merge base: the text the page last loaded for this path at baseRev (empty when none). */
  baseText: string;
  /** This PC's device name (pc-1), for the copy's name and the markers. */
  pc: string;
  /** The other version's device name, for the markers. */
  theirsPc: string;
}

/** What a choice wrote: the path written, and the trash entry when Overwrite sent the other version to Trash. */
export interface ChoiceResult {
  written?: string;
  trashed?: { id: string; name: string; path: string };
}

const decode = (b: Uint8Array) => new TextDecoder().decode(b);

export function mergeCheck(name: string, mine: Uint8Array, theirs: Uint8Array): { ok: true } | { ok: false; reason: string } {
  const a = canMerge(name, mine);
  if (!a.ok) return a;
  return canMerge(name, theirs);
}

export function conflictView(path: string, mine: Omit<ConflictSide, "text">, theirs: Omit<ConflictSide, "text">, mineBytes: Uint8Array, theirsBytes: Uint8Array): ConflictView {
  const merge = mergeCheck(nameOf(path), mineBytes, theirsBytes);
  if (!merge.ok) return { path, mine, theirs, merge };
  const mt = decode(mineBytes);
  const tt = decode(theirsBytes);
  return { path, mine: { ...mine, text: mt }, theirs: { ...theirs, text: tt }, merge, diff: lineDiff(mt, tt) };
}

export async function performChoice(api: SharedApi, choice: ConflictChoice, c: ConflictCase): Promise<ChoiceResult> {
  switch (choice) {
    case "copy": {
      const folder = parentOf(c.path);
      const names = new Set((await api.list(folder)).map((i: Item) => i.name));
      const target = join(folder, copyName(nameOf(c.path), c.pc, (n) => names.has(n)));
      await api.put(target, c.mine);
      return { written: target };
    }
    case "merge": {
      const ok = mergeCheck(nameOf(c.path), c.mine, c.theirs);
      if (!ok.ok) throw new Error(ok.reason);
      const merged = merge3(c.baseText, decode(c.mine), decode(c.theirs), { mine: `mine (${c.pc})`, theirs: `theirs (${c.theirsPc})` });
      await api.put(c.path, new TextEncoder().encode(merged.text), c.theirsVersion);
      return { written: c.path };
    }
    case "overwrite": {
      // Only the version the user was shown goes to Trash: a newer save in between is a conflict again, never trashed unseen.
      const now = await api.stat(c.path);
      if (now.version !== c.theirsVersion) throw new ApiError(409, "conflict", `${nameOf(c.path)} was saved again (version ${now.version}) while the window was open. Nothing was overwritten.`, now);
      const t = await api.trash(c.path);
      await api.put(c.path, c.mine);
      return { written: c.path, trashed: { id: t.id, name: nameOf(c.path), path: c.path } };
    }
    default:
      return {};
  }
}
