// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T7 (Hrongar, the Coder's own tests beside Lydia's): the fake core's peer clips and test hooks, the fake Agent's relay of the
// pin and peer events, the Agent client's pin events and its relist signal, the main process's window.jolt.pins (pins.ts),
// the page's pin source (pinSource.ts), and the picker host's queue reads (ISSUES 22). Synthetic data only.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { start as startAgent } from "../../test/fakes/fakeAgent";
import { start as startCore } from "../../test/fakes/fakeCore";
import type { Clip, JoltQueuedRequest } from "../contract";
import { httpPinSource, parsePeerList, checkPinEvent } from "../clipboard/pinSource";
import { createAgentClient, type FetchLike, type PinEvent } from "./agentClient";
import { createClipboardMain } from "./clipboard";
import { createPinsMain } from "./pins";
import { ENDED_KEEP_MS, createPickerHost } from "./picker";
import { forwardPins } from "./ipc";
import { EVENT_CHANNELS } from "./bridge";

let core: Awaited<ReturnType<typeof startCore>>;
let agent: Awaited<ReturnType<typeof startAgent>>;
const HASH = "0".repeat(64);
let n = 0;
const clip = (o: Partial<Clip> = {}): Clip => {
  n += 1;
  const content = "content" in o ? o.content : `synthetic body ${n}`;
  return {
    id: `t7c-${n}`,
    deviceId: "dev-1",
    sourceApp: "other-app",
    capturedAt: new Date(Date.now() - n * 1000).toISOString(),
    type: "text",
    ...(content !== undefined ? { content } : {}),
    preview: (content ?? "").slice(0, 200),
    size: content?.length ?? 0,
    sha256: HASH,
    filter: { status: "clean" },
    ...o,
  } as Clip;
};
const coreJson = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(core.url + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: (await r.json().catch(() => null)) as Record<string, unknown> | null };
};
const until = async (fn: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
};
const nodeFetch = ((u: string, i?: RequestInit) => fetch(u, i)) as unknown as FetchLike;

beforeAll(async () => {
  core = await startCore({});
  agent = await startAgent({ coreUrl: core.url });
});
afterAll(async () => {
  await agent.stop();
  await core.stop();
});
beforeEach(async () => {
  const pins = ((await coreJson("GET", "/v1/pins")).json as { pins: { id: string }[] }).pins;
  for (const p of pins) await coreJson("DELETE", `/v1/pins/${p.id}`);
});

describe("fake core: GET /v1/peer/clips and the test hooks", () => {
  it("lists another PC's clean, unpinned clips as metadata only, newest first; masked never; 400/404 for bad devices", async () => {
    const a = clip({ deviceId: "dev-2", content: "PEER-SECRET-A" });
    const b = clip({ deviceId: "dev-2", content: "PEER-SECRET-B", capturedAt: new Date().toISOString() });
    const m = clip({ deviceId: "dev-2", content: undefined, preview: "", filter: { status: "masked", reason: "secret-pattern", rule: "r" } });
    for (const c of [a, b, m]) expect((await coreJson("POST", "/v1/test/peer-clips", { clip: c })).status).toBe(200);
    const r = await coreJson("GET", "/v1/peer/clips?device=dev-2");
    expect(r.status).toBe(200);
    const ids = (r.json!.clips as Clip[]).map((c) => c.id);
    expect(ids.indexOf(b.id)).toBeLessThan(ids.indexOf(a.id));
    expect(ids).not.toContain(m.id);
    expect(ids).not.toContain("peer-clip-masked");
    expect(JSON.stringify(r.json)).not.toMatch(/PEER-SECRET/);
    for (const c of r.json!.clips as Record<string, unknown>[]) {
      expect("content" in c).toBe(false);
      expect("blobRef" in c).toBe(false);
      expect(c.preview).toBe("");
    }
    // pinned: not listed any more
    await coreJson("POST", "/v1/pins", { clip: a, pinnedBy: "dev-2" });
    expect(((await coreJson("GET", "/v1/peer/clips?device=dev-2")).json!.clips as Clip[]).map((c) => c.id)).not.toContain(a.id);
    expect((await coreJson("GET", "/v1/peer/clips")).status).toBe(400);
    expect((await coreJson("GET", "/v1/peer/clips?device=dev-9")).status).toBe(404);
    expect((await coreJson("GET", "/v1/peer/clips?device=dev-2&x=1")).status).toBe(400);
    // hooks: this PC's own clip is refused, delete works, unknown is 404
    expect((await coreJson("POST", "/v1/test/peer-clips", { clip: clip() })).status).toBe(400);
    expect((await coreJson("DELETE", `/v1/test/peer-clips/${b.id}`)).status).toBe(200);
    expect((await coreJson("DELETE", `/v1/test/peer-clips/${b.id}`)).status).toBe(404);
    // the masked clip is still refused by peer/pull
    expect((await coreJson("POST", "/v1/peer/pull", { deviceId: "dev-2", clipId: m.id })).status).toBe(403);
  });

  it("an offline device answers its last-known list with stale and lastSeen", async () => {
    const a = clip({ deviceId: "dev-3" });
    await coreJson("POST", "/v1/test/peer-clips", { clip: a });
    core.setOnline("dev-3", false);
    try {
      const r = await coreJson("GET", "/v1/peer/clips?device=dev-3");
      expect(r.json).toMatchObject({ device: "dev-3", stale: true });
      expect(typeof r.json!.lastSeen).toBe("string");
      expect((r.json!.clips as Clip[]).map((c) => c.id)).toContain(a.id);
    } finally {
      core.setOnline("dev-3", true);
    }
  });
});

