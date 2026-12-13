// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T8 security contract tests (Lydia, after Farengar's review r1 item 6). Contract: ../T8-CONTRACT.md section 8. Written before the
// fixes: they fail until the fake Agent (and later the real one) enforces them. Synthetic data only.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ItemSchema, PickResultSchema } from "../../src/contract";
import { start as startAgent } from "../fakes/fakeAgent";
import { start as startCore } from "../fakes/fakeCore";
import { b64, expectError, expectSchema, get, post, put, until } from "./helpers";

vi.setConfig({ testTimeout: 20000 });
let core: Awaited<ReturnType<typeof startCore>>;
let agent: Awaited<ReturnType<typeof startAgent>>;
let n = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}${(n++).toString(36)}`;
type Grant = { scope: string; folder: string };

async function register(app: string, grants?: Grant[]): Promise<string> {
  const r = await post(agent.url, "/v1/apps/register", grants === undefined ? { app } : { app, grants });
  expect(r.status, r.text).toBe(200);
  return (r.json as { token: string }).token;
}
const putBody = (o: Record<string, unknown>) => ({ contentBase64: b64("x"), ...o });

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

describe("the app 'jolt' never gets put grants (prompt mode)", () => {
  async function viaPrompt(body: Record<string, unknown>): Promise<string> {
    await put(agent.url, "/v1/jolt/test/mode", { registration: "prompt" });
    const pending = post(agent.url, "/v1/apps/register", body);
    await until(async () => ((await get(agent.url, "/v1/apps/registrations")).json as { registrations: unknown[] }).registrations.length === 1, 5000, "the pending registration");
    const id = ((await get(agent.url, "/v1/apps/registrations")).json as { registrations: { id: string }[] }).registrations[0]!.id;
    expect((await post(agent.url, `/v1/apps/registrations/${id}/approve`, {})).status).toBe(200);
    const r = await pending;
    expect(r.status, r.text).toBe(200);
    await put(agent.url, "/v1/jolt/test/mode", { registration: "auto" });
    return (r.json as { token: string }).token;
  }

  it("register {app:'jolt'} without grants: a token that can list but put to Shared or Local is 403 not_granted", async () => {
    const token = await viaPrompt({ app: "jolt" });
    expect((await get(agent.url, "/v1/jolt/list", { token })).status).toBe(200);
    expectError(await post(agent.url, "/v1/jolt/put", putBody({ name: "a.md", scope: "shared", folder: "/T8" }), { token }), 403, "not_granted");
    expectError(await post(agent.url, "/v1/jolt/put", putBody({ name: "a.md", scope: "local", folder: join(agent.localRoot, "Jolt") }), { token }), 403, "not_granted");
  });

  it("register {app:'jolt', grants:[...]} still gets no grants (also in auto mode)", async () => {
    const grants = [{ scope: "shared", folder: "/T8" }, { scope: "local", folder: join(agent.localRoot, "Jolt") }];
    const token = await viaPrompt({ app: "jolt", grants });
    expectError(await post(agent.url, "/v1/jolt/put", putBody({ name: "a.md", scope: "shared", folder: "/T8" }), { token }), 403, "not_granted");
    expectError(await post(agent.url, "/v1/jolt/put", putBody({ name: "a.md", scope: "local", folder: join(agent.localRoot, "Jolt") }), { token }), 403, "not_granted");
    const auto = await register("jolt", grants);
    expectError(await post(agent.url, "/v1/jolt/put", putBody({ name: "a.md", scope: "shared", folder: "/T8" }), { token: auto }), 403, "not_granted");
    expect((await get(core.url, `/v1/fs/stat?path=${encodeURIComponent("/T8/a.md")}`)).status).toBe(404);
  });

  it("omitted grants mean no put grants for every app (Planner, A)", async () => {
    const token = await register("collide");
    expectError(await post(agent.url, "/v1/jolt/put", putBody({ name: "a.md", scope: "shared", folder: "/T8" }), { token }), 403, "not_granted");
  });
});

describe("Local put never follows a symlink out of the granted folder", () => {
  const setup = () => {
    const dir = join(agent.localRoot, "Jolt", uid("sec"));
    mkdirSync(dir, { recursive: true });
    const elsewhere = join(agent.localRoot, "Documents", uid("else"));
    mkdirSync(elsewhere, { recursive: true });
    const outside = realpathSync(mkdtempSync(join(tmpdir(), "jolt-outside-")));
    return { dir, elsewhere, outside };
  };

  it("a link to a folder elsewhere in the root, or outside the root: 403 and nothing is written there", async () => {
    const { dir, elsewhere, outside } = setup();
    const token = await register("collide", [{ scope: "local", folder: dir }]);
    symlinkSync(elsewhere, join(dir, "link-in"), "dir");
    symlinkSync(outside, join(dir, "link-out"), "dir");
    for (const [folder, target] of [[join(dir, "link-in"), elsewhere], [join(dir, "link-out"), outside], [join(dir, "link-in", "deeper"), elsewhere]] as const) {
      const name = `${uid("w")}.txt`;
      const r = await post(agent.url, "/v1/jolt/put", putBody({ name, scope: "local", folder }), { token });
      expect(r.status, folder).toBe(403);
      expect(existsSync(join(target, name))).toBe(false);
      expect(existsSync(join(target, "deeper", name))).toBe(false);
    }
  });

  it("an existing link FILE is never written through, to a file in the root or outside it", async () => {
    const { dir, elsewhere, outside } = setup();
    const token = await register("collide", [{ scope: "local", folder: dir }]);
    const t1 = join(elsewhere, "target.txt");
    const t2 = join(outside, "target.txt");
    writeFileSync(t1, "original-1");
    writeFileSync(t2, "original-2");
    symlinkSync(t1, join(dir, "l1.txt"));
    symlinkSync(t2, join(dir, "l2.txt"));
    for (const name of ["l1.txt", "l2.txt"]) {
      const r = await post(agent.url, "/v1/jolt/put", putBody({ name, scope: "local", folder: dir, contentBase64: b64("OVERWRITTEN") }), { token });
      expect(r.status, name).toBe(403);
    }
    expect(readFileSync(t1, "utf8")).toBe("original-1");
    expect(readFileSync(t2, "utf8")).toBe("original-2");
  });

  it("a plain write inside the granted folder still works (the checks are not blanket refusals)", async () => {
    const { dir } = setup();
    const token = await register("collide", [{ scope: "local", folder: dir }]);
    const name = `${uid("ok")}.txt`;
    const r = await post(agent.url, "/v1/jolt/put", putBody({ name, scope: "local", folder: join(dir, "sub") }), { token });
    expect(r.status, r.text).toBe(200);
    expect(expectSchema(ItemSchema, r.json).path).toBe(join(dir, "sub", name));
  });
});

// The decision (A, documented in T8-CONTRACT.md section 8): an unsafe name is REFUSED with 400 `bad_name`, never silently changed.
const BAD_NAMES: [string, string][] = [
  ["NUL", "a\u0000b.txt"],
  ["alternate stream", "x.txt:s"],
  ["colon", "a:b.txt"],
  ["CON", "CON"],
  ["con.txt", "con.txt"],
  ["COM1", "COM1"],
  ["COM1.log", "com1.log"],
  ["LPT1", "LPT1.txt"],
  ["NUL device", "nul"],
  ["trailing dot", "name."],
  ["trailing space", "name "],
  ["slash", "a/b.txt"],
  ["backslash", "a\\b.txt"],
  ["dot dot", ".."],
  ["dot", "."],
  ["empty", ""],
  ["control character", "a\u001fb.txt"],
  ["wildcard", "a*b.txt"],
  ["question mark", "a?b.txt"],
];
const GOOD_NAMES = ["console.txt", "com10.txt", "a.b.txt", "snip 1.png", "Résumé.md"];

describe("names for put and save are checked (400 bad_name)", () => {
  it.each(BAD_NAMES)("put refuses %s", async (_label, name) => {
    const token = await register("collide", [{ scope: "shared", folder: "/T8" }, { scope: "local", folder: join(agent.localRoot, "Jolt") }]);
    expectError(await post(agent.url, "/v1/jolt/put", putBody({ name, scope: "shared", folder: "/T8/names" }), { token }), 400, "bad_name");
    expectError(await post(agent.url, "/v1/jolt/put", putBody({ name, scope: "local", folder: join(agent.localRoot, "Jolt", "names") }), { token }), 400, "bad_name");
  });

  it("good names with look-alike parts are accepted", async () => {
    const token = await register("collide", [{ scope: "shared", folder: "/T8" }]);
    for (const name of GOOD_NAMES) {
      const r = await post(agent.url, "/v1/jolt/put", putBody({ name: `${uid("g")}-${name}`, scope: "shared", folder: "/T8/names" }), { token });
      expect(r.status, name).toBe(200);
    }
    const exact = await post(agent.url, "/v1/jolt/put", putBody({ name: "console.txt", scope: "shared", folder: `/T8/names/${uid("d")}` }), { token });
    expect(exact.status).toBe(200);
  });

  it.each(BAD_NAMES.filter(([, nm]) => nm !== ""))("save refuses %s and the request stays open; nothing is written", async (_label, name) => {
    const token = await register("collide");
    const requestId = uid("sv");
    const ac = new AbortController();
    const host = fetch(agent.url + "/v1/jolt/save", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ requestId, hostApp: "collide", purpose: "Save snip", mode: "save", accept: [], sources: [], multiple: false, saveAs: { name: "ok.png", mime: "image/png", blobRef: "inline" }, contentBase64: b64("x") }),
      signal: ac.signal,
    }).catch(() => undefined);
    await until(async () => (await get(agent.url, `/v1/jolt/requests/${requestId}`)).status === 200, 5000, "the save request");
    for (const scope of ["shared", "local"]) expectError(await post(agent.url, `/v1/jolt/requests/${requestId}/save`, { name, scope }), 400, "bad_name");
    expect((await get(agent.url, `/v1/jolt/requests/${requestId}`)).status).toBe(200);
    await post(agent.url, `/v1/jolt/requests/${requestId}/result`, { requestId, status: "cancelled" });
    await host;
    ac.abort();
  });

  it("a save request whose own saveAs.name is unsafe is 400 bad_name at once", async () => {
    const token = await register("collide");
    const r = await post(agent.url, "/v1/jolt/save", { requestId: uid("sv"), hostApp: "collide", purpose: "x", mode: "save", accept: [], sources: [], multiple: false, saveAs: { name: "con.txt", mime: "text/plain", blobRef: "inline" }, contentBase64: b64("x") }, { token });
    expectError(r, 400, "bad_name");
  });
});

describe("localPath temp copies stay in the temp folder with safe names", () => {
  it("a Shared item whose name is unsafe on Windows still gets a temp file inside os.tmpdir(), with a safe base name and the same bytes", async () => {
    const token = await register("frag");
    const tmp = realpathSync(tmpdir());
    const wanted = ["CON", "con.txt", "x.txt:s", "name.", "a b .png"];
    let tried = 0;
    for (const nm of wanted) {
      const path = `/T8/sec/${uid("d")}/${nm}`;
      const parent = path.slice(0, path.lastIndexOf("/"));
      let acc = "";
      for (const part of parent.split("/").filter(Boolean)) {
        acc += `/${part}`;
        await post(core.url, "/v1/fs/mkdir", { path: acc });
      }
      const w = await put(core.url, `/v1/fs/file?path=${encodeURIComponent(path)}`, "bytes-" + nm);
      if (w.status !== 200) continue; // the fake core refuses this name: nothing to test for it
      tried++;
      const item = expectSchema(ItemSchema, w.json);
      const requestId = uid("req");
      const ac = new AbortController();
      const host = fetch(agent.url + "/v1/jolt/pick", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ requestId, hostApp: "frag", purpose: "Add photo", mode: "pick", accept: ["*/*"], sources: ["shared"], multiple: false }),
        signal: ac.signal,
      }).then((r) => r.json() as Promise<unknown>);
      await until(async () => (await get(agent.url, `/v1/jolt/requests/${requestId}`)).status === 200, 5000, "the pick request");
      expect((await post(agent.url, `/v1/jolt/requests/${requestId}/result`, { requestId, status: "ok", items: [{ kind: "item", item }] })).status).toBe(200);
      const res = expectSchema(PickResultSchema, await host);
      const lp = realpathSync(res.localPath!);
      expect(relative(tmp, lp).startsWith("..") || relative(tmp, lp).startsWith(sep), nm).toBe(false);
      const base = basename(lp);
      // eslint-disable-next-line no-control-regex
      expect(base, nm).not.toMatch(/[<>:"/\\|?*\u0000-\u001f]/);
      expect(base, nm).not.toMatch(/[. ]$/);
      expect(base, nm).not.toMatch(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i);
      expect(readFileSync(lp, "utf8")).toBe("bytes-" + nm);
    }
    expect(tried).toBeGreaterThan(0);
  });
});
