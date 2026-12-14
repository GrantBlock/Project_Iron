// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { WatchEvent } from "../src/store";
import { cleanTmps, enc, makeHarness, sleep, type Harness } from "./t3-helpers";

// T3 acceptance (Lydia): the watcher reports external changes and does not echo Distill's own writes.
const open: Harness[] = [];
afterEach(async () => {
  for (const h of open.splice(0)) await h.close();
  cleanTmps();
});

async function watched(kind: "local" | "shared") {
  const h = await makeHarness(kind);
  open.push(h);
  const events: (WatchEvent & { at: number })[] = [];
  const w = h.store.watch((e) => events.push({ ...e, at: Date.now() }));
  await w.ready;
  const waitFor = async (pred: (e: WatchEvent) => boolean, ms: number) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (events.some(pred)) return Date.now() - t0;
      await sleep(20);
    }
    return null;
  };
  return { h, events, waitFor };
}

describe("local watcher", () => {
  it("sees an external create, change and delete within 1 s", async () => {
    const { h, events, waitFor } = await watched("local");
    h.seed("Ext.md", "one");
    expect(await waitFor((e) => e.path === "Ext.md" && (e.type === "create" || e.type === "change"), 1000)).not.toBeNull();
    events.length = 0;
    h.seed("Ext.md", "two");
    const t = await waitFor((e) => e.path === "Ext.md" && e.type === "change", 1000);
    expect(t).not.toBeNull();
    events.length = 0;
    (await import("node:fs")).rmSync(`${h.dir}/Ext.md`);
    expect(await waitFor((e) => e.path === "Ext.md" && e.type === "delete", 1000)).not.toBeNull();
  });

  it("does not report Distill's own writes (create, write, move, delete), but still sees the next external edit", async () => {
    const { h, events, waitFor } = await watched("local");
    const c = await h.store.create("Own.md", enc("a"));
    await h.store.write("Own.md", enc("b"), { baseRev: c.rev });
    await h.store.move("Own.md", "Moved.md");
    await h.store.delete("Moved.md");
    await sleep(600); // longer than the debounce (50 ms in the harness) and any fs.watch delay
    expect(events.filter((e) => !e.path.startsWith(".distill/"))).toEqual([]);
    h.seed("Ext.md", "x");
    expect(await waitFor((e) => e.path === "Ext.md", 1000)).not.toBeNull();
  });

  it("never reports .obsidian/ or .distill/ paths", async () => {
    const { h, events } = await watched("local");
    h.seed(".obsidian/workspace.json", "{}");
    h.seed(".distill/library.json", "{}");
    h.seed("Vis.md", "x");
    await sleep(500);
    expect(events.map((e) => e.path)).toEqual(["Vis.md"]);
  });

  it("never reports .Obsidian/ or .OBSIDIAN/ paths (any letter case)", async () => {
    const { h, events } = await watched("local");
    h.seed(".Obsidian/workspace.json", "{}");
    h.seed(".OBSIDIAN/workspace.json", "{}");
    h.seed("Vis.md", "x");
    await sleep(500);
    expect(events.map((e) => e.path)).toEqual(["Vis.md"]);
  });

  it("Distill's own move of a note with a .assets/ folder produces no event", async () => {
    const { h, events } = await watched("local");
    await h.store.create("a.md", enc("a"));
    await h.store.create("a.assets/p.png", enc("PNG"));
    await sleep(800);
    events.length = 0;
    await h.store.move("a.md", "b.md");
    await sleep(1500);
    expect(events.filter((e) => !e.path.startsWith(".distill/"))).toEqual([]);
  });

  it("Distill's own delete of a note with a .assets/ folder produces no event", async () => {
    const { h, events } = await watched("local");
    await h.store.create("a.md", enc("a"));
    await h.store.create("a.assets/p.png", enc("PNG"));
    await sleep(800);
    events.length = 0;
    await h.store.delete("a.md");
    await sleep(1500);
    expect(events.filter((e) => !e.path.startsWith(".distill/"))).toEqual([]);
  });

  it("an external edit of a file that existed before watch() is reported as change, not create", async () => {
    const h = await makeHarness("local");
    open.push(h);
    h.seed("Pre.md", "before");
    const events: WatchEvent[] = [];
    const w = h.store.watch((e) => events.push(e));
    await w.ready;
    h.seed("Pre.md", "after, written by another program");
    const t0 = Date.now();
    while (Date.now() - t0 < 1500 && !events.some((e) => e.path === "Pre.md")) await sleep(20);
    const mine = events.filter((e) => e.path === "Pre.md");
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.map((e) => e.type)).toEqual(mine.map(() => "change"));
  });

  it("close() stops events", async () => {
    const h = await makeHarness("local");
    open.push(h);
    const events: WatchEvent[] = [];
    const w = h.store.watch((e) => events.push(e));
    await w.ready;
    w.close();
    h.seed("After.md", "x");
    await sleep(400);
    expect(events).toEqual([]);
  });
});

describe("shared change feed", () => {
  it("sees another PC's edit within 5 s, and not our own write", async () => {
    const { h, events, waitFor } = await watched("shared");
    const c = await h.store.create("Mine.md", enc("a"));
    await h.store.write("Mine.md", enc("b"), { baseRev: c.rev });
    await sleep(500);
    expect(events).toEqual([]);
    h.seed("Theirs.md", "from pc-2"); // fake.seed emits a change like another PC would
    expect(await waitFor((e) => e.path === "Theirs.md", 5000)).not.toBeNull();
    expect(events.find((e) => e.path === "Theirs.md")!.type).toMatch(/create|change/);
  });

  it("never reports .Obsidian/ paths (any letter case)", async () => {
    const { h, events, waitFor } = await watched("shared");
    h.seed(".Obsidian/workspace.json", "{}");
    h.seed(".OBSIDIAN/workspace.json", "{}");
    h.seed("Vis.md", "x");
    expect(await waitFor((e) => e.path === "Vis.md", 5000)).not.toBeNull();
    await sleep(500);
    expect(events.map((e) => e.path)).toEqual(["Vis.md"]);
  });

  it("after offline and back, edits made meanwhile arrive (resume from the last cursor)", async () => {
    const { h, waitFor } = await watched("shared");
    h.fake!.setOffline(true);
    await sleep(200);
    h.fake!.externalWrite("Shared/Plant/While away.md", "x");
    h.fake!.setOffline(false);
    expect(await waitFor((e) => e.path === "While away.md", 5000)).not.toBeNull();
  });
});
