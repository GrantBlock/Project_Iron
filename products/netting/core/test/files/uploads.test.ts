// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { startFilesEnv, closeAll, member, sha, PART, Item, Upload, type FEnv } from "./helpers";

afterEach(closeAll);

/** 2 full parts + a 100-byte tail, deterministic synthetic bytes. */
function blob(): Buffer {
  const b = Buffer.alloc(PART * 2 + 100);
  for (let i = 0; i < b.length; i++) b[i] = (i * 31 + (i >> 8)) & 0xff;
  return b;
}
const parts = (b: Buffer) => [b.subarray(0, PART), b.subarray(PART, PART * 2), b.subarray(PART * 2)];
const open = (env: FEnv, token: string, b: Buffer, o: Record<string, unknown> = {}, key: string = randomUUID()) =>
  env.req("POST", "/uploads", { token, headers: { "idempotency-key": key }, json: { targetPath: "big/[model-1].bin", size: b.length, sha256: sha(b), ...o } });
const sendPart = (env: FEnv, token: string, id: string, n: number, data: Buffer) => env.req("PUT", `/uploads/${id}/parts/${n}`, { token, data });
const complete = (env: FEnv, token: string, id: string, hash: string) => env.req("POST", `/uploads/${id}/complete`, { token, json: { sha256: hash } });

describe("uploads: 5 MB parts, resume, SHA-256 - SPEC 2.5, 3.2", () => {
  it("POST /uploads -> 201 Upload: partSize 5242880, partsDone 0, state open; same Idempotency-Key gives the same upload", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const b = blob(), key = randomUUID();
    const r = await open(env, m.token, b, {}, key);
    expect(r.status).toBe(201);
    expect(Upload.parse(r.body)).toMatchObject({ userId: m.userId, targetPath: "big/[model-1].bin", size: b.length, sha256: sha(b), partSize: 5242880, partsDone: 0, state: "open" });
    const again = await open(env, m.token, b, {}, key);
    expect(again.body.id).toBe(r.body.id);
  });
  it("happy path: parts 1..3 (1-based), partsDone counts up, complete with the right sha256 -> Item with the same bytes (Range read of the tail checks them)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const b = blob(), [p1, p2, p3] = parts(b);
    const u = (await open(env, m.token, b)).body;
    const s1 = await sendPart(env, m.token, u.id, 1, p1);
    expect(s1.status).toBe(200); expect(Upload.parse(s1.body).partsDone).toBe(1);
    expect((await sendPart(env, m.token, u.id, 2, p2)).body.partsDone).toBe(2);
    expect((await sendPart(env, m.token, u.id, 3, p3)).body.partsDone).toBe(3);
    const c = await complete(env, m.token, u.id, sha(b));
    expect([200, 201]).toContain(c.status);
    expect(Item.parse(c.body)).toMatchObject({ path: "big/[model-1].bin", size: b.length, sha256: sha(b), kind: "file", version: 1 });
    const tail = await env.req("GET", `/files/${c.body.id}`, { token: m.token, headers: { range: `bytes=${PART * 2 - 5}-${PART * 2 + 4}` } });
    expect(tail.status).toBe(206);
    expect(Buffer.compare(tail.raw, b.subarray(PART * 2 - 5, PART * 2 + 5))).toBe(0);
    expect((await env.req("GET", "/files/by-path?path=big%2F%5Bmodel-1%5D.bin", { token: m.token })).status).toBe(200);
  });
  it("resume: with part 2 missing, complete is 409 { code: 'missing_parts', missing: [2] } (A) and creates nothing; sending part 2 and completing again works; re-sending a part is idempotent", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const b = blob(), [p1, p2, p3] = parts(b);
    const u = (await open(env, m.token, b)).body;
    await sendPart(env, m.token, u.id, 1, p1); await sendPart(env, m.token, u.id, 3, p3);
    const c1 = await complete(env, m.token, u.id, sha(b));
    expect(c1.status).toBe(409);
    expect(c1.body.code).toBe("missing_parts");
    expect(c1.body.missing).toEqual([2]);
    expect((await env.req("GET", "/files/by-path?path=big%2F%5Bmodel-1%5D.bin", { token: m.token })).status).toBe(404);
    const re = await sendPart(env, m.token, u.id, 1, p1);
    expect(re.status).toBe(200); expect(re.body.partsDone).toBe(2);
    expect((await sendPart(env, m.token, u.id, 2, p2)).body.partsDone).toBe(3);
    expect([200, 201]).toContain((await complete(env, m.token, u.id, sha(b))).status);
  });
  it("SHA-256 mismatch at completion: 400 { code: 'sha_mismatch' } (A), no item created; the upload stays open and the right hash then completes (A)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const b = blob(), ps = parts(b);
    const u = (await open(env, m.token, b)).body;
    for (let i = 0; i < 3; i++) await sendPart(env, m.token, u.id, i + 1, ps[i]);
    const bad = await complete(env, m.token, u.id, sha("something else"));
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("sha_mismatch");
    expect((await env.req("GET", "/files/by-path?path=big%2F%5Bmodel-1%5D.bin", { token: m.token })).status).toBe(404);
    expect([200, 201]).toContain((await complete(env, m.token, u.id, sha(b))).status);
  });
  it("corrupt bytes: the hash given at completion matches the declared one but not the data -> 400", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const b = blob(), ps = parts(b);
    const u = (await open(env, m.token, b)).body;
    const flipped = Buffer.from(ps[0]); flipped[10] ^= 0xff;
    await sendPart(env, m.token, u.id, 1, flipped); await sendPart(env, m.token, u.id, 2, ps[1]); await sendPart(env, m.token, u.id, 3, ps[2]);
    expect((await complete(env, m.token, u.id, sha(b))).status).toBe(400);
  });
  it("bad parts: wrong size for a non-last part, part 0, part past the end -> 400; part over 5 MiB -> 400 or 413; unknown upload -> 404", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const b = blob();
    const u = (await open(env, m.token, b)).body;
    expect((await sendPart(env, m.token, u.id, 1, Buffer.alloc(1000))).status).toBe(400);
    expect((await sendPart(env, m.token, u.id, 0, Buffer.alloc(PART))).status).toBe(400);
    expect((await sendPart(env, m.token, u.id, 4, Buffer.alloc(10))).status).toBe(400);
    expect([400, 413]).toContain((await sendPart(env, m.token, u.id, 1, Buffer.alloc(PART + 1))).status);
    expect((await sendPart(env, m.token, "nope", 1, Buffer.alloc(PART))).status).toBe(404);
  });
  it("target path clash at completion is 409; a bad targetPath or sha256 at open is 400", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    await env.req("POST", "/files", { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { path: "taken.bin", kind: "file", body: "x" } });
    const b = Buffer.from("tiny upload");
    const u = (await open(env, m.token, b, { targetPath: "taken.bin" })).body;
    await sendPart(env, m.token, u.id, 1, b);
    expect((await complete(env, m.token, u.id, sha(b))).status).toBe(409);
    expect((await open(env, m.token, b, { sha256: "xyz" })).status).toBe(400);
    expect((await open(env, m.token, b, { targetPath: "../x" })).status).toBe(400);
  });
  it("another user's upload is 404 and cannot be completed", async () => {
    const env = await startFilesEnv();
    const a = await member(env, "[member-1]"), o = await member(env, "[member-2]");
    const b = Buffer.from("tiny upload");
    const u = (await open(env, a.token, b)).body;
    expect((await sendPart(env, o.token, u.id, 1, b)).status).toBe(404);
    expect((await complete(env, o.token, u.id, sha(b))).status).toBe(404);
  });
});
