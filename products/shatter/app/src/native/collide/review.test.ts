// @vitest-environment node
// T4 review round 1 (Hrongar): the watcher's failure handling, restarts, symbolic links and the export.png wait, on a
// real temp folder with fs.watch replaced by nothing (the rescan finds every change) and Vitest's fake timers.
import * as nodeFs from "node:fs";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCollideWatcher, EXPORT_WAIT_DEBOUNCES, PERMANENT_STATUSES, SEEN_FILE, type CollideItem } from "./index";

const ANNOTATIONS = JSON.stringify({ version: 1, callouts: [] });
const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

let root: string;
let collide: string;
let seenFile: string;
const live: { stop(): void }[] = [];
const fs = { ...nodeFs, watch: () => ({ close: () => undefined }) } as never;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-t4-review-")));
  collide = path.join(root, "Collide");
  nodeFs.mkdirSync(collide);
  seenFile = path.join(root, "userData", SEEN_FILE);
});
afterEach(() => {
  for (const w of live.splice(0)) w.stop();
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

function watcher(send: (item: CollideItem) => Promise<void> | void) {
  const w = createCollideWatcher({ fs, path, folders: [collide], seenFile, send, debounceMs: 500, rescanMs: 1000 });
  live.push(w);
  w.start();
  return w;
}

const refused = (status: number) => Object.assign(new Error(`refused ${status}`), { status });
const seen = () => JSON.parse(nodeFs.readFileSync(seenFile, "utf8")) as { items: Record<string, string>; failed: Record<string, string> };

describe("T4 review: a refused send", () => {
  it("a permanent refusal (400, 413, 422) is not sent again, even after a restart; a changed version is", async () => {
    expect(PERMANENT_STATUSES).toEqual([400, 413, 422]);
    const calls: string[] = [];
    const first = watcher((item) => {
      calls.push(item.name);
      return Promise.reject(refused(422));
    });
    nodeFs.writeFileSync(path.join(collide, "notes.md"), "# one");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls).toEqual(["notes.md"]);
    expect(seen().failed[path.join(collide, "notes.md")]).toBeTruthy();
    expect(seen().items[path.join(collide, "notes.md")]).toBeUndefined();

    first.stop();
    watcher((item) => void calls.push(item.name));
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual(["notes.md"]);

    nodeFs.writeFileSync(path.join(collide, "notes.md"), "# one, changed");
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual(["notes.md", "notes.md"]);
    expect(seen().failed).toEqual({});
  });

  it("a transient failure is retried with a growing wait, not every rescan, and then sent", async () => {
    let fail = true;
    const at: number[] = [];
    const sent: string[] = [];
    watcher((item) => {
      at.push(Date.now());
      if (fail) return Promise.reject(refused(503));
      sent.push(item.name);
    });
    const t0 = Date.now();
    nodeFs.writeFileSync(path.join(collide, "notes.md"), "# one");
    await vi.advanceTimersByTimeAsync(30_000);
    // Rescans every 1 s would have tried ~30 times; the waits 1, 2, 4, 8, 16 s allow about five.
    expect(at.length).toBeGreaterThanOrEqual(4);
    expect(at.length).toBeLessThanOrEqual(6);
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThan(gaps[i - 1]);
    expect(at[0] - t0).toBeLessThan(2000);
    fail = false;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(sent).toEqual(["notes.md"]);
  });
});

describe("T4 review: restart", () => {
  it("a stopped watcher's late failure never overwrites the next watcher's seen-index", async () => {
    let rejectOld: (e: unknown) => void = () => undefined;
    const old = watcher(() => new Promise<void>((_, reject) => (rejectOld = reject)));
    nodeFs.writeFileSync(path.join(collide, "a.md"), "# a");
    await vi.advanceTimersByTimeAsync(1500);
    old.stop(); // Settings → Collide folders saved: the service starts a new watcher

    const sent: string[] = [];
    watcher((item) => void sent.push(item.name));
    nodeFs.writeFileSync(path.join(collide, "b.md"), "# b");
    await vi.advanceTimersByTimeAsync(2500);
    expect(sent).toEqual(["b.md"]);
    const before = nodeFs.readFileSync(seenFile, "utf8");

    rejectOld(new Error("host offline"));
    await vi.advanceTimersByTimeAsync(10);
    expect(nodeFs.readFileSync(seenFile, "utf8")).toBe(before);
    expect(Object.keys(seen().items)).toContain(path.join(collide, "b.md"));
  });
});

describe("T4 review: symbolic links", () => {
  it("a linked .md, markup folder or source.png in a Collide folder is skipped, never read", async () => {
    const outside = path.join(root, "outside");
    nodeFs.mkdirSync(path.join(outside, "markup"), { recursive: true });
    nodeFs.writeFileSync(path.join(outside, "secret.md"), "# outside");
    nodeFs.writeFileSync(path.join(outside, "markup", "source.png"), PNG);
    nodeFs.writeFileSync(path.join(outside, "markup", "annotations.json"), ANNOTATIONS);
    const sent: CollideItem[] = [];
    watcher((item) => void sent.push(item));
    nodeFs.symlinkSync(path.join(outside, "secret.md"), path.join(collide, "linked.md"));
    nodeFs.symlinkSync(path.join(outside, "markup"), path.join(collide, "linked-markup"), "dir");
    const half = path.join(collide, "half-linked");
    nodeFs.mkdirSync(half);
    nodeFs.symlinkSync(path.join(outside, "markup", "source.png"), path.join(half, "source.png"));
    nodeFs.writeFileSync(path.join(half, "annotations.json"), ANNOTATIONS);
    nodeFs.writeFileSync(path.join(collide, "real.md"), "# real");
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent.map((s) => s.name)).toEqual(["real.md"]);
  });
});

describe("T4 review: export.png", () => {
  const writeSnip = (name: string) => {
    const dir = path.join(collide, name);
    nodeFs.mkdirSync(dir);
    nodeFs.writeFileSync(path.join(dir, "source.png"), PNG);
    nodeFs.writeFileSync(path.join(dir, "annotations.json"), ANNOTATIONS);
    return dir;
  };

  it("a snip waits for an export.png that lands after the debounce: one clip, with it", async () => {
    expect(EXPORT_WAIT_DEBOUNCES).toBe(2);
    const sent: CollideItem[] = [];
    watcher((item) => void sent.push(item));
    await vi.advanceTimersByTimeAsync(1000); // the rescan runs at 1000, 2000, …
    const dir = writeSnip("late-export");
    await vi.advanceTimersByTimeAsync(1600); // seen at 2000, quiet at 2500
    expect(sent).toEqual([]);
    nodeFs.writeFileSync(path.join(dir, "export.png"), PNG);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent.map((s) => s.files.map((f) => f.name))).toEqual([["source.png", "annotations.json", "export.png"]]);
  });

  it("a snip that never gets an export.png is sent without it after the bounded wait", async () => {
    const sent: CollideItem[] = [];
    watcher((item) => void sent.push(item));
    await vi.advanceTimersByTimeAsync(1000);
    writeSnip("no-export");
    await vi.advanceTimersByTimeAsync(1000 + 500 * EXPORT_WAIT_DEBOUNCES - 1);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent.map((s) => s.files.map((f) => f.name))).toEqual([["source.png", "annotations.json"]]);
  });
});
