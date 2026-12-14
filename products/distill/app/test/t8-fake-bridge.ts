// SPDX-License-Identifier: AGPL-3.0-only
// The T8 members of the browser tests' fake bridge (Lydia): `window.distill.sync` (and, if asked, `window.distill.jolt`) added on top of the T4
// multi-library bridge (test/t4-fake-bridge.ts), which is installed first. Contract: test/T8-CONTRACT.md "The bridge". The fake lets the browser
// e2e and `pnpm ref` drive the in-app conflict window without a host: the test calls `__t8sync.set(snapshot)` and the window's answers
// come back in `__t8sync.resolved`. Node side: `installT8Sync` is serialised by `page.addInitScript(installT8Sync, options)`, so its body uses
// nothing from this file.
import type { Page } from "@playwright/test";

export interface T8SyncOptions {
  /** The request `sync.conflict(library, path)` answers for the conflicting note (a ConflictRequest). */
  request: { library: string; path: string; [k: string]: unknown };
  /** Start with this snapshot (default online, nothing queued). */
  snapshot?: T8Snapshot;
  /** Also install `window.distill.jolt.resolveConflict`, answering with this (a function of nothing: the first call's request is recorded in `joltCalls`). */
  jolt?: "copy" | "overwrite" | "close";
}

export interface T8Snapshot {
  state: "no-host" | "online" | "syncing" | "offline" | "conflict";
  queued: number;
  conflicts: { library: string; path: string; mineRev: string; theirsRev: string; theirsPC: string; detectedAt: string }[];
}

export interface T8Handle {
  /** Replace the snapshot and tell every `sync.onChange` subscriber. */
  set(s: T8Snapshot): void;
  /** Every `sync.resolve(library, path, resolution)` call, in order. */
  resolved: { library: string; path: string; resolution: unknown }[];
  /** Every `jolt.resolveConflict(request)` call, in order. */
  joltCalls: unknown[];
}

/** Runs in the page (before the app's scripts, after installFakeBridge4). Self-contained. */
export function installT8Sync(opts: T8SyncOptions): void {
  const w = window as unknown as { distill: Record<string, unknown>; __t8sync: T8Handle };
  let snap: T8Snapshot = opts.snapshot ?? { state: "online", queued: 0, conflicts: [] };
  const subs = new Set<(s: T8Snapshot) => void>();
  const handle: T8Handle = {
    set(s) {
      snap = JSON.parse(JSON.stringify(s));
      for (const cb of [...subs]) cb(JSON.parse(JSON.stringify(snap)));
    },
    resolved: [],
    joltCalls: [],
  };
  w.distill.sync = {
    state: async () => JSON.parse(JSON.stringify(snap)),
    onChange: (cb: (s: T8Snapshot) => void) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    conflict: async (library: string, path: string) => (snap.conflicts.some((c) => c.library === library && c.path === path) && library === opts.request.library && path === opts.request.path ? JSON.parse(JSON.stringify(opts.request)) : null),
    resolve: async (library: string, path: string, resolution: unknown) => {
      handle.resolved.push({ library, path, resolution: JSON.parse(JSON.stringify(resolution)) });
      handle.set({ ...snap, state: "online", conflicts: snap.conflicts.filter((c) => !(c.library === library && c.path === path)) });
      return { ok: true, rev: "r43" };
    },
  };
  if (opts.jolt) {
    const answer = opts.jolt;
    w.distill.jolt = {
      resolveConflict: async (req: { suggestedCopyPath: string }) => {
        handle.joltCalls.push(JSON.parse(JSON.stringify(req)));
        return answer === "copy" ? { choice: "copy", copyPath: req.suggestedCopyPath } : answer === "overwrite" ? { choice: "overwrite" } : null;
      },
    };
  }
  Object.defineProperty(window, "__t8sync", { value: handle, configurable: true });
}

/** The test's handle on the fake (page.evaluate). */
export const t8 = {
  set: (page: Page, s: T8Snapshot) => page.evaluate((x) => (window as unknown as { __t8sync: T8Handle }).__t8sync.set(x), s),
  resolved: (page: Page) => page.evaluate(() => (window as unknown as { __t8sync: T8Handle }).__t8sync.resolved),
  joltCalls: (page: Page) => page.evaluate(() => (window as unknown as { __t8sync: T8Handle }).__t8sync.joltCalls),
};
