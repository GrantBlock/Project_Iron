// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T8 contract tests for the fake Netting Agent's host-app side (Lydia, written before the code). Contract: ../T8-CONTRACT.md section 3.
// No UI here: the test plays Jolt's part by calling the Jolt-facing endpoints (/v1/jolt/requests/*), so the relay, the grants, the
// log, localPath and the masked-clip refusals are checked without a window. The T2 stub behaviour (mode "stub", the default) is
// checked by agent.contract.test.ts and must keep passing.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ItemSchema, PickResultSchema, PinnedClipSchema } from "../../src/contract";
import { start as startAgent } from "../fakes/fakeAgent";
import { start as startCore } from "../fakes/fakeCore";
import { b64, del, eventAfter, expectError, expectSchema, get, makeClip, post, put, q, stubClip, until } from "./helpers";

vi.setConfig({ testTimeout: 20000 });

const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const SENTINEL = "ZZ-T8-SYNTHETIC-CONTENT-ZZ";

let core: Awaited<ReturnType<typeof startCore>>;
let agent: Awaited<ReturnType<typeof startAgent>>;
let n = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}${(n++).toString(36)}`;

type J = Record<string, unknown>;
const mode = (m: J) => put(agent.url, "/v1/jolt/test/mode", m);
const reset = () => post(agent.url, "/v1/jolt/test/reset", {});

async function register(app: string, grants?: { scope: string; folder: string }[]): Promise<string> {
  const r = await post(agent.url, "/v1/apps/register", grants === undefined ? { app } : { app, grants });
  expect(r.status).toBe(200);
  return (r.json as { token: string }).token;
}

const pickBody = (over: J = {}) => ({
  requestId: uid("req"),
  hostApp: "frag",
  purpose: "Add photo",
  mode: "pick",
  accept: ["image/*"],
  sources: ["recent", "clipboard", "local", "shared"],
  multiple: false,
  ...over,
});

/** Starts a host call without waiting; resolves with the pending HTTP result and the request id once Jolt's queue shows it. */
async function hostPick(token: string, body: J = {}, path = "/v1/jolt/pick") {
  const b = pickBody(body);
  const ac = new AbortController();
  const result = fetch(agent.url + path, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(b), signal: ac.signal }).then(async (r) => ({
    status: r.status,
    json: (await r.json()) as J,
  }));
  result.catch(() => undefined);
  await until(async () => ((await get(agent.url, "/v1/jolt/requests")).json as { requests: { requestId: string }[] }).requests.some((r) => r.requestId === b.requestId), 5000, "the request in the queue");
  return { id: b.requestId as string, body: b, result, abort: () => ac.abort() };
}

const answer = (id: string, body: J) => post(agent.url, `/v1/jolt/requests/${encodeURIComponent(id)}/result`, body);
const log = async () => ((await get(agent.url, "/v1/jolt/log")).json as { entries: { at: string; app: string; action: string; itemId?: string; outcome?: string }[] }).entries;

/** A Shared file written with the granted put; the Item the Agent answers. */
async function putShared(token: string, name: string, bytes: Uint8Array | string, folder = "/T8/files", extra: J = {}) {
  const r = await post(agent.url, "/v1/jolt/put", { name, scope: "shared", folder, contentBase64: b64(bytes), ...extra }, { token });
  expect(r.status, r.text).toBe(200);
  return expectSchema(ItemSchema, r.json);
}

beforeAll(async () => {
  core = await startCore({});
  agent = await startAgent({ coreUrl: core.url });
  expect((await mode({ jolt: "live", registration: "auto" })).status).toBe(200);
});
afterAll(async () => {
  await agent.stop();
  await core.stop();
});
beforeEach(async () => {
  await mode({ jolt: "live", registration: "auto" });
  await reset();
});

describe("test mode", () => {
  it("GET /v1/jolt/test/mode answers {jolt, registration}; PUT sets either; a bad value is 400; no token needed", async () => {
    const g = await get(agent.url, "/v1/jolt/test/mode");
    expect(g.status).toBe(200);
    expect(g.json).toEqual({ jolt: "live", registration: "auto" });
    expect((await mode({ registration: "prompt" })).json).toEqual({ jolt: "live", registration: "prompt" });
    expect((await mode({ registration: "auto" })).json).toEqual({ jolt: "live", registration: "auto" });
    expectError(await mode({ jolt: "maybe" }), 400);
    expectError(await mode({ registration: "later" }), 400);
  });

  it("a fresh fake Agent starts in stub mode with auto registration (the T2 behaviour)", async () => {
    const other = await startAgent({ coreUrl: core.url });
    try {
      expect((await get(other.url, "/v1/jolt/test/mode")).json).toEqual({ jolt: "stub", registration: "auto" });
      const t = ((await post(other.url, "/v1/apps/register", { app: "frag" })).json as { token: string }).token;
      const r = await post(other.url, "/v1/jolt/pick", pickBody(), { token: t });
      expect(r.status).toBe(200);
      expect((r.json as J).status).toBe("cancelled");
    } finally {
      await other.stop();
    }
  });
});

describe("registration needs approval in Jolt", () => {
  it("prompt mode: the register call waits; GET /v1/apps/registrations lists it; approve issues the token", async () => {
    await mode({ registration: "prompt" });
    const pending = post(agent.url, "/v1/apps/register", { app: "collide", grants: [{ scope: "shared", folder: "/T8" }] });
    await until(async () => ((await get(agent.url, "/v1/apps/registrations")).json as { registrations: unknown[] }).registrations.length === 1, 5000, "the pending registration");
    const list = (await get(agent.url, "/v1/apps/registrations")).json as { registrations: { id: string; app: string; grants?: unknown }[] };
    expect(list.registrations[0]!.app).toBe("collide");
    expect(list.registrations[0]!.grants).toEqual([{ scope: "shared", folder: "/T8" }]);
    expect(typeof list.registrations[0]!.id).toBe("string");
    const race = await Promise.race([pending.then(() => "answered"), new Promise((r) => setTimeout(() => r("waiting"), 300))]);
    expect(race).toBe("waiting");
    const ok = await post(agent.url, `/v1/apps/registrations/${list.registrations[0]!.id}/approve`, {});
    expect(ok.status).toBe(200);
    const reg = await pending;
    expect(reg.status).toBe(200);
    expect((reg.json as { app: string; token: string }).app).toBe("collide");
    expect((reg.json as { token: string }).token.length).toBeGreaterThanOrEqual(16);
    expect(((await get(agent.url, "/v1/apps/registrations")).json as { registrations: unknown[] }).registrations).toEqual([]);
    // The token works.
    expect((await get(agent.url, "/v1/jolt/list", { token: (reg.json as { token: string }).token })).status).toBe(200);
  });

  it("deny answers the register call 403 registration_denied and no token works", async () => {
    await mode({ registration: "prompt" });
    const pending = post(agent.url, "/v1/apps/register", { app: "shatter" });
    await until(async () => ((await get(agent.url, "/v1/apps/registrations")).json as { registrations: unknown[] }).registrations.length === 1);
    const id = ((await get(agent.url, "/v1/apps/registrations")).json as { registrations: { id: string }[] }).registrations[0]!.id;
    expect((await post(agent.url, `/v1/apps/registrations/${id}/deny`, {})).status).toBe(200);
    expectError(await pending, 403, "registration_denied");
    // Approving or denying twice, or an unknown id: 404.
    expectError(await post(agent.url, `/v1/apps/registrations/${id}/approve`, {}), 404);
    expectError(await post(agent.url, "/v1/apps/registrations/nope/deny", {}), 404);
  });

  it("an event tells Jolt: jolt.registration.requested {id, app} on the Agent's SSE stream", async () => {
    await mode({ registration: "prompt" });
    let pending: Promise<unknown> = Promise.resolve();
    const ev = await eventAfter(agent.url, () => {
      pending = post(agent.url, "/v1/apps/register", { app: "frag" });
    }, (d) => d.type === "jolt.registration.requested");
    expect(ev.app).toBe("frag");
    expect(typeof ev.id).toBe("string");
    await post(agent.url, `/v1/apps/registrations/${ev.id as string}/approve`, {});
    await pending;
  });

  it("the unregistered app is 401 on pick and creates no request", async () => {
    expectError(await post(agent.url, "/v1/jolt/pick", pickBody()), 401);
    expectError(await post(agent.url, "/v1/jolt/pick", pickBody(), { token: "x".repeat(32) }), 401);
    expect(((await get(agent.url, "/v1/jolt/requests")).json as { requests: unknown[] }).requests).toEqual([]);
  });
});

describe("live pick: the Agent queues the request for Jolt and relays the answer", () => {
  it("pick waits; the queue shows it; Jolt's cancelled result reaches the host unchanged; the request is gone", async () => {
    const token = await register("frag");
    const h = await hostPick(token, { sessionRef: "sess-1" });
    const listed = ((await get(agent.url, "/v1/jolt/requests")).json as { requests: J[] }).requests.find((r) => r.requestId === h.id)!;
    expect(listed).toMatchObject({ requestId: h.id, hostApp: "frag", app: "frag", purpose: "Add photo", mode: "pick", accept: ["image/*"], sources: ["recent", "clipboard", "local", "shared"], multiple: false, sessionRef: "sess-1" });
    const one = await get(agent.url, `/v1/jolt/requests/${h.id}`);
    expect(one.status).toBe(200);
    expect((one.json as J).requestId).toBe(h.id);
    expectError(await get(agent.url, "/v1/jolt/requests/nope"), 404);
    const race = await Promise.race([h.result.then(() => "answered"), new Promise((r) => setTimeout(() => r("waiting"), 300))]);
    expect(race).toBe("waiting");
    const a = await answer(h.id, { requestId: h.id, status: "cancelled" });
    expect(a.status).toBe(200);
    const res = await h.result;
    expect(res.status).toBe(200);
    expect(expectSchema(PickResultSchema, res.json)).toEqual({ requestId: h.id, status: "cancelled" });
    expectError(await get(agent.url, `/v1/jolt/requests/${h.id}`), 404);
    expectError(await answer(h.id, { requestId: h.id, status: "cancelled" }), 404);
  });

  it("an event tells Jolt: jolt.pick.requested {requestId, hostApp, purpose, mode}; jolt.pick.closed {requestId} when it is answered or the host gives up", async () => {
    const token = await register("shatter");
    let h: Awaited<ReturnType<typeof hostPick>> | undefined;
    const body = pickBody({ hostApp: "shatter", purpose: "Open file", accept: ["*/*"], sources: ["clipboard"] });
    const ev = await eventAfter(agent.url, () => {
      void hostPick(token, body).then((x) => (h = x));
    }, (d) => d.type === "jolt.pick.requested" && d.requestId === body.requestId);
    expect(ev).toMatchObject({ hostApp: "shatter", purpose: "Open file", mode: "pick" });
    await until(() => h !== undefined);
    const closed = await eventAfter(agent.url, () => h!.abort(), (d) => d.type === "jolt.pick.closed" && d.requestId === body.requestId);
    expect(closed.requestId).toBe(body.requestId);
    await until(async () => (await get(agent.url, `/v1/jolt/requests/${body.requestId}`)).status === 404, 5000, "the abandoned request to leave the queue");
  });

  it("the token's app must be the request's hostApp (403 app_mismatch) and a bad request is 400, checked after the token", async () => {
    const token = await register("collide");
    expectError(await post(agent.url, "/v1/jolt/pick", pickBody({ hostApp: "frag" }), { token }), 403, "app_mismatch");
    expectError(await post(agent.url, "/v1/jolt/pick", { requestId: "x" }, { token }), 400);
    expect(((await get(agent.url, "/v1/jolt/requests")).json as { requests: unknown[] }).requests).toEqual([]);
  });

  it("two requests queue side by side, oldest first, and each answer reaches its own host call", async () => {
    const t1 = await register("frag");
    const t2 = await register("shatter");
    const a = await hostPick(t1);
    const b = await hostPick(t2, { hostApp: "shatter", purpose: "Open file", accept: ["*/*"], sources: ["clipboard"] });
    const ids = ((await get(agent.url, "/v1/jolt/requests")).json as { requests: { requestId: string }[] }).requests.map((r) => r.requestId);
    expect(ids).toEqual([a.id, b.id]);
    await answer(b.id, { requestId: b.id, status: "cancelled" });
    expect(((await b.result).json as J).requestId).toBe(b.id);
    await answer(a.id, { requestId: a.id, status: "cancelled" });
    expect(((await a.result).json as J).requestId).toBe(a.id);
  });

  it("a result whose requestId is not the request's is 400 and the request stays open", async () => {
    const token = await register("frag");
    const h = await hostPick(token);
    expectError(await answer(h.id, { requestId: "other", status: "cancelled" }), 400);
    expectError(await answer(h.id, { status: "ok" }), 400);
    expect((await get(agent.url, `/v1/jolt/requests/${h.id}`)).status).toBe(200);
    await answer(h.id, { requestId: h.id, status: "cancelled" });
    await h.result;
  });
});

describe("localPath: the Agent makes the temp copy when it relays an ok result", () => {
  it("a Shared item: a readable file with the item's bytes and name", async () => {
    const token = await register("frag", [{ scope: "shared", folder: "/T8" }]);
    const name = `${uid("shot")}.png`;
    const item = await putShared(token, name, PNG);
    const h = await hostPick(token);
    expect((await answer(h.id, { requestId: h.id, status: "ok", items: [{ kind: "item", item }] })).status).toBe(200);
    const res = expectSchema(PickResultSchema, (await h.result).json);
    expect(res.status).toBe("ok");
    expect(res.items).toEqual([{ kind: "item", item }]);
    expect(res.localPath).toBeTruthy();
    expect(isAbsolute(res.localPath!)).toBe(true);
    expect(basename(res.localPath!)).toBe(name);
    expect(new Uint8Array(readFileSync(res.localPath!))).toEqual(PNG);
  });

  it("a Local item: localPath is the file itself (no copy needed, A)", async () => {
    const token = await register("frag");
    const dir = join(agent.localRoot, "Pictures");
    mkdirSync(dir, { recursive: true });
    const w = await post(agent.url, "/v1/local/write", { path: join(dir, `${uid("loc")}.png`), contentBase64: b64(PNG) });
    const item = expectSchema(ItemSchema, w.json);
    const h = await hostPick(token);
    await answer(h.id, { requestId: h.id, status: "ok", items: [{ kind: "item", item }] });
    const res = expectSchema(PickResultSchema, (await h.result).json);
    expect(res.localPath).toBe(item.path);
  });

  it("an image clip: a temp file with the clip's blob; a text clip: no localPath, the content stays in the clip", async () => {
    const token = await register("shatter");
    const img = makeClip({ id: uid("img"), type: "image", content: undefined, blobRef: uid("blob"), preview: "", size: PNG.length });
    delete (img as { content?: string }).content;
    agent.capture(img, PNG);
    const text = makeClip({ id: uid("txt"), content: SENTINEL });
    agent.capture(text);
    const h1 = await hostPick(token, { hostApp: "shatter", accept: ["*/*"], sources: ["clipboard"] });
    await answer(h1.id, { requestId: h1.id, status: "ok", items: [{ kind: "clip", clip: img }] });
    const r1 = expectSchema(PickResultSchema, (await h1.result).json);
    expect(new Uint8Array(readFileSync(r1.localPath!))).toEqual(PNG);
    const h2 = await hostPick(token, { hostApp: "shatter", accept: ["*/*"], sources: ["clipboard"] });
    await answer(h2.id, { requestId: h2.id, status: "ok", items: [{ kind: "clip", clip: text }] });
    const r2 = expectSchema(PickResultSchema, (await h2.result).json);
    expect(r2.localPath).toBeUndefined();
    expect(r2.items).toEqual([{ kind: "clip", clip: text }]);
  });

  it("the Agent never relays a masked or blocked clip: 403 clip_refused, the request stays open, and a later clean answer still works", async () => {
    const token = await register("shatter");
    const masked = stubClip("masked", { id: uid("mk") });
    const blocked = stubClip("blocked", { id: uid("bl") });
    agent.capture(masked);
    agent.capture(blocked);
    const h = await hostPick(token, { hostApp: "shatter", accept: ["*/*"], sources: ["clipboard"] });
    expectError(await answer(h.id, { requestId: h.id, status: "ok", items: [{ kind: "clip", clip: masked }] }), 403, "clip_refused");
    expectError(await answer(h.id, { requestId: h.id, status: "ok", items: [{ kind: "clip", clip: blocked }] }), 403, "clip_refused");
    // Even when one clean clip rides along.
    const clean = makeClip({ id: uid("ok"), content: "synthetic" });
    expectError(await answer(h.id, { requestId: h.id, status: "ok", items: [{ kind: "clip", clip: clean }, { kind: "clip", clip: masked }] }), 403, "clip_refused");
    expect((await get(agent.url, `/v1/jolt/requests/${h.id}`)).status).toBe(200);
    await answer(h.id, { requestId: h.id, status: "cancelled" });
    expect(((await h.result).json as J).status).toBe("cancelled");
  });
});

describe("live save: the Agent holds the bytes and writes when Jolt says where", () => {
  const saveBody = (name: string, over: J = {}) => ({
    requestId: uid("sv"),
    hostApp: "collide",
    purpose: "Save snip",
    mode: "save",
    accept: [],
    sources: [],
    multiple: false,
    saveAs: { name, mime: "image/png", blobRef: "inline" },
    contentBase64: b64(PNG),
    ...over,
  });

  it("Shared: the Item is at /Inbox/<name> with the bytes, sourceApp of the host; the host gets the same Item", async () => {
    const token = await register("collide");
    const name = `${uid("snip")}.png`;
    const h = await hostPick(token, saveBody(name), "/v1/jolt/save");
    const view = (await get(agent.url, `/v1/jolt/requests/${h.id}`)).json as J;
    expect(view).toMatchObject({ mode: "save", app: "collide", saveAs: { name, mime: "image/png" } });
    expect(JSON.stringify(view)).not.toContain(b64(PNG));
    const w = await post(agent.url, `/v1/jolt/requests/${h.id}/save`, { name, scope: "shared" });
    expect(w.status, w.text).toBe(200);
    const res = expectSchema(PickResultSchema, w.json);
    expect(res.status).toBe("ok");
    const item = (res.items![0] as { kind: "item"; item: { path: string; scope: string; name: string; sourceApp: string; size: number } }).item;
    expect(item).toMatchObject({ scope: "shared", name, path: `/Inbox/${name}`, sourceApp: "collide", size: PNG.length });
    expect(expectSchema(PickResultSchema, (await h.result).json)).toEqual(res);
    const got = await get(core.url, `/v1/fs/file?path=${encodeURIComponent(item.path)}`);
    expect(got.bytes).toEqual(PNG);
  });

  it("Local: the file is <local root>/Jolt/<name>; the name the user typed wins over saveAs.name", async () => {
    const token = await register("collide");
    const h = await hostPick(token, saveBody("suggested.png"), "/v1/jolt/save");
    const typed = `${uid("typed")}.png`;
    const w = await post(agent.url, `/v1/jolt/requests/${h.id}/save`, { name: typed, scope: "local" });
    expect(w.status, w.text).toBe(200);
    const item = (expectSchema(PickResultSchema, w.json).items![0] as { item: { path: string; scope: string; name: string } }).item;
    expect(item).toMatchObject({ scope: "local", name: typed, path: join(agent.localRoot, "Jolt", typed) });
    expect(new Uint8Array(readFileSync(item.path))).toEqual(PNG);
    await h.result;
  });

  it("a name that is already taken in the destination gets ' (2)' before the extension; nothing is overwritten", async () => {
    const token = await register("collide");
    const name = `${uid("dup")}.png`;
    const first = await hostPick(token, saveBody(name), "/v1/jolt/save");
    await post(agent.url, `/v1/jolt/requests/${first.id}/save`, { name, scope: "shared" });
    await first.result;
    const second = await hostPick(token, saveBody(name, { contentBase64: b64("other bytes") }), "/v1/jolt/save");
    const w = await post(agent.url, `/v1/jolt/requests/${second.id}/save`, { name, scope: "shared" });
    const item = (expectSchema(PickResultSchema, w.json).items![0] as { item: { path: string; name: string } }).item;
    expect(item.name).toBe(name.replace(/\.png$/, " (2).png"));
    expect(item.path).toBe(`/Inbox/${item.name}`);
    expect((await get(core.url, `/v1/fs/file?path=${encodeURIComponent(`/Inbox/${name}`)}`)).bytes).toEqual(PNG);
    await second.result;
  });

  it("a bad name (empty, a slash or backslash, '..') is 400 and the request stays open; so is a bad scope", async () => {
    const token = await register("collide");
    const h = await hostPick(token, saveBody("x.png"), "/v1/jolt/save");
    for (const name of ["", "a/b.png", "a\\b.png", ".."]) expectError(await post(agent.url, `/v1/jolt/requests/${h.id}/save`, { name, scope: "shared" }), 400);
    expectError(await post(agent.url, `/v1/jolt/requests/${h.id}/save`, { name: "x.png", scope: "nowhere" }), 400);
    expect((await get(agent.url, `/v1/jolt/requests/${h.id}`)).status).toBe(200);
    await answer(h.id, { requestId: h.id, status: "cancelled" });
    await h.result;
  });

  it("save needs the content (contentBase64, 400 content_required); a save request cannot be answered ok through /result; /save on a pick request is 400", async () => {
    const token = await register("collide");
    const noContent = saveBody("x.png");
    delete (noContent as { contentBase64?: string }).contentBase64;
    expectError(await post(agent.url, "/v1/jolt/save", noContent, { token }), 400, "content_required");
    const h = await hostPick(token, saveBody("x.png"), "/v1/jolt/save");
    expectError(await answer(h.id, { requestId: h.id, status: "ok", items: [] }), 400);
    await answer(h.id, { requestId: h.id, status: "cancelled" });
    await h.result;
    const t2 = await register("frag");
    const p = await hostPick(t2);
    expectError(await post(agent.url, `/v1/jolt/requests/${p.id}/save`, { name: "x.png", scope: "shared" }), 400);
    await answer(p.id, { requestId: p.id, status: "cancelled" });
    await p.result;
  });

  it("Shared save while core is down: 502 core_unreachable, the request stays open and Local still works", async () => {
    const token = await register("collide");
    const h = await hostPick(token, saveBody(`${uid("off")}.png`), "/v1/jolt/save");
    await core.stop();
    try {
      expectError(await post(agent.url, `/v1/jolt/requests/${h.id}/save`, { name: "off.png", scope: "shared" }), 502, "core_unreachable");
    } finally {
      await core.start();
    }
    expect((await get(agent.url, `/v1/jolt/requests/${h.id}`)).status).toBe(200);
    const w = await post(agent.url, `/v1/jolt/requests/${h.id}/save`, { name: `${uid("off")}.png`, scope: "local" });
    expect(w.status).toBe(200);
    await h.result;
  });
});

describe("put: no UI, only inside what the user granted at registration", () => {
  it("granted Shared folder (and below it): written to core (parents created), the Item says the host's app", async () => {
    const token = await register("collide", [{ scope: "shared", folder: "/T8" }]);
    const dir = uid("dir");
    const a = await putShared(token, "a.md", "# a", `/T8/${dir}`);
    expect(a).toMatchObject({ scope: "shared", name: "a.md", path: `/T8/${dir}/a.md`, sourceApp: "collide" });
    const b = await putShared(token, "b.md", "# b", `/T8/${dir}/deeper/still`);
    expect(b.path).toBe(`/T8/${dir}/deeper/still/b.md`);
    expect(new TextDecoder().decode((await get(core.url, `/v1/fs/file?path=${encodeURIComponent(a.path)}`)).bytes)).toBe("# a");
    const exact = await putShared(token, "c.md", "# c", "/T8");
    expect(exact.path).toBe("/T8/c.md");
  });

  it("outside the grant is 403 not_granted and nothing is written: another folder, a sibling with the same prefix, the root, '..', Local", async () => {
    const token = await register("collide", [{ scope: "shared", folder: "/T8" }]);
    const file = `${uid("no")}.md`;
    const bodies: J[] = [
      { name: file, scope: "shared", folder: "/Other" },
      { name: file, scope: "shared", folder: "/T8x" },
      { name: file, scope: "shared" },
      { name: file, scope: "shared", folder: "/" },
      { name: file, scope: "local", folder: join(agent.localRoot, "Jolt") },
      { name: file, scope: "local" },
    ];
    for (const b of bodies) expectError(await post(agent.url, "/v1/jolt/put", { ...b, contentBase64: b64("x") }, { token }), 403, "not_granted");
    const dots = await post(agent.url, "/v1/jolt/put", { name: file, scope: "shared", folder: "/T8/../Other", contentBase64: b64("x") }, { token });
    expect([400, 403]).toContain(dots.status);
    const slashName = await post(agent.url, "/v1/jolt/put", { name: "../x.md", scope: "shared", folder: "/T8", contentBase64: b64("x") }, { token });
    expect([400, 403]).toContain(slashName.status);
    for (const p of [`/Other/${file}`, `/T8x/${file}`, `/${file}`, `/Other/${file}`]) expect((await get(core.url, `/v1/fs/stat?path=${encodeURIComponent(p)}`)).status).toBe(404);
  });

  it("a granted Local folder: the file lands under it; outside the grant (or outside the Local root) is 403", async () => {
    const granted = join(agent.localRoot, "Jolt", "granted");
    const token = await register("collide", [{ scope: "local", folder: granted }]);
    const name = `${uid("loc")}.txt`;
    const r = await post(agent.url, "/v1/jolt/put", { name, scope: "local", folder: granted, contentBase64: b64("hi") }, { token });
    expect(r.status, r.text).toBe(200);
    expect(expectSchema(ItemSchema, r.json)).toMatchObject({ scope: "local", name, path: join(granted, name) });
    expect(readFileSync(join(granted, name), "utf8")).toBe("hi");
    expectError(await post(agent.url, "/v1/jolt/put", { name, scope: "local", folder: join(agent.localRoot, "Documents"), contentBase64: b64("x") }, { token }), 403, "not_granted");
    expectError(await post(agent.url, "/v1/jolt/put", { name, scope: "shared", folder: "/T8", contentBase64: b64("x") }, { token }), 403, "not_granted");
  });

  // UPDATED T8 r1 (Planner: omitted grants = none): omitted used to mean unrestricted in live mode.
  it("grants: [] and grants omitted both grant nothing (Planner, A): put is 403 not_granted, list still works", async () => {
    const none = await register("frag", []);
    expectError(await post(agent.url, "/v1/jolt/put", { name: "x.md", scope: "shared", folder: "/T8", contentBase64: b64("x") }, { token: none }), 403, "not_granted");
    const omitted = await register("shatter");
    expectError(await post(agent.url, "/v1/jolt/put", { name: "x.md", scope: "shared", folder: "/T8/omitted", contentBase64: b64("x") }, { token: omitted }), 403, "not_granted");
    expectError(await post(agent.url, "/v1/jolt/put", { name: "x.md", scope: "local", folder: join(agent.localRoot, "Jolt"), contentBase64: b64("x") }, { token: omitted }), 403, "not_granted");
    expect((await get(agent.url, "/v1/jolt/list", { token: omitted })).status).toBe(200);
  });

  it("a name with a slash, a backslash or nothing is 400", async () => {
    const token = await register("collide", [{ scope: "shared", folder: "/T8" }]);
    for (const name of ["", "a/b.md", "a\\b.md"]) expect([400, 403]).toContain((await post(agent.url, "/v1/jolt/put", { name, scope: "shared", folder: "/T8", contentBase64: b64("x") }, { token })).status);
  });
});

describe("list: items, pinned clips and clean clips; never a masked or blocked clip", () => {
  it("items put by apps, newest first, filtered by sourceApp, sessionRef, scope, limit", async () => {
    const t1 = await register("collide", [{ scope: "shared", folder: "/T8" }, { scope: "local", folder: join(agent.localRoot, "Jolt") }]);
    const t2 = await register("frag", [{ scope: "shared", folder: "/T8" }]);
    const sess = uid("sess");
    const a = await putShared(t1, `${uid("a")}.md`, "a", "/T8/list", { sessionRef: sess });
    await new Promise((r) => setTimeout(r, 15));
    const b = await putShared(t2, `${uid("b")}.png`, PNG, "/T8/list");
    await new Promise((r) => setTimeout(r, 15));
    const lr = await post(agent.url, "/v1/jolt/put", { name: `${uid("c")}.md`, scope: "local", folder: join(agent.localRoot, "Jolt"), contentBase64: b64("c") }, { token: t1 });
    const c = expectSchema(ItemSchema, lr.json);
    const ids = async (query: Record<string, string>, token = t1) => ((await get(agent.url, "/v1/jolt/list" + q(query), { token })).json as { items: { id: string }[] }).items.map((i) => i.id);
    expect(await ids({})).toEqual([c.id, b.id, a.id]);
    expect(await ids({ sourceApp: "collide" })).toEqual([c.id, a.id]);
    expect(await ids({ sourceApp: "frag" })).toEqual([b.id]);
    expect(await ids({ sessionRef: sess })).toEqual([a.id]);
    expect(await ids({ scope: "local" })).toEqual([c.id]);
    expect(await ids({ scope: "shared" })).toEqual([b.id, a.id]);
    expect(await ids({ limit: "2" })).toEqual([c.id, b.id]);
    expect(await ids({ type: "item", limit: "1" })).toEqual([c.id]);
    expectError(await get(agent.url, "/v1/jolt/list" + q({ type: "everything" }), { token: t1 }), 400);
    expectError(await get(agent.url, "/v1/jolt/list" + q({ limit: "0" }), { token: t1 }), 400);
  });

  it("type=clip: this PC's clean clips only (a masked and a blocked clip never, not even as stubs); the default query has no clips", async () => {
    const token = await register("shatter");
    const clean = makeClip({ id: uid("c"), content: "synthetic", capturedAt: new Date().toISOString() });
    const masked = stubClip("masked", { id: uid("m"), capturedAt: new Date().toISOString() });
    const blocked = stubClip("blocked", { id: uid("b"), capturedAt: new Date().toISOString() });
    agent.capture(masked);
    agent.capture(clean);
    agent.capture(blocked);
    const r = await get(agent.url, "/v1/jolt/list" + q({ type: "clip" }), { token });
    expect(r.status).toBe(200);
    const items = (r.json as { items: { id: string; filter?: { status: string } }[] }).items;
    expect(items.some((i) => i.id === clean.id)).toBe(true);
    expect(items.some((i) => i.id === masked.id || i.id === blocked.id)).toBe(false);
    expect(items.every((i) => i.filter?.status === "clean")).toBe(true);
    expect(r.text).not.toContain(masked.id);
    const dflt = (await get(agent.url, "/v1/jolt/list", { token })).json as { items: { id: string }[] };
    expect(dflt.items.some((i) => i.id === clean.id)).toBe(false);
  });

  it("type=pinned: the pins on core, filtered by sessionRef", async () => {
    const token = await register("shatter");
    const clip = makeClip({ id: uid("pc"), content: "synthetic pinned", capturedAt: new Date().toISOString() });
    agent.capture(clip);
    const sess = uid("sess");
    const p = expectSchema(PinnedClipSchema, (await post(agent.url, "/v1/jolt/pin", { clipId: clip.id, label: "keep", sessionRef: sess }, { token })).json);
    const all = (await get(agent.url, "/v1/jolt/list" + q({ type: "pinned" }), { token })).json as { items: { id: string }[] };
    expect(all.items.some((i) => i.id === p.id)).toBe(true);
    const mine = (await get(agent.url, "/v1/jolt/list" + q({ type: "pinned", sessionRef: sess }), { token })).json as { items: { id: string }[] };
    expect(mine.items.map((i) => i.id)).toEqual([p.id]);
  });
});

describe("pin and unpin", () => {
  it("pin: POST /v1/jolt/pin {clipId, label?, sessionRef?} pins a clean clip on core; unpin removes it", async () => {
    const token = await register("shatter");
    const clip = makeClip({ id: uid("pn"), content: "synthetic pin", capturedAt: new Date().toISOString() });
    agent.capture(clip);
    const r = await post(agent.url, "/v1/jolt/pin", { clipId: clip.id, label: "keep", sessionRef: "sess-p" }, { token });
    expect(r.status, r.text).toBe(200);
    const pin = expectSchema(PinnedClipSchema, r.json);
    expect(pin).toMatchObject({ clipId: clip.id, label: "keep", sessionRef: "sess-p", content: "synthetic pin", pinnedBy: "dev-1" });
    expect(((await get(core.url, "/v1/pins")).json as { pins: { id: string }[] }).pins.some((p) => p.id === pin.id)).toBe(true);
    expect((await post(agent.url, "/v1/jolt/unpin", { pinnedId: pin.id }, { token })).json).toEqual({ ok: true });
    expect(((await get(core.url, "/v1/pins")).json as { pins: { id: string }[] }).pins.some((p) => p.id === pin.id)).toBe(false);
    expectError(await post(agent.url, "/v1/jolt/unpin", { pinnedId: pin.id }, { token }), 404);
  });

  it("pin of an image clip carries its blob to core", async () => {
    const token = await register("shatter");
    const img = makeClip({ id: uid("pi"), type: "image", blobRef: uid("blob"), preview: "", size: PNG.length, capturedAt: new Date().toISOString() });
    delete (img as { content?: string }).content;
    agent.capture(img, PNG);
    const pin = expectSchema(PinnedClipSchema, (await post(agent.url, "/v1/jolt/pin", { clipId: img.id }, { token })).json);
    expect((await get(core.url, `/v1/pins/${pin.id}/blob`)).bytes).toEqual(PNG);
  });

  it("a masked or blocked clip can never be pinned (403 clip_refused; core has no new pin); an unknown clip is 404; no token is 401; bad body 400", async () => {
    const token = await register("shatter");
    const before = ((await get(core.url, "/v1/pins")).json as { pins: unknown[] }).pins.length;
    const masked = stubClip("masked", { id: uid("pm") });
    const blocked = stubClip("blocked", { id: uid("pb") });
    agent.capture(masked);
    agent.capture(blocked);
    expectError(await post(agent.url, "/v1/jolt/pin", { clipId: masked.id }, { token }), 403, "clip_refused");
    expectError(await post(agent.url, "/v1/jolt/pin", { clipId: blocked.id }, { token }), 403, "clip_refused");
    expectError(await post(agent.url, "/v1/jolt/pin", { clipId: "no-such-clip" }, { token }), 404);
    expectError(await post(agent.url, "/v1/jolt/pin", { clipId: masked.id }), 401);
    expectError(await post(agent.url, "/v1/jolt/unpin", { pinnedId: "x" }), 401);
    expectError(await post(agent.url, "/v1/jolt/pin", {}, { token }), 400);
    expect(((await get(core.url, "/v1/pins")).json as { pins: unknown[] }).pins.length).toBe(before);
  });
});

describe("open", () => {
  it("a known item: {ok:true} and an event jolt.open.requested {item} for the main window; an unknown id is 404 unknown_item", async () => {
    const token = await register("collide", [{ scope: "shared", folder: "/T8" }]);
    const item = await putShared(token, `${uid("op")}.md`, "# open", "/T8/open");
    let res: Awaited<ReturnType<typeof post>> | undefined;
    const ev = await eventAfter(agent.url, async () => {
      res = await post(agent.url, "/v1/jolt/open", { itemId: item.id }, { token });
    }, (d) => d.type === "jolt.open.requested");
    expect(res!.json).toEqual({ ok: true });
    expect((ev.item as { id: string; path: string }).id).toBe(item.id);
    expect((ev.item as { path: string }).path).toBe(item.path);
    expectError(await post(agent.url, "/v1/jolt/open", { itemId: "no-such-item" }, { token }), 404, "unknown_item");
  });
});

describe("the call log: app, action and item id; never content", () => {
  it("every authenticated call is logged with app, action, item id (and outcome for pick/save); no content, no token, no names of bytes", async () => {
    await reset();
    const token = await register("collide", [{ scope: "shared", folder: "/T8" }]);
    const item = await putShared(token, `${uid("lg")}.md`, SENTINEL, "/T8/log");
    await get(agent.url, "/v1/jolt/list", { token });
    await post(agent.url, "/v1/jolt/open", { itemId: item.id }, { token });
    const clip = makeClip({ id: uid("lgc"), content: SENTINEL, capturedAt: new Date().toISOString() });
    agent.capture(clip);
    const pin = expectSchema(PinnedClipSchema, (await post(agent.url, "/v1/jolt/pin", { clipId: clip.id }, { token })).json);
    await post(agent.url, "/v1/jolt/unpin", { pinnedId: pin.id }, { token });
    const h = await hostPick(token, { hostApp: "collide", accept: ["*/*"] });
    await answer(h.id, { requestId: h.id, status: "ok", items: [{ kind: "item", item }] });
    await h.result;
    const h2 = await hostPick(token, { hostApp: "collide", accept: ["*/*"] });
    await answer(h2.id, { requestId: h2.id, status: "cancelled" });
    await h2.result;
    expectError(await post(agent.url, "/v1/jolt/pick", pickBody()), 401);

    const entries = await log();
    const find = (action: string) => entries.filter((e) => e.action === action);
    expect(find("register")).toHaveLength(1);
    expect(find("register")[0]!.app).toBe("collide");
    expect(find("put")[0]).toMatchObject({ app: "collide", itemId: item.id });
    expect(find("list")).toHaveLength(1);
    expect(find("open")[0]).toMatchObject({ app: "collide", itemId: item.id });
    expect(find("pin")[0]).toMatchObject({ app: "collide", itemId: pin.id });
    expect(find("unpin")[0]).toMatchObject({ app: "collide", itemId: pin.id });
    const picks = find("pick");
    expect(picks).toHaveLength(2);
    expect(picks.map((p) => p.outcome).sort()).toEqual(["cancelled", "ok"]);
    expect(picks.find((p) => p.outcome === "ok")!.itemId).toBe(item.id);
    // The refused call is not logged under any app.
    expect(entries.every((e) => e.app === "collide")).toBe(true);
    for (const e of entries) {
      expect(Object.keys(e).every((k) => ["at", "app", "action", "itemId", "outcome"].includes(k)), JSON.stringify(e)).toBe(true);
      expect(Number.isNaN(Date.parse(e.at))).toBe(false);
    }
    const text = JSON.stringify(entries);
    expect(text).not.toContain(SENTINEL);
    expect(text).not.toContain(b64(SENTINEL));
    expect(text).not.toContain(token);
  });

  it("a save is logged with the new item's id; reset empties the log", async () => {
    await reset();
    const token = await register("collide");
    const name = `${uid("sl")}.png`;
    const h = await hostPick(token, { requestId: uid("sv"), hostApp: "collide", mode: "save", accept: [], sources: [], saveAs: { name, mime: "image/png", blobRef: "inline" }, contentBase64: b64(PNG) }, "/v1/jolt/save");
    const w = await post(agent.url, `/v1/jolt/requests/${h.id}/save`, { name, scope: "shared" });
    const item = (expectSchema(PickResultSchema, w.json).items![0] as { item: { id: string } }).item;
    await h.result;
    expect((await log()).find((e) => e.action === "save")).toMatchObject({ app: "collide", itemId: item.id, outcome: "ok" });
    await reset();
    expect(await log()).toEqual([]);
  });

  it("reset answers every open request cancelled, denies pending registrations and forgets tokens", async () => {
    const token = await register("frag");
    const h = await hostPick(token);
    expect((await reset()).status).toBe(200);
    expect(((await h.result).json as J).status).toBe("cancelled");
    expectError(await get(agent.url, "/v1/jolt/list", { token }), 401);
    expect(((await get(agent.url, "/v1/jolt/requests")).json as { requests: unknown[] }).requests).toEqual([]);
  });
});

describe("stays out of the way", () => {
  it("the local files the host could be offered are untouched by a refused put, and DELETE on a request is not a route", async () => {
    const token = await register("frag", []);
    await post(agent.url, "/v1/jolt/put", { name: "x.md", scope: "local", folder: agent.localRoot, contentBase64: b64("x") }, { token });
    expect(existsSync(join(agent.localRoot, "x.md"))).toBe(false);
    expect((await del(agent.url, "/v1/jolt/requests/anything")).status).toBe(404);
  });
});

describe("R2-2: PickRequest.start and a multiple request (test/R2-2-CONTRACT.md section 1)", () => {
  it("the queue lists `start` and `multiple` as the host sent them; a request without them lists neither", async () => {
    const token = await register("frag");
    const a = await hostPick(token, { start: "/Snips", multiple: true });
    const b = await hostPick(token, { start: "pc-1:/Documents" });
    const c = await hostPick(token);
    const list = ((await get(agent.url, "/v1/jolt/requests")).json as { requests: J[] }).requests;
    expect(list.find((r) => r.requestId === a.id)).toMatchObject({ start: "/Snips", multiple: true });
    expect(list.find((r) => r.requestId === b.id)).toMatchObject({ start: "pc-1:/Documents", multiple: false });
    expect(list.find((r) => r.requestId === c.id)).not.toHaveProperty("start");
    expect(((await get(agent.url, `/v1/jolt/requests/${a.id}`)).json as J).start).toBe("/Snips");
    for (const h of [a, b, c]) await answer(h.id, { requestId: h.id, status: "cancelled" });
  });

  it("a start that is not a string is 400 and nothing is queued", async () => {
    const token = await register("frag");
    expectError(await post(agent.url, "/v1/jolt/pick", pickBody({ start: 5 }), { token }), 400);
    expect(((await get(agent.url, "/v1/jolt/requests")).json as { requests: unknown[] }).requests).toEqual([]);
  });

  it("a multiple request takes several items in one result; a request that is not multiple still takes one", async () => {
    const token = await register("frag", [{ scope: "shared", folder: "/T8" }]);
    const mk = async (name: string) => (await post(agent.url, "/v1/jolt/put", { name, scope: "shared", folder: "/T8/r22", contentBase64: b64("png") }, { token })).json as J;
    const i1 = await mk(`${uid("m")}.png`);
    const i2 = await mk(`${uid("m")}.png`);
    const many = await hostPick(token, { multiple: true });
    const ok = await answer(many.id, { requestId: many.id, status: "ok", items: [{ kind: "item", item: i1 }, { kind: "item", item: i2 }] });
    expect(ok.status).toBe(200);
    const res = (await many.result).json as { items: { item: { id: string } }[]; status: string };
    expect(res.status).toBe("ok");
    expect(res.items.map((x) => x.item.id)).toEqual([i1.id, i2.id]);
    const single = await hostPick(token);
    expectError(await answer(single.id, { requestId: single.id, status: "ok", items: [{ kind: "item", item: i1 }, { kind: "item", item: i2 }] }), 400);
    await answer(single.id, { requestId: single.id, status: "cancelled" });
  });
});
