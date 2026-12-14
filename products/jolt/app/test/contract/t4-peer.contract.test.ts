// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T4 contract tests for the peer endpoints the Coder adds to the fake core (Lydia, written before the code). Contract: ../T4-CONTRACT.md
// section 3. Other devices' folders come through core: `GET /v1/peer/list?device&path` and `GET /v1/peer/file?device&path`, and the
// Agent relays them like every core route (`/v1/core/peer/...`). An offline device answers its last-known list (`stale: true`).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ItemSchema, PeerListResponseSchema } from "../../src/contract";
import { PEER_SEED } from "../../e2e/fakes-control";
import { start as startAgent } from "../fakes/fakeAgent";
import { start as startCore } from "../fakes/fakeCore";
import { call, expectError, expectSchema, get, q } from "./helpers";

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

const sorted = (xs: readonly string[]): string[] => [...xs].sort();
const list = (device: string, path: string, base = core.url, prefix = "/v1") => get(base, `${prefix}/peer/list${q({ device, path })}`);
const file = (device: string, path: string, headers?: Record<string, string>, base = core.url, prefix = "/v1") => call(base, "GET", `${prefix}/peer/file${q({ device, path })}`, { headers });

describe("fake core: peer list (the folders of another PC)", () => {
  it("answers the seeded folders of pc-2 (dev-2) and pc-3 (dev-3), schema-valid, as local Items of that device", async () => {
    for (const [id, tree] of Object.entries(PEER_SEED)) {
      for (const [path, expected] of Object.entries(tree)) {
        const res = await list(id, path);
        expect(res.status, `${id} ${path}`).toBe(200);
        const body = expectSchema(PeerListResponseSchema, res.json);
        expect(body.path).toBe(path);
        expect(sorted(body.items.map((i) => i.name)), `${id} ${path}`).toEqual(sorted(expected));
        for (const it of body.items) {
          expectSchema(ItemSchema, it);
          expect(it.scope).toBe("local");
          expect(it.sourceDevice).toBe(id);
          expect(it.trashed).toBe(false);
          expect(it.path).toBe(`${path === "/" ? "" : path}/${it.name}`);
        }
        // folders first, then files, each in name order (as the Agent's local list)
        const kinds = body.items.map((i) => i.kind);
        expect(kinds).toEqual([...kinds].sort((a, b) => (a === b ? 0 : a === "folder" ? -1 : 1)));
        expect(body.stale ?? false).toBe(false);
      }
    }
  });

  it("the root is `/`; the folders of pc-2 are Documents and Pictures, of pc-3 Desktop and Documents", async () => {
    expect(PEER_SEED["dev-2"]["/"]).toEqual(["Documents", "Pictures"]);
    expect(PEER_SEED["dev-3"]["/"]).toEqual(["Desktop", "Documents"]);
  });

  it("is 404 for an unknown device, the Agent's own device (not a peer) and an unknown path; 400 for a missing, relative or .. path or a missing device", async () => {
    expectError(await list("dev-9", "/"), 404);
    expectError(await list("dev-1", "/"), 404);
    expectError(await list("dev-2", "/Nope"), 404);
    expectError(await list("dev-2", "/Documents/pc2-notes.md"), 400); // a file, not a folder
    expectError(await list("dev-2", "Documents"), 400);
    expectError(await list("dev-2", "/Documents/../Pictures"), 400);
    expectError(await get(core.url, "/v1/peer/list?device=dev-2"), 400);
    expectError(await get(core.url, `/v1/peer/list${q({ path: "/" })}`), 400);
  });

  it("an offline device answers its last-known list: the same names, `stale: true` and an ISO `lastSeen`; online again, not stale", async () => {
    const before = expectSchema(PeerListResponseSchema, (await list("dev-3", "/Desktop")).json);
    await core.setOnline("dev-3", false);
    try {
      const res = await list("dev-3", "/Desktop");
      expect(res.status).toBe(200);
      const body = expectSchema(PeerListResponseSchema, res.json);
      expect(body.stale).toBe(true);
      expect(Number.isNaN(Date.parse(body.lastSeen ?? ""))).toBe(false);
      expect(body.items.map((i) => i.name)).toEqual(before.items.map((i) => i.name));
      // also for a folder nobody opened since the device went offline
      expect(sorted(expectSchema(PeerListResponseSchema, (await list("dev-3", "/")).json).items.map((i) => i.name))).toEqual(sorted(PEER_SEED["dev-3"]["/"]));
    } finally {
      await core.setOnline("dev-3", true);
    }
    expect(expectSchema(PeerListResponseSchema, (await list("dev-3", "/Desktop")).json).stale ?? false).toBe(false);
  });
});