describe("the fake Agent relays pin.added, pin.removed, peer.clips.changed; the Agent client passes them on", () => {
  it("delivers each to onPinEvent", async () => {
    const client = createAgentClient({ fetch: nodeFetch, agentUrl: agent.url });
    const seen: PinEvent[] = [];
    let opened = 0;
    client.onPinEvent((e) => seen.push(e));
    client.onStreamOpen(() => (opened += 1));
    client.start();
    try {
      await until(() => opened > 0);
      const peer = clip({ deviceId: "dev-2" });
      await coreJson("POST", "/v1/test/peer-clips", { clip: peer });
      const made = (await coreJson("POST", "/v1/pins", { clip: peer, pinnedBy: "dev-2", label: "x" })).json as { id: string };
      await coreJson("DELETE", `/v1/pins/${made.id}`);
      await until(() => seen.filter((e) => e.type === "pin.removed").length > 0);
      expect(seen.map((e) => e.type)).toEqual(["peer.clips.changed", "pin.added", "peer.clips.changed", "pin.removed", "peer.clips.changed"]);
      expect(seen[1]).toMatchObject({ type: "pin.added", pin: { id: made.id, clipId: peer.id, label: "x" } });
    } finally {
      client.stop();
    }
  });
});

describe("pinSource", () => {
  it("strips every peer clip as it arrives and checks events", () => {
    const raw = { device: "dev-2", clips: [{ ...clip({ deviceId: "dev-2", content: "LEAK" }), blobRef: "b" }, clip({ deviceId: "dev-3" }), { nope: 1 }], stale: true };
    const r = parsePeerList(raw, "dev-2");
    expect(r.stale).toBe(true);
    expect(r.clips).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain("LEAK");
    expect(checkPinEvent({ type: "pin.removed", id: "" })).toBeNull();
    expect(checkPinEvent({ type: "peer.clips.changed", deviceId: "../x" })).toBeNull();
    expect(checkPinEvent({ type: "other" })).toBeNull();
  });

  it("pins through the Agent relay (label normalised), refuses a stub before any request, unpins (404 is done), pulls once", async () => {
    const calls: string[] = [];
    const f = ((u: string, i?: RequestInit) => (calls.push(`${i?.method ?? "GET"} ${u.replace(agent.url, "")}`), fetch(u, i))) as never;
    const src = httpPinSource({ fetch: f, agentUrl: agent.url, events: { onPinEvent: () => () => undefined, onStreamOpen: () => () => undefined } });
    const c = clip();
    const made = await src.pin(c, "dev-1", "  a   label ", async () => new Uint8Array());
    expect(made).toMatchObject({ clipId: c.id, pinnedBy: "dev-1", label: "a label", content: c.content });
    const stub = clip({ content: undefined, preview: "", filter: { status: "masked", reason: "secret-pattern" } });
    calls.length = 0;
    await expect(src.pin(stub, "dev-1", undefined, async () => new Uint8Array())).rejects.toThrow();
    expect(calls).toEqual([]);
    await src.unpin(made.id);
    await src.unpin(made.id); // already gone: no error
    expect((await src.pins()).map((p) => p.id)).not.toContain(made.id);
    const peer = clip({ deviceId: "dev-2", content: "pulled body" });
    await coreJson("POST", "/v1/test/peer-clips", { clip: peer });
    expect((await src.peerClips("dev-2")).clips.find((x) => x.id === peer.id)).toMatchObject({ preview: "" });
    const got = await src.pull("dev-2", peer.id);
    expect(got.content).toBe("pulled body");
    core.setOnline("dev-2", false);
    try {
      await expect(src.pull("dev-2", peer.id)).rejects.toThrow(/offline/);
    } finally {
      core.setOnline("dev-2", true);
    }
  });
});

