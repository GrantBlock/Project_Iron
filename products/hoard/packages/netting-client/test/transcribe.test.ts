// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { job, transcribe, transcribeKey, uploadPath, type Settled } from "@hoard/netting-client";
import { hits, makeBytes, makeClient, startFake, type Fake } from "./helpers";

// H11 (Coder): a note with an audio clip queues one `transcribe` outbox item after the note is stored; it is replayed
// with its own key, so Netting starts one job, also after a dropped answer or a second client on the same storage.
let fake: Fake;
beforeAll(async () => {
  fake = await startFake();
});
afterAll(() => fake.close());
beforeEach(async () => {
  await fake.ctl.reset();
  await fake.ctl.post("/__fake/transcribe", { hold: true });
});

const jobs = async () => (await fake.ctl.get("/__fake/transcribe")).jobs as { id: string; path: string; idempotencyKey: string; state: string }[];
const clip = () => ({ name: "note-20261214-090000.webm", mime: "audio/webm;codecs=opus", data: makeBytes(2048, 7) });

describe("H11 outbox: note with audio, then one transcription", () => {
  it("uploads, posts the note, then POST /transcribe { path } with the item's key, in that order, once", async () => {
    const { client } = makeClient(fake);
    await client.ready;
    const settled: Settled[] = [];
    client.outbox.onSettled((s) => settled.push(s));
    const note = await client.outbox.enqueue("note", { sessionId: "sess-1", body: "", photos: [clip()], transcribe: [0] });
    await client.outbox.flush();
    expect(client.outbox.pendingCount).toBe(1); // the transcription was queued behind the note
    await client.outbox.flush();
    expect(client.outbox.pendingCount).toBe(0);
    const log = await fake.ctl.log();
    const iComplete = log.findIndex((e) => e.method === "POST" && /\/complete$/.test(e.url));
    const iNote = log.findIndex((e) => e.method === "POST" && /\/notes$/.test(e.url));
    const tr = hits(log, "POST", /\/transcribe$/);
    expect(tr).toHaveLength(1);
    expect(iNote).toBeGreaterThan(iComplete);
    expect(log.indexOf(tr[0])).toBeGreaterThan(iNote);
    expect(tr[0].headers["idempotency-key"]).toBe(transcribeKey(note.idempotencyKey, 0));
    const j = await jobs();
    expect(j).toHaveLength(1);
    const upId = (await fake.ctl.effects()).find((e) => e.kind === "upload-complete")!.id;
    expect(j[0].path).toBe(uploadPath(upId, clip().name));
    expect(settled.map((s) => s.item.kind)).toEqual(["note", "transcribe"]);
    const last = settled[1];
    expect(last.ok && (last.result as { jobId: string }).jobId).toBe(j[0].id);
  });

  it("a lost answer to POST /transcribe is replayed with the same key: one job", async () => {
    const { client } = makeClient(fake);
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "x", photos: [clip()], transcribe: [0] });
    await client.outbox.flush();
    await fake.ctl.drop("POST /api/v1/transcribe", "after-apply", 1);
    expect((await client.outbox.flush()).blocked).toBe("network");
    await client.outbox.flush();
    expect(client.outbox.pendingCount).toBe(0);
    expect(await jobs()).toHaveLength(1);
    expect(hits(await fake.ctl.log(), "POST", /\/transcribe$/)).toHaveLength(2);
  });

  it("a note without `transcribe` queues nothing more", async () => {
    const { client } = makeClient(fake);
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "", photos: [clip()] });
    await client.outbox.flush();
    expect(client.outbox.pendingCount).toBe(0);
    expect(await jobs()).toHaveLength(0);
  });

  it("transcribe() queues or sends at once; job() reads the state; the fake finishes held jobs with transcript.done", async () => {
    const { client } = makeClient(fake);
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "", photos: [clip()] });
    await client.outbox.flush();
    const upId = (await fake.ctl.effects()).find((e) => e.kind === "upload-complete")!.id;
    const path = uploadPath(upId, clip().name);
    const r = await transcribe(client, path, { now: true, idempotencyKey: "k-1" });
    const again = await transcribe(client, path, { now: true, idempotencyKey: "k-1" });
    expect(again.jobId).toBe(r.jobId);
    expect(await jobs()).toHaveLength(1);
    expect((await job(client, r.jobId)).state).toBe("queued");
    await fake.ctl.post("/__fake/transcribe/finish", { text: "hello" });
    const done = await job(client, r.jobId);
    expect(done.state).toBe("done");
    expect(done.transcriptPath).toBe(`/Shared/Hoard/Transcripts/${clip().name}.txt`);
    const queued = await transcribe(client, path);
    expect(queued.kind).toBe("transcribe");
    await expect(job(client, "nope")).rejects.toMatchObject({ status: 404 });
  });

  it("POST /transcribe for a path that is no upload is refused (404), and the item is rejected, not retried", async () => {
    const { client } = makeClient(fake);
    await transcribe(client, "/Frag/uploads/up-x/none.webm");
    await client.outbox.flush();
    expect(client.outbox.pendingCount).toBe(0);
    expect(client.outbox.rejectedCount).toBe(1);
    expect(await jobs()).toHaveLength(0);
  });
});
