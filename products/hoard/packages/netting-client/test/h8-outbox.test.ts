// @vitest-environment node
// Hrongar's tests for H8: a queued md-save whose base version is stale (412) becomes the conflict copy next to the
// file, once, and is not left rejected. Lydia's files are not edited; this file only uses her helpers.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { conflictCopyName, type OutboxSettled } from "@hoard/netting-client";
import { hits, makeClient, startFake, type Fake } from "./helpers";

let fake: Fake;
beforeAll(async () => {
  fake = await startFake();
});
afterAll(() => fake.close());
beforeEach(() => fake.ctl.reset());

type Listed = { id: string; path: string; etag: string };
const files = async (): Promise<Listed[]> => (await fake.ctl.get("/__fake/files")).files;
const text = async (id: string) => Buffer.from((await fake.ctl.get(`/__fake/files/${id}`)).base64, "base64").toString("utf8");

describe("H8 outbox md-save", () => {
  it("conflictCopyName", () => {
    expect(conflictCopyName("notes.md")).toBe("notes (phone conflict).md");
    expect(conflictCopyName("Plan.MARKDOWN")).toBe("Plan (phone conflict).md");
    expect(conflictCopyName("readme")).toBe("readme (phone conflict).md");
    // r1: no repeated suffix; a taken name moves on to "(phone conflict 2)"
    expect(conflictCopyName("a (phone conflict).md")).toBe("a (phone conflict).md");
    expect(conflictCopyName("a (phone conflict 3).md")).toBe("a (phone conflict).md");
    expect(conflictCopyName("a.md", ["A (Phone Conflict).md"])).toBe("a (phone conflict 2).md");
    expect(conflictCopyName("a.md", ["a (phone conflict).md", "a (phone conflict 2).md"])).toBe("a (phone conflict 3).md");
  });

  it("a conflict copy whose name is taken becomes (phone conflict 2); the existing one is untouched", async () => {
    await fake.ctl.post("/__fake/files", { path: "/Shared/notes/readme (phone conflict).md", mime: "text/markdown", text: "older copy\n" });
    await fake.ctl.post("/__fake/file-edit", { id: "file-1", text: "pc\n" });
    const { client } = makeClient(fake);
    await client.outbox.enqueue("md-save", { fileId: "file-1", body: "phone\n", etag: "etag-1", folder: "/Shared/notes", name: "readme.md" });
    await client.outbox.flush();
    const all = await files();
    const older = all.find((f) => f.path === "/Shared/notes/readme (phone conflict).md")!;
    const copy = all.find((f) => f.path === "/Shared/notes/readme (phone conflict 2).md");
    expect(await text(older.id)).toBe("older copy\n");
    expect(copy && (await text(copy.id))).toBe("phone\n");
  });

  it("coalescing: a newer body replaces the queued md-save (same id, key, base etag); one PUT is sent", async () => {
    const { client } = makeClient(fake);
    const first = await client.outbox.enqueue("md-save", { fileId: "file-1", body: "one\n", etag: "etag-1", folder: "/Shared/notes", name: "readme.md" });
    expect((await client.outbox.queuedMdSave("file-1"))?.id).toBe(first.id);
    expect(await client.outbox.queuedMdSave("file-2")).toBeNull();
    expect(await client.outbox.updateMdSave(first.id, "two\n")).toBe(true);
    const [item] = await client.outbox.list();
    expect(item).toMatchObject({ id: first.id, idempotencyKey: first.idempotencyKey, payload: { etag: "etag-1", body: "two\n" } });
    expect(client.outbox.pendingCount).toBe(1);
    await client.outbox.flush();
    const puts = hits(await fake.ctl.log(), "PUT", /\/jolt\/files\/file-1$/);
    expect(puts.map((p) => p.status)).toEqual([200]);
    expect(await text("file-1")).toBe("two\n");
    expect((await files()).some((f) => f.path.includes("phone conflict"))).toBe(false);
    expect(await client.outbox.updateMdSave(first.id, "three\n")).toBe(false); // gone: the caller saves anew
    expect(await client.outbox.settled(first.id)).toBeNull();
  });

  it("a stale save with folder and name makes one conflict copy; the original keeps the PC's text", async () => {
    const edited = await fake.ctl.post("/__fake/file-edit", { id: "file-1", text: "pc text\n" });
    expect(edited.etag).not.toBe("etag-1");
    const { client } = makeClient(fake);
    const seen: OutboxSettled[] = [];
    client.outbox.onSettled((s) => seen.push(s));
    const item = await client.outbox.enqueue("md-save", { fileId: "file-1", body: "phone text\n", etag: "etag-1", folder: "/Shared/notes", name: "readme.md" });
    expect(await client.outbox.flush()).toMatchObject({ blocked: null, remaining: 0 });
    expect(client.outbox.rejectedCount).toBe(0);
    expect(client.outbox.pendingCount).toBe(0);
    const copy = (await files()).find((f) => f.path === "/Shared/notes/readme (phone conflict).md");
    expect(copy).toBeTruthy();
    expect(await text(copy!.id)).toBe("phone text\n");
    expect(await text("file-1")).toBe("pc text\n");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ outcome: "conflict", item: { id: item.id }, result: { name: "readme (phone conflict).md" } });
  });

  it("a lost answer to the copy is retried with the same key: still one copy", async () => {
    await fake.ctl.post("/__fake/file-edit", { path: "/Shared/notes/readme.md", text: "pc\n" });
    const { client } = makeClient(fake);
    await fake.ctl.drop("POST /api/v1/jolt/files", "after-apply");
    await client.outbox.enqueue("md-save", { fileId: "file-1", body: "phone\n", etag: "etag-1", folder: "/Shared/notes", name: "readme.md" });
    expect((await client.outbox.flush()).blocked).toBe("network");
    expect(client.outbox.pendingCount).toBe(1);
    expect(await client.outbox.flush()).toMatchObject({ blocked: null, remaining: 0 });
    expect((await files()).filter((f) => f.path.includes("(phone conflict)"))).toHaveLength(1);
    expect(hits(await fake.ctl.log(), "POST", /\/jolt\/files$/).length).toBe(2);
  });

  it("a save that lands reports the new etag", async () => {
    const { client } = makeClient(fake);
    const seen: OutboxSettled[] = [];
    client.outbox.onSettled((s) => seen.push(s));
    await client.outbox.enqueue("md-save", { fileId: "file-1", body: "new\n", etag: "etag-1", folder: "/Shared/notes", name: "readme.md" });
    await client.outbox.flush();
    const now = (await files()).find((f) => f.id === "file-1")!;
    expect(seen[0]).toMatchObject({ outcome: "sent", result: { id: "file-1", etag: now.etag } });
  });

  it("wake() ends a backoff sleep and flushes at once", async () => {
    const { client } = makeClient(fake, { clock: { now: () => Date.now(), sleep: () => new Promise<void>(() => undefined) } });
    await fake.ctl.fail("PUT /api/v1/jolt/files/*", 503, 1);
    client.outbox.start();
    await client.outbox.enqueue("md-save", { fileId: "file-1", body: "later\n", etag: "etag-1" });
    for (let i = 0; i < 50 && hits(await fake.ctl.log(), "PUT", /file-1/).length < 1; i++) await new Promise((r) => setTimeout(r, 10));
    expect(client.outbox.pendingCount).toBe(1); // asleep for ever unless woken
    client.outbox.wake();
    for (let i = 0; i < 100 && client.outbox.pendingCount > 0; i++) await new Promise((r) => setTimeout(r, 10));
    expect(client.outbox.pendingCount).toBe(0);
    client.outbox.stop();
  });
});
