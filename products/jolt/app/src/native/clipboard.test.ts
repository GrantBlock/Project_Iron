// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T6 (Coder): the stub rule (src/clipboard/strip.ts), the main-process side of window.jolt.clipboard (clipboard.ts), its IPC
// channels with the JOLT_E2E log (ipc.ts) and the Agent client's clip events, against fakes and the T2 fake Agent.
// Synthetic data only; the secret-shaped value is assembled at run time.
import { describe, expect, it } from "vitest";
import { start as startAgent } from "../../test/fakes/fakeAgent";
import { start as startCore } from "../../test/fakes/fakeCore";
import { clipChangeOf, stripClip, stripClipList, type ClipChange } from "../clipboard/strip";
import type { Clip } from "../contract";
import { createAgentClient, type FetchLike } from "./agentClient";
import { CLIPBOARD_CHANNEL_PREFIX, INVOKE_CHANNELS } from "./bridge";
import { checkWrite, createClipboardMain, type ClipFetch } from "./clipboard";
import { forwardClipChanges, registerBridge, type IpcEventLike } from "./ipc";

const SECRET = ["s", "k", "-", "UNIT", "-", "x".repeat(20)].join("");
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

const clean = (o: Partial<Clip> = {}): Clip => ({
  id: "c1",
  deviceId: "dev-1",
  sourceApp: "other-app",
  capturedAt: "2026-12-13T10:00:00.000Z",
  type: "text",
  content: "hello",
  preview: "hello",
  size: 5,
  sha256: "0".repeat(64),
  filter: { status: "clean" },
  ...o,
});
const leakyStub = (id = "m1") => ({ ...clean({ id }), content: SECRET, blobRef: "blob-evil", preview: SECRET, filter: { status: "masked", reason: "secret-pattern", rule: "unit-rule" } });

describe("stripClip", () => {
  it("keeps a clean clip as it is", () => {
    expect(stripClip(clean())).toEqual(clean());
  });
  it("drops content, blobRef, preview and the rule id of a masked or blocked clip, whatever it carries", () => {
    const s = stripClip(leakyStub())!;
    expect(s).toEqual({ ...clean({ id: "m1" }), content: undefined, preview: "", size: 0, sha256: "", filter: { status: "masked", reason: "secret-pattern" } });
    expect("content" in s && s.content !== undefined).toBe(false);
    expect(JSON.stringify(s)).not.toContain(SECRET);
    expect(JSON.stringify(s)).not.toContain("blob-evil");
    expect(JSON.stringify(s)).not.toContain("unit-rule");
  });
  it("drops what is not a clip, and a clip with a status it does not know (fail closed)", () => {
    expect(stripClip(null)).toBeNull();
    expect(stripClip("x")).toBeNull();
    expect(stripClip({ ...leakyStub(), filter: { status: "strange" } })).toBeNull();
    expect(stripClipList({ clips: [clean(), leakyStub(), 3] }).map((c) => c.id)).toEqual(["c1", "m1"]);
    expect(stripClipList({})).toEqual([]);
  });
  it("strips clip.captured and passes clip.deleted; any other event is not a clip change", () => {
    const change = clipChangeOf({ type: "clip.captured", clip: leakyStub() });
    expect(change?.type).toBe("captured");
    expect(JSON.stringify(change)).not.toContain(SECRET);
    expect(clipChangeOf({ type: "clip.deleted", id: "c1" })).toEqual({ type: "deleted", id: "c1" });
    expect(clipChangeOf({ type: "item.changed", path: "/x" })).toBeNull();
    expect(clipChangeOf({ type: "clip.deleted" })).toBeNull();
  });
});

