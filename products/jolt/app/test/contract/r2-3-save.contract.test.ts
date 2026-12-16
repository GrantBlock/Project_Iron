// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// R2-3 contract tests for the fake Agent (Lydia, written before the code). Contract: ../R2-3-CONTRACT.md section 1: the Jolt-facing
// `POST /v1/jolt/requests/:id/save` takes an optional `folder` (Save here writes into the folder on screen). Jolt's part is played by
// calling the endpoint; no UI. T8's own save tests (no folder: /Inbox, <root>/Jolt) stay in t8-jolt.contract.test.ts.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PickResultSchema } from "../../src/contract";
import { start as startAgent } from "../fakes/fakeAgent";
import { start as startCore } from "../fakes/fakeCore";
import { b64, expectError, expectSchema, get, post, put, until } from "./helpers";

vi.setConfig({ testTimeout: 20000 });
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));

let core: Awaited<ReturnType<typeof startCore>>;
let agent: Awaited<ReturnType<typeof startAgent>>;
let n = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}${(n++).toString(36)}`;
type J = Record<string, unknown>;

async function register(app: string): Promise<string> {
  const r = await post(agent.url, "/v1/apps/register", { app });
  return (r.json as { token: string }).token;
}
/** A save request held by the Agent; resolves once Jolt's queue shows it. */
async function hostSave(token: string, name: string, over: J = {}) {
  const requestId = uid("sv");
  const body = { requestId, hostApp: "collide", purpose: "Save snip", mode: "save", accept: [], sources: [], multiple: false, saveAs: { name, mime: "image/png", blobRef: "inline" }, contentBase64: b64(PNG), ...over };
  const result = fetch(agent.url + "/v1/jolt/save", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: (await r.json()) as J }));
  result.catch(() => undefined);
  await until(async () => ((await get(agent.url, "/v1/jolt/requests")).json as { requests: { requestId: string }[] }).requests.some((r) => r.requestId === requestId), 5000, "the request in the queue");
  return { id: requestId, result };
}
const save = (id: string, body: J) => post(agent.url, `/v1/jolt/requests/${encodeURIComponent(id)}/save`, body);
const cancel = (id: string) => post(agent.url, `/v1/jolt/requests/${encodeURIComponent(id)}/result`, { requestId: id, status: "cancelled" });
type SavedItem = { path: string; scope: string; name: string; sourceApp: string };
const itemOf = (json: unknown): SavedItem => (expectSchema(PickResultSchema, json).items![0] as { item: SavedItem }).item;

beforeAll(async () => {
  core = await startCore({});
  agent = await startAgent({ coreUrl: core.url });
});
afterAll(async () => {
  await agent.stop();
  await core.stop();
});
beforeEach(async () => {
  await put(agent.url, "/v1/jolt/test/mode", { jolt: "live", registration: "auto" });
  await post(agent.url, "/v1/jolt/test/reset", {});
});

describe("R2-3: /save with a folder (Save here)", () => {
  it("the request view keeps `start` (a save may name where its tab opens)", async () => {
    const token = await register("collide");
    const h = await hostSave(token, "a.png", { start: "/Snips" });
    expect((await get(agent.url, `/v1/jolt/requests/${h.id}`)).json).toMatchObject({ mode: "save", start: "/Snips" });
    await cancel(h.id);
    await h.result;
  });

  it("Shared: the file lands in the given folder (also a nested one and the root), sourceApp is the host's, the host gets the same answer", async () => {
    const token = await register("collide");
    for (const folder of [`/${uid("R23")}`, `/${uid("R23")}/deep/er`, "/"]) {
      const name = `${uid("snip")}.png`;
      const h = await hostSave(token, name);
      const w = await save(h.id, { name, scope: "shared", folder });
      expect(w.status, w.text).toBe(200);
      const item = itemOf(w.json);
      expect(item).toMatchObject({ scope: "shared", name, sourceApp: "collide", path: folder === "/" ? `/${name}` : `${folder}/${name}` });
      expect((await get(core.url, `/v1/fs/file?path=${encodeURIComponent(item.path)}`)).bytes).toEqual(PNG);
      expect(expectSchema(PickResultSchema, (await h.result).json)).toEqual(expectSchema(PickResultSchema, w.json));
    }
  });

  it("a taken name gets ' (2)', then ' (3)' in that folder; the first file is untouched; another folder is independent", async () => {
    const token = await register("collide");
    const folder = `/${uid("R23dup")}`;
    const name = `${uid("dup")}.png`;
    const names: string[] = [];
    for (const bytes of [PNG, b64("second"), b64("third")]) {
      const h = await hostSave(token, name, { contentBase64: typeof bytes === "string" ? bytes : b64(bytes) });
      names.push(itemOf((await save(h.id, { name, scope: "shared", folder })).json).name);
      await h.result;
    }
    expect(names).toEqual([name, name.replace(/\.png$/, " (2).png"), name.replace(/\.png$/, " (3).png")]);
    expect((await get(core.url, `/v1/fs/file?path=${encodeURIComponent(`${folder}/${name}`)}`)).bytes).toEqual(PNG);
    const other = await hostSave(token, name);
    expect(itemOf((await save(other.id, { name, scope: "shared", folder: `/${uid("R23other")}` })).json).name).toBe(name);
    await other.result;
  });

  it("Shared: empty, '.', '..' segments or a relative folder is 400 bad_path and the request stays open", async () => {
    const token = await register("collide");
    const h = await hostSave(token, "x.png");
    for (const folder of ["a/b", "/a/../b", "/a/./b", "/a//b", "/.."]) expectError(await save(h.id, { name: "x.png", scope: "shared", folder }), 400, "bad_path");
    expect((await get(agent.url, `/v1/jolt/requests/${h.id}`)).status).toBe(200);
    await cancel(h.id);
    await h.result;
  });

  it("Local: an absolute folder inside the Local root (the root itself too) gets the file; the Item is local with the OS path", async () => {
    const token = await register("collide");
    const sub = join(agent.localRoot, uid("r23dir"));
    mkdirSync(sub, { recursive: true });
    for (const folder of [sub, agent.localRoot]) {
      const name = `${uid("loc")}.png`;
      const h = await hostSave(token, name);
      const w = await save(h.id, { name, scope: "local", folder });
      expect(w.status, w.text).toBe(200);
      const item = itemOf(w.json);
      expect(item).toMatchObject({ scope: "local", name, sourceApp: "collide", path: join(folder, name) });
      expect(new Uint8Array(readFileSync(item.path))).toEqual(PNG);
      await h.result;
    }
  });

  it("Local: a taken name gets ' (2)' in that folder", async () => {
    const token = await register("collide");
    const sub = join(agent.localRoot, uid("r23dup"));
    mkdirSync(sub, { recursive: true });
    const name = `${uid("d")}.png`;
    const a = await hostSave(token, name);
    await save(a.id, { name, scope: "local", folder: sub });
    await a.result;
    const b = await hostSave(token, name);
    expect(itemOf((await save(b.id, { name, scope: "local", folder: sub })).json).path).toBe(join(sub, name.replace(/\.png$/, " (2).png")));
    await b.result;
  });

  it("Local: a folder outside the root, a relative one, one through a link, and one in a protected folder is 403 (400 for a relative one); nothing is written; the request stays open", async () => {
    const token = await register("collide");
    const outside = mkdtempSync(join(tmpdir(), "r23-outside-"));
    const link = join(agent.localRoot, uid("r23link"));
    symlinkSync(outside, link);
    const h = await hostSave(token, "x.png");
    for (const folder of [outside, tmpdir(), link, join(agent.localRoot, ".ssh")]) {
      const r = await save(h.id, { name: "x.png", scope: "local", folder });
      expect(r.status, folder).toBe(403);
    }
    const rel = await save(h.id, { name: "x.png", scope: "local", folder: "Documents" });
    expect([400, 403]).toContain(rel.status);
    expect(existsSync(join(outside, "x.png"))).toBe(false);
    expect((await get(agent.url, `/v1/jolt/requests/${h.id}`)).status).toBe(200);
    await cancel(h.id);
    await h.result;
  });

  it("names are still checked with a folder: an unsafe name is 400 bad_name, never rewritten", async () => {
    const token = await register("collide");
    const h = await hostSave(token, "x.png");
    for (const name of ["", "a/b.png", "a\\b.png", "..", "con.txt", "x:y.png", "a.", "a*b"]) expectError(await save(h.id, { name, scope: "shared", folder: "/Inbox" }), 400, "bad_name");
    await cancel(h.id);
    await h.result;
  });

  it("grants do not apply: a host with no grants saves into a folder the user chose; put to it is still refused", async () => {
    const token = await register("collide");
    const folder = `/${uid("R23nogrant")}`;
    const h = await hostSave(token, "ng.png");
    expect((await save(h.id, { name: "ng.png", scope: "shared", folder })).status).toBe(200);
    await h.result;
    expectError(await post(agent.url, "/v1/jolt/put", { name: "p.png", scope: "shared", folder, contentBase64: b64(PNG) }, { token }), 403, "not_granted");
  });

  it("the log has one save entry with the new item's id and outcome ok, and no folder or name", async () => {
    const token = await register("collide");
    const name = `${uid("log")}.png`;
    const h = await hostSave(token, name);
    const item = itemOf((await save(h.id, { name, scope: "shared", folder: `/${uid("R23log")}` })).json);
    await h.result;
    const entries = ((await get(agent.url, "/v1/jolt/log")).json as { entries: J[] }).entries;
    const e = entries.find((x) => x.action === "save")!;
    expect(e).toMatchObject({ app: "collide", outcome: "ok" });
    expect((e as { itemId?: string }).itemId).toBeTruthy();
    expect(JSON.stringify(entries)).not.toContain(name);
    expect(JSON.stringify(entries)).not.toContain(item.path);
  });
});