describe("main process: createPinsMain (window.jolt.pins)", () => {
  function setup(state: "connected" | "unreachable" = "connected") {
    const clips = createClipboardMain({ fetch: fetch as never, agentUrl: agent.url, writeText: () => undefined, writeImage: () => undefined });
    let netting = state;
    const pins = createPinsMain({ fetch: fetch as never, agentUrl: agent.url, clipboard: clips, thisDevice: async () => "dev-1", netting: () => netting });
    return { clips, pins, setNetting: (s: typeof netting) => (netting = s) };
  }

  it("pins only a clean clip the main process listed, with its own copy; refuses stubs, unknown ids and bad labels", async () => {
    const { clips, pins } = setup();
    const ok = clip({ content: "main copy" });
    const masked = clip({ content: undefined, preview: "", filter: { status: "masked", reason: "secret-pattern", rule: "r" } });
    agent.capture(ok);
    agent.capture(masked);
    await clips.list();
    const p = await pins.pin(ok.id, " hi ");
    expect(p).toMatchObject({ clipId: ok.id, content: "main copy", label: "hi", pinnedBy: "dev-1" });
    await expect(pins.pin(masked.id, null)).rejects.toThrow(/cannot be pinned/);
    await expect(pins.pin("never-listed", null)).rejects.toThrow(/cannot be pinned/);
    await expect(pins.pin(ok.id, 42)).rejects.toThrow(/label/);
    await expect(pins.pin({}, null)).rejects.toThrow();
    await pins.unpin(p.id);
  });

  it("strips peer clips, allows Pull only for a listed clip, refuses writes while Netting is unreachable", async () => {
    const { pins, setNetting } = setup();
    const peer = clip({ deviceId: "dev-3", content: "BODY-ONLY-AFTER-PULL" });
    await coreJson("POST", "/v1/test/peer-clips", { clip: peer });
    await expect(pins.pull("dev-3", peer.id)).rejects.toThrow(/not listed/);
    const list = await pins.peers("dev-3");
    expect(JSON.stringify(list)).not.toContain("BODY-ONLY-AFTER-PULL");
    await expect(pins.peers("../dev-3")).rejects.toThrow();
    setNetting("unreachable");
    await expect(pins.pull("dev-3", peer.id)).rejects.toThrow(/offline/);
    await expect(pins.unpin("pin-x")).rejects.toThrow(/offline/);
    setNetting("connected");
    expect((await pins.pull("dev-3", peer.id)).content).toBe("BODY-ONLY-AFTER-PULL");
  });

  it("keeps the listed ids of a device's latest list only, and forgets a device whose list is 404 (review r1 nit 2)", async () => {
    const { pins } = setup();
    const a = clip({ deviceId: "dev-2" });
    await coreJson("POST", "/v1/test/peer-clips", { clip: a });
    await pins.peers("dev-2");
    await coreJson("DELETE", `/v1/test/peer-clips/${a.id}`);
    await pins.peers("dev-2");
    await expect(pins.pull("dev-2", a.id)).rejects.toThrow(/not listed/);
    await expect(pins.peers("dev-9")).rejects.toThrow();
    expect(pins.listedDevices()).toEqual(["dev-2"]);
  });

  it("forwardPins sends checked pin events and a reopen to Jolt's own page only", () => {
    const sent: unknown[][] = [];
    let pinCb: (e: PinEvent) => void = () => undefined;
    let openCb: () => void = () => undefined;
    let trusted = true;
    const wc = { isDestroyed: () => false, getURL: () => "jolt://app/", send: (...a: unknown[]) => void sent.push(a) };
    forwardPins(
      { onPinEvent: (cb) => ((pinCb = cb), () => undefined), onStreamOpen: (cb) => ((openCb = cb), () => undefined) },
      { noteEvent: checkPinEvent },
      () => wc,
      () => trusted,
    );
    pinCb({ type: "pin.removed", id: "p1" });
    pinCb({ type: "pin.removed", id: "" } as PinEvent);
    openCb();
    trusted = false;
    openCb();
    expect(sent).toEqual([
      [EVENT_CHANNELS["pins.changed"], { type: "pin.removed", id: "p1" }],
      [EVENT_CHANNELS["pins.changed"], { type: "reopen" }],
    ]);
  });
});

