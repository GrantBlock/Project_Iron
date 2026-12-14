// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, it } from "vitest";
import { desktop, type DistillBridge } from "../src/platform/desktop";
import { web } from "../src/platform/web";
import type { ConflictRequest } from "../src/sync/types";

// T8 acceptance (Lydia, before the code): the conflict window and the sync state are reached only through `platform` (SPEC "Tech stack"), so the
// real Jolt call (through the Netting Agent) replaces the fake with no change in the app (ISSUES 8). The in-app window itself is covered by
// e2e-electron/t8-sync.spec.ts. Contract: test/T8-CONTRACT.md "Platform".
type Bridge = Partial<DistillBridge> & Record<string, unknown>;
const set = (b: Bridge | undefined) => Object.defineProperty(window, "distill", { value: b, configurable: true, writable: true });
afterEach(() => set(undefined));

const request: ConflictRequest = {
  library: "lib-shared",
  libraryName: "Plant",
  path: "Conveyor retrofit.md",
  mine: "mine\n",
  theirs: "theirs\n",
  base: "base\n",
  baseRev: "r1",
  theirsRev: "r2",
  theirsPC: "pc-2",
  thisPC: "pc-1",
  suggestedCopyPath: "Conveyor retrofit (copy from pc-1 2026-12-14).md",
};

describe("platform.jolt.resolveConflict", () => {
  it("calls the bridge's jolt.resolveConflict with the request and returns its answer (copy, merge, overwrite, or null for a closed window)", async () => {
    const seen: unknown[] = [];
    const answers: unknown[] = [{ choice: "copy", copyPath: "X (copy from pc-1 2026-12-14).md" }, { choice: "merge", text: "merged\n" }, { choice: "overwrite" }, null];
    set({ jolt: { resolveConflict: async (r: unknown) => (seen.push(r), answers.shift()) } });
    expect(await desktop.jolt.resolveConflict(request)).toEqual({ choice: "copy", copyPath: "X (copy from pc-1 2026-12-14).md" });
    expect(await desktop.jolt.resolveConflict(request)).toEqual({ choice: "merge", text: "merged\n" });
    expect(await desktop.jolt.resolveConflict(request)).toEqual({ choice: "overwrite" });
    expect(await desktop.jolt.resolveConflict(request)).toBeNull();
    expect(seen).toEqual([request, request, request, request]);
  });

  it("refuses an answer that is not one of the three shapes (a merge without text, a copy without a path, an unknown choice)", async () => {
    for (const bad of [{ choice: "merge" }, { choice: "copy" }, { choice: "delete" }, "overwrite", { choice: "overwrite", extra: 1 }]) {
      set({ jolt: { resolveConflict: async () => bad } });
      await expect(desktop.jolt.resolveConflict(request)).rejects.toThrow();
    }
  });

  it("the web build has no conflict window: it throws 'not available on web'", async () => {
    await expect((async () => web.jolt.resolveConflict(request))()).rejects.toThrow(/not available on web/);
  });
});

describe("platform.sync", () => {
  const snapshot = { state: "conflict", queued: 1, conflicts: [{ library: "lib-shared", path: "A.md", mineRev: "r1", theirsRev: "r2", theirsPC: "pc-2", detectedAt: "2026-12-14T10:00:00.000Z" }] };

  it("state() returns the bridge's snapshot, checked; a bridge with no sync member (the browser tests' fake bridges) gives null", async () => {
    set({ sync: { state: async () => snapshot } });
    expect(await desktop.sync.state()).toEqual(snapshot);
    set({});
    expect(await desktop.sync.state()).toBeNull();
    set({ sync: { state: async () => ({ state: "sideways", queued: 0, conflicts: [] }) } });
    await expect(desktop.sync.state()).rejects.toThrow();
    set({ sync: { state: async () => ({ state: "online", queued: -1, conflicts: [] }) } });
    await expect(desktop.sync.state()).rejects.toThrow();
  });

  it("every state of the ticket is accepted", async () => {
    for (const s of ["no-host", "online", "syncing", "offline", "conflict"]) {
      set({ sync: { state: async () => ({ state: s, queued: 0, conflicts: [] }) } });
      expect((await desktop.sync.state())!.state).toBe(s);
    }
  });

  it("conflict(library, path) and resolve(library, path, resolution) go to the bridge unchanged; a resolution of another shape is refused before the bridge sees it", async () => {
    const calls: unknown[][] = [];
    set({
      sync: {
        state: async () => snapshot,
        conflict: async (...a: unknown[]) => (calls.push(["conflict", ...a]), request),
        resolve: async (...a: unknown[]) => (calls.push(["resolve", ...a]), { ok: true, rev: "r3" }),
      },
    });
    expect(await desktop.sync.conflict("lib-shared", "A.md")).toEqual(request);
    expect(await desktop.sync.resolve("lib-shared", "A.md", { choice: "merge", text: "m\n" })).toEqual({ ok: true, rev: "r3" });
    expect(calls).toEqual([["conflict", "lib-shared", "A.md"], ["resolve", "lib-shared", "A.md", { choice: "merge", text: "m\n" }]]);
    await expect(desktop.sync.resolve("lib-shared", "A.md", { choice: "merge" } as never)).rejects.toThrow();
    expect(calls).toHaveLength(2);
  });

  it("onChange subscribes to the bridge and returns its unsubscribe", () => {
    let handler: ((s: unknown) => void) | null = null;
    let unsubscribed = 0;
    set({ sync: { state: async () => snapshot, onChange: (cb: (s: unknown) => void) => ((handler = cb), () => void unsubscribed++) } });
    const got: unknown[] = [];
    const off = desktop.sync.onChange((s) => got.push(s));
    handler!(snapshot);
    handler!({ state: "bogus" });
    expect(got).toEqual([snapshot]);
    off();
    expect(unsubscribed).toBe(1);
  });

  it("the web build has no sync: state() is null, the rest throw 'not available on web'", async () => {
    expect(await web.sync.state()).toBeNull();
    await expect((async () => web.sync.resolve("l", "A.md", { choice: "overwrite" }))()).rejects.toThrow(/not available on web/);
  });
});
