// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T9 contract tests for what the Coder adds to the fake Agent (Lydia, written before the code). Contract: ../T9-CONTRACT.md section 6:
// status.enrolled and status.coreAddress, the enrolment code endpoints, GET/PUT/DELETE /v1/settings/clips and its enforcement.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentStatusSchema } from "../../src/contract";
import { start as startAgent } from "../fakes/fakeAgent";
import { start as startCore } from "../fakes/fakeCore";
import { del, expectError, expectSchema, get, makeClip, post, put, stubClip } from "./helpers";

vi.setConfig({ testTimeout: 15000 });

let core: Awaited<ReturnType<typeof startCore>>;
let agent: Awaited<ReturnType<typeof startAgent>>;
beforeAll(async () => {
  core = await startCore({});
  agent = await startAgent({ coreUrl: core.url });
});
afterAll(async () => {
  await agent.stop();
  await core.stop();
});
beforeEach(async () => {
  await del(agent.url, "/v1/settings/clips");
  await post(agent.url, "/v1/enrol/test/enrolled", { enrolled: false });
  await del(agent.url, "/v1/clips");
});

const MIB = 1024 * 1024;
const CODE = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const status = async () => (await get(agent.url, "/v1/status")).json as { enrolled?: boolean; coreAddress?: string };
const ids = async () => ((await get(agent.url, "/v1/clips")).json as { clips: { id: string }[] }).clips.map((c) => c.id);
let n = 0;
/** A clean text clip captured `minutesAgo` minutes ago with the given metadata size. */
const clip = (minutesAgo: number, size = 10) => makeClip({ id: `t9-clip-${n++}`, capturedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(), content: "synthetic", preview: "synthetic", size });

describe("fake agent T9: status", () => {
  it("status still parses and adds enrolled (false) and coreAddress (host:port of the core)", async () => {
    const raw = (await get(agent.url, "/v1/status")).json;
    expectSchema(AgentStatusSchema, raw);
    const s = raw as { enrolled?: boolean; coreAddress?: string };
    expect(s.enrolled).toBe(false);
    expect(s.coreAddress).toBe(`127.0.0.1:${core.port}`);
  });
});

describe("fake agent T9: enrolment code", () => {
  it("GET answers a short synthetic code and an expiry about 10 minutes ahead; the same code until replaced", async () => {
    const a = await get(agent.url, "/v1/enrol/code");
    expect(a.status).toBe(200);
    const body = a.json as { code: string; expiresAt: string };
    expect(body.code).toMatch(CODE);
    const ms = Date.parse(body.expiresAt) - Date.now();
    expect(ms).toBeGreaterThan(8 * 60_000);
    expect(ms).toBeLessThanOrEqual(10 * 60_000 + 2000);
    expect(((await get(agent.url, "/v1/enrol/code")).json as { code: string }).code).toBe(body.code);
  });
  it("POST issues a new code; the old one is gone", async () => {
    const first = ((await get(agent.url, "/v1/enrol/code")).json as { code: string }).code;
    let next = first;
    for (let i = 0; i < 5 && next === first; i++) next = ((await post(agent.url, "/v1/enrol/code", {})).json as { code: string }).code;
    expect(next).toMatch(CODE);
    expect(next).not.toBe(first);
    expect(((await get(agent.url, "/v1/enrol/code")).json as { code: string }).code).toBe(next);
  });
  it("while enrolled both answer 409 already_enrolled; status.enrolled follows the test control", async () => {
    const r = await post(agent.url, "/v1/enrol/test/enrolled", { enrolled: true });
    expect(r.status).toBe(200);
    expect((await status()).enrolled).toBe(true);
    expectError(await get(agent.url, "/v1/enrol/code"), 409, "already_enrolled");
    expectError(await post(agent.url, "/v1/enrol/code", {}), 409, "already_enrolled");
    await post(agent.url, "/v1/enrol/test/enrolled", { enrolled: false });
    expect((await status()).enrolled).toBe(false);
    expect((await get(agent.url, "/v1/enrol/code")).status).toBe(200);
  });
  it("the test control refuses a bad body", async () => {
    expectError(await post(agent.url, "/v1/enrol/test/enrolled", { enrolled: "yes" }), 400);
    expectError(await post(agent.url, "/v1/enrol/test/enrolled", {}), 400);
  });
  it("the code appears in no other answer", async () => {
    const code = ((await get(agent.url, "/v1/enrol/code")).json as { code: string }).code;
    for (const p of ["/v1/status", "/v1/clips", "/v1/settings/filter", "/v1/settings/clips", "/v1/local/roots"]) {
      expect((await get(agent.url, p)).text, p).not.toContain(code);
    }
  });
});