describe("request host queue reads (ISSUES 22; R2-3: no window for any mode)", () => {
  const req = (id: string, mode: "pick" | "save" = "pick"): JoltQueuedRequest =>
    mode === "save"
      ? { requestId: id, hostApp: "collide", app: "collide", purpose: "p", mode, accept: [], sources: [], multiple: false, saveAs: { name: "a.png", mime: "image/png", blobRef: "inline" } }
      : { requestId: id, hostApp: "shatter", app: "shatter", purpose: "p", mode, accept: ["*/*"], sources: ["clipboard"], multiple: false };
  it("forgets finished request ids after ENDED_KEEP_MS (review r1 nit 1); a request the Agent no longer lists is finished, of either mode", async () => {
    let queue: JoltQueuedRequest[] = [req("e1"), req("e2", "save")];
    const f = (async () => ({ ok: true, status: 200, json: async () => ({ requests: queue }), arrayBuffer: async () => new ArrayBuffer(0) })) as never;
    let now = Date.now();
    const realNow = Date.now;
    Date.now = () => now;
    const shown: string[] = [];
    const host = createPickerHost({
      fetch: f,
      agentUrl: "http://127.0.0.1:1",
      events: { onJoltEvent: () => () => undefined, onStreamOpen: () => () => undefined },
      onRequest: (r) => void shown.push(r.requestId),
    });
    try {
      await host.sync();
      expect(host.open().sort()).toEqual(["e1", "e2"]);
      expect(shown.sort()).toEqual(["e1", "e2"]);
      expect(host.requests().map((r) => r.mode).sort()).toEqual(["pick", "save"]);
      queue = [];
      await host.sync();
      await host.sync();
      expect(host.open()).toEqual([]);
      expect(host.ended()).toBe(2);
      // a stale read that still lists them never shows them again
      queue = [req("e1"), req("e2", "save")];
      await host.sync();
      expect(host.open()).toEqual([]);
      expect(shown).toHaveLength(2);
      queue = [];
      now += ENDED_KEEP_MS + 1;
      await host.sync();
      expect(host.ended()).toBe(0);
    } finally {
      Date.now = realNow;
      host.stop();
    }
  });

  it("an older, slower read of the queue never finishes a request opened since; a failed read is tried again", async () => {
    const answers: { requests: JoltQueuedRequest[] | null; delay: number }[] = [];
    const f = (async () => {
      const a = answers.shift() ?? { requests: [], delay: 0 };
      await new Promise((r) => setTimeout(r, a.delay));
      if (a.requests === null) throw new Error("no answer");
      return { ok: true, status: 200, json: async () => ({ requests: a.requests }), arrayBuffer: async () => new ArrayBuffer(0) };
    }) as never;
    const shown: string[] = [];
    let onOpen: () => void = () => undefined;
    const host = createPickerHost({
      fetch: f,
      agentUrl: "http://127.0.0.1:1",
      events: { onJoltEvent: () => () => undefined, onStreamOpen: (cb) => ((onOpen = cb), () => undefined) },
      onRequest: (r) => void shown.push(r.requestId),
    });
    answers.push({ requests: null, delay: 0 }, { requests: [], delay: 0 });
    host.start();
    try {
      await until(() => answers.length === 0);
      answers.push({ requests: [], delay: 200 }, { requests: [req("r1", "save")], delay: 0 });
      onOpen();
      onOpen();
      await until(() => shown.includes("r1"));
      await new Promise((r) => setTimeout(r, 300));
      expect(host.open()).toEqual(["r1"]);
      expect(host.requests().map((r) => r.requestId)).toEqual(["r1"]);
      expect(host.ended()).toBe(0);
    } finally {
      host.stop();
    }
  });
});
