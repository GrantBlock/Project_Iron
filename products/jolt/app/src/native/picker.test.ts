// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T8 (Hrongar): the main process's picker windows (picker.ts) against the fake core and Agent, with stand-in windows.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { start as startAgent } from "../../test/fakes/fakeAgent";
import { start as startCore } from "../../test/fakes/fakeCore";
import { createAgentClient, type FetchLike } from "./agentClient";
import { createPickerHost, type PickerHost } from "./picker";
import { registerBridge, PICKER_ONLY, type IpcEventLike } from "./ipc";
import { INVOKE_CHANNELS } from "./bridge";
import type { PickerFetch } from "../picker/api";
import type { JoltQueuedRequest } from "../contract";

let core: Awaited<ReturnType<typeof startCore>>;
let agent: Awaited<ReturnType<typeof startAgent>>;
const json = async (method: string, path: string, body?: unknown, token?: string) => {
  const r = await fetch(agent.url + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: (await r.json()) as Record<string, unknown> };
};
const until = async (fn: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
};

interface Win {
  req: JoltQueuedRequest;
  title: string;
  senderId: number;
  closed: boolean;
  close(): void;
}

beforeAll(async () => {
  core = await startCore({});
  agent = await startAgent({ coreUrl: core.url });
});
afterAll(async () => {
  await agent.stop();
  await core.stop();
});
beforeEach(async () => {
  await json("PUT", "/v1/jolt/test/mode", { jolt: "live", registration: "auto" });
  await json("POST", "/v1/jolt/test/reset", {});
});

function setup() {
  const wins: Win[] = [];
  let seq = 100;
  const client = createAgentClient({ fetch: ((u, i) => fetch(u, i)) as FetchLike, agentUrl: agent.url });
  const host: PickerHost = createPickerHost({
    fetch: ((u, i) => fetch(u, i)) as PickerFetch,
    agentUrl: agent.url,
    events: client,
    closeDelayMs: 0,
    openWindow: (req, title, onClosed) => {
      const w: Win = {
        req,
        title,
        senderId: ++seq,
        closed: false,
        close() {
          if (w.closed) return;
          w.closed = true;
          onClosed();
        },
      };
      wins.push(w);
      return w;
    },
  });
  client.start();
  host.start();
  return { wins, host, stop: () => (host.stop(), client.stop()) };
}

async function hostPick(over: Record<string, unknown> = {}) {
  const token = ((await json("POST", "/v1/apps/register", { app: "frag", grants: [{ scope: "shared", folder: "/T8" }] })).json.token as string);
  const requestId = `req-${Math.random().toString(36).slice(2)}`;
  const result = json("POST", "/v1/jolt/pick", { requestId, hostApp: "frag", purpose: "Add photo", mode: "pick", accept: ["image/*"], sources: ["recent", "shared"], multiple: false, ...over }, token);
  return { token, requestId, result };
}

