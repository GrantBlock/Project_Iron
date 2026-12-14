// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import {
  startSessEnv, closeAll, member, createSession, createOk, putSession, getSession, appendItem, openStream, drain,
  shatterBody, fragBody, SessionRecord, Page, ShatterSessionBody, FragSessionBody, T0, at,
} from "./helpers";

afterEach(closeAll);

describe("create and fixtures round-trip - SPEC 2.3, 3.2 Sessions, 4 SessionRecord", () => {
  it("frag: 201 SessionRecord (validates), version 1 (A), userId and ownerDevice from the token, body unchanged", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const r = await createSession(env, m.token, { kind: "frag", ownerApp: "frag", body: fragBody() });
    expect(r.status).toBe(201);
    const s = SessionRecord.parse(r.body);
    expect(s).toMatchObject({ kind: "frag", ownerApp: "frag", userId: m.userId, scope: "shared", ownerDevice: m.deviceId, version: 1 });
    expect(Date.parse(s.createdAt)).toBe(env.clock.now());
    expect(s.modifiedAt).toBe(s.createdAt);
    expect(FragSessionBody.parse(s.body)).toEqual(fragBody());
    expect((await getSession(env, m.token, s.id)).body).toEqual(s);
  });
  it("shatter: round-trips unchanged and validates with ShatterSessionBody", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token, { kind: "shatter", ownerApp: "shatter", body: shatterBody() });
    expect(s.body).toEqual(shatterBody());
    const g = (await getSession(env, m.token, s.id)).body;
    expect(ShatterSessionBody.parse(g.body)).toEqual(shatterBody());
    expect(g.kind).toBe("shatter");
  });
  it("round-trip survives a restart of core on the same dataDir (persisted)", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token, { body: fragBody() });
    await env.core.close();
    const { createCore } = await import("../../src/server");
    const core2 = createCore({ dataDir: env.dataDir, host: "127.0.0.1", port: 0, testHook: true, adapters: { headscale: env.hs, disk: env.disk, ai: env.ai, secrets: { get: async () => undefined, put: async () => {} } }, clock: env.clock } as any);
    await core2.listen();
    try {
      const res = await core2.app.inject({ method: "GET", url: `/api/v1/sessions/${s.id}`, headers: { authorization: `Bearer ${m.token}` } });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body).body).toEqual(fragBody());
    } finally { await core2.close(); }
  });
  it("kinds other than shatter and frag are 400 { code, message }: voice (reserved for Run 1b, A), unknown, missing", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    for (const kind of ["voice", "clip", "SHATTER", "", undefined]) {
      const r = await createSession(env, m.token, { kind, ownerApp: "netting", body: {} });
      expect(r.status, String(kind)).toBe(400);
      expect(typeof r.body.code).toBe("string");
      expect(typeof r.body.message).toBe("string");
    }
    expect((await env.req("GET", "/sessions", { token: m.token })).body.items).toEqual([]);
  });
  it("body is validated by the owner app's schema: frag body without title or with a bad message role, shatter body with a bad state -> 400, nothing stored", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const noTitle: any = fragBody(); delete noTitle.title;
    const badRole: any = fragBody(); badRole.messages[0].role = "wizard";
    const badState: any = { ...shatterBody(), state: "exploded" };
    expect((await createSession(env, m.token, { body: noTitle })).status).toBe(400);
    expect((await createSession(env, m.token, { body: badRole })).status).toBe(400);
    expect((await createSession(env, m.token, { kind: "shatter", ownerApp: "shatter", body: badState })).status).toBe(400);
    expect((await createSession(env, m.token, { body: shatterBody() })).status, "a shatter body under kind frag").toBe(400);
    expect((await createSession(env, m.token, { body: undefined })).status).toBe(400);
    expect((await env.req("GET", "/sessions", { token: m.token })).body.items).toEqual([]);
  });
  it("picture data never reaches core (LOCAL-SHARED 4): a shot with image or dataUrl -> 400 (A)", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const b: any = fragBody(); b.shots[0].dataUrl = "data:image/png;base64,AAAA";
    expect((await createSession(env, m.token, { body: b })).status).toBe(400);
    const c: any = fragBody(); c.shots[0].fileName = "C:\\Users\\x\\a.png";
    expect((await createSession(env, m.token, { body: c })).status, "a folder path, not a file name only").toBe(400);
  });
  it("scope \"local\" is refused (400, code names the scope; A: local never reaches core); missing scope defaults to shared (A)", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const r = await createSession(env, m.token, { scope: "local" });
    expect(r.status).toBe(400);
    expect(typeof r.body.code).toBe("string");
    expect((await env.req("GET", "/sessions", { token: m.token })).body.items).toEqual([]);
    const d = await env.req("POST", "/sessions", { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { kind: "frag", ownerApp: "frag", body: fragBody() } });
    expect(d.status).toBe(201);
    expect(d.body.scope).toBe("shared");
  });
  it("PUT cannot make a session local either (scope \"local\" -> 400)", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token);
    expect((await putSession(env, m.token, s.id, 1, { body: s.body, scope: "local" })).status).toBe(400);
    expect((await getSession(env, m.token, s.id)).body.scope).toBe("shared");
  });
  it("Idempotency-Key: the same key returns the same session (200 or 201), no second row; a new key makes a new one", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const key = randomUUID();
    const a = await createSession(env, m.token, {}, { "idempotency-key": key });
    const b = await createSession(env, m.token, {}, { "idempotency-key": key });
    expect([200, 201]).toContain(b.status);
    expect(b.body.id).toBe(a.body.id);
    await createSession(env, m.token);
    expect((await env.req("GET", "/sessions", { token: m.token })).body.items).toHaveLength(2);
  });
  it("sharedId is kept when given (LOCAL-SHARED 2: shared-<time><6 chars>) and a bad one is 400 (A)", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token, { sharedId: "shared-lq2x9k4abc123" });
    expect(s.sharedId).toBe("shared-lq2x9k4abc123");
    expect((await createSession(env, m.token, { sharedId: "session-3" })).status).toBe(400);
  });
  it("ownerApp must be a known app (400); a Hoard-owned frag session is allowed", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    expect((await createSession(env, m.token, { ownerApp: "nope" })).status).toBe(400);
    expect((await createSession(env, m.token, { ownerApp: "hoard" })).status).toBe(201);
  });
});

