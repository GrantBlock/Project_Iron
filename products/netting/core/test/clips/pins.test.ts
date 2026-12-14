// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startDevEnv, closeAll, setupClips, clip, openFeed, sleep, addUser, pairDevice, fakeAwsKey, SYN, type DevEnv } from "./helpers";

afterEach(closeAll);
const pull = (f: any) => f.type === "command" && f.name === "clips.pull";

async function ready(clips = [clip({ id: "c1" })]) {
  const env = await startDevEnv();
  const s = await setupClips(env, clips);
  return { env, ...s };
}
const pin = (env: DevEnv, token: string, body: unknown) => env.call("POST", "/pins", { token, body });

describe("POST /pins (clean only)", () => {
  it("fetches the clip with clips.pull from that device's agent and stores a PinnedClip", async () => {
    const { env, m, phone, agent } = await ready();
    const r = await pin(env, phone.token, { clipId: "c1", deviceId: m.pc.deviceId, label: "[label-1]" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ clipId: "c1", userId: m.userId, type: "text", sourceDevice: m.pc.deviceId, sourceApp: "other", label: "[label-1]", pinnedBy: phone.deviceId });
    expect(typeof r.body.id).toBe("string");
    expect(typeof r.body.pinnedAt).toBe("string");
    expect(r.body.capturedAt).toBe("2026-01-01T00:00:00.000Z");
    const cmds = agent.commands.filter((c) => c.name === "clips.pull");
    expect(cmds).toHaveLength(1);
    expect(cmds[0].args).toMatchObject({ clipId: "c1" });
  });

  it("GET /pins lists it with its text content (A: inline for text); GET /pins/{id}/blob returns the bytes", async () => {
    const { env, m, phone } = await ready();
    const p = (await pin(env, phone.token, { clipId: "c1", deviceId: m.pc.deviceId })).body;
    const list = await env.call("GET", "/pins", { token: phone.token });
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ id: p.id, clipId: "c1", content: SYN });
    const blob = await env.call("GET", `/pins/${p.id}/blob`, { token: phone.token });
    expect(blob.status).toBe(200);
    expect(blob.text).toBe(SYN);
  });

  it("an image clip (contentBase64 from the agent) is stored: blobRef in the list, raw bytes from /blob", async () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 250]);
    const { env, m, phone } = await ready([clip({ id: "img", type: "image", content: undefined, contentBase64: bytes.toString("base64"), preview: "", size: bytes.length })]);
    const r = await pin(env, phone.token, { clipId: "img", deviceId: m.pc.deviceId });
    expect(r.status).toBe(201);
    expect(r.body.type).toBe("image");
    expect(typeof r.body.blobRef).toBe("string");
    expect(r.body.content).toBeUndefined();
    const res = await env.core.app.inject({ method: "GET", url: `/api/v1/pins/${r.body.id}/blob`, headers: { authorization: `Bearer ${phone.token}` } });
    expect(res.statusCode).toBe(200);
    expect(Buffer.compare(res.rawPayload, bytes)).toBe(0);
  });

  it.each(["masked", "blocked"] as const)("a %s clip -> 403 { code: not_clean } and nothing is stored", async (status) => {
    const { env, m, phone } = await ready([clip({ id: "bad", content: fakeAwsKey(), filter: { status, reason: "secret-pattern", rule: "aws-access-key" } })]);
    const r = await pin(env, phone.token, { clipId: "bad", deviceId: m.pc.deviceId });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("not_clean");
    expect((await env.call("GET", "/pins", { token: phone.token })).body.items).toEqual([]);
    expect(r.text).not.toContain(fakeAwsKey());
  });

  it("filter.status missing from the agent's answer is treated as not clean (A: fail closed)", async () => {
    const { env, m, phone } = await ready([clip({ id: "nf", filter: undefined })]);
    const r = await pin(env, phone.token, { clipId: "nf", deviceId: m.pc.deviceId });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("not_clean");
  });

  it("the secret never lands in core's DB or dataDir even when refused", async () => {
    const { env, m, phone } = await ready([clip({ id: "bad", content: fakeAwsKey(), filter: { status: "blocked", reason: "secret-pattern" } })]);
    await pin(env, phone.token, { clipId: "bad", deviceId: m.pc.deviceId });
    const { treeBytes } = await import("./helpers");
    expect(treeBytes(env.dataDir)).not.toContain(fakeAwsKey());
  });

  it("agent says no such clip -> 404 (A); agent offline -> 503; bad body 400; unknown device 404", async () => {
    const { env, m, phone, link } = await ready();
    expect((await pin(env, phone.token, { clipId: "nope", deviceId: m.pc.deviceId })).status).toBe(404);
    expect((await pin(env, phone.token, { deviceId: m.pc.deviceId })).status).toBe(400);
    expect((await pin(env, phone.token, { clipId: "c1" })).status).toBe(400);
    expect((await pin(env, phone.token, { clipId: "c1", deviceId: "nope" })).status).toBe(404);
    link.close();
    await sleep(300);
    const off = await pin(env, phone.token, { clipId: "c1", deviceId: m.pc.deviceId });
    expect(off.status).toBe(503);
    expect(typeof off.body.code).toBe("string");
    expect((await env.call("GET", "/pins", { token: phone.token })).body.items).toEqual([]);
  });

  it("scope `clips`: browser (none by default) gets 403 on every pin call; no token 401; nothing sent to the agent", async () => {
    const { env, m, phone, agent } = await ready();
    const p = (await pin(env, phone.token, { clipId: "c1", deviceId: m.pc.deviceId })).body;
    const before = agent.commands.length;
    const t = m.browser.token;
    expect((await pin(env, t, { clipId: "c1", deviceId: m.pc.deviceId })).status).toBe(403);
    expect((await env.call("GET", "/pins", { token: t })).status).toBe(403);
    expect((await env.call("GET", `/pins/${p.id}/blob`, { token: t })).status).toBe(403);
    expect((await env.call("DELETE", `/pins/${p.id}`, { token: t })).status).toBe(403);
    expect((await env.call("POST", "/pins/text", { token: t, body: { text: "hello" } })).status).toBe(403);
    expect((await env.call("GET", "/pins")).status).toBe(401);
    expect(agent.commands.length).toBe(before);
  });
});

