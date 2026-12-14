// SPDX-License-Identifier: AGPL-3.0-only
// Hoard's Frag calls: POST /sessions/{id}/notes (scope sessions) and /messages (scopes sessions + ai). Uses the NT09 fake AI adapter shape.
import { describe, it, expect, afterEach } from "vitest";
import { startSessEnv, closeAll, member, createOk, getSession, configureAi, openStream, drain, shatterBody, FragSessionBody } from "./helpers";

afterEach(closeAll);

describe("POST /sessions/{id}/notes - scope sessions", () => {
  it("201 with the note { id, text, at }; appended to body.notes; version +1; frag.note.added { sessionId, noteId } on topic sessions plus session.updated", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]", ["status", "sessions"]);
    const s = await createOk(env, m.token, { ownerApp: "hoard" });
    const st = await openStream(env.url, m.token, "sessions");
    env.clock.advance(1000);
    const r = await env.req("POST", `/sessions/${s.id}/notes`, { token: m.token, json: { text: "synthetic note 2" } });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ text: "synthetic note 2" });
    expect(typeof r.body.id).toBe("string");
    const g = (await getSession(env, m.token, s.id)).body;
    expect(g.body.notes.map((x: any) => x.text)).toEqual(["synthetic note 1", "synthetic note 2"]);
    expect(g.version).toBe(2);
    expect(FragSessionBody.parse(g.body)).toBeTruthy();
    const evs = await drain(st, 600);
    const added = evs.find((e) => e.event === "frag.note.added")!;
    expect(added.data).toMatchObject({ topic: "sessions", userId: m.userId, subject: { kind: "session", id: s.id } });
    expect(added.data.payload).toMatchObject({ sessionId: s.id, noteId: r.body.id });
    expect(evs.some((e) => e.event === "session.updated")).toBe(true);
  });
  it("no ai scope needed; 403 without sessions, 401 without token; empty or missing text 400; shatter session 400; unknown 404", async () => {
    const env = await startSessEnv();
    const ok = await member(env, "[member-1]", ["status", "sessions"]);
    const no = await member(env, "[member-2]", ["status", "ai"]);
    const s = await createOk(env, ok.token);
    expect((await env.req("POST", `/sessions/${s.id}/notes`, { token: no.token, json: { text: "x" } })).status).toBe(403);
    expect((await env.req("POST", `/sessions/${s.id}/notes`, { json: { text: "x" } })).status).toBe(401);
    expect((await env.req("POST", `/sessions/${s.id}/notes`, { token: ok.token, json: { text: "" } })).status).toBe(400);
    expect((await env.req("POST", `/sessions/${s.id}/notes`, { token: ok.token, json: {} })).status).toBe(400);
    const sh = await createOk(env, ok.token, { kind: "shatter", ownerApp: "shatter", body: shatterBody() });
    expect((await env.req("POST", `/sessions/${sh.id}/notes`, { token: ok.token, json: { text: "x" } })).status).toBe(400);
    expect((await env.req("POST", `/sessions/nope/notes`, { token: ok.token, json: { text: "x" } })).status).toBe(404);
    expect((await getSession(env, ok.token, s.id)).body.version).toBe(1);
  });
});