describe("createClipboardMain", () => {
  const setup = (clips: unknown[]) => {
    const calls: string[] = [];
    const texts: string[] = [];
    const images: Uint8Array[] = [];
    const fetch: ClipFetch = async (url, init) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      return { ok: true, status: 200, json: async () => ({ clips }), arrayBuffer: async () => PNG.slice().buffer };
    };
    const m = createClipboardMain({ fetch, agentUrl: "http://127.0.0.1:1/", writeText: (t) => texts.push(t), writeImage: (p) => images.push(p) });
    return { m, calls, texts, images };
  };

  it("lists the clips with every stub stripped", async () => {
    const { m } = setup([clean(), leakyStub()]);
    const list = await m.list();
    expect(list.map((c) => c.id)).toEqual(["c1", "m1"]);
    expect(JSON.stringify(list)).not.toContain(SECRET);
  });

  it("gives a clean clip's content, and refuses a stub or an unknown id without asking the Agent", async () => {
    const { m, calls } = setup([clean(), clean({ id: "i1", type: "image", content: undefined, preview: "", blobRef: "b1" }), leakyStub()]);
    await m.list();
    calls.length = 0;
    await expect(m.content("m1")).rejects.toThrow(/no content/);
    await expect(m.content("nope")).rejects.toThrow(/no content/);
    await expect(m.content(42)).rejects.toThrow(/clip id/);
    expect(calls).toEqual([]);
    expect(await m.content("c1")).toEqual({ text: "hello" });
    expect(await m.content("i1")).toEqual({ mime: "image/png", base64: b64(PNG) });
    expect(calls).toEqual(["GET http://127.0.0.1:1/v1/clips/i1/blob"]);
  });

  it("follows the event stream: a clip captured later can be read, a deleted one cannot", async () => {
    const { m } = setup([]);
    await m.list();
    expect(m.noteChange({ type: "captured", clip: clean({ id: "late", content: "later" }) })).toEqual({ type: "captured", clip: clean({ id: "late", content: "later" }) });
    expect(await m.content("late")).toEqual({ text: "later" });
    m.noteChange({ type: "deleted", id: "late" });
    await expect(m.content("late")).rejects.toThrow();
    const sent = m.noteChange({ type: "captured", clip: leakyStub("live") as unknown as Clip });
    expect(JSON.stringify(sent)).not.toContain(SECRET);
    await expect(m.content("live")).rejects.toThrow();
  });

  it("hands text and PNGs to the clipboard, records the last write, and refuses any other shape", async () => {
    const { m, texts, images } = setup([]);
    expect(m.lastWrite()).toBeNull();
    await m.write({ kind: "text", text: "copied" });
    expect(texts).toEqual(["copied"]);
    expect(m.lastWrite()).toEqual({ kind: "text", text: "copied" });
    await m.write({ kind: "image", mime: "image/png", base64: b64(PNG) });
    expect(images[0]).toEqual(PNG);
    expect(m.lastWrite()).toEqual({ kind: "image", mime: "image/png", base64: b64(PNG) });
    for (const bad of [null, "x", { kind: "text" }, { kind: "text", text: 1 }, { kind: "text", text: "a", extra: 1 }, { kind: "image", mime: "image/jpeg", base64: "AAAA" }, { kind: "image", mime: "image/png", base64: "**" }, { kind: "html", html: "<b>" }]) {
      expect(() => checkWrite(bad), JSON.stringify(bad)).toThrow();
    }
    await expect(m.write({ kind: "image", mime: "image/png", base64: b64(Uint8Array.from([1, 2, 3])) })).rejects.toThrow(/PNG/);
    expect(texts).toHaveLength(1);
  });

  it("deletes one clip and clears the history on the Agent", async () => {
    const { m, calls } = setup([]);
    await m.delete("a b");
    await m.clear();
    expect(calls).toEqual(["DELETE http://127.0.0.1:1/v1/clips/a%20b", "DELETE http://127.0.0.1:1/v1/clips"]);
    await expect(m.delete("")).rejects.toThrow();
  });
});

