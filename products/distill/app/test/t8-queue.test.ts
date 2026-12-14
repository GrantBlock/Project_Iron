// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as fs from "node:fs";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createQueue } from "../src/sync/queue";

// T8 acceptance (Lydia, before the code): the per-PC offline write queue (`<userData>/queue/`, one JSON file per QueuedWrite).
// Contract: test/T8-CONTRACT.md "src/sync/queue.ts". The kill-mid-drain behaviour is in t8-sync-ipc.test.ts and the Electron spec.
let dir: string;
let n = 0;
const mk = (clock = () => new Date("2026-12-14T10:00:00.000Z")) => createQueue({ fs, dir, now: clock, makeId: () => `q${String(++n).padStart(3, "0")}` });
beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), "distill-t8-queue-")), "queue");
  n = 0;
});
afterEach(() => rmSync(join(dir, ".."), { recursive: true, force: true }));

describe("T8 write queue", () => {
  it("add is durable: when it resolves, a JSON file with exactly the QueuedWrite is on disk, no temp file left", async () => {
    const q = mk();
    const w = await q.add({ path: "Shared/Plant/A.md", baseRev: "r1", body: "# A\n\nedited\n" });
    expect(w).toEqual({ id: "q001", path: "Shared/Plant/A.md", baseRev: "r1", body: "# A\n\nedited\n", queuedAt: "2026-12-14T10:00:00.000Z", attempts: 0 });
    expect(readdirSync(dir)).toEqual(["q001.json"]);
    expect(JSON.parse(readFileSync(join(dir, "q001.json"), "utf8"))).toEqual(w);
  });

  it("body is kept exactly: CRLF, unicode, a missing final newline, an empty body", async () => {
    const q = mk();
    const bodies = ["a\r\nb\r\n", "Größe ½ in — 24 V ✓", "no newline at the end", ""];
    for (const [i, body] of bodies.entries()) await q.add({ path: `Shared/Plant/N${i}.md`, baseRev: "r", body });
    const again = mk();
    expect((await again.list()).map((w) => w.body)).toEqual(bodies);
  });

  it("list is in the order the notes were first queued (ascending id), and a new queue object over the same folder sees the same entries (a restart)", async () => {
    const q = mk();
    await q.add({ path: "Shared/Plant/B.md", baseRev: "r2", body: "b" });
    await q.add({ path: "Shared/Plant/A.md", baseRev: "r1", body: "a" });
    await q.add({ path: "Shared/Plant/C.md", baseRev: "r3", body: "c" });
    const after = createQueue({ fs, dir });
    expect((await after.list()).map((w) => w.path)).toEqual(["Shared/Plant/B.md", "Shared/Plant/A.md", "Shared/Plant/C.md"]);
  });

  it("a second add for a path already queued replaces the body and keeps the id, the base revision, the queued time and the place in line", async () => {
    let t = Date.parse("2026-12-14T10:00:00.000Z");
    const q = mk(() => new Date((t += 1000)));
    const first = await q.add({ path: "Shared/Plant/A.md", baseRev: "r1", body: "one" });
    await q.add({ path: "Shared/Plant/B.md", baseRev: "r2", body: "b" });
    const again = await q.add({ path: "Shared/Plant/A.md", baseRev: "r1-ignored", body: "two" });
    expect(again).toEqual({ ...first, body: "two" });
    expect(await q.list()).toHaveLength(2);
    expect((await q.list()).map((w) => [w.path, w.body])).toEqual([["Shared/Plant/A.md", "two"], ["Shared/Plant/B.md", "b"]]);
    expect(readdirSync(dir).sort()).toEqual(["q001.json", "q002.json"]);
    expect(await q.get("Shared/Plant/A.md")).toEqual(again);
    expect(await q.get("Shared/Plant/Z.md")).toBeNull();
  });

  it("remove drops the entry and its file; removing it again is not an error", async () => {
    const q = mk();
    const a = await q.add({ path: "Shared/Plant/A.md", baseRev: "r1", body: "a" });
    await q.add({ path: "Shared/Plant/B.md", baseRev: "r2", body: "b" });
    await q.remove(a.id);
    await q.remove(a.id);
    expect((await q.list()).map((w) => w.path)).toEqual(["Shared/Plant/B.md"]);
    expect(readdirSync(dir)).toEqual(["q002.json"]);
  });

  it("bumpAttempts counts a try and survives a restart", async () => {
    const q = mk();
    const a = await q.add({ path: "Shared/Plant/A.md", baseRev: "r1", body: "a" });
    await q.bumpAttempts(a.id);
    await q.bumpAttempts(a.id);
    expect((await createQueue({ fs, dir }).list())[0]).toMatchObject({ id: a.id, attempts: 2, body: "a", baseRev: "r1" });
  });

  it("a damaged or foreign file in the folder is ignored (never thrown on, never deleted): torn JSON, wrong shape, a temp file", async () => {
    const q = mk();
    await q.add({ path: "Shared/Plant/A.md", baseRev: "r1", body: "a" });
    writeFileSync(join(dir, "torn.json"), '{"id": "x", "path": "Shared/Plant/T.md", "bas');
    writeFileSync(join(dir, "shape.json"), JSON.stringify({ id: "y", path: 3 }));
    writeFileSync(join(dir, "q777.json.tmp"), JSON.stringify({ id: "q777", path: "Shared/Plant/Tmp.md", baseRev: "r", body: "t", queuedAt: "2026-12-14T10:00:00.000Z", attempts: 0 }));
    expect((await createQueue({ fs, dir }).list()).map((w) => w.path)).toEqual(["Shared/Plant/A.md"]);
    expect(readdirSync(dir).sort()).toEqual(["q001.json", "q777.json.tmp", "shape.json", "torn.json"]);
  });

  it("a missing folder is an empty queue, and the first add makes it", async () => {
    const q = mk();
    expect(await q.list()).toEqual([]);
    await q.add({ path: "Shared/Plant/A.md", baseRev: "r1", body: "a" });
    expect(readdirSync(dir)).toEqual(["q001.json"]);
  });

  it("the default ids sort in the order they were made (a ULID per entry), within one millisecond too", async () => {
    const q = createQueue({ fs, dir, now: () => new Date("2026-12-14T10:00:00.000Z") });
    const paths = Array.from({ length: 12 }, (_, i) => `Shared/Plant/N${i}.md`);
    for (const p of paths) await q.add({ path: p, baseRev: "r", body: p });
    expect((await q.list()).map((w) => w.path)).toEqual(paths);
    expect(new Set((await q.list()).map((w) => w.id)).size).toBe(12);
  });
});
