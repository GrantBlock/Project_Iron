// @vitest-environment node
// H6 (Coder): a note's photos ride in the same outbox item: uploaded first (resumable, keyed), then the note with
// their ids; onSettled reports the server's FragItem once.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Settled } from "@hoard/netting-client";
import { hits, makeBytes, makeClient, startFake, type Fake } from "./helpers";

let fake: Fake;
beforeAll(async () => {
  fake = await startFake();
});
afterAll(() => fake.close());
beforeEach(() => fake.ctl.reset());

describe("H6 outbox: note with photos", () => {
  it("uploads the photos, posts the note with both ids, settles once with the FragItem", async () => {
    const { client } = makeClient(fake);
    await client.ready;
    const settled: Settled[] = [];
    client.outbox.onSettled((s) => settled.push(s));
    const photos = [
      { name: "a.png", mime: "image/png", data: makeBytes(300, 1) },
      { name: "b.png", mime: "image/png", data: makeBytes(500, 2) },
    ];
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "two photos", photos });
    const r = await client.outbox.flush();
    expect(r).toMatchObject({ sent: 1, remaining: 0 });
    expect(settled).toHaveLength(1);
    expect(settled[0].ok).toBe(true);
    const item = (settled[0] as { result: { attachments: { id: string }[]; body: string } }).result;
    expect(item.body).toBe("two photos");
    expect(item.attachments).toHaveLength(2);
    expect(hits(await fake.ctl.log(), "POST", /\/uploads\/[^/]+\/complete$/)).toHaveLength(2);
    expect(await client.storage.keys("upload/")).toEqual([]); // progress forgotten once confirmed
  });

  it("a refused note settles as rejected", async () => {
    const { client } = makeClient(fake);
    await client.ready;
    const settled: Settled[] = [];
    client.outbox.onSettled((s) => settled.push(s));
    await client.outbox.enqueue("note", { sessionId: "no-such-session", body: "x" });
    await client.outbox.flush();
    expect(settled).toHaveLength(1);
    expect(settled[0]).toMatchObject({ ok: false, rejected: { status: 404 } });
  });
});