describe("the jolt:clipboard-* channels", () => {
  it("log every reply exactly as it crosses (JOLT_E2E), refuse other senders, and forward stripped changes", async () => {
    type Handler = (event: IpcEventLike, ...args: unknown[]) => unknown;
    const handlers = new Map<string, Handler>();
    const log: { channel: string; json: string }[] = [];
    const ipcLog = (channel: string, value: unknown) => log.push({ channel, json: JSON.stringify(value) });
    const fetch: ClipFetch = async () => ({ ok: true, status: 200, json: async () => ({ clips: [leakyStub()] }), arrayBuffer: async () => new ArrayBuffer(0) });
    const clipboard = createClipboardMain({ fetch, agentUrl: "http://127.0.0.1:1", writeText: () => undefined, writeImage: () => undefined });
    const none = async () => undefined;
    registerBridge({
      ipcMain: { handle: (c, h) => void handlers.set(c, h) },
      isTrusted: (url) => url.startsWith("jolt://app/"),
      settings: { get: () => ({}) as never, save: (v) => v as never },
      netting: { status: () => ({ state: "connected", coreReachable: true }) },
      shared: {} as never,
      explorer: { load: () => ({}) as never, save: (v) => v as never },
      files: { upload: none as never, pick: async () => [], save: async () => false },
      conflict: { answer: none },
      clipboard,
      ipcLog,
    });
    const ok = { senderFrame: { url: "jolt://app/" } };
    const reply = (await handlers.get(INVOKE_CHANNELS["clipboard.list"])!(ok)) as { ok: true; value: Clip[] };
    expect(reply.ok).toBe(true);
    expect(reply.value[0]!.preview).toBe("");
    expect(await handlers.get(INVOKE_CHANNELS["clipboard.list"])!({ senderFrame: { url: "https://elsewhere.example/" } })).toEqual({ ok: false, error: expect.any(String) });
    expect(await handlers.get(INVOKE_CHANNELS["clipboard.content"])!(ok, "m1")).toEqual({ ok: false, error: expect.any(String) });
    await handlers.get(INVOKE_CHANNELS["settings.get"])!(ok);
    expect(log.map((e) => e.channel)).toEqual(["jolt:clipboard-list", "jolt:clipboard-list", "jolt:clipboard-content"]);
    expect(log.every((e) => e.channel.startsWith(CLIPBOARD_CHANNEL_PREFIX))).toBe(true);
    expect(log.map((e) => e.json).join("\n")).not.toContain(SECRET);

    // forwarding: the change is stripped again, sent only to Jolt's own page, and logged as sent
    const listeners: ((c: ClipChange) => void)[] = [];
    const sent: unknown[][] = [];
    let url = "jolt://app/";
    forwardClipChanges({ onClipChanged: (cb) => (listeners.push(cb), () => undefined) }, clipboard, () => ({ isDestroyed: () => false, getURL: () => url, send: (...a) => sent.push(a) }), (u) => u.startsWith("jolt://app/"), ipcLog);
    listeners[0]!({ type: "captured", clip: leakyStub("live") as unknown as Clip });
    url = "https://elsewhere.example/";
    listeners[0]!({ type: "deleted", id: "live" });
    expect(sent).toHaveLength(1);
    expect(sent[0]![0]).toBe("jolt:clipboard-changed");
    expect(JSON.stringify(sent)).not.toContain(SECRET);
    expect(log.at(-1)!.channel).toBe("jolt:clipboard-changed");
  });
});

describe("clip events of the Agent client (T6)", () => {
  it("reports clip.captured (stripped) and clip.deleted from the fake Agent, and when the stream opens", async () => {
    const core = await startCore({});
    const agent = await startAgent({ coreUrl: core.url });
    const client = createAgentClient({ fetch: (u, i) => fetch(u, i) as ReturnType<FetchLike>, agentUrl: agent.url });
    const seen: ClipChange[] = [];
    let opened = 0;
    client.onClipChanged((c) => seen.push(c));
    client.onStreamOpen(() => opened++);
    try {
      client.start();
      const end = Date.now() + 5000;
      while (opened === 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
      expect(opened).toBe(1);
      agent.capture(clean({ id: "e1" }));
      // the T2 schema lets a preview through on a stub: the client drops it
      agent.capture({ ...clean({ id: "e2" }), content: undefined, preview: `leak ${SECRET}`, filter: { status: "blocked", reason: "os-private" } });
      await fetch(`${agent.url}/v1/clips/e1`, { method: "DELETE" });
      while (seen.length < 3 && Date.now() < end + 3000) await new Promise((r) => setTimeout(r, 25));
      expect(seen.map((c) => (c.type === "captured" ? `+${c.clip.id}` : `-${c.id}`))).toEqual(["+e1", "+e2", "-e1"]);
      expect(JSON.stringify(seen)).not.toContain(SECRET);
    } finally {
      client.stop();
      await agent.stop();
      await core.stop();
    }
  }, 15000);
});