describe("fake core: peer file", () => {
  it("returns the bytes of a file of an online device, with the size the list gave, and Range works", async () => {
    const listing = expectSchema(PeerListResponseSchema, (await list("dev-2", "/Documents")).json);
    const notes = listing.items.find((i) => i.name === "pc2-notes.md")!;
    const res = await file("dev-2", "/Documents/pc2-notes.md");
    expect(res.status).toBe(200);
    expect(res.bytes.length).toBe(notes.size);
    expect(res.text).toMatch(/^# pc-2 notes\n/);
    const part = await file("dev-2", "/Documents/pc2-notes.md", { range: "bytes=2-6" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 2-6/${notes.size}`);
    expect(part.text).toBe(res.text.slice(2, 7));
    const png = await file("dev-2", "/Pictures/Screenshots/pc2-shot.png");
    expect(png.status).toBe(200);
    expect(png.bytes.length).toBeGreaterThan(0);
  });

  it("is 404 for an unknown file or device, 400 for a folder or a bad path, and 409 `device_offline` while the device is offline", async () => {
    expectError(await file("dev-2", "/Documents/none.txt"), 404);
    expectError(await file("dev-9", "/x"), 404);
    expectError(await file("dev-2", "/Documents"), 400);
    expectError(await file("dev-2", "Documents/pc2-notes.md"), 400);
    expectError(await file("dev-2", "/Documents/../Documents/pc2-notes.md"), 400);
    await core.setOnline("dev-2", false);
    try {
      expectError(await file("dev-2", "/Documents/pc2-notes.md"), 409, "device_offline");
    } finally {
      await core.setOnline("dev-2", true);
    }
    expect((await file("dev-2", "/Documents/pc2-notes.md")).status).toBe(200);
  });
});

describe("the Agent relays the peer routes like every core route", () => {
  it("/v1/core/peer/list and /v1/core/peer/file pass through status, body and Range", async () => {
    const direct = await list("dev-2", "/Documents");
    const relayed = await list("dev-2", "/Documents", agent.url, "/v1/core");
    expect(relayed.status).toBe(200);
    expect(relayed.json).toEqual(direct.json);
    const f = await file("dev-2", "/Documents/pc2-notes.md", { range: "bytes=0-3" }, agent.url, "/v1/core");
    expect(f.status).toBe(206);
    expect(f.text).toBe("# pc");
    expectError(await list("dev-9", "/", agent.url, "/v1/core"), 404);
  });

  it("an offline device's stale answer and 409 come through the relay unchanged", async () => {
    await core.setOnline("dev-3", false);
    try {
      expect(expectSchema(PeerListResponseSchema, (await list("dev-3", "/", agent.url, "/v1/core")).json).stale).toBe(true);
      expectError(await file("dev-3", "/Desktop/line3-layout.png", undefined, agent.url, "/v1/core"), 409, "device_offline");
    } finally {
      await core.setOnline("dev-3", true);
    }
  });
});

describe("the seed stays synthetic (public repository)", () => {
  it("no IPv4 address but 127.0.0.1 and no key shape in any peer name or text", async () => {
    const seen: string[] = [];
    for (const [id, tree] of Object.entries(PEER_SEED)) {
      for (const [path, names] of Object.entries(tree)) {
        seen.push(path, ...names);
        for (const n of names) {
          if (/\.(md|txt)$/.test(n)) seen.push((await file(id, `${path === "/" ? "" : path}/${n}`)).text);
        }
      }
    }
    const all = seen.join("\n");
    for (const ip of all.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? []) expect(ip).toBe("127.0.0.1");
    expect(all).not.toMatch(/-----BEGIN [A-Z ]*KEY-----|AKIA[0-9A-Z]{16}|\bsk-[A-Za-z0-9]{20,}/);
  });
});
