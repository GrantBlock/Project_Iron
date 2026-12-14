// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startDevEnv, closeAll, setupMember, connectAgent, addUser, pairDevice, sleep, type DevEnv, type AgentLink } from "./helpers";

afterEach(closeAll);
const ROOT = { path: "/data/[proj-1]", access: "read", label: "[proj-1]" };

async function ready() {
  const env = await startDevEnv();
  const m = await setupMember(env);
  return { env, m };
}
const isFs = (f: any) => f.type === "command" && f.name === "fs.list";

describe("authorized roots (SPEC 2.2, C28)", () => {
  it("default is empty", async () => {
    const { env, m } = await ready();
    const r = await env.call("GET", `/nodes/${m.pc.deviceId}/roots`, { token: m.browser.token });
    expect(r.status).toBe(200);
    expect(r.body.roots).toEqual([]);
  });

  it("the device owner (any of their devices) can PUT roots; GET returns them", async () => {
    const { env, m } = await ready();
    const put = await env.call("PUT", `/nodes/${m.pc.deviceId}/roots`, { token: m.browser.token, body: { roots: [ROOT, { path: "/data/[proj-2]", access: "read-write", label: "[proj-2]" }] } });
    expect(put.status).toBe(200);
    const get = await env.call("GET", `/nodes/${m.pc.deviceId}/roots`, { token: m.pc.token });
    expect(get.body.roots).toEqual([
      { deviceId: m.pc.deviceId, ...ROOT },
      { deviceId: m.pc.deviceId, path: "/data/[proj-2]", access: "read-write", label: "[proj-2]" },
    ]);
  });

  it("an admin can PUT roots; another member gets 403 and nothing changes", async () => {
    const { env, m } = await ready();
    const other = await pairDevice(env, await addUser(env, "[member-2]"), { kind: "browser", name: "[browser-2]" });
    const no = await env.call("PUT", `/nodes/${m.pc.deviceId}/roots`, { token: other.token, body: { roots: [ROOT] } });
    expect(no.status).toBe(403);
    expect(typeof no.body.code).toBe("string");
    expect((await env.call("GET", `/nodes/${m.pc.deviceId}/roots`, { token: m.browser.token })).body.roots).toEqual([]);
    expect((await env.call("PUT", `/nodes/${m.pc.deviceId}/roots`, { token: env.adminToken, body: { roots: [ROOT] } })).status).toBe(200);
    expect((await env.call("PUT", `/nodes/${m.pc.deviceId}/roots`, { body: { roots: [ROOT] } })).status).toBe(401);
  });

  it("bad bodies are 400 (unknown access, relative path, traversal in a root); unknown node 404; PUT replaces", async () => {
    const { env, m } = await ready();
    const put = (body: unknown, id = m.pc.deviceId) => env.call("PUT", `/nodes/${id}/roots`, { token: m.browser.token, body });
    expect((await put({ roots: [{ ...ROOT, access: "write" }] })).status).toBe(400);
    expect((await put({ roots: [{ ...ROOT, path: "data/rel" }] })).status).toBe(400);
    expect((await put({ roots: [{ ...ROOT, path: "/data/../etc" }] })).status).toBe(400);
    expect((await put({ roots: [ROOT] }, "nope")).status).toBe(404);
    await put({ roots: [ROOT] });
    await put({ roots: [] });
    expect((await env.call("GET", `/nodes/${m.pc.deviceId}/roots`, { token: m.browser.token })).body.roots).toEqual([]);
  });
});