describe("picker windows (main process)", () => {
  it("opens one window per request with the picker's title; the window may use only its own request", async () => {
    const { wins, host, stop } = setup();
    try {
      const h = await hostPick();
      await until(() => wins.some((w) => w.req.requestId === h.requestId));
      const w = wins.find((x) => x.req.requestId === h.requestId)!;
      expect(w.title).toBe("Jolt — choose for Frag: Add photo");
      expect(host.isPickerSender(w.senderId)).toBe(true);
      expect(host.isPickerSender(1)).toBe(false);
      expect(await host.call(w.senderId, "request", [])).toMatchObject({ requestId: h.requestId });
      await expect(host.call(1, "request", [])).rejects.toThrow(/not a Jolt picker/);
      await expect(host.call(w.senderId, "list", ["clipboard"])).rejects.toThrow(/does not offer/);
      await expect(host.call(w.senderId, "nope", [])).rejects.toThrow(/Unknown/);
      w.close();
      expect((await h.result).json).toEqual({ requestId: h.requestId, status: "cancelled" });
    } finally {
      stop();
    }
  });

  it("an answer may only choose a card this window was offered, and always answers the window's own request", async () => {
    const { wins, host, stop } = setup();
    try {
      const h = await hostPick();
      const put = await json("POST", "/v1/jolt/put", { name: "pick-me.png", scope: "shared", folder: "/T8/unit", contentBase64: "iVBORw0KGgo=" }, h.token);
      await until(() => wins.some((w) => w.req.requestId === h.requestId));
      const w = wins.find((x) => x.req.requestId === h.requestId)!;
      const forged = { ...(put.json as object), id: "forged-id" };
      await expect(host.call(w.senderId, "answer", [{ requestId: "someone-else", status: "ok", items: [{ kind: "item", item: forged }] }])).rejects.toThrow(/listed/);
      const cards = (await host.call(w.senderId, "list", ["recent"])) as { id: string; item: unknown }[];
      const card = cards.find((c) => c.id === put.json.id)!;
      await host.call(w.senderId, "answer", [{ requestId: "someone-else", status: "ok", items: [{ kind: "item", item: card.item }] }]);
      const res = (await h.result).json as { requestId: string; status: string; localPath?: string };
      expect(res.requestId).toBe(h.requestId);
      expect(res.status).toBe("ok");
      expect(res.localPath).toBeTruthy();
      await until(() => w.closed);
      await expect(host.call(w.senderId, "answer", [{ requestId: h.requestId, status: "cancelled" }])).rejects.toThrow();
    } finally {
      stop();
    }
  });

  it("a request the host gave up on closes its window", async () => {
    const { wins, stop } = setup();
    try {
      const ac = new AbortController();
      const token = ((await json("POST", "/v1/apps/register", { app: "frag" })).json.token as string);
      const requestId = `req-gone-${Date.now()}`;
      fetch(agent.url + "/v1/jolt/pick", { method: "POST", signal: ac.signal, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ requestId, hostApp: "frag", purpose: "Add photo", mode: "pick", accept: [], sources: ["recent"], multiple: false }) }).catch(() => undefined);
      await until(() => wins.some((w) => w.req.requestId === requestId));
      ac.abort();
      await until(() => wins.find((w) => w.req.requestId === requestId)!.closed);
    } finally {
      stop();
    }
  });
});

describe("IPC: picker windows and the main window are kept apart", () => {
  it("a picker window is refused every other channel; only a picker window reaches jolt:picker-call", async () => {
    const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
    const calls: unknown[][] = [];
    registerBridge({
      ipcMain: { handle: (c, h) => void handlers.set(c, h) },
      isTrusted: (url) => url.startsWith("jolt://app/"),
      settings: { get: () => ({}), save: (v: unknown) => v } as never,
      netting: { status: () => ({ state: "connected", coreReachable: true }) },
      shared: {} as never,
      explorer: {} as never,
      files: {} as never,
      conflict: { answer: async () => undefined },
      clipboard: {} as never,
      picker: { isPickerSender: (id) => id === 7, call: async (...a) => (calls.push(a), "ok") },
      hostApps: { registrations: async () => [], decide: async () => undefined },
    });
    const frame = { senderFrame: { url: "jolt://app/?picker=r-1" } };
    const fromPicker = { ...frame, sender: { id: 7 } };
    const fromMain = { senderFrame: { url: "jolt://app/" }, sender: { id: 1 } };
    expect(await handlers.get(INVOKE_CHANNELS["settings.get"])!(fromPicker)).toEqual({ ok: false, error: PICKER_ONLY });
    expect(await handlers.get(INVOKE_CHANNELS["hostApps.registrations"])!(fromPicker)).toEqual({ ok: false, error: PICKER_ONLY });
    expect((await handlers.get(INVOKE_CHANNELS["picker.call"])!(fromMain, "request", [])) as { ok: boolean }).toMatchObject({ ok: false });
    expect(await handlers.get(INVOKE_CHANNELS["picker.call"])!(fromPicker, "list", ["recent"])).toEqual({ ok: true, value: "ok" });
    expect(calls).toEqual([[7, "list", ["recent"]]]);
    expect(await handlers.get(INVOKE_CHANNELS["settings.get"])!(fromMain)).toEqual({ ok: true, value: {} });
    expect((await handlers.get(INVOKE_CHANNELS["hostApps.decide"])!(fromMain, 5, "yes")) as { ok: boolean }).toMatchObject({ ok: false });
    expect(await handlers.get(INVOKE_CHANNELS["hostApps.decide"])!(fromMain, "reg-1", true)).toEqual({ ok: true, value: undefined });
  });
});
