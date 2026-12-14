// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Outbox } from "@hoard/netting-client";
import { hits, makeBytes, makeClient, manualClock, partNumbers, sha256Hex, startFake, type Fake } from "./helpers";

// H2: outbox (notes, uploads, md-saves, clips): idempotency key each, persisted, replayed in order,
// removed only after the server confirms. flush() = one in-order pass; start() = replay loop with backoff.
let fake: Fake;
beforeAll(async () => {
  fake = await startFake();
});
afterAll(() => fake.close());
beforeEach(() => fake.ctl.reset());

const NOTES = "POST /api/v1/frag/sessions/*/notes";
const kinds = async (k: string) => (await fake.ctl.effects()).filter((e) => e.kind === k);

describe("H2 outbox: replay gives one server change", () => {
  it("exports the Outbox class", () => {
    expect(typeof Outbox).toBe("function");
  });

  it("replayed after the response was lost (server applied, connection dropped): one change", async () => {
    const { client } = makeClient(fake);
    await client.ready;
    const item = await client.outbox.enqueue("note", { sessionId: "sess-1", body: "hello" });
    expect(item.idempotencyKey).toMatch(/\S{8,}/);
    await fake.ctl.drop(NOTES, "after-apply", 1);

    const r1 = await client.outbox.flush();
    expect(r1).toMatchObject({ sent: 0, remaining: 1, blocked: "network" });
    expect(await kinds("note")).toHaveLength(1); // the server did apply it
    expect(client.outbox.pendingCount).toBe(1); // ...but the phone cannot know: it stays queued

    const r2 = await client.outbox.flush();
    expect(r2).toMatchObject({ sent: 1, remaining: 0, blocked: null });
    expect(client.outbox.pendingCount).toBe(0);
    const r3 = await client.outbox.flush();
    expect(r3).toMatchObject({ sent: 0, remaining: 0 });

    expect(await kinds("note")).toHaveLength(1);
    const posts = hits(await fake.ctl.log(), "POST", /\/notes$/);
    expect(posts).toHaveLength(2);
    expect(posts[0].headers["idempotency-key"]).toBeTruthy();
    expect(posts[1].headers["idempotency-key"]).toBe(posts[0].headers["idempotency-key"]);
    expect(posts[0].headers["idempotency-key"]).toBe(item.idempotencyKey);
  });

  it("two clients on the same storage (restart, second tab) flushing one after the other: one change", async () => {
    const a = makeClient(fake);
    await a.client.outbox.enqueue("note", { sessionId: "sess-1", body: "once" });
    await fake.ctl.drop(NOTES, "after-apply", 1);
    await a.client.outbox.flush();

    const b = makeClient(fake, { storage: a.storage });
    await b.client.ready;
    expect(b.client.outbox.pendingCount).toBe(1);
    await b.client.outbox.flush();
    expect(b.client.outbox.pendingCount).toBe(0);
    expect(await kinds("note")).toHaveLength(1);
  });

  it("two flushes at the same time on one client: one change", async () => {
    const { client } = makeClient(fake);
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "once" });
    const [x, y] = await Promise.all([client.outbox.flush(), client.outbox.flush()]);
    expect(x.sent + y.sent).toBe(1);
    expect(await kinds("note")).toHaveLength(1);
    expect(client.outbox.pendingCount).toBe(0);
  });

  it("a Markdown save replayed after its response was lost is one change even though its If-Match is now stale", async () => {
    const { client } = makeClient(fake);
    await client.outbox.enqueue("md-save", { fileId: "file-1", body: "# Edited on the phone", etag: "etag-1" });
    await fake.ctl.drop("PUT /api/v1/jolt/files/*", "after-apply", 1);
    await client.outbox.flush();
    expect(await kinds("md-save")).toHaveLength(1);
    const r = await client.outbox.flush();
    expect(r).toMatchObject({ sent: 1, remaining: 0 });
    expect(await kinds("md-save")).toHaveLength(1);
    const puts = hits(await fake.ctl.log(), "PUT", /\/jolt\/files\/file-1$/);
    expect(puts[0].headers["if-match"]).toBe("etag-1");
    expect(puts[1].headers["if-match"]).toBe("etag-1");
  });

  it("a clip replayed after a lost response is one change", async () => {
    const { client } = makeClient(fake);
    await client.outbox.enqueue("clip", { type: "text", body: "copied on the phone" });
    await fake.ctl.drop("POST /api/v1/jolt/clips", "after-apply", 1);
    await client.outbox.flush();
    await client.outbox.flush();
    expect(await kinds("clip")).toHaveLength(1);
  });
});

