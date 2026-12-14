// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startFakeAgent, type FakeAgent } from "./fake-agent";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { BASE_PATH } from "../src/netting/contract";
import { PICK_LOCAL, PICK_SHARED, SECRET_TEXT, fragSessions, hostClips } from "./t9-fixtures";

// T9 (Lydia): the additions to the fake Netting server (core routes) and the fake Agent, as test support. These are green from the start: they define what the
// fakes do so the other T9 tests can rely on it (test/T9-CONTRACT.md "Fake core routes", "The fake Agent").
let host: FakeNetting;
let agent: FakeAgent;
beforeEach(async () => {
  host = await startFakeNetting();
  agent = await startFakeAgent();
});
afterEach(async () => {
  await host.stop().catch(() => undefined);
  await agent.stop().catch(() => undefined);
});
const get = (path: string, token = host.token) => fetch(`${host.url.replace(BASE_PATH, "")}${BASE_PATH}${path}`, { headers: { Authorization: `Bearer ${token}` } });
const post = (path: string, body: unknown, token = agent.token) => fetch(`${agent.url}${path}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("fake core routes", () => {
  it("GET /jolt/clips lists the clips as set, secret ones too (flagged) unless the host filters", async () => {
    host.setClips(hostClips());
    const r = await get("/jolt/clips?limit=50");
    expect(r.status).toBe(200);
    const body = (await r.json()) as { clips: { id: string; secret?: boolean; text?: string }[] };
    expect(body.clips.map((c) => c.id)).toEqual(["clip-text", "clip-image", "clip-code", "clip-secret", "clip-md", "clip-image-2", "clip-hoard"]);
    expect(body.clips.find((c) => c.id === "clip-secret")).toMatchObject({ secret: true, text: SECRET_TEXT });
    host.setHostFiltersSecrets(true);
    const again = (await (await get("/jolt/clips?limit=50")).json()) as { clips: { id: string }[] };
    expect(again.clips.map((c) => c.id)).not.toContain("clip-secret");
  });
  it("limit cuts the list; every request is logged with its query", async () => {
    host.setClips(hostClips());
    const body = (await (await get("/jolt/clips?limit=2")).json()) as { clips: unknown[] };
    expect(body.clips).toHaveLength(2);
    expect(host.coreRequests().map((r) => [r.route, r.query])).toEqual([["/jolt/clips", "limit=2"]]);
    host.clearCoreRequests();
    expect(host.coreRequests()).toEqual([]);
  });
  it("GET /frag/sessions lists id, title, times, device and the number of shots; GET /frag/sessions/{id} has the summary and the shots' bytes; unknown is 404", async () => {
    host.setFragSessions(fragSessions());
    const list = (await (await get("/frag/sessions")).json()) as { sessions: { id: string; shots: number; summary?: string }[] };
    expect(list.sessions.map((s) => [s.id, s.shots])).toEqual([["L3-jam", 2], ["L3-drive", 0]]);
    expect(list.sessions[0].summary).toBeUndefined();
    const one = (await (await get("/frag/sessions/L3-jam")).json()) as { summary: string; shots: { name: string; dataBase64: string }[] };
    expect(one.summary).toBe(fragSessions()[0].summary);
    expect(one.shots.map((s) => s.name)).toEqual(["jam-shot-1.png", "jam-shot-2.png"]);
    expect((await get("/frag/sessions/nope")).status).toBe(404);
  });
  it("the routes need the token like every other route", async () => {
    expect((await get("/jolt/clips?limit=50", "wrong")).status).toBe(401);
    expect((await get("/frag/sessions", "wrong")).status).toBe(401);
  });
});

describe("fake Agent", () => {
  it("jolt/pick answers the scripted picks in order, then null, and records the body", async () => {
    agent.answerPick(PICK_SHARED, null, PICK_LOCAL);
    const answers = [];
    for (let i = 0; i < 4; i++) answers.push(((await (await post("/agent/jolt/pick", { types: ["*"] })).json()) as { pick: unknown }).pick);
    expect(answers).toEqual([PICK_SHARED, null, PICK_LOCAL, null]);
    expect(agent.callsOf("pick").map((c) => c.body)).toEqual([{ types: ["*"] }, { types: ["*"] }, { types: ["*"] }, { types: ["*"] }]);
  });
  it("jolt/reveal and apps/open record the exact body; apps/open answers the reply the test set", async () => {
    await post("/agent/jolt/reveal", { path: "/a/b.md" });
    agent.setOpenReply({ callouts: ["x"] });
    const r = await post("/agent/apps/open", { app: "collide", path: "/a/b.md" });
    expect(await r.json()).toEqual({ callouts: ["x"] });
    expect(agent.calls().map((c) => [c.call, c.body, c.authorized])).toEqual([["reveal", { path: "/a/b.md" }, true], ["open", { app: "collide", path: "/a/b.md" }, true]]);
  });
  it("GET /agent/status answers ok; a wrong token is 401 and recorded unauthorized; setDown drops the connection", async () => {
    expect((await fetch(`${agent.url}/agent/status`, { headers: { Authorization: `Bearer ${agent.token}` } })).status).toBe(200);
    expect((await post("/agent/jolt/reveal", { path: "x" }, "wrong")).status).toBe(401);
    expect(agent.calls().some((c) => c.call === "reveal" && !c.authorized)).toBe(true);
    agent.setDown(true);
    await expect(post("/agent/jolt/reveal", { path: "x" })).rejects.toThrow();
    agent.setDown(false);
    expect((await post("/agent/jolt/reveal", { path: "x" })).status).toBe(200);
  });
});
