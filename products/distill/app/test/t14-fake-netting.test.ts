// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { createFakeCredentials } from "./fake-credentials";

// T14 test support (Lydia, green from the start): the two additions to the fake Netting host that the pill tests drive (`start`, `setDelay`)
// and the fake credential store. Contract: test/T14-CONTRACT.md "Test support".
let fake: FakeNetting | null = null;
afterEach(async () => {
  await fake?.stop().catch(() => undefined);
  fake = null;
});
const get = (f: FakeNetting, path: string) => fetch(`${f.url}/files/${path}`, { headers: { Authorization: `Bearer ${f.token}` } });

describe("fake Netting: stop, start, slow", () => {
  it("stop refuses connections; start answers again on the same port with the same files", async () => {
    fake = await startFakeNetting();
    const rev = fake.seed("Shared/Plant/A.md", "alpha");
    const url = fake.url;
    expect((await get(fake, "Shared/Plant/A.md")).status).toBe(200);
    await fake.stop();
    await expect(get(fake, "Shared/Plant/A.md")).rejects.toThrow();
    await fake.start();
    expect(fake.url).toBe(url);
    const res = await get(fake, "Shared/Plant/A.md");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("alpha");
    expect(fake.rev("Shared/Plant/A.md")).toBe(rev);
  });

  it("setDelay answers late, and 0 turns it off", async () => {
    fake = await startFakeNetting();
    fake.seed("Shared/Plant/A.md", "alpha");
    fake.setDelay(400);
    const t0 = Date.now();
    expect((await get(fake, "Shared/Plant/A.md")).status).toBe(200);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(380);
    fake.setDelay(0);
    const t1 = Date.now();
    await get(fake, "Shared/Plant/A.md");
    expect(Date.now() - t1).toBeLessThan(300);
  });
});

describe("fake credential store", () => {
  it("keeps secrets by account, logs calls, fails once on request", async () => {
    const c = createFakeCredentials({ "x": "1" });
    expect(await c.get("x")).toBe("1");
    expect(await c.get("y")).toBeNull();
    await c.set("y", "2");
    expect(c.dump()).toEqual({ x: "1", y: "2" });
    c.failNext("set", "locked");
    await expect(c.set("z", "3")).rejects.toThrow("locked");
    await c.set("z", "3");
    await c.delete("x");
    expect(c.dump()).toEqual({ y: "2", z: "3" });
    expect(c.calls.map((x) => `${x.op}:${x.account}`)).toEqual(["get:x", "get:y", "set:y", "set:z", "set:z", "delete:x"]);
  });
});