describe("H2 outbox: persistence, order, removal after confirmation", () => {
  it("is persisted: a new client on the same storage sees the pending items with their keys", async () => {
    const a = makeClient(fake);
    const i1 = await a.client.outbox.enqueue("note", { sessionId: "sess-1", body: "one" });
    const i2 = await a.client.outbox.enqueue("clip", { type: "text", body: "two" });
    const b = makeClient(fake, { storage: a.storage });
    await b.client.ready;
    expect(b.client.outbox.pendingCount).toBe(2);
    const list = await b.client.outbox.list();
    expect(list.map((i) => i.id)).toEqual([i1.id, i2.id]);
    expect(list.map((i) => i.idempotencyKey)).toEqual([i1.idempotencyKey, i2.idempotencyKey]);
    expect(list.map((i) => i.kind)).toEqual(["note", "clip"]);
    expect(list.every((i) => i.state === "pending" && i.attempts === 0)).toBe(true);
  });

  it("keeps an item (attempts + 1) when the network drops or the server answers 5xx; removes it only after a 2xx", async () => {
    const { client } = makeClient(fake);
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "x" });
    await fake.ctl.drop(NOTES, "before", 1);
    await client.outbox.flush();
    expect((await client.outbox.list())[0].attempts).toBe(1);
    await fake.ctl.fail(NOTES, 503, 1);
    await client.outbox.flush();
    const [it2] = await client.outbox.list();
    expect(it2.attempts).toBe(2);
    expect(client.outbox.pendingCount).toBe(1);
    await client.outbox.flush();
    expect(await client.outbox.list()).toEqual([]);
    expect(client.outbox.pendingCount).toBe(0);
  });

  it("sends notes, clips and md-saves in enqueue order", async () => {
    const { client } = makeClient(fake);
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "first" });
    await client.outbox.enqueue("clip", { type: "text", body: "second" });
    await client.outbox.enqueue("md-save", { fileId: "file-1", body: "third", etag: "etag-1" });
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "fourth" });
    const r = await client.outbox.flush();
    expect(r).toMatchObject({ sent: 4, remaining: 0, blocked: null });
    const ef = await fake.ctl.effects();
    expect(ef.map((e) => [e.kind, e.body])).toEqual([
      ["note", "first"],
      ["clip", "second"],
      ["md-save", "third"],
      ["note", "fourth"],
    ]);
  });

  it("a failing item blocks the ones behind it (order is kept)", async () => {
    const { client } = makeClient(fake);
    for (const b of ["a", "b", "c"]) await client.outbox.enqueue("note", { sessionId: "sess-1", body: b });
    await fake.ctl.fail(NOTES, 503, 1);
    const r1 = await client.outbox.flush();
    expect(r1).toMatchObject({ sent: 0, remaining: 3, blocked: "network" });
    expect(hits(await fake.ctl.log(), "POST", /\/notes$/)).toHaveLength(1); // b and c were not tried
    await client.outbox.flush();
    expect((await kinds("note")).map((e) => e.body)).toEqual(["a", "b", "c"]);
  });

  it("an upload item sends the file in parts, then places it in the folder; replay after a lost `complete` resumes and changes once", async () => {
    const { client } = makeClient(fake);
    const data = makeBytes(6 * 1024 * 1024 + 123, 7); // 2 parts
    await client.outbox.enqueue("upload", { name: "photo.jpg", mime: "image/jpeg", data, folder: "/Shared/Photos" });
    await fake.ctl.drop("POST /api/v1/uploads/*/complete", "after-apply", 1);
    const r1 = await client.outbox.flush();
    expect(r1).toMatchObject({ sent: 0, remaining: 1, blocked: "network" });
    const r2 = await client.outbox.flush();
    expect(r2).toMatchObject({ sent: 1, remaining: 0 });

    const log = await fake.ctl.log();
    expect(hits(log, "POST", /\/api\/v1\/uploads$/)).toHaveLength(1); // not restarted
    expect(partNumbers(log)).toEqual([1, 2]); // parts not re-sent
    const ef = await fake.ctl.effects();
    expect(ef.filter((e) => e.kind === "upload")).toHaveLength(1);
    expect(ef.filter((e) => e.kind === "upload-complete")).toHaveLength(1);
    expect(ef.filter((e) => e.kind === "file")).toHaveLength(1);
    const up = await fake.ctl.upload(ef.find((e) => e.kind === "upload")!.id);
    expect(up.complete).toBe(true);
    expect(up.sha256).toBe(sha256Hex(data));
  });
});

describe("H2 outbox: replay on reconnect (start loop)", () => {
  it("replays in order after the network comes back, backing off 1 s then 2 s between passes", async () => {
    const clock = manualClock();
    const { client } = makeClient(fake, { clock });
    for (const b of ["a", "b", "c"]) await client.outbox.enqueue("note", { sessionId: "sess-1", body: b });
    await fake.ctl.drop(NOTES, "before", 2);
    client.outbox.start();
    await clock.release(); // after the first failed pass
    await clock.release(); // after the second
    await client.outbox.idle();
    expect(clock.slept).toEqual([1000, 2000]);
    expect((await kinds("note")).map((e) => e.body)).toEqual(["a", "b", "c"]);
    expect(client.outbox.pendingCount).toBe(0);
    client.outbox.stop();
  });

  it("an item enqueued while started is sent without another call; idle() waits for it", async () => {
    const { client } = makeClient(fake);
    client.outbox.start();
    await client.outbox.idle(); // nothing to do
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "live" });
    await client.outbox.idle();
    expect(await kinds("note")).toHaveLength(1);
    expect(client.outbox.pendingCount).toBe(0);
    client.outbox.stop();
  });

  it("a 401 stops the loop at once: 1 request, no sleep, item kept, revoked fired", async () => {
    const clock = manualClock();
    const { client } = makeClient(fake, { clock });
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "x" });
    await fake.ctl.fail(NOTES, 401, 100);
    client.outbox.start();
    await client.outbox.idle();
    expect(hits(await fake.ctl.log(), "POST", /\/notes$/)).toHaveLength(1);
    expect(clock.slept).toEqual([]);
    expect(client.revoked.value).toBe(true);
    expect(client.outbox.pendingCount).toBe(1);
    client.outbox.stop();
  });

  it("onChange fires when the pending count changes", async () => {
    const { client } = makeClient(fake);
    const counts: number[] = [];
    client.outbox.onChange(() => counts.push(client.outbox.pendingCount));
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "x" });
    await client.outbox.flush();
    expect(counts[0]).toBe(1);
    expect(counts.at(-1)).toBe(0);
  });
});
