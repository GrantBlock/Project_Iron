// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// R2-3 (Lydia; replaces the T8 picker-window unit tests, Grant-approved, tickets/T13.md, ISSUES 29): the main process's request host
// (picker.ts) opens NO window for any mode. A pick or a save request is shown in the main window as a tab (onRequest), and the page
// answers with references / a location and a name, which the host checks and looks up itself. Against the fake core and Agent.
// Contract: test/R2-3-CONTRACT.md section 5. The security checks of the old window tests carry over as the checks below.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { start as startAgent } from "../../test/fakes/fakeAgent";
import { start as startCore } from "../../test/fakes/fakeCore";
import { createAgentClient, type FetchLike } from "./agentClient";
import { createPickerHost, type PickerHost } from "./picker";
import { registerBridge, UNTRUSTED_SENDER, type IpcEventLike } from "./ipc";
import { INVOKE_CHANNELS } from "./bridge";
import { createHttpApi, type FetchFn } from "../explorer/api";
import { createHttpLocalApi } from "../explorer/local";
import { stripClipList } from "../clipboard/strip";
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
let n = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}${(n++).toString(36)}`;
/** mkdir -p in the fake core. */
async function mkdirp(path: string): Promise<void> {
  let acc = "";
  for (const part of path.split("/").filter(Boolean)) {
    acc += `/${part}`;
    const r = await fetch(`${core.url}/v1/fs/mkdir`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: acc }) });
    if (!r.ok) throw new Error(`mkdir ${acc}: ${r.status}`);
  }
}
const PNG_B64 = "iVBORw0KGgo=";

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
  const shown: JoltQueuedRequest[] = [];
  const client = createAgentClient({ fetch: ((u, i) => fetch(u, i)) as FetchLike, agentUrl: agent.url });
  const shared = createHttpApi(((u: string, i?: RequestInit) => fetch(u, i)) as unknown as FetchFn, agent.url);
  const local = createHttpLocalApi(((u: string, i?: RequestInit) => fetch(u, i)) as unknown as FetchFn, agent.url);
  // No openWindow and no closeDelayMs: the host has no window to open (R2-3).
  const host: PickerHost = createPickerHost({
    fetch: ((u, i) => fetch(u, i)) as PickerFetch,
    agentUrl: agent.url,
    events: client,
    resolve: { listShared: (p) => shared.list(p), local, clips: async () => stripClipList(await (await fetch(`${agent.url}/v1/clips`)).json()) },
    onRequest: (r) => void shown.push(r),
  });
  client.start();
  host.start();
  return { host, shown, shared, stop: () => (host.stop(), client.stop()) };
}

async function register(app: "frag" | "collide", grants?: unknown) {
  return (await json("POST", "/v1/apps/register", { app, ...(grants ? { grants } : {}) })).json.token as string;
}
async function hostPick(token: string, over: Record<string, unknown> = {}) {
  const requestId = uid("pick");
  const result = json("POST", "/v1/jolt/pick", { requestId, hostApp: "frag", purpose: "Add photo", mode: "pick", accept: ["image/*"], sources: ["shared"], multiple: false, ...over }, token);
  return { requestId, result };
}
async function hostSave(token: string, name = "snip.png", over: Record<string, unknown> = {}) {
  const requestId = uid("save");
  const result = json("POST", "/v1/jolt/save", { requestId, hostApp: "collide", purpose: "Save snip", mode: "save", accept: [], sources: [], multiple: false, saveAs: { name, mime: "image/png", blobRef: "inline" }, contentBase64: PNG_B64, ...over }, token);
  return { requestId, result };
}

describe("no window for any mode (R2-3)", () => {
  it("a pick and a save are both shown in the main window as requests; none opens a window; both are listed", async () => {
    const { host, shown, stop } = setup();
    try {
      expect(Object.keys(host)).not.toEqual(expect.arrayContaining(["call"]));
      expect("call" in host).toBe(false);
      expect("isPickerSender" in host).toBe(false);
      const p = await hostPick(await register("frag"));
      const s = await hostSave(await register("collide"));
      await until(() => host.requests().length === 2);
      expect(shown.map((r) => r.requestId).sort()).toEqual([p.requestId, s.requestId].sort());
      expect(host.requests().find((r) => r.requestId === s.requestId)).toMatchObject({ mode: "save", saveAs: { name: "snip.png" } });
      expect(host.requests().find((r) => r.requestId === p.requestId)).toMatchObject({ mode: "pick" });
      await host.answerPick(p.requestId, null);
      await host.answerPick(s.requestId, null);
      expect((await p.result).json).toMatchObject({ status: "cancelled" });
      expect((await s.result).json).toEqual({ requestId: s.requestId, status: "cancelled" });
      expect(host.requests()).toEqual([]);
    } finally {
      stop();
    }
  });

  it("a request the host gave up on (the Agent reset) leaves the list, of either mode", async () => {
    const { host, stop } = setup();
    try {
      const s = await hostSave(await register("collide"));
      await until(() => host.requests().length === 1);
      await json("POST", "/v1/jolt/test/reset", {});
      await until(() => host.requests().length === 0);
      expect((await s.result).json).toMatchObject({ status: "cancelled" });
    } finally {
      stop();
    }
  });
});

describe("answerSave: Save here", () => {
  it("Shared: checks, then the Agent writes the host's bytes into the folder; the host's answer is the new Item; once only", async () => {
    const { host, stop } = setup();
    try {
      const token = await register("collide");
      const folder = `/${uid("R23u")}/sub`;
      const s = await hostSave(token, "suggested.png");
      await until(() => host.requests().length === 1);
      const name = `${uid("typed")}.png`;
      await mkdirp(folder);
      const first = host.answerSave(s.requestId, { name, loc: folder });
      const second = host.answerSave(s.requestId, { name, loc: folder });
      await Promise.allSettled([first, second]);
      const res = (await s.result).json as { status: string; items: { item: { path: string; name: string; sourceApp: string; scope: string } }[] };
      expect(res.status).toBe("ok");
      expect(res.items).toHaveLength(1);
      expect(res.items[0]!.item).toMatchObject({ scope: "shared", name, path: `${folder}/${name}`, sourceApp: "collide" });
      expect(host.requests()).toEqual([]);
      const names = ((await (await fetch(`${core.url}/v1/fs/list?path=${encodeURIComponent(folder)}`)).json()) as { items: { name: string }[] }).items.map((i) => i.name);
      expect(names).toEqual([name]); // one file, no " (2)": the second call sent nothing
    } finally {
      stop();
    }
  });

  it("This PC: the main process turns pc-1:/dir into the OS path itself; the file is written there with the host's bytes", async () => {
    const { host, stop } = setup();
    try {
      const token = await register("collide");
      const dir = uid("r23pc");
      mkdirSync(join(agent.localRoot, dir), { recursive: true });
      const s = await hostSave(token);
      await until(() => host.requests().length === 1);
      const name = `${uid("loc")}.png`;
      await host.answerSave(s.requestId, { name, loc: `pc-1:/${dir}` });
      const res = (await s.result).json as { status: string; items: { item: { path: string; scope: string } }[] };
      expect(res.items[0]!.item).toMatchObject({ scope: "local", path: join(agent.localRoot, dir, name) });
      expect(readFileSync(res.items[0]!.item.path).length).toBeGreaterThan(0);
    } finally {
      stop();
    }
  });

  it("refuses, sends nothing and keeps the request open for: an unsafe name, another PC, `..`, a path of this PC given as an OS path, an archive, a folder that is not there, a pick request, an unknown id", async () => {
    const { host, stop } = setup();
    try {
      const token = await register("collide");
      const s = await hostSave(token);
      const p = await hostPick(await register("frag"));
      await until(() => host.requests().length === 2);
      const ok = "/Inbox";
      for (const name of ["", "a/b.png", "a\\b.png", "..", ".", "con.txt", "x:y.png", "a.", "a ", "a*b.png", "a‮b.png"]) {
        await expect(host.answerSave(s.requestId, { name, loc: ok }), JSON.stringify(name)).rejects.toThrow();
      }
      for (const loc of ["pc-2:/Documents", "dev-2:/Documents", "/a/../b", "pc-1:/../x", agent.localRoot, "relative/dir", "", "/a/b.jolt/content", "/a/B.ZIP", "/a/b.zip/sub", `/${uid("no-such")}/deeper`, "pc-1:/no-such-dir-r23"]) {
        await expect(host.answerSave(s.requestId, { name: "ok.png", loc }), loc).rejects.toThrow();
      }
      await expect(host.answerSave(p.requestId, { name: "ok.png", loc: ok })).rejects.toThrow(); // a pick is not a save
      await expect(host.answerSave("someone-else", { name: "ok.png", loc: ok })).rejects.toThrow(/no longer open/);
      await expect(host.answerPick(s.requestId, [{ kind: "clip", id: "c1" }])).rejects.toThrow(); // refs do not answer a save
      await expect(host.answerSave(s.requestId, { name: "ok.png", loc: ok, extra: 1 } as never)).rejects.toThrow();
      await expect(host.answerSave(s.requestId, "pc-1:/x" as never)).rejects.toThrow();
      // nothing was written; both requests are still open and still waiting
      expect(host.requests().map((r) => r.requestId).sort()).toEqual([p.requestId, s.requestId].sort());
      const got = await json("GET", "/v1/jolt/log");
      expect((got.json.entries as { action: string }[]).filter((e) => e.action === "save")).toEqual([]);
      await host.answerPick(s.requestId, null);
      await host.answerPick(p.requestId, null);
      await Promise.all([s.result, p.result]);
    } finally {
      stop();
    }
  });

  it("the Shared root is a place to save; the file is /<name>", async () => {
    const { host, stop } = setup();
    try {
      const s = await hostSave(await register("collide"));
      await until(() => host.requests().length === 1);
      const name = `${uid("root")}.png`;
      await host.answerSave(s.requestId, { name, loc: "/" });
      expect(((await s.result).json as { items: { item: { path: string } }[] }).items[0]!.item.path).toBe(`/${name}`);
    } finally {
      stop();
    }
  });
});

describe("IPC: the request channels belong to Jolt's own main page", () => {
  it("requests.answer routes null / references / {name, loc} to answerPick or answerSave, and refuses any frame that is not Jolt's page", async () => {
    const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
    const calls: unknown[][] = [];
    registerBridge({
      ipcMain: { handle: (c: string, h: (event: IpcEventLike, ...args: unknown[]) => unknown) => void handlers.set(c, h) },
      isTrusted: (url: string) => url.startsWith("jolt://app/"),
      settings: { get: () => ({}), save: (v: unknown) => v } as never,
      netting: { status: () => ({ state: "connected", coreReachable: true }) },
      shared: {} as never,
      explorer: {} as never,
      files: {} as never,
      conflict: { answer: async () => undefined },
      clipboard: {} as never,
      picker: { requests: () => [], answerPick: async (...a: unknown[]) => void calls.push(["pick", ...a]), answerSave: async (...a: unknown[]) => void calls.push(["save", ...a]) },
      hostApps: { registrations: async () => [], decide: async () => undefined },
    } as never);
    const fromMain: IpcEventLike = { senderFrame: { url: "jolt://app/" }, sender: { id: 1 } };
    const fromOldPickerUrl: IpcEventLike = { senderFrame: { url: "https://example.test/?picker=r-1" }, sender: { id: 7 } };
    const answer = INVOKE_CHANNELS["requests.answer"];
    expect(await handlers.get(answer)!(fromMain, "r-1", null)).toEqual({ ok: true, value: undefined });
    expect(await handlers.get(answer)!(fromMain, "r-2", [{ kind: "clip", id: "c" }])).toEqual({ ok: true, value: undefined });
    expect(await handlers.get(answer)!(fromMain, "r-3", { name: "a.png", loc: "/Inbox" })).toEqual({ ok: true, value: undefined });
    expect(calls).toEqual([["pick", "r-1", null], ["pick", "r-2", [{ kind: "clip", id: "c" }]], ["save", "r-3", { name: "a.png", loc: "/Inbox" }]]);
    expect(await handlers.get(answer)!(fromOldPickerUrl, "r-4", { name: "a.png", loc: "/Inbox" })).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(await handlers.get(INVOKE_CHANNELS["requests.list"])!(fromOldPickerUrl)).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(calls).toHaveLength(3);
    // there is no picker channel any more
    expect(Object.keys(INVOKE_CHANNELS)).not.toContain("picker.call");
    expect(handlers.has("jolt:picker-call")).toBe(false);
  });
});