describe("POST /sessions/{id}/messages - scopes sessions + ai, streams frag.delta / frag.done (A)", () => {
  it("appends the user message at once, then the AI reply streams: frag.delta events { sessionId, messageId, text } in order, then frag.done { sessionId, messageId, version }; the assistant message holds the chunks joined", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    expect((await configureAi(env, m.token)).status).toBe(200);
    const s = await createOk(env, m.token, { ownerApp: "hoard" });
    const st = await openStream(env.url, m.token, "sessions");
    const r = await env.req("POST", `/sessions/${s.id}/messages`, { token: m.token, json: { text: "synthetic question 2" } });
    expect([200, 201, 202]).toContain(r.status);
    expect(typeof r.body.messageId).toBe("string"); // the assistant message being streamed (A)
    const done = await st.next((f) => f.event === "frag.done", 3000);
    const all = st.frames.filter((f) => f.event === "frag.delta" || f.event === "frag.done");
    const deltas = all.filter((f) => f.event === "frag.delta");
    expect(deltas.map((f) => f.data.payload.text).join("")).toBe("alpha beta gamma");
    expect(deltas.length).toBeGreaterThanOrEqual(2);
    expect(all[all.length - 1]).toBe(done);
    for (const f of all) { expect(f.data).toMatchObject({ topic: "sessions", userId: m.userId, subject: { kind: "session", id: s.id } }); expect(f.data.payload).toMatchObject({ sessionId: s.id, messageId: r.body.messageId }); }
    expect(typeof done.data.payload.version).toBe("number");
    const g = (await getSession(env, m.token, s.id)).body;
    const msgs = g.body.messages;
    expect(msgs.slice(0, 2)).toEqual(s.body.messages);
    expect(msgs[2]).toMatchObject({ role: "user", text: "synthetic question 2" });
    expect(msgs[3]).toMatchObject({ id: r.body.messageId, role: "assistant", text: "alpha beta gamma" });
    expect(g.version).toBe(done.data.payload.version);
    expect(env.ai.calls).toHaveLength(1);
    expect(env.ai.calls[0].action).toBe("frag.ask");
    expect(FragSessionBody.parse(g.body)).toBeTruthy();
  });
  it("the user message is stored even if the reply fails (adapter throws): a frag.done is not sent, an error event frag.done { error } is (A); the session stays valid", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    await configureAi(env, m.token);
    (env.ai as any).run = () => ({ async *[Symbol.asyncIterator]() { yield "partial "; throw new Error("fake service down"); } });
    const s = await createOk(env, m.token);
    const st = await openStream(env.url, m.token, "sessions");
    const r = await env.req("POST", `/sessions/${s.id}/messages`, { token: m.token, json: { text: "synthetic question 2" } });
    expect([200, 201, 202]).toContain(r.status);
    const done = await st.next((f) => f.event === "frag.done", 3000);
    expect(done.data.payload.error).toBeTruthy();
    expect(JSON.stringify(done.data)).not.toContain("test-key-not-real");
    const g = (await getSession(env, m.token, s.id)).body;
    expect(g.body.messages.some((x: any) => x.role === "user" && x.text === "synthetic question 2")).toBe(true);
    expect(FragSessionBody.parse(g.body)).toBeTruthy();
  });
  it("no AI config: 409 or 412 { code: 'ai_not_configured' } and nothing is appended; 403 without the ai scope or without the sessions scope; 401 no token", async () => {
    const env = await startSessEnv();
    const full = await member(env, "[member-1]");
    const noAi = await member(env, "[member-2]", ["status", "sessions"]);
    const noSess = await member(env, "[member-3]", ["status", "ai"]);
    const s = await createOk(env, full.token);
    const r = await env.req("POST", `/sessions/${s.id}/messages`, { token: full.token, json: { text: "x" } });
    expect([409, 412]).toContain(r.status);
    expect(r.body.code).toBe("ai_not_configured");
    expect((await getSession(env, full.token, s.id)).body.version).toBe(1);
    await configureAi(env, noAi.token).catch(() => {});
    const s2 = await createOk(env, noAi.token);
    expect((await env.req("POST", `/sessions/${s2.id}/messages`, { token: noAi.token, json: { text: "x" } })).status).toBe(403);
    expect((await env.req("POST", `/sessions/${s.id}/messages`, { token: noSess.token, json: { text: "x" } })).status).toBe(403);
    expect((await env.req("POST", `/sessions/${s.id}/messages`, { json: { text: "x" } })).status).toBe(401);
    expect(env.ai.calls).toHaveLength(0);
  });
  it("empty text 400; shatter session 400; the AI config used is the caller's own (per-user); no prompt or reply text in an error body or key anywhere in dataDir", async () => {
    const env = await startSessEnv();
    const a = await member(env, "[member-1]");
    const b = await member(env, "[member-2]");
    await configureAi(env, a.token);
    const s = await createOk(env, a.token);
    expect((await env.req("POST", `/sessions/${s.id}/messages`, { token: a.token, json: { text: "" } })).status).toBe(400);
    const sh = await createOk(env, a.token, { kind: "shatter", ownerApp: "shatter", body: shatterBody() });
    expect((await env.req("POST", `/sessions/${sh.id}/messages`, { token: a.token, json: { text: "x" } })).status).toBe(400);
    const sb = await createOk(env, b.token);
    const rb = await env.req("POST", `/sessions/${sb.id}/messages`, { token: b.token, json: { text: "x" } });
    expect([409, 412], "user b has no config of their own").toContain(rb.status);
    expect(env.ai.calls).toHaveLength(0);
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
    expect(walk(env.dataDir).some((f) => readFileSync(f).includes("test-key-not-real"))).toBe(false);
  });
});
