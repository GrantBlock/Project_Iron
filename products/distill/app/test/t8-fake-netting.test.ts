// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { PC_HEADER, startFakeNetting, type FakeNetting } from "./fake-netting";

// T8 (Lydia): the additions to the fake Netting server that the T8 tests rely on (write log, device name per file). Green from the start:
// the fake is test support. Contract: test/T8-CONTRACT.md "Fake host additions".
let fake: FakeNetting | null = null;
afterEach(async () => {
  await fake?.stop();
  fake = null;
});
const auth = (f: FakeNetting) => ({ Authorization: `Bearer ${f.token}` });

describe("fake Netting server: T8 additions", () => {
  it("logs every PUT with its If-Match, If-None-Match, device name and status, in order, with a time", async () => {
    fake = await startFakeNetting();
    const rev = fake.seed("Lib/N.md", "v1", { pc: "pc-3" });
    const before = Date.now();
    const ok = await fetch(`${fake.url}/files/Lib/N.md`, { method: "PUT", headers: { ...auth(fake), "If-Match": rev, [PC_HEADER]: "pc-1" }, body: "v2" });
    expect(ok.status).toBe(200);
    const stale = await fetch(`${fake.url}/files/Lib/N.md`, { method: "PUT", headers: { ...auth(fake), "If-Match": rev, [PC_HEADER]: "pc-2" }, body: "v3" });
    expect(stale.status).toBe(409);
    expect((await stale.json()) as { rev: string; pc?: string }).toMatchObject({ pc: "pc-1" });
    const made = await fetch(`${fake.url}/files/Lib/M.md`, { method: "PUT", headers: { ...auth(fake), "If-None-Match": "*" }, body: "new" });
    expect(made.status).toBe(200);
    const w = fake.writes();
    expect(w.map((x) => [x.method, x.path, x.status, x.pc])).toEqual([
      ["PUT", "Lib/N.md", 200, "pc-1"],
      ["PUT", "Lib/N.md", 409, "pc-2"],
      ["PUT", "Lib/M.md", 200, null],
    ]);
    expect(w[0].ifMatch).toBe(rev);
    expect(w[0].ifNoneMatch).toBeNull();
    expect(w[2]).toMatchObject({ ifMatch: null, ifNoneMatch: "*" });
    expect(w.map((x) => x.seq)).toEqual([1, 2, 3]);
    expect(w[0].at).toBeGreaterThanOrEqual(before);
    expect(w[2].at).toBeGreaterThanOrEqual(w[0].at);
    fake.clearWrites();
    expect(fake.writes()).toEqual([]);
  });

  it("seed and externalWrite are not logged (they are the test, not a client); they can name the device", async () => {
    fake = await startFakeNetting();
    fake.seed("Lib/N.md", "v1");
    expect(fake.lastPC("Lib/N.md")).toBeNull();
    fake.externalWrite("Lib/N.md", "v2", { pc: "pc-2" });
    expect(fake.lastPC("Lib/N.md")).toBe("pc-2");
    expect(fake.writes()).toEqual([]);
  });

  it("GET answers the last writer's device name in the X-Distill-PC header; change events carry it as `pc`", async () => {
    fake = await startFakeNetting();
    fake.externalWrite("Lib/N.md", "v1", { pc: "pc-2" });
    const g = await fetch(`${fake.url}/files/Lib/N.md`, { headers: auth(fake) });
    expect(g.headers.get(PC_HEADER)).toBe("pc-2");
    await g.arrayBuffer();
    const ac = new AbortController();
    const res = await fetch(`${fake.url}/changes?paths=Lib&since=0`, { headers: auth(fake), signal: ac.signal });
    const reader = res.body!.getReader();
    let buf = "";
    const dec = new TextDecoder();
    while (!buf.includes('"pc"')) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value);
    }
    ac.abort();
    expect(buf).toContain('"pc":"pc-2"');
  });

  it("a DELETE and a move are logged too", async () => {
    fake = await startFakeNetting();
    fake.seed("Lib/N.md", "v1");
    fake.seed("Lib/O.md", "v1");
    await fetch(`${fake.url}/files/Lib/N.md?root=Lib&date=2026-12-14`, { method: "DELETE", headers: { ...auth(fake), [PC_HEADER]: "pc-1" } });
    await fetch(`${fake.url}/files/move`, { method: "POST", headers: { ...auth(fake), "Content-Type": "application/json" }, body: JSON.stringify({ from: "Lib/O.md", to: "Lib/P.md" }) });
    expect(fake.writes().map((x) => [x.method, x.status])).toEqual([["DELETE", 200], ["POST", 200]]);
  });
});
