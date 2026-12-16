// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// R2-2 (Hrongar): the main process opens no window for any request (R2-3: also a save); the main page lists the open picks and
// answers with references, which the host looks up again itself (fake core and Agent).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { start as startAgent } from "../../test/fakes/fakeAgent";
import { start as startCore } from "../../test/fakes/fakeCore";
import { createAgentClient, type FetchLike } from "./agentClient";
import { createPickerHost } from "./picker";
import { createHttpApi, type FetchFn } from "../explorer/api";
import { stripClipList } from "../clipboard/strip";
import type { PickerFetch } from "../picker/api";
import { httpRequestSource } from "../picker/requests";
import { createHttpLocalApi } from "../explorer/local";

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
  const shown: string[] = [];
  let changed = 0;
  const client = createAgentClient({ fetch: ((u, i) => fetch(u, i)) as FetchLike, agentUrl: agent.url });
  const shared = createHttpApi(((u: string, i?: RequestInit) => fetch(u, i)) as unknown as FetchFn, agent.url);
  const host = createPickerHost({
    fetch: ((u, i) => fetch(u, i)) as PickerFetch,
    agentUrl: agent.url,
    events: client,
    resolve: { listShared: (p) => shared.list(p), clips: async () => stripClipList(await (await fetch(`${agent.url}/v1/clips`)).json()) },
    onRequest: (req) => void shown.push(req.requestId),
    onRequestsChanged: () => void changed++,
  });
  client.start();
  host.start();
  return { host, shown, changes: () => changed, stop: () => (host.stop(), client.stop()) };
}

async function pick(token: string, over: Record<string, unknown> = {}) {
  const requestId = `req-${Math.random().toString(36).slice(2)}`;
  const result = json("POST", "/v1/jolt/pick", { requestId, hostApp: "frag", purpose: "Add photo", mode: "pick", accept: ["image/*"], sources: ["shared"], multiple: false, ...over }, token);
  return { requestId, result };
}

describe("pick requests in the main window (R2-2)", () => {
  it("no window; the main window is shown; the answer is the host's own lookup of the reference, sent once", async () => {
    const { host, shown, changes, stop } = setup();
    try {
      const token = (await json("POST", "/v1/apps/register", { app: "frag", grants: [{ scope: "shared", folder: "/T8" }] })).json.token as string;
      const png = (await json("POST", "/v1/jolt/put", { name: "r22.png", scope: "shared", folder: "/T8/r22u", contentBase64: "iVBORw0KGgo=" }, token)).json as { id: string; path: string };
      const md = (await json("POST", "/v1/jolt/put", { name: "r22.md", scope: "shared", folder: "/T8/r22u", contentBase64: "IyBu" }, token)).json as { id: string; path: string };
      const h = await pick(token);
      await until(() => host.requests().some((r) => r.requestId === h.requestId));
      expect(shown).toEqual([h.requestId]);
      expect(changes()).toBeGreaterThan(0);
      await expect(host.answerPick(h.requestId, [{ kind: "item", loc: md.path, id: md.id }])).rejects.toThrow();
      await expect(host.answerPick(h.requestId, [{ kind: "item", item: { id: png.id } }])).rejects.toThrow();
      await expect(host.answerPick("someone-else", null)).rejects.toThrow(/no longer open/);
      const first = host.answerPick(h.requestId, [{ kind: "item", loc: png.path, id: png.id }]);
      const second = host.answerPick(h.requestId, [{ kind: "item", loc: png.path, id: png.id }]);
      await Promise.all([first, second]);
      const res = (await h.result).json as { status: string; items: { item: { id: string } }[]; localPath?: string };
      expect(res.status).toBe("ok");
      expect(res.items[0]!.item.id).toBe(png.id);
      expect(res.localPath).toBeTruthy();
      expect(host.requests()).toEqual([]);
    } finally {
      stop();
    }
  });

  it("cancel answers cancelled; a request the host gave up on leaves the list", async () => {
    const { host, stop } = setup();
    try {
      const token = (await json("POST", "/v1/apps/register", { app: "frag" })).json.token as string;
      const a = await pick(token);
      await until(() => host.requests().length === 1);
      await host.answerPick(a.requestId, null);
      expect((await a.result).json).toEqual({ requestId: a.requestId, status: "cancelled" });
      const b = await pick(token);
      await until(() => host.requests().length === 1);
      await json("POST", "/v1/jolt/test/reset", {});
      await until(() => host.requests().length === 0);
      expect((await b.result).json).toMatchObject({ status: "cancelled" });
    } finally {
      stop();
    }
  });
});

describe("the browser build's request source (R2-3: save requests too)", () => {
  it("lists pick and save requests; answerSave writes into the folder; Save here for This PC resolves the OS path in the page", async () => {
    const client = createAgentClient({ fetch: ((u, i) => fetch(u, i)) as FetchLike, agentUrl: agent.url });
    const f = ((u: string, i?: RequestInit) => fetch(u, i)) as unknown as FetchFn;
    const source = httpRequestSource(((u: string, i?: unknown) => fetch(u, i as RequestInit)) as never, agent.url, client, { shared: createHttpApi(f, agent.url), local: createHttpLocalApi(f, agent.url) });
    const token = (await json("POST", "/v1/apps/register", { app: "collide" })).json.token as string;
    const requestId = `req-s-${Math.random().toString(36).slice(2)}`;
    const result = json("POST", "/v1/jolt/save", { requestId, hostApp: "collide", purpose: "Save snip", mode: "save", accept: [], sources: [], multiple: false, saveAs: { name: "s.png", mime: "image/png", blobRef: "inline" }, contentBase64: "iVBORw0KGgo=" }, token);
    let list = await source.list();
    for (let i = 0; i < 100 && !list.some((r) => r.requestId === requestId); i++) {
      await new Promise((r) => setTimeout(r, 20));
      list = await source.list();
    }
    expect(list.find((r) => r.requestId === requestId)).toMatchObject({ mode: "save" });
    await expect(source.answerSave(requestId, { name: "../x.png", loc: "/Inbox" })).rejects.toThrow();
    await expect(source.answerSave(requestId, { name: "ok.png", loc: "pc-2:/Documents" })).rejects.toThrow();
    const name = `${Math.random().toString(36).slice(2)}.png`;
    await source.answerSave(requestId, { name, loc: "pc-1:/" });
    const res = (await result).json as { status: string; items: { item: { scope: string; name: string } }[] };
    expect(res.items[0]!.item).toMatchObject({ scope: "local", name });
  });
});
