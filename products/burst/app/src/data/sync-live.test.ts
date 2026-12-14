// SPDX-License-Identifier: AGPL-3.0-only
// Coder unit tests (B08 part 2): the live channel starts after the first load with `since` = the server clock of that
// load, live runs go through upsertRun, and its status lands in the store and the hook.
import { describe, expect, it } from "vitest";
import type { Run } from "../model";
import { createStore, defaultState, snapshot } from "../shell/store";
import type { Client } from "./client";
import type { LiveOptions, LiveClient } from "./live";
import { mergeRuns, newerRun, startSync } from "./sync";

const run = (p: Partial<Run> & { id: string }): Run => ({
  agentId: "a", deviceId: "d", status: "planned", trigger: "schedule", logRef: "log", outputs: [], scope: "shared",
  plannedStart: "2026-12-16T18:00:00Z", ...p,
});

function stubClient(serverNow: string | null): Client {
  return {
    config: { baseUrl: "http://127.0.0.1:1", token: "t" },
    devices: async () => [], agents: async () => [], schedules: async () => [],
    runs: async () => [run({ id: "r1" })],
    runsAt: async () => ({ runs: [run({ id: "r1" })], serverNow }),
    run: async () => run({ id: "r1" }),
    occurrences: async () => [], conflicts: async () => [],
    getText: async () => "",
    log: async () => [],
    openInJolt: async () => {}, openInShatter: async () => {}, sendToDistill: async () => {},
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("sync + live", () => {
  it("starts live after the first load with since = server clock; runs upsert; status in state()", async () => {
    const store = createStore(defaultState("light", "2026-12-16T15:00:00.000Z", true));
    const calls: LiveOptions[] = [];
    let closed = 0;
    const connect = (o: LiveOptions): LiveClient => {
      calls.push(o);
      return { status: () => "reconnecting", lastSeen: () => o.since ?? null, nextDelayMs: () => 500, close: () => void closed++ };
    };
    const sync = startSync(store, stubClient("2026-12-16T15:00:00.000Z"), { connect });
    expect(calls).toHaveLength(0);
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.since).toBe("2026-12-16T15:00:00.000Z");
    expect(snapshot(store.get()).live).toBe("reconnecting");

    calls[0]!.onStatus!("connected");
    expect(snapshot(store.get()).live).toBe("connected");
    expect(snapshot(store.get()).blocks).toEqual({ planned: 1 });
    calls[0]!.onRun(run({ id: "r1", status: "running", startedAt: "2026-12-16T14:50:00Z" }));
    expect(snapshot(store.get()).blocks).toEqual({ running: 1 });
    calls[0]!.onRun(run({ id: "r1", status: "failed", startedAt: "2026-12-16T14:50:00Z", endedAt: "2026-12-16T14:58:00Z" }));
    expect(snapshot(store.get()).blocks).toEqual({ failed: 1 });

    await sync.reload(); // a reload does not open a second channel
    expect(calls).toHaveLength(1);
    sync.stop();
    expect(closed).toBe(1);
  });

  it("no server clock header: live still starts, without since", async () => {
    const store = createStore(defaultState("light", "2026-12-16T15:00:00.000Z", true));
    const calls: LiveOptions[] = [];
    const connect = (o: LiveOptions): LiveClient => {
      calls.push(o);
      return { status: () => "reconnecting", lastSeen: () => null, nextDelayMs: () => 500, close: () => undefined };
    };
    startSync(store, stubClient(null), { connect }).stop();
    await flush();
    expect(calls).toHaveLength(0); // stopped before the load finished: nothing opens
    startSync(store, stubClient(null), { connect });
    await flush();
    expect(calls).toHaveLength(1);
    expect("since" in calls[0]!).toBe(false);
  });

  it("review r2: a run never goes back to an older state (live and reload)", async () => {
    const store = createStore(defaultState("light", "2026-12-16T15:00:00.000Z", true));
    const calls: LiveOptions[] = [];
    const connect = (o: LiveOptions): LiveClient => {
      calls.push(o);
      return { status: () => "connected", lastSeen: () => null, nextDelayMs: () => 500, close: () => undefined };
    };
    const sync = startSync(store, stubClient("2026-12-16T15:00:00.000Z"), { connect });
    await flush();
    const failed = run({ id: "r1", status: "failed", startedAt: "2026-12-16T14:50:00Z", endedAt: "2026-12-16T14:58:00Z" });
    calls[0]!.onRun(failed);
    calls[0]!.onRun(run({ id: "r1", status: "running", startedAt: "2026-12-16T14:50:00Z" }));
    expect(snapshot(store.get()).blocks).toEqual({ failed: 1 });
    await sync.reload(); // the stub answers r1 planned: an older snapshot
    expect(snapshot(store.get()).blocks).toEqual({ failed: 1 });
    sync.stop();
  });

  it("newerRun: rank first, then later endedAt/startedAt, ties take the incoming", () => {
    const planned = run({ id: "x" });
    const running = run({ id: "x", status: "running", startedAt: "2026-12-16T15:00:00Z" });
    const parked = run({ id: "x", status: "parked", startedAt: "2026-12-16T15:05:00Z" });
    const ok = run({ id: "x", status: "succeeded", startedAt: "2026-12-16T15:00:00Z", endedAt: "2026-12-16T15:10:00Z" });
    const cancelledEarlier = run({ id: "x", status: "cancelled", startedAt: "2026-12-16T15:00:00Z", endedAt: "2026-12-16T15:09:00Z" });
    expect(newerRun(planned, running)).toBe(running);
    expect(newerRun(running, planned)).toBe(running);
    expect(newerRun(ok, running)).toBe(ok);
    expect(newerRun(running, parked)).toBe(parked);
    expect(newerRun(parked, running)).toBe(parked);
    expect(newerRun(ok, cancelledEarlier)).toBe(ok);
    const again = { ...planned };
    expect(newerRun(planned, again)).toBe(again);
    expect(mergeRuns([ok, run({ id: "live" })], [planned]).map((r) => [r.id, r.status])).toEqual([["x", "succeeded"], ["live", "planned"]]);
  });
});