describe("list, get, delete - GET /sessions?kind=&app=&cursor=", () => {
  it("lists newest-modified first as Page(SessionRecord); filters by kind and by app; unknown kind filter -> 400 (A)", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const f1 = await createOk(env, m.token, { ownerApp: "frag" });
    env.clock.advance(1000);
    const h1 = await createOk(env, m.token, { ownerApp: "hoard" });
    env.clock.advance(1000);
    const s1 = await createOk(env, m.token, { kind: "shatter", ownerApp: "shatter", body: shatterBody() });
    const all = Page(SessionRecord).parse((await env.req("GET", "/sessions", { token: m.token })).body);
    expect(all.items.map((x) => x.id)).toEqual([s1.id, h1.id, f1.id]);
    const kinds = (await env.req("GET", "/sessions?kind=frag", { token: m.token })).body.items.map((x: any) => x.id);
    expect(kinds).toEqual([h1.id, f1.id]);
    expect((await env.req("GET", "/sessions?kind=shatter", { token: m.token })).body.items.map((x: any) => x.id)).toEqual([s1.id]);
    expect((await env.req("GET", "/sessions?app=hoard", { token: m.token })).body.items.map((x: any) => x.id)).toEqual([h1.id]);
    expect((await env.req("GET", "/sessions?kind=frag&app=frag", { token: m.token })).body.items.map((x: any) => x.id)).toEqual([f1.id]);
    expect((await env.req("GET", "/sessions?kind=voice", { token: m.token })).status).toBe(400);
  });
  it("cursor paging: pages with ?limit, no duplicates or gaps, nextCursor null on the last page; bad cursor 400", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) { env.clock.advance(10); ids.push((await createOk(env, m.token)).id); }
    const seen: string[] = []; let cursor: string | null = null; let pages = 0;
    do {
      const r: any = await env.req("GET", `/sessions?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { token: m.token });
      expect(r.status).toBe(200);
      expect(r.body.items.length).toBeLessThanOrEqual(2);
      seen.push(...r.body.items.map((x: any) => x.id)); cursor = r.body.nextCursor; pages++;
    } while (cursor && pages < 10);
    expect(pages).toBe(3);
    expect(seen).toEqual([...ids].reverse());
    expect((await env.req("GET", "/sessions?cursor=%00bad", { token: m.token })).status).toBe(400);
  });
  it("GET unknown id 404; DELETE -> 200/204, then 404 on GET and absent from the list; session.updated is emitted for the delete (A)", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token);
    const st = await openStream(env.url, m.token, "sessions");
    const d = await env.req("DELETE", `/sessions/${s.id}`, { token: m.token });
    expect([200, 204]).toContain(d.status);
    expect((await getSession(env, m.token, s.id)).status).toBe(404);
    expect((await env.req("GET", "/sessions", { token: m.token })).body.items).toEqual([]);
    expect((await env.req("DELETE", `/sessions/${s.id}`, { token: m.token })).status).toBe(404);
    expect((await getSession(env, m.token, "nope")).status).toBe(404);
    const f = await st.next((x) => x.event === "session.updated");
    expect(f.data.subject).toEqual({ kind: "session", id: s.id });
    expect(f.data.payload.deleted).toBe(true);
  });
});

describe("PUT /sessions/{id} with If-Match - versions", () => {
  it("correct If-Match: 200 SessionRecord, version +1, modifiedAt from the clock, ETag; stale -> 412 { code: 'stale', currentVersion } and nothing changes; missing -> 428 (A)", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token);
    env.clock.advance(5000);
    const nb = { ...fragBody(), title: "[thread-1 renamed]" };
    const r = await putSession(env, m.token, s.id, 1, { body: nb });
    expect(r.status).toBe(200);
    expect(SessionRecord.parse(r.body)).toMatchObject({ id: s.id, version: 2, createdAt: s.createdAt });
    expect(Date.parse(r.body.modifiedAt)).toBe(env.clock.now());
    expect(String(r.headers.etag).replace(/"/g, "")).toBe("2");
    expect(r.body.body.title).toBe("[thread-1 renamed]");
    const stale = await putSession(env, m.token, s.id, 1, { body: { ...fragBody(), title: "[loser]" } });
    expect(stale.status).toBe(412);
    expect(stale.body.code).toBe("stale");
    expect(stale.body.currentVersion).toBe(2);
    expect((await getSession(env, m.token, s.id)).body.body.title).toBe("[thread-1 renamed]");
    expect([428, 400]).toContain((await putSession(env, m.token, s.id, null, { body: nb })).status);
    expect((await putSession(env, m.token, s.id, 2, { body: nb })).status, "bad If-Match is checked before body").toBe(200);
  });
  it("PUT body is validated again (400) and the kind cannot change (400 or ignored, kind stays) (A)", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token);
    expect((await putSession(env, m.token, s.id, 1, { body: { title: 5 } })).status).toBe(400);
    const r = await putSession(env, m.token, s.id, 1, { kind: "shatter", body: s.body });
    expect([200, 400]).toContain(r.status);
    expect((await getSession(env, m.token, s.id)).body.kind).toBe("frag");
  });
  it("PUT never removes messages: a body without m-1 (full replace) is 400 { code: 'append_only' } (A), nothing changes", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token);
    const b: any = fragBody(); b.messages = b.messages.slice(1);
    const r = await putSession(env, m.token, s.id, 1, { body: b });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("append_only");
    expect((await getSession(env, m.token, s.id)).body.version).toBe(1);
  });
  it("two writers with the same version: exactly one 200 and one 412", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token);
    const rs = await Promise.all([1, 2, 3].map((i) => putSession(env, m.token, s.id, 1, { body: { ...fragBody(), title: `[t${i}]` } })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 412, 412]);
  });
});

describe("POST /sessions/{id}/items - append-only", () => {
  it("appends message, note and shot to body.messages / body.notes / body.shots in order; version +1 each; core assigns unique ids (A) and times from the clock", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token);
    env.clock.advance(10_000);
    const a = await appendItem(env, m.token, s.id, { type: "message", role: "user", text: "synthetic question 2" });
    const b = await appendItem(env, m.token, s.id, { type: "note", text: "synthetic note 2" });
    const c = await appendItem(env, m.token, s.id, { type: "shot", fileName: "b.png" });
    expect([a.status, b.status, c.status]).toEqual([201, 201, 201]);
    for (const r of [a, b, c]) { expect(typeof r.body.id).toBe("string"); expect(Date.parse(r.body.at)).toBe(env.clock.now()); }
    expect(new Set([a.body.id, b.body.id, c.body.id]).size).toBe(3);
    const g = (await getSession(env, m.token, s.id)).body;
    expect(g.version).toBe(4);
    expect(g.body.messages.map((x: any) => x.text)).toEqual(["synthetic question 1", "synthetic answer 1", "synthetic question 2"]);
    expect(g.body.notes.map((x: any) => x.text)).toEqual(["synthetic note 1", "synthetic note 2"]);
    expect(g.body.shots.map((x: any) => x.fileName)).toEqual(["a.png", "b.png"]);
    expect(Date.parse(g.modifiedAt)).toBe(env.clock.now());
    expect(FragSessionBody.parse(g.body)).toBeTruthy();
  });
  it("a client id is kept; the same id again is 409 { code: 'duplicate_id' } (A) and appends nothing (ids unique); an id that exists as another item type also clashes", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token);
    const ok = await appendItem(env, m.token, s.id, { type: "message", id: "m-client-1", role: "user", text: "hello" });
    expect(ok.status).toBe(201);
    expect(ok.body.id).toBe("m-client-1");
    const dup = await appendItem(env, m.token, s.id, { type: "message", id: "m-client-1", role: "user", text: "again" });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe("duplicate_id");
    expect((await appendItem(env, m.token, s.id, { type: "message", id: "m-1", role: "user", text: "clash with fixture" })).status).toBe(409);
    const g = (await getSession(env, m.token, s.id)).body;
    expect(g.body.messages.filter((x: any) => x.id === "m-client-1")).toHaveLength(1);
    expect(g.version).toBe(2);
  });
  it("items are never edited or removed: PUT/DELETE on /items/{id} do not exist (404 or 405); earlier items stay byte-identical after later appends", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token);
    const before = (await getSession(env, m.token, s.id)).body.body.messages;
    for (const meth of ["PUT", "PATCH", "DELETE"]) {
      const r = await env.req(meth, `/sessions/${s.id}/items/m-1`, { token: m.token, json: { text: "edited" } });
      expect([404, 405], meth).toContain(r.status);
    }
    await appendItem(env, m.token, s.id, { type: "message", role: "user", text: "later" });
    const after = (await getSession(env, m.token, s.id)).body.body.messages;
    expect(after.slice(0, before.length)).toEqual(before);
  });
  it("invalid items: unknown type, message without text or with a bad role, shot with a dataUrl or a path -> 400, nothing appended; shatter sessions take no items (400 { code: 'items_not_supported' }, A)", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token);
    for (const bad of [{ type: "poem", text: "x" }, { type: "message", role: "user" }, { type: "message", role: "wizard", text: "x" }, { type: "shot", fileName: "x.png", dataUrl: "data:image/png;base64,AA" }, { type: "shot", fileName: "..\\x.png" }, {}]) {
      expect((await appendItem(env, m.token, s.id, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await getSession(env, m.token, s.id)).body.version).toBe(1);
    const sh = await createOk(env, m.token, { kind: "shatter", ownerApp: "shatter", body: shatterBody() });
    const r = await appendItem(env, m.token, sh.id, { type: "note", text: "x" });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("items_not_supported");
    expect((await appendItem(env, m.token, "nope", { type: "note", text: "x" })).status).toBe(404);
  });
  it("concurrent appends all land (no lost update), ids distinct, order is the commit order", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const s = await createOk(env, m.token);
    const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => appendItem(env, m.token, s.id, { type: "note", text: `n${i}` })));
    expect(rs.every((r) => r.status === 201)).toBe(true);
    const g = (await getSession(env, m.token, s.id)).body;
    expect(g.body.notes).toHaveLength(13);
    expect(new Set(g.body.notes.map((x: any) => x.id)).size).toBe(13);
    expect(g.version).toBe(13);
  });
});

describe("events, isolation, scopes", () => {
  it("session.updated (topic sessions, subject { kind: 'session', id }, payload.version) on create, PUT and item append; a rejected write emits nothing", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const st = await openStream(env.url, m.token, "sessions");
    const s = await createOk(env, m.token);
    expect((await putSession(env, m.token, s.id, 1, { body: { ...fragBody(), title: "[t2]" } })).status).toBe(200);
    expect((await appendItem(env, m.token, s.id, { type: "note", text: "x" })).status).toBe(201);
    expect((await putSession(env, m.token, s.id, 1, { body: fragBody() })).status).toBe(412);
    expect((await appendItem(env, m.token, s.id, { type: "poem" })).status).toBe(400);
    const evs = (await drain(st, 700)).filter((f) => f.event === "session.updated");
    expect(evs.map((e) => e.data.payload.version)).toEqual([1, 2, 3]);
    for (const e of evs) { expect(e.data).toMatchObject({ topic: "sessions", userId: m.userId, subject: { kind: "session", id: s.id } }); }
  });
  it("per-user isolation: another user's session is 404 (GET, PUT, items, DELETE, notes, messages), absent from lists, no events; admin included (A); same-named sessions coexist", async () => {
    const env = await startSessEnv();
    const a = await member(env, "[member-1]"), b = await member(env, "[member-2]");
    const s = await createOk(env, a.token);
    const st = await openStream(env.url, b.token, "sessions");
    await createOk(env, b.token);
    for (const tok of [b.token, env.adminToken]) {
      expect((await getSession(env, tok, s.id)).status).toBe(404);
      expect((await putSession(env, tok, s.id, 1, { body: fragBody() })).status).toBe(404);
      expect((await appendItem(env, tok, s.id, { type: "note", text: "x" })).status).toBe(404);
      expect((await env.req("POST", `/sessions/${s.id}/notes`, { token: tok, json: { text: "x" } })).status).toBe(404);
      expect((await env.req("POST", `/sessions/${s.id}/messages`, { token: tok, json: { text: "x" } })).status).toBe(404);
      expect((await env.req("DELETE", `/sessions/${s.id}`, { token: tok })).status).toBe(404);
    }
    expect((await env.req("GET", "/sessions", { token: b.token })).body.items).toHaveLength(1);
    expect((await env.req("GET", "/sessions", { token: a.token })).body.items.map((x: any) => x.id)).toEqual([s.id]);
    const evs = (await drain(st, 400)).filter((f) => f.event === "session.updated");
    expect(evs.every((e) => e.data.userId === b.userId)).toBe(true);
    expect((await getSession(env, a.token, s.id)).body.version).toBe(1);
  });
  it("scopes: sessions needed for every call (403 without, 401 with no token); a scope change by PATCH /devices applies at once", async () => {
    const env = await startSessEnv();
    const full = await member(env, "[member-1]");
    const none = await member(env, "[member-2]", ["status", "files:read"]);
    const s = await createOk(env, full.token);
    expect((await createSession(env, none.token)).status).toBe(403);
    expect((await env.req("GET", "/sessions", { token: none.token })).status).toBe(403);
    expect((await createSession(env, null as any)).status).toBe(401);
    expect((await env.req("GET", "/sessions", { token: undefined })).status).toBe(401);
    expect((await env.req("GET", `/sessions/${s.id}`, { token: none.token })).status).toBe(403);
    await env.call("PATCH", `/devices/${none.deviceId}`, { token: env.adminToken, body: { scopes: ["status", "sessions"] } });
    expect((await env.req("GET", "/sessions", { token: none.token })).status).toBe(200);
  });
});
