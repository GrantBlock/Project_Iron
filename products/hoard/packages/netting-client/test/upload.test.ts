// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { uploadFile } from "@hoard/netting-client";
import { hits, makeBytes, makeClient, partNumbers, sha256Hex, startFake, type Fake } from "./helpers";

// H2: resumable uploads. POST /uploads -> PUT /uploads/{id}/parts/{n} (5 MB parts, n from 1) -> POST /uploads/{id}/complete { sha256 }.
let fake: Fake;
beforeAll(async () => {
  fake = await startFake();
});
afterAll(() => fake.close());
beforeEach(() => fake.ctl.reset());

const MB = 1024 * 1024;
const PART3 = "PUT /api/v1/uploads/*/parts/3";
const file = (data: Uint8Array) => ({ name: "big.bin", mime: "application/octet-stream", data });

describe("H2 uploads", () => {
  it("a 20 MB upload goes in four 5 MB parts and the server's SHA-256 matches", async () => {
    const data = makeBytes(20 * MB, 3);
    const { client } = makeClient(fake, { retries: 3 });
    const done = await uploadFile(client, file(data));
    expect(done).toMatchObject({ size: 20 * MB, sha256: sha256Hex(data) });
    const log = await fake.ctl.log();
    expect(partNumbers(log)).toEqual([1, 2, 3, 4]);
    const up = await fake.ctl.upload(done.uploadId);
    expect(up).toMatchObject({ size: 20 * MB, parts: [1, 2, 3, 4], complete: true, sha256: sha256Hex(data) });
    const complete = hits(log, "POST", /\/complete$/);
    expect(complete).toHaveLength(1);
    expect(complete[0].headers["idempotency-key"]).toBeTruthy();
    expect(hits(log, "POST", /\/api\/v1\/uploads$/)[0].headers["idempotency-key"]).toBeTruthy();
  });

  it("survives a connection dropped in the middle of part 3: resumes from the last confirmed part", async () => {
    const data = makeBytes(20 * MB, 5);
    await fake.ctl.drop(PART3, "mid-body", 1);
    const { client } = makeClient(fake, { retries: 3 });
    const done = await uploadFile(client, file(data));

    const log = await fake.ctl.log();
    expect(partNumbers(log)).toEqual([1, 2, 3, 3, 4]); // parts 1 and 2 were not sent again
    expect(hits(log, "POST", /\/api\/v1\/uploads$/)).toHaveLength(1);
    expect(hits(log, "POST", /\/complete$/)).toHaveLength(1);
    const up = await fake.ctl.upload(done.uploadId);
    expect(up.complete).toBe(true);
    expect(up.sha256).toBe(sha256Hex(data));
    expect(done.sha256).toBe(sha256Hex(data));
  });

  it("with a `key`, a later call resumes after the first one gave up (no new upload, confirmed parts kept)", async () => {
    const data = makeBytes(20 * MB, 9);
    await fake.ctl.drop(PART3, "mid-body", 1);
    const { client, storage } = makeClient(fake, { retries: 3 });
    await expect(uploadFile(client, file(data), { key: "photo-1", retries: 0 })).rejects.toMatchObject({ code: "network_error" });

    // A new client on the same storage (the app restarted) carries on.
    const again = makeClient(fake, { storage, retries: 3 });
    const progress: Array<{ confirmed: number; total: number }> = [];
    const done = await uploadFile(again.client, file(data), { key: "photo-1", onProgress: (p: { confirmed: number; total: number }) => progress.push(p) });
    const log = await fake.ctl.log();
    expect(partNumbers(log)).toEqual([1, 2, 3, 3, 4]);
    expect(hits(log, "POST", /\/api\/v1\/uploads$/)).toHaveLength(1);
    expect((await fake.ctl.upload(done.uploadId)).sha256).toBe(sha256Hex(data));
    expect(progress.at(-1)).toEqual({ confirmed: 4, total: 4 });
  });

  it("a lost response to POST /uploads (server created it) does not create a second upload", async () => {
    await fake.ctl.drop("POST /api/v1/uploads", "after-apply", 1);
    const { client } = makeClient(fake, { retries: 3 });
    await uploadFile(client, file(makeBytes(300_000, 2)));
    const ef = await fake.ctl.effects();
    expect(ef.filter((e) => e.kind === "upload")).toHaveLength(1);
    expect(ef.filter((e) => e.kind === "upload-complete")).toHaveLength(1);
  });

  it("a lost response to `complete` is replayed with the same key: one completion", async () => {
    await fake.ctl.drop("POST /api/v1/uploads/*/complete", "after-apply", 1);
    const { client } = makeClient(fake, { retries: 3 });
    const data = makeBytes(300_000, 4);
    const done = await uploadFile(client, file(data));
    const ef = await fake.ctl.effects();
    expect(ef.filter((e) => e.kind === "upload-complete")).toHaveLength(1);
    expect((await fake.ctl.upload(done.uploadId)).sha256).toBe(sha256Hex(data));
  });

  it("a 401 on a part is not retried and the upload stops", async () => {
    await fake.ctl.fail("PUT /api/v1/uploads/*/parts/*", 401, 100);
    const { client } = makeClient(fake, { retries: 5 });
    await expect(uploadFile(client, file(makeBytes(300_000, 1)))).rejects.toMatchObject({ status: 401 });
    expect(hits(await fake.ctl.log(), "PUT", /\/parts\/\d+$/)).toHaveLength(1);
    expect(client.revoked.value).toBe(true);
  });

  it("an empty-sized file is refused before any request", async () => {
    const { client } = makeClient(fake);
    await expect(uploadFile(client, file(new Uint8Array(0)))).rejects.toBeTruthy();
    expect((await fake.ctl.log()).length).toBe(0);
  });
});
