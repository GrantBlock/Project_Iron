// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T2 review r1 (Coder's own tests beside Lydia's contract tests): path checks of the fake Agent's Local endpoints.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { start as startAgent } from "./fakeAgent";
import { start as startCore } from "./fakeCore";

let core: Awaited<ReturnType<typeof startCore>>;
let agent: Awaited<ReturnType<typeof startAgent>>;
const list = (path: string) => fetch(`${agent.url}/v1/local/list?${new URLSearchParams({ path })}`);
const file = (path: string) => fetch(`${agent.url}/v1/local/file?${new URLSearchParams({ path })}`);

beforeAll(async () => {
  core = await startCore({});
  agent = await startAgent({ coreUrl: core.url });
});
afterAll(async () => {
  await agent.stop();
  await core.stop();
});

describe("fake Agent local paths", () => {
  it("a name that starts with two dots is still inside the root", async () => {
    writeFileSync(join(agent.localRoot, "..a.txt"), "dots");
    const r = await file(join(agent.localRoot, "..a.txt"));
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("dots");
    const names = ((await (await list(agent.localRoot)).json()) as { items: { name: string }[] }).items.map((i) => i.name);
    expect(names).toContain("..a.txt");
  });

  it("protected folders are compared without regard to case", async () => {
    mkdirSync(join(agent.localRoot, ".SSH"), { recursive: true });
    writeFileSync(join(agent.localRoot, ".SSH", "x"), "synthetic");
    expect((await list(join(agent.localRoot, ".SSH"))).status).toBe(403);
    expect((await file(join(agent.localRoot, ".SSH", "x"))).status).toBe(403);
    const names = ((await (await list(agent.localRoot)).json()) as { items: { name: string }[] }).items.map((i) => i.name);
    expect(names).not.toContain(".SSH");
  });

  it("a fresh root has the synthetic seed files and the data folder", async () => {
    const r = await list(join(agent.localRoot, "Documents"));
    expect(r.status).toBe(200);
    expect((await list(agent.dataDir)).status).toBe(403);
  });
});

// T8 (Hrongar): the fake's own choices beside Lydia's t8 contract tests.
describe("fake Agent T8 live mode", () => {
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const r = await fetch(agent.url + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: (await r.json()) as Record<string, unknown> };
  };

  it("Jolt's own registration is never prompted (it is where the user answers); a host app's is", async () => {
    await call("PUT", "/v1/jolt/test/mode", { jolt: "live", registration: "prompt" });
    try {
      const own = await call("POST", "/v1/apps/register", { app: "jolt", grants: [] });
      expect(own.status).toBe(200);
      const host = call("POST", "/v1/apps/register", { app: "frag" });
      const until = Date.now() + 3000;
      let pending: { id: string }[] = [];
      while (Date.now() < until && pending.length === 0) {
        pending = (await call("GET", "/v1/apps/registrations")).json.registrations as { id: string }[];
        await new Promise((r) => setTimeout(r, 30));
      }
      expect(pending).toHaveLength(1);
      await call("POST", `/v1/apps/registrations/${pending[0]!.id}/deny`, {});
      expect((await host).status).toBe(403);
    } finally {
      await call("POST", "/v1/jolt/test/reset", {});
      await call("PUT", "/v1/jolt/test/mode", { jolt: "stub", registration: "auto" });
    }
  });

  it("a request id already open is 409; the test mode refuses unknown keys", async () => {
    await call("PUT", "/v1/jolt/test/mode", { jolt: "live" });
    try {
      const token = (await call("POST", "/v1/apps/register", { app: "frag" })).json.token as string;
      const body = { requestId: "dup-1", hostApp: "frag", purpose: "x", mode: "pick", accept: [], sources: ["recent"], multiple: false };
      const first = call("POST", "/v1/jolt/pick", body, token);
      const until = Date.now() + 3000;
      while (Date.now() < until && (await call("GET", "/v1/jolt/requests/dup-1")).status !== 200) await new Promise((r) => setTimeout(r, 30));
      expect((await call("POST", "/v1/jolt/pick", body, token)).status).toBe(409);
      await call("POST", "/v1/jolt/requests/dup-1/result", { requestId: "dup-1", status: "cancelled" });
      expect((await first).json.status).toBe("cancelled");
      expect((await call("PUT", "/v1/jolt/test/mode", { other: 1 })).status).toBe(400);
    } finally {
      await call("POST", "/v1/jolt/test/reset", {});
      await call("PUT", "/v1/jolt/test/mode", { jolt: "stub" });
    }
  });
});
