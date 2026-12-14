// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startDevEnv, closeAll, setupClips, clip, sleep, addUser, pairDevice, fakeAwsKey, treeBytes, SYN, type DevEnv } from "./helpers";

afterEach(closeAll);
const isList = (f: any) => f.type === "command" && f.name === "clips.list";

describe("GET /nodes/{id}/clips (relayed clips.list, metadata only)", () => {
  it("sends clips.list with since/limit/type and returns the agent's metadata as a Page", async () => {
    const env = await startDevEnv();
    const { m, phone, agent } = await setupClips(env, [clip({ id: "c1" }), clip({ id: "c2", type: "markdown" })]);
    const r = await env.call("GET", `/nodes/${m.pc.deviceId}/clips?since=2025-12-31T00:00:00.000Z&limit=5&type=text`, { token: phone.token });
    expect(r.status).toBe(200);
    expect(r.body.items.map((x: any) => x.id)).toEqual(["c1", "c2"]);
    expect(r.body.items[0]).toMatchObject({ deviceId: m.pc.deviceId, type: "text", sourceApp: "other", preview: "synthetic prev", filter: { status: "clean" } });
    const cmd = agent.commands.find(isList);
    expect(cmd.args).toMatchObject({ since: "2025-12-31T00:00:00.000Z", limit: 5, type: "text" });
  });

  it("strips content, contentBase64 and blobRef the agent sends, for clean and non-clean entries", async () => {
    const env = await startDevEnv();
    const { m, phone } = await setupClips(env, [
      clip({ id: "c1", content: SYN, blobRef: "blob-1", contentBase64: Buffer.from(SYN).toString("base64") }),
      clip({ id: "c2", type: "image", content: undefined, contentBase64: Buffer.from(SYN).toString("base64"), blobRef: "blob-2" }),
    ]);
    const r = await env.call("GET", `/nodes/${m.pc.deviceId}/clips`, { token: phone.token });
    expect(r.status).toBe(200);
    for (const x of r.body.items) { expect(x.content).toBeUndefined(); expect(x.blobRef).toBeUndefined(); expect(x.contentBase64).toBeUndefined(); }
    expect(r.text).not.toContain(SYN);
    expect(r.text).not.toContain(Buffer.from(SYN).toString("base64"));
    expect(r.text).not.toContain("blob-");
  });

  it("(A) non-clean entries are kept as stubs but never carry preview text, even if the agent sent one", async () => {
    const env = await startDevEnv();
    const key = fakeAwsKey();
    const { m, phone } = await setupClips(env, [
      clip({ id: "ok" }),
      clip({ id: "m1", preview: `key ${key}`, content: key, filter: { status: "masked", reason: "secret-pattern", rule: "aws-access-key" } }),
      clip({ id: "b1", preview: "leaky preview", filter: { status: "blocked", reason: "app-denylist" } }),
      clip({ id: "nf", preview: "no filter field", filter: undefined }),
    ]);
    const r = await env.call("GET", `/nodes/${m.pc.deviceId}/clips`, { token: phone.token });
    const by = (id: string) => r.body.items.find((x: any) => x.id === id);
    expect(by("ok").preview).toBe("synthetic prev");
    for (const id of ["m1", "b1", "nf"]) { expect(by(id).preview ?? "").toBe(""); expect(by(id).content).toBeUndefined(); }
    expect(by("m1").filter).toMatchObject({ status: "masked", reason: "secret-pattern" });
    expect(by("b1").filter).toMatchObject({ status: "blocked" });
    expect(r.text).not.toContain(key);
    expect(r.text).not.toContain("leaky preview");
  });

  it("agent offline -> 503 { code }; unknown node 404; no token 401; browser (no clips scope) 403 and no command sent", async () => {
    const env = await startDevEnv();
    const { m, phone, link, agent } = await setupClips(env, [clip({ id: "c1" })]);
    expect((await env.call("GET", `/nodes/nope/clips`, { token: phone.token })).status).toBe(404);
    expect((await env.call("GET", `/nodes/${m.pc.deviceId}/clips`)).status).toBe(401);
    expect((await env.call("GET", `/nodes/${m.pc.deviceId}/clips`, { token: m.browser.token })).status).toBe(403);
    expect((await env.call("POST", `/nodes/${m.pc.deviceId}/clips/c1/pull`, { token: m.browser.token })).status).toBe(403);
    expect(agent.commands).toEqual([]);
    link.close();
    await sleep(300);
    const off = await env.call("GET", `/nodes/${m.pc.deviceId}/clips`, { token: phone.token });
    expect(off.status).toBe(503);
    expect(typeof off.body.code).toBe("string");
    expect((await env.call("POST", `/nodes/${m.pc.deviceId}/clips/c1/pull`, { token: phone.token })).status).toBe(503);
  });

  it("another user's node is 404 and no command is sent", async () => {
    const env = await startDevEnv();
    const { m, agent } = await setupClips(env, [clip({ id: "c1" })]);
    const other = await pairDevice(env, await addUser(env, "[member-2]"), { kind: "phone", name: "[phone-2]", os: "linux" });
    expect((await env.call("GET", `/nodes/${m.pc.deviceId}/clips`, { token: other.token })).status).toBe(404);
    expect((await env.call("POST", `/nodes/${m.pc.deviceId}/clips/c1/pull`, { token: other.token })).status).toBe(404);
    expect(agent.commands).toEqual([]);
  });
});