describe("fake agent T9: /v1/settings/clips", () => {
  it("defaults: 10 clips, 250 MB", async () => {
    const r = await get(agent.url, "/v1/settings/clips");
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ historyMax: 10, maxBytes: 262_144_000 });
  });
  it("PUT replaces and echoes; GET returns it; DELETE restores the defaults", async () => {
    const r = await put(agent.url, "/v1/settings/clips", { historyMax: 7, maxBytes: 100 * MIB });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ historyMax: 7, maxBytes: 100 * MIB });
    expect((await get(agent.url, "/v1/settings/clips")).json).toEqual({ historyMax: 7, maxBytes: 100 * MIB });
    expect((await put(agent.url, "/v1/settings/clips", { historyMax: 5, maxBytes: 50 * MIB })).status).toBe(200);
    expect((await put(agent.url, "/v1/settings/clips", { historyMax: 15, maxBytes: 250 * MIB })).status).toBe(200);
    expect((await del(agent.url, "/v1/settings/clips")).json).toEqual({ ok: true });
    expect((await get(agent.url, "/v1/settings/clips")).json).toEqual({ historyMax: 10, maxBytes: 262_144_000 });
  });
  it.each([
    [{ historyMax: 4, maxBytes: 100 * MIB }],
    [{ historyMax: 16, maxBytes: 100 * MIB }],
    [{ historyMax: 7.5, maxBytes: 100 * MIB }],
    [{ historyMax: "7", maxBytes: 100 * MIB }],
    [{ historyMax: 7, maxBytes: 50 * MIB - 1 }],
    [{ historyMax: 7, maxBytes: 250 * MIB + 1 }],
    [{ historyMax: 7, maxBytes: 100.5 * MIB }],
    [{ historyMax: 7 }],
    [{ maxBytes: 100 * MIB }],
    [{}],
  ])("PUT %j is 400 and changes nothing", async (body) => {
    expectError(await put(agent.url, "/v1/settings/clips", body), 400);
    expect((await get(agent.url, "/v1/settings/clips")).json).toEqual({ historyMax: 10, maxBytes: 262_144_000 });
  });
  it("PUT with invalid JSON is 400", async () => {
    expectError(await put(agent.url, "/v1/settings/clips", "{ nope", { headers: { "content-type": "application/json" } }), 400);
  });
});

describe("fake agent T9: the Agent enforces the limits (J5)", () => {
  it("before the first PUT nothing is trimmed (12 clips stay)", async () => {
    for (let i = 0; i < 12; i++) await agent.capture(clip(20 - i));
    expect(await ids()).toHaveLength(12);
  });
  it("a PUT with a smaller historyMax drops the oldest at once", async () => {
    const all = [];
    for (let i = 0; i < 9; i++) all.push(await agent.capture(clip(30 - i)));
    const newest = all.slice(-5).map((c) => c.id).reverse();
    expect((await put(agent.url, "/v1/settings/clips", { historyMax: 5, maxBytes: 250 * MIB })).status).toBe(200);
    expect(await ids()).toEqual(newest);
  });
  it("it keeps trimming on every capture (newest N by capturedAt, not by arrival)", async () => {
    await put(agent.url, "/v1/settings/clips", { historyMax: 5, maxBytes: 250 * MIB });
    for (let i = 0; i < 5; i++) await agent.capture(clip(10 - i));
    const old = await agent.capture(clip(500)); // arrives last, is the oldest: dropped at once
    expect(await ids()).not.toContain(old.id);
    expect(await ids()).toHaveLength(5);
    const fresh = await agent.capture(clip(0));
    const now = await ids();
    expect(now).toHaveLength(5);
    expect(now[0]).toBe(fresh.id);
  });
  it("stubs count as history entries", async () => {
    await put(agent.url, "/v1/settings/clips", { historyMax: 5, maxBytes: 250 * MIB });
    for (let i = 0; i < 4; i++) await agent.capture(clip(10 - i));
    // UPDATED T9 (test defect, Planner-approved): a stub carries no content.
    for (let i = 0; i < 3; i++) await agent.capture(stubClip("blocked", { id: `t9-stub-${i}`, capturedAt: new Date(Date.now() - i * 1000).toISOString() }));
    expect(await ids()).toHaveLength(5);
  });
  it("maxBytes: oldest clips go while the sum of sizes is over the limit, the newest always stays", async () => {
    await put(agent.url, "/v1/settings/clips", { historyMax: 15, maxBytes: 50 * MIB });
    const a = await agent.capture(clip(30, 20 * MIB));
    const b = await agent.capture(clip(20, 20 * MIB));
    expect(await ids()).toEqual([b.id, a.id]);
    const c = await agent.capture(clip(10, 20 * MIB)); // 60 MiB > 50: the oldest goes
    expect(await ids()).toEqual([c.id, b.id]);
    const d = await agent.capture(clip(0, 45 * MIB)); // 45 + 20 = 65 > 50: only the newest stays
    expect(await ids()).toEqual([d.id]);
  });
  it("a PUT with a smaller maxBytes trims at once", async () => {
    await put(agent.url, "/v1/settings/clips", { historyMax: 15, maxBytes: 250 * MIB });
    const a = await agent.capture(clip(30, 40 * MIB));
    const b = await agent.capture(clip(20, 40 * MIB));
    const c = await agent.capture(clip(10, 40 * MIB));
    expect(await ids()).toEqual([c.id, b.id, a.id]);
    await put(agent.url, "/v1/settings/clips", { historyMax: 15, maxBytes: 100 * MIB });
    expect(await ids()).toEqual([c.id, b.id]);
  });
  it("DELETE of the settings stops enforcing again", async () => {
    await put(agent.url, "/v1/settings/clips", { historyMax: 5, maxBytes: 250 * MIB });
    await del(agent.url, "/v1/settings/clips");
    for (let i = 0; i < 12; i++) await agent.capture(clip(20 - i));
    expect(await ids()).toHaveLength(12);
  });
});