describe("GET /nodes/{id}/fs/list relayed to the agent", () => {
  async function withRoot() {
    const { env, m } = await ready();
    await env.call("PUT", `/nodes/${m.pc.deviceId}/roots`, { token: m.browser.token, body: { roots: [ROOT] } });
    const { link } = await connectAgent(env, m.pc.token);
    return { env, m, link: link! };
  }
  const list = (env: DevEnv, id: string, token: string, p: string) => env.call("GET", `/nodes/${id}/fs/list?path=${encodeURIComponent(p)}`, { token });

  it("inside a root: sends one fs.list command to that agent and returns its answer", async () => {
    const { env, m, link } = await withRoot();
    const entries = [{ name: "[file-1].txt", kind: "file", size: 12 }, { name: "sub", kind: "folder", size: 0 }];
    const pending = list(env, m.pc.deviceId, m.browser.token, "/data/[proj-1]/sub");
    const cmd = await link.next(isFs);
    expect(cmd).toMatchObject({ type: "command", name: "fs.list", args: { path: "/data/[proj-1]/sub" } });
    expect(typeof cmd.id).toBe("string");
    link.send({ type: "result", id: cmd.id, ok: true, data: { entries } });
    const r = await pending;
    expect(r.status).toBe(200);
    expect(r.body.entries).toEqual(entries);
  });

  it("the root itself is listable; concurrent calls are matched by id", async () => {
    const { env, m, link } = await withRoot();
    const a = list(env, m.pc.deviceId, m.browser.token, "/data/[proj-1]");
    const b = list(env, m.pc.deviceId, m.browser.token, "/data/[proj-1]/b");
    const c1 = await link.next(isFs), c2 = await link.next(isFs);
    for (const c of [c2, c1]) link.send({ type: "result", id: c.id, ok: true, data: { entries: [{ name: c.args.path, kind: "folder", size: 0 }] } });
    expect((await a).body.entries[0].name).toBe("/data/[proj-1]");
    expect((await b).body.entries[0].name).toBe("/data/[proj-1]/b");
  });

  it("outside every root -> 403 and the agent is never contacted (incl. prefix lookalike)", async () => {
    const { env, m, link } = await withRoot();
    for (const p of ["/data/[proj-9]", "/data/[proj-1]x", "/data", "/", "/etc/passwd"]) {
      const r = await list(env, m.pc.deviceId, m.browser.token, p);
      expect(r.status, p).toBe(403);
      expect(typeof r.body.code).toBe("string");
    }
    await sleep(300);
    expect(link.frames.filter(isFs)).toEqual([]);
  });

  it("no roots at all -> 403 (default is none)", async () => {
    const { env, m } = await ready();
    const { link } = await connectAgent(env, m.pc.token);
    expect((await list(env, m.pc.deviceId, m.browser.token, "/data")).status).toBe(403);
    await sleep(200);
    expect(link!.frames.filter(isFs)).toEqual([]);
  });

  it("`..` traversal (plain, encoded, backslash) is rejected (400 or 403) without contacting the agent", async () => {
    const { env, m, link } = await withRoot();
    for (const p of ["/data/[proj-1]/../secret", "/data/[proj-1]/sub/../../x", "/data/[proj-1]/..", "/data/[proj-1]\\..\\x"]) {
      expect([400, 403], p).toContain((await list(env, m.pc.deviceId, m.browser.token, p)).status);
    }
    const raw = await env.call("GET", `/nodes/${m.pc.deviceId}/fs/list?path=/data/%5Bproj-1%5D/%2e%2e/secret`, { token: m.browser.token });
    expect([400, 403]).toContain(raw.status);
    await sleep(300);
    expect(link.frames.filter(isFs)).toEqual([]);
  });

  it("missing path 400; no token 401; token without files:read 403", async () => {
    const { env, m } = await withRoot();
    expect((await env.call("GET", `/nodes/${m.pc.deviceId}/fs/list`, { token: m.browser.token })).status).toBe(400);
    expect((await env.call("GET", `/nodes/${m.pc.deviceId}/fs/list?path=/data/[proj-1]`)).status).toBe(401);
    await env.call("PATCH", `/devices/${m.browser.deviceId}`, { token: env.adminToken, body: { scopes: ["status"] } });
    expect((await list(env, m.pc.deviceId, m.browser.token, "/data/[proj-1]")).status).toBe(403);
  });

  it("agent offline (no link) -> 503 (A)", async () => {
    const { env, m } = await ready();
    await env.call("PUT", `/nodes/${m.pc.deviceId}/roots`, { token: m.browser.token, body: { roots: [ROOT] } });
    const r = await list(env, m.pc.deviceId, m.browser.token, "/data/[proj-1]");
    expect(r.status).toBe(503);
    expect(typeof r.body.code).toBe("string");
  });

  it("agent answers { ok:false, error } -> 502 with { code, message } (A); unknown node 404", async () => {
    const { env, m, link } = await withRoot();
    const pending = list(env, m.pc.deviceId, m.browser.token, "/data/[proj-1]/gone");
    const cmd = await link.next(isFs);
    link.send({ type: "result", id: cmd.id, ok: false, error: { code: "not-found", message: "no such folder" } });
    const r = await pending;
    expect(r.status).toBe(502);
    expect(typeof r.body.code).toBe("string");
    expect((await list(env, "nope", m.browser.token, "/data/[proj-1]")).status).toBe(404);
  });

  it("agent never answers -> 504 after the relay timeout (A: 10 s)", async () => {
    const { env, m } = await withRoot();
    const t0 = Date.now();
    const r = await list(env, m.pc.deviceId, m.browser.token, "/data/[proj-1]");
    expect(r.status).toBe(504);
    expect(Date.now() - t0).toBeLessThan(12_000);
  }, 15_000);

  it("link closes while a request is pending -> 503", async () => {
    const { env, m, link } = await withRoot();
    const pending = list(env, m.pc.deviceId, m.browser.token, "/data/[proj-1]");
    await link.next(isFs);
    link.close();
    expect((await pending).status).toBe(503);
  });
});
