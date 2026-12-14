// SPDX-License-Identifier: AGPL-3.0-only
// V5 (Lydia, A): POST /api/v1/voice/issues/extract { fileId } (scope voice) via the NT06 store. See TEST-CONTRACT.md "V5".
import { describe, it, expect, afterEach } from "vitest";
import { startSessEnv, closeAll, member, configureAi } from "../../sessions/helpers";
import { createOk } from "../../files/helpers";

afterEach(closeAll);

const LIST = "# Open\n\n1. Which fence height do we use?\n2. Is the north gate wide enough?\n   - Yes\n   - No\n";
const PROSE = "# Roof notes\n\nWe could move the kiln to the barn.\nWho pays for the roof?\n";
const extract = (env: any, token: string | null, json: unknown) => env.req("POST", "/voice/issues/extract", { token, json });

describe("V5 POST /voice/issues/extract", () => {
  it("returns { issues } read from the user's file via the NT06 store", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]", ["status", "voice", "files:read", "files:write"]);
    const f = await createOk(env, m.token, "notes/open.md", LIST);
    const r = await extract(env, m.token, { fileId: f.id });
    expect(r.status).toBe(200);
    expect(r.body.issues.map((i: any) => i.question)).toEqual(["Which fence height do we use?", "Is the north gate wide enough?"]);
    expect(r.body.issues[1]).toMatchObject({ n: 2, status: "open", options: ["Yes", "No"], sourceLines: { start: 4 } });
    expect(env.ai.calls).toHaveLength(0);
  });
  it("reads the file's current version (after a PUT)", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]", ["voice", "files:read", "files:write"]);
    const f = await createOk(env, m.token, "open.md", LIST);
    const p = await env.req("PUT", `/files/${f.id}`, { token: m.token, headers: { "if-match": String(f.version) }, data: "1. Only one now?\n" });
    expect(p.status).toBe(200);
    const r = await extract(env, m.token, { fileId: f.id });
    expect(r.body.issues.map((i: any) => i.question)).toEqual(["Only one now?"]);
  });
  it("uses the AI router action voice.extract-issues only when the parser finds nothing, and filters invented issues", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]", ["voice", "files:read", "files:write", "ai"]);
    expect((await configureAi(env, m.token)).status).toBe(200);
    env.ai.chunks = [JSON.stringify([{ question: "Who pays for the roof?" }, { question: "Buy a helicopter" }])];
    const f = await createOk(env, m.token, "roof.md", PROSE);
    const r = await extract(env, m.token, { fileId: f.id });
    expect(r.status).toBe(200);
    expect(r.body.issues.map((i: any) => i.question)).toEqual(["Who pays for the roof?"]);
    expect(env.ai.calls).toHaveLength(1);
    expect(env.ai.calls[0].action).toBe("voice.extract-issues");
  });
  it("no AI configured and nothing parseable: 200 with an empty list", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]", ["voice", "files:read", "files:write"]);
    const f = await createOk(env, m.token, "roof.md", PROSE);
    const r = await extract(env, m.token, { fileId: f.id });
    expect(r.status).toBe(200);
    expect(r.body.issues).toEqual([]);
  });
  it("401 without a token; 403 without scope voice; 400 for a missing or non-string fileId; 404 for an unknown id", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]", ["voice", "files:read", "files:write"]);
    const noScope = await member(env, "[member-2]", ["status", "files:read", "files:write"]);
    const f = await createOk(env, noScope.token, "a.md", LIST);
    const g = await createOk(env, m.token, "a.md", LIST);
    expect((await extract(env, null, { fileId: g.id })).status).toBe(401);
    expect((await extract(env, noScope.token, { fileId: f.id })).status).toBe(403);
    expect((await extract(env, m.token, {})).status).toBe(400);
    expect((await extract(env, m.token, { fileId: 5 })).status).toBe(400);
    expect((await extract(env, m.token, { fileId: "no-such-file" })).status).toBe(404);
  });
  it("another user's file is 404, not 403 (NT06 isolation)", async () => {
    const env = await startSessEnv();
    const a = await member(env, "[member-1]", ["voice", "files:read", "files:write"]);
    const b = await member(env, "[member-2]", ["voice", "files:read", "files:write"]);
    const f = await createOk(env, a.token, "private.md", LIST);
    const r = await extract(env, b.token, { fileId: f.id });
    expect(r.status).toBe(404);
    expect(JSON.stringify(r.body ?? r.text)).not.toContain("fence");
  });
  it("a folder or a trashed file is 404 or 400, never a list", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]", ["voice", "files:read", "files:write"]);
    const dir = await env.req("POST", "/files", { token: m.token, headers: { "idempotency-key": "k-folder" }, json: { path: "docs", kind: "folder" } });
    expect([200, 201]).toContain(dir.status);
    expect([400, 404]).toContain((await extract(env, m.token, { fileId: dir.body.id })).status);
    const f = await createOk(env, m.token, "gone.md", LIST);
    expect([200, 204]).toContain((await env.req("DELETE", `/files/${f.id}`, { token: m.token })).status);
    expect(await extract(env, m.token, { fileId: f.id }).then((r: any) => r.status)).toBe(404);
  });
  it("the route changes nothing: the file keeps its version and bytes", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]", ["voice", "files:read", "files:write"]);
    const f = await createOk(env, m.token, "same.md", LIST);
    await extract(env, m.token, { fileId: f.id });
    const meta = await env.req("GET", `/files/${f.id}/meta`, { token: m.token });
    expect(meta.body.version).toBe(f.version);
    expect((await env.req("GET", `/files/${f.id}`, { token: m.token })).raw.toString("utf8")).toBe(LIST);
  });
});
