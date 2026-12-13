// SPDX-License-Identifier: AGPL-3.0-only
// T3: resolveConflict, the main-process function the Agent can call later (ticket T3 item 7, contract Draft;
// test/T3-CONTRACT.md section 8). It shows the Conflict window in Jolt's window with the data of the request, waits for
// the user's choice, performs it through the Agent (src/explorer/resolve.ts: the same actions as the page's own conflict
// window) and resolves with "copy" | "merge" | "overwrite" | "cancel" ("cancel": nothing written).
//   request = { path, baseRev, mine: V & { contentBase64 }, theirs: V & { contentBase64? } },
//   V = { name, size, modifiedAt (ISO), sourceDevice (a device name such as "pc-1"), sourceApp (a SourceApp id) }.
// The window itself is the page's (`ask` sends the view and waits for the answer); nothing here imports Electron.
import { z } from "zod";
import { SourceAppSchema } from "../contract";
import type { SharedApi } from "../explorer/api";
import { fromLabel } from "../explorer/format";
import { isSharedPath } from "../explorer/paths";
import { conflictView, performChoice, type ConflictChoice, type ConflictView } from "../explorer/resolve";

const Version = z.object({
  name: z.string().min(1).max(255),
  size: z.number().int().nonnegative(),
  modifiedAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)), { message: "an ISO date" }),
  sourceDevice: z.string().min(1).max(64),
  sourceApp: SourceAppSchema,
});
/** 512 MiB as base64. */
const MAX_B64 = Math.ceil((512 * 1024 * 1024) / 3) * 4;

export const ConflictRequestSchema = z.object({
  path: z.string().refine(isSharedPath, { message: "an absolute Shared path" }),
  baseRev: z.number().int().nonnegative(),
  mine: Version.extend({ contentBase64: z.string().max(MAX_B64) }),
  theirs: Version.extend({ contentBase64: z.string().max(MAX_B64).optional() }),
});
export type ConflictRequest = z.infer<typeof ConflictRequestSchema>;

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The other version's bytes (given, or read from the core) and the version they belong to. */
async function theirsWithVersion(api: SharedApi, path: string, given: string | undefined): Promise<{ theirs: Uint8Array; version: number | undefined }> {
  if (given !== undefined) return { theirs: base64ToBytes(given), version: (await api.stat(path)).version };
  for (let attempt = 0; attempt < 5; attempt++) {
    const before = (await api.stat(path)).version;
    const theirs = await api.read(path);
    const after = (await api.stat(path)).version;
    if (before === after) return { theirs, version: after };
  }
  throw new Error(`${path} keeps changing; try again in a moment.`);
}

export interface ConflictDeps {
  api: SharedApi;
  /** Show the window with `view` and resolve with the user's choice; `done` is called once the choice was performed
   *  (or failed), so the window closes only after the write. */
  ask(view: ConflictView): Promise<{ choice: ConflictChoice; done(error?: string): void }>;
}

export function createResolveConflict(deps: ConflictDeps): (request: unknown) => Promise<ConflictChoice> {
  return async (request) => {
    const r = ConflictRequestSchema.parse(request);
    const mine = base64ToBytes(r.mine.contentBase64);
    // The other version's bytes together with their version: stat, read, stat again until both stats agree, so Merge
    // (ifVersion) and Overwrite (version check) act on exactly what the window showed; a newer save later is a 409.
    const { theirs, version } = await theirsWithVersion(deps.api, r.path, r.theirs.contentBase64);
    const view = conflictView(
      r.path,
      { name: r.mine.name, size: r.mine.size, modifiedAt: r.mine.modifiedAt, from: fromLabel(r.mine.sourceDevice, r.mine.sourceApp) },
      { name: r.theirs.name, size: r.theirs.size, modifiedAt: r.theirs.modifiedAt, from: fromLabel(r.theirs.sourceDevice, r.theirs.sourceApp) },
      mine,
      theirs,
    );
    const { choice, done } = await deps.ask(view);
    if (choice === "cancel") {
      done();
      return choice;
    }
    try {
      await performChoice(deps.api, choice, {
        path: r.path,
        mine,
        theirs,
        theirsVersion: version ?? r.baseRev,
        baseText: "",
        pc: r.mine.sourceDevice,
        theirsPc: r.theirs.sourceDevice,
      });
      done();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      done(msg);
      throw e;
    }
    return choice;
  };
}

/**
 * The window side of `ask` for the main process: `send(id, view)` shows the window in the page; the page answers through
 * the conflict.answer channel, which calls `answer(id, choice)` and waits until the choice was performed.
 */
export function createConflictAsker(send: (id: string, view: ConflictView) => boolean) {
  let seq = 0;
  const pending = new Map<string, { choose(c: ConflictChoice): void; finished: Promise<string | undefined> }>();
  const ask: ConflictDeps["ask"] = (view) =>
    new Promise((resolve, reject) => {
      const id = `conflict-${++seq}`;
      let finish!: (error?: string) => void;
      const finished = new Promise<string | undefined>((ok) => (finish = ok));
      pending.set(id, {
        choose: (choice) => resolve({ choice, done: (error) => (pending.delete(id), finish(error)) }),
        finished,
      });
      if (!send(id, view)) {
        pending.delete(id);
        reject(new Error("Jolt's window is not open, so the conflict cannot be shown."));
      }
    });
  /** Returns the error text of the performed choice, or undefined when it worked. */
  const answer = async (id: unknown, choice: unknown): Promise<string | undefined> => {
    if (typeof id !== "string" || !pending.has(id)) throw new Error("No conflict is waiting for that answer.");
    if (typeof choice !== "string" || !["copy", "merge", "overwrite", "cancel"].includes(choice)) throw new Error("Unknown choice.");
    const p = pending.get(id)!;
    p.choose(choice as ConflictChoice);
    return p.finished;
  };
  return { ask, answer };
}