describe("DELETE /pins/{id}, per-user visibility", () => {
  it("DELETE removes it (200 or 204); list, blob and a second delete then say gone (404)", async () => {
    const { env, m, phone } = await ready();
    const p = (await pin(env, phone.token, { clipId: "c1", deviceId: m.pc.deviceId })).body;
    expect([200, 204]).toContain((await env.call("DELETE", `/pins/${p.id}`, { token: phone.token })).status);
    expect((await env.call("GET", "/pins", { token: phone.token })).body.items).toEqual([]);
    expect((await env.call("GET", `/pins/${p.id}/blob`, { token: phone.token })).status).toBe(404);
    expect((await env.call("DELETE", `/pins/${p.id}`, { token: phone.token })).status).toBe(404);
  });

  it("another user's pins are invisible: not in their list, 404 (not 403) on blob and delete; the pin survives", async () => {
    const { env, m, phone } = await ready();
    const p = (await pin(env, phone.token, { clipId: "c1", deviceId: m.pc.deviceId })).body;
    const other = await pairDevice(env, await addUser(env, "[member-2]"), { kind: "phone", name: "[phone-2]", os: "linux" });
    expect((await env.call("GET", "/pins", { token: other.token })).body.items).toEqual([]);
    expect((await env.call("GET", `/pins/${p.id}/blob`, { token: other.token })).status).toBe(404);
    expect((await env.call("DELETE", `/pins/${p.id}`, { token: other.token })).status).toBe(404);
    expect((await env.call("GET", "/pins", { token: phone.token })).body.items).toHaveLength(1);
  });

  it("pinning from another user's device is 404 and sends nothing to that agent (A)", async () => {
    const { env, m, agent } = await ready();
    const other = await pairDevice(env, await addUser(env, "[member-2]"), { kind: "phone", name: "[phone-2]", os: "linux" });
    const r = await pin(env, other.token, { clipId: "c1", deviceId: m.pc.deviceId });
    expect(r.status).toBe(404);
    expect(agent.commands).toEqual([]);
  });
});