describe("POST /nodes/{id}/clips/{clipId}/pull (content once, never stored)", () => {
  async function ready() {
    const env = await startDevEnv();
    const s = await setupClips(env, [clip({ id: "c1" }), clip({ id: "bad", content: fakeAwsKey(), preview: "p", filter: { status: "masked", reason: "secret-pattern" } })]);
    return { env, ...s };
  }
  const pull = (env: DevEnv, id: string, token: string, clipId: string) => env.call("POST", `/nodes/${id}/clips/${clipId}/pull`, { token });

  it("returns the clip with its content via one clips.pull command", async () => {
    const { env, m, phone, agent } = await ready();
    const r = await pull(env, m.pc.deviceId, phone.token, "c1");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: "c1", deviceId: m.pc.deviceId, type: "text", content: SYN, filter: { status: "clean" } });
    const cmds = agent.commands.filter((c) => c.name === "clips.pull");
    expect(cmds).toHaveLength(1);
    expect(cmds[0].args).toMatchObject({ clipId: "c1" });
  });

  it("afterwards core's SQLite file(s) and dataDir never contain the content (db, -wal, -shm, any subfolder), also after a pin was refused", async () => {
    const { env, m, phone } = await ready();
    expect((await pull(env, m.pc.deviceId, phone.token, "c1")).status).toBe(200);
    expect((await pull(env, m.pc.deviceId, phone.token, "c1")).status).toBe(200);
    await pull(env, m.pc.deviceId, phone.token, "bad");
    const all = treeBytes(env.dataDir);
    expect(all).not.toContain(SYN);
    expect(all).not.toContain(Buffer.from(SYN).toString("base64"));
    expect(all).not.toContain(fakeAwsKey());
  });

  it("a pull is not a pin: GET /pins stays empty and no clip.* event is published", async () => {
    const { env, m, phone } = await ready();
    const { openFeed } = await import("./helpers");
    const feed = await openFeed(env, phone.token, "clips");
    await pull(env, m.pc.deviceId, phone.token, "c1");
    await sleep(400);
    expect((await env.call("GET", "/pins", { token: phone.token })).body.items).toEqual([]);
    expect(feed.frames.filter((f) => f.event?.startsWith("clip."))).toEqual([]);
  });

  it("a non-clean clip is refused with 403 not_clean and its content is not in the response", async () => {
    const { env, m, phone } = await ready();
    const r = await pull(env, m.pc.deviceId, phone.token, "bad");
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("not_clean");
    expect(r.text).not.toContain(fakeAwsKey());
  });

  it("agent answers not-found -> 404 (A)", async () => {
    const { env, m, phone } = await ready();
    expect((await pull(env, m.pc.deviceId, phone.token, "nope")).status).toBe(404);
  });
});
