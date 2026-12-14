// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { startFakeNetting, type FakeNetting } from "./fake-netting";

// T3 acceptance (Lydia): the fake Netting server itself (tests T3-T16 rely on it). Raw HTTP, A-details in test/T3-CONTRACT.md.
let fake: FakeNetting | null = null;
afterEach(async () => {
  await fake?.stop();
  fake = null;
});
const auth = (f: FakeNetting) => ({ Authorization: `Bearer ${f.token}` });

describe("fake Netting server", () => {
  it("listens on localhost on a free port, each start a different one, and stops", async () => {
    fake = await startFakeNetting();
    const other = await startFakeNetting();
    expect(fake.url).toMatch(/^http:\/\/(127\.0\.0\.1|localhost):\d+\/v1$/);
    expect(fake.port).not.toBe(other.port);
    await other.stop();
    await fake.stop();
    await expect(fetch(`${fake.url}/files?scope=shared&path=`, { headers: auth(fake) })).rejects.toThrow();
    fake = null;
  });

  it("refuses a request without the device token (401)", async () => {
    fake = await startFakeNetting();
    expect((await fetch(`${fake.url}/files?scope=shared&path=`)).status).toBe(401);
    expect((await fetch(`${fake.url}/files?scope=shared&path=`, { headers: { Authorization: "Bearer wrong" } })).status).toBe(401);
  });

  it("GET returns the bytes with the revision in ETag; PUT with a stale If-Match is 409 and keeps the file", async () => {
    fake = await startFakeNetting();
    const rev1 = fake.seed("Lib/N.md", "v1");
    const g = await fetch(`${fake.url}/files/Lib/N.md`, { headers: auth(fake) });
    expect(g.status).toBe(200);
    expect(g.headers.get("etag")).toContain(rev1);
    expect(await g.text()).toBe("v1");
    const rev2 = fake.externalWrite("Lib/N.md", "v2");
    expect(rev2).not.toBe(rev1);
    const stale = await fetch(`${fake.url}/files/Lib/N.md`, { method: "PUT", headers: { ...auth(fake), "If-Match": rev1 }, body: "mine" });
    expect(stale.status).toBe(409);
    expect(new TextDecoder().decode(fake.read("Lib/N.md")!)).toBe("v2");
    const ok = await fetch(`${fake.url}/files/Lib/N.md`, { method: "PUT", headers: { ...auth(fake), "If-Match": rev2 }, body: "mine" });
    expect(ok.status).toBe(200);
    expect(new TextDecoder().decode(fake.read("Lib/N.md")!)).toBe("mine");
  });

  it("GET /changes is an SSE stream with cursors; since= replays what came after the cursor", async () => {
    fake = await startFakeNetting();
    const c0 = fake.cursor();
    fake.externalWrite("Lib/A.md", "a");
    fake.externalWrite("Lib/B.md", "b");
    const ac = new AbortController();
    const res = await fetch(`${fake.url}/changes?paths=Lib&since=${c0}`, { headers: { ...auth(fake), Accept: "text/event-stream" }, signal: ac.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    let text = "";
    const t0 = Date.now();
    while (!(text.includes("Lib/A.md") && text.includes("Lib/B.md")) && Date.now() - t0 < 3000) {
      const { value, done } = await reader.read();
      if (done) break;
      text += new TextDecoder().decode(value);
    }
    ac.abort();
    expect(text).toContain("Lib/A.md");
    expect(text).toContain("Lib/B.md");
    expect(text.indexOf("Lib/A.md")).toBeLessThan(text.indexOf("Lib/B.md"));
  });

  it("setOffline(true) makes requests fail at the connection and keeps the data; false brings it back", async () => {
    fake = await startFakeNetting();
    fake.seed("Lib/N.md", "x");
    fake.setOffline(true);
    await expect(fetch(`${fake.url}/files/Lib/N.md`, { headers: auth(fake) })).rejects.toThrow();
    fake.setOffline(false);
    expect(await (await fetch(`${fake.url}/files/Lib/N.md`, { headers: auth(fake) })).text()).toBe("x");
  });
});