describe("clip.pinned / clip.unpinned events", () => {
  it("a pin made on one device reaches another device's `clips` feed within 2 s; unpin too", async () => {
    const { env, m, phone } = await ready();
    const feed = await openFeed(env, m.browser.token, "clips");
    const t0 = Date.now();
    const p = (await pin(env, phone.token, { clipId: "c1", deviceId: m.pc.deviceId, label: "[label-1]" })).body;
    const ev = await feed.next((f) => f.event === "clip.pinned", 2000);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(ev.data).toMatchObject({ topic: "clips", type: "clip.pinned", userId: m.userId, subject: { kind: "clip", id: p.id } });
    expect(ev.data.payload).toMatchObject({ id: p.id, clipId: "c1" });
    expect(JSON.stringify(ev.data)).not.toContain(SYN);
    await env.call("DELETE", `/pins/${p.id}`, { token: phone.token });
    const un = await feed.next((f) => f.event === "clip.unpinned", 2000);
    expect(un.data).toMatchObject({ topic: "clips", type: "clip.unpinned", userId: m.userId, subject: { kind: "clip", id: p.id } });
  });

  it("a refused pin publishes nothing; another user's feed sees nothing", async () => {
    const { env, m, phone } = await ready([clip({ id: "bad", content: fakeAwsKey(), filter: { status: "blocked" } })]);
    const other = await pairDevice(env, await addUser(env, "[member-2]"), { kind: "phone", name: "[phone-2]", os: "linux" });
    const mine = await openFeed(env, m.browser.token, "clips");
    const theirs = await openFeed(env, other.token, "clips");
    await pin(env, phone.token, { clipId: "bad", deviceId: m.pc.deviceId });
    await sleep(500);
    expect(mine.frames.filter((f) => f.event?.startsWith("clip."))).toEqual([]);
    expect(theirs.frames.filter((f) => f.event?.startsWith("clip."))).toEqual([]);
  });
});

describe("POST /pins/text { text }", () => {
  it("clean text runs the filter and is pinned straight to core (no agent command)", async () => {
    const { env, m, phone, agent } = await ready();
    const feed = await openFeed(env, m.browser.token, "clips");
    const r = await env.call("POST", "/pins/text", { token: phone.token, body: { text: "plain note [text-1]" } });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ type: "text", userId: m.userId, content: "plain note [text-1]", sourceDevice: phone.deviceId });
    expect((await env.call("GET", "/pins", { token: phone.token })).body.items.map((x: any) => x.id)).toContain(r.body.id);
    expect((await env.call("GET", `/pins/${r.body.id}/blob`, { token: phone.token })).text).toBe("plain note [text-1]");
    await feed.next((f) => f.event === "clip.pinned", 2000);
    expect(agent.commands).toEqual([]);
  });

  it("a fake AWS key -> 403 not_clean, nothing stored, not echoed, not in the DB or dataDir", async () => {
    const { env, phone } = await ready();
    const key = fakeAwsKey();
    const r = await env.call("POST", "/pins/text", { token: phone.token, body: { text: `my key is ${key} ok` } });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("not_clean");
    expect(r.text).not.toContain(key);
    expect((await env.call("GET", "/pins", { token: phone.token })).body.items).toEqual([]);
    const { treeBytes } = await import("./helpers");
    expect(treeBytes(env.dataDir)).not.toContain(key);
  });

  it("empty or missing text -> 400", async () => {
    const { env, phone } = await ready();
    expect((await env.call("POST", "/pins/text", { token: phone.token, body: { text: "" } })).status).toBe(400);
    expect((await env.call("POST", "/pins/text", { token: phone.token, body: {} })).status).toBe(400);
  });
});
