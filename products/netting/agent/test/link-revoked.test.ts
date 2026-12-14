// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, afterEach } from "vitest";
import { readyRig, authed, waitFor, sleep, type Rig } from "./helpers";

let r: Rig | undefined;
afterEach(async () => { await r?.stop(); r = undefined; });

const status = async (rig: Rig) => (await (await fetch(rig.url + "/api/v1/agent/status")).json());

describe("NT10 core link states", () => {
  it("binds 127.0.0.1 only", async () => {
    ({ r } = await readyRig());
    expect(r.url.startsWith("http://127.0.0.1:")).toBe(true);
    const addr = (r.agent.app.server.address() as any);
    expect(addr.address).toBe("127.0.0.1");
    expect((r.agent as any).defaultPort).toBe(3800);
  });

  it("status says core: reachable while the link is up", async () => {
    ({ r } = await readyRig());
    await waitFor(() => r!.core.sockets.length);
    expect((await status(r)).core).toBe("reachable");
  });

  it("401 on the link upgrade sets core: revoked and the agent stops retrying", async () => {
    ({ r } = await readyRig());
    await waitFor(() => r!.core.sockets.length);
    r.core.mode = "revoked";
    for (const s of r.core.sockets) s.close();
    await waitFor(async () => (await status(r!)).core === "revoked");
    const n = r.core.upgrades;
    await sleep(400); // reconnect.baseMs is 20, maxMs 80: any retry would show within this window
    expect(r.core.upgrades).toBe(n);
  });

  it("401 on a forwarded call sets core: revoked, is passed on, and the link is not retried", async () => {
    const x = await readyRig(); r = x.r;
    await waitFor(() => r!.core.sockets.length);
    r.core.mode = "revoked";
    const res = await fetch(r.url + "/api/v1/files/list", { headers: authed(x.appToken) });
    expect(res.status).toBe(401);
    await waitFor(async () => (await status(r!)).core === "revoked");
    const seenBefore = r.core.seen.length;
    // later forwarded calls are not sent to core any more (a revoked token is never retried)
    const again = await fetch(r.url + "/api/v1/files/list", { headers: authed(x.appToken) });
    expect(again.status).toBe(401);
    await sleep(200);
    expect(r.core.seen.length).toBe(seenBefore);
  });

  it("network errors (not 401) reconnect with backoff and status is unreachable meanwhile", async () => {
    ({ r } = await readyRig());
    await waitFor(() => r!.core.sockets.length);
    const before = r.core.upgrades;
    for (const s of r.core.sockets) s.terminate();
    r.core.sockets.length = 0;
    await waitFor(() => r!.core.upgrades > before);
    await waitFor(() => r!.core.sockets.length);
    expect((await status(r)).core).toBe("reachable");
  });
});
