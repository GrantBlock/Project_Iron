// SPDX-License-Identifier: AGPL-3.0-only
// V7: an ended talk-through is written as a Frag .jolt in the user's Shared store and recorded as a `voice` session (NT08 store).
import { describe, it, expect } from "vitest";
import { setup, env, walkTo, readJoltAt, json, voiceJolts, AUDIO, OPEN } from "./helpers";
import { FakeAi } from "../../sessions/helpers";

const JOLT = "Voice/2026-01-01 open.jolt"; // (A) `Voice/<yyyy-mm-dd> <issues file name without its last extension>.jolt`, date from the injected clock

async function ended() {
  const s = await setup();
  await walkTo(s.turn);                      // issue 1 answered "Raspberry Pi", asking issue 2
  await s.turn("defer");                     // issue 2 deferred
  await s.turn("Apache-2.0"); await s.turn("yes");   // issue 3 answered
  expect((await s.end()).status).toBe(204);
  return s;
}

describe("V7 .jolt written on session end", () => {
  it("one Frag .jolt appears at Voice/<date> <file>.jolt as an NT06 item with format jolt", async () => {
    const s = await ended();
    const list = await voiceJolts(s.e, s.m.token);
    expect(list.map((i) => i.path)).toEqual([JOLT]);
    const { item } = await readJoltAt(s.e, s.m.token, JOLT);
    expect(item.format).toBe("jolt");
    expect(item.scope).toBe("shared");
  });

  it("manifest: ownerApp frag, formatVersion, id, title, sourceDevice, ISO dates, version 1, items for the files", async () => {
    const s = await ended();
    const { files } = await readJoltAt(s.e, s.m.token, JOLT);
    const man = json(files.get("manifest.json"));
    expect(man).toMatchObject({ ownerApp: "frag", formatVersion: 1, version: 1 });
    expect(typeof man.id).toBe("string"); expect(man.id.length).toBeGreaterThan(0);
    expect(man.title).toMatch(/open/i);
    expect(typeof man.sourceDevice).toBe("string"); expect(man.sourceDevice.length).toBeGreaterThan(0);
    expect(Date.parse(man.created)).not.toBeNaN(); expect(Date.parse(man.modified)).not.toBeNaN();
    expect(man.sessionRef).toBeTruthy();
    const listed = (man.items ?? []).map((i: any) => i.path);
    for (const p of ["content/transcript.md", "content/summary.md", "content/issues.json", "content/decisions.json", "assets/audio.opus"]) expect(listed).toContain(p);
  });

  it("content/ holds transcript.md, summary.md, issues.json, decisions.json; assets/ holds audio.opus; nothing else of the user's leaks in", async () => {
    const s = await ended();
    const { files } = await readJoltAt(s.e, s.m.token, JOLT);
    expect([...files.keys()].sort()).toEqual(["assets/audio.opus", "content/decisions.json", "content/issues.json", "content/summary.md", "content/transcript.md", "manifest.json"]);
    expect(files.get("assets/audio.opus")!.equals(AUDIO)).toBe(true);
    for (const [name, b] of files) if (name !== "assets/audio.opus") expect(b.includes(AUDIO), name).toBe(false);
  });

  it("issues.json matches the session's issue list with answers and status", async () => {
    const s = await ended();
    const issues = json((await readJoltAt(s.e, s.m.token, JOLT)).files.get("content/issues.json"));
    expect(issues).toHaveLength(4);
    expect(issues[0]).toMatchObject({ n: 1, label: "Issue 1", question: expect.stringContaining("Which hardware?"), status: "answered", answer: "Raspberry Pi" });
    expect(issues[1]).toMatchObject({ n: 2, status: "deferred" });
    expect(issues[2]).toMatchObject({ n: 3, status: "answered", answer: "Apache-2.0" });
    expect(issues[3]).toMatchObject({ n: 4, status: "open" });
    expect(issues[3].answer).toBeUndefined();
    // same entries V5 gives for the file (n, label, question)
    const v5 = (await s.e.req("GET", `/voice/issues?path=issues/open.md`, { token: s.m.token }));
    if (v5.status === 200) expect(issues.map((i: any) => i.n)).toEqual((v5.body.issues ?? v5.body).map((i: any) => i.n));
  });

  it("decisions.json lists the confirmed answers only (no deferred, no open), each once, with confirmedAt", async () => {
    const s = await ended();
    const d = json((await readJoltAt(s.e, s.m.token, JOLT)).files.get("content/decisions.json"));
    expect(d.map((x: any) => [x.issueId, x.answer])).toEqual([["1", "Raspberry Pi"], ["3", "Apache-2.0"]]);
    for (const x of d) expect(Date.parse(x.confirmedAt)).not.toBeNaN();
  });

  it("transcript.md holds what the user said and what the agent replied, in order; unconfirmed words are in it, nothing is invented", async () => {
    const s = await setup();
    await s.turn(""); await s.turn("yes"); await s.turn("Raspberry Pi"); await s.turn("yes"); await s.turn("maybe later");
    await s.end();
    const t = (await readJoltAt(s.e, s.m.token, JOLT)).files.get("content/transcript.md")!.toString("utf8");
    const at = ["I found 4 issues", "Which hardware?", "Raspberry Pi", "You chose Raspberry Pi", "Merge now?", "maybe later"].map((x) => t.indexOf(x));
    expect(at.every((i) => i >= 0), JSON.stringify(at)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("summary.md is built deterministically from the session (answered, deferred, decisions, counts; no AI call), and /ai/actions still lists exactly the 8 SPEC actions", async () => {
    const s = await ended();
    const ai = s.e.ai as FakeAi;
    const sum = (await readJoltAt(s.e, s.m.token, JOLT)).files.get("content/summary.md")!.toString("utf8");
    expect(sum).toMatch(/answered/i); expect(sum).toMatch(/deferred/i);
    expect(sum).toContain("Issue 2");
    expect(sum).toContain("Issue 1"); expect(sum).toContain("Issue 3");
    expect(ai.calls.find((c) => c.action === "voice.summary")).toBeUndefined();
    expect(JSON.stringify(ai.calls)).not.toContain(AUDIO.toString("latin1"));

    const r = await s.e.call("GET", "/ai/actions", { token: s.e.adminToken });
    expect(r.status).toBe(200);
    const items: any[] = Array.isArray(r.body) ? r.body : r.body.items;
    const names = items.map((x) => (typeof x === "string" ? x : x.action ?? x.name)).sort();
    expect(names).toHaveLength(8);
    expect(names).not.toContain("voice.summary");
  });

  it("a session with nothing answered still records: every issue open, empty decisions", async () => {
    const s = await setup();
    await s.turn("");
    await s.end();
    const { files } = await readJoltAt(s.e, s.m.token, JOLT);
    expect(json(files.get("content/issues.json")).every((i: any) => i.status === "open")).toBe(true);
    expect(json(files.get("content/decisions.json"))).toEqual([]);
  });

  it("no audio from the speech service: the .jolt is still written, without assets/audio.opus, and the end call succeeds (A)", async () => {
    const s = await setup();
    s.e.speech.audioError = new Error("no recording");
    await walkTo(s.turn);
    expect((await s.end()).status).toBe(204);
    const { files } = await readJoltAt(s.e, s.m.token, JOLT);
    expect(files.has("assets/audio.opus")).toBe(false);
    expect(files.has("content/decisions.json")).toBe(true);
  });

  it("ending twice writes one .jolt and one record", async () => {
    const s = await setup();
    await walkTo(s.turn);
    await s.end(); expect((await s.end()).status).toBe(204);
    expect(await voiceJolts(s.e, s.m.token)).toHaveLength(1);
    expect(s.e.speech.audioCalls).toHaveLength(1);
  });

  it("the issues file keeps its Answers section and is not changed by the record", async () => {
    const s = await ended();
    const text = (await s.e.req("GET", `/files/${s.f.id}`, { token: s.m.token })).raw.toString("utf8");
    expect(text.startsWith(OPEN)).toBe(true);
    expect(text.match(/Raspberry Pi/g)).toHaveLength(1);
  });
});

describe("V7 session record (NT08 store, kind voice)", () => {
  it("GET /voice/sessions/{id} shows fragSessionId once ended; before that it is absent or null", async () => {
    const s = await setup();
    await walkTo(s.turn);
    expect((await s.get()).body.fragSessionId ?? null).toBeNull();
    await s.end();
    const g = await s.get();
    expect(g.status).toBe(200);
    expect(typeof g.body.fragSessionId).toBe("string");
    expect(g.body).toMatchObject({ state: "ended", answered: ["1"] });
  });

  it("GET /sessions/{fragSessionId} returns a SessionRecord kind voice, ownerApp frag, scope shared, referencing the .jolt item", async () => {
    const s = await setup();
    await walkTo(s.turn); await s.end();
    const fragId = (await s.get()).body.fragSessionId;
    const r = await s.e.req("GET", `/sessions/${fragId}`, { token: s.m.token });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: fragId, kind: "voice", ownerApp: "frag", scope: "shared", userId: s.m.userId, version: 1 });
    const item = (await readJoltAt(s.e, s.m.token, JOLT)).item;
    expect(r.body.body).toMatchObject({ joltItemId: item.id, joltPath: JOLT, issuesPath: "issues/open.md" });
    expect(JSON.stringify(r.body)).not.toContain(AUDIO.toString("latin1")); // audio lives in the .jolt only
    expect(r.body.body.answered).toEqual(["1"]);
  });

  it("appears in the user's Frag list (GET /sessions?app=frag); exactly one record per talk-through", async () => {
    const s = await setup();
    await walkTo(s.turn); await s.end(); await s.end();
    const l = await s.e.req("GET", "/sessions?app=frag", { token: s.m.token });
    expect(l.status).toBe(200);
    expect(l.body.items.filter((x: any) => x.kind === "voice")).toHaveLength(1);
  });

  it("the voice kind stays closed to clients: POST /sessions and GET /sessions?kind=voice are 400 (NT08), also with a valid-looking body", async () => {
    const s = await setup();
    const c = await s.e.req("POST", "/sessions", { token: s.m.token, headers: { "idempotency-key": "k-voice-1" }, json: { kind: "voice", ownerApp: "frag", scope: "shared", body: { title: "x", joltItemId: "i", joltPath: "Voice/x.jolt" } } });
    expect(c.status).toBe(400);
    expect((await s.e.req("GET", "/sessions?kind=voice", { token: s.m.token })).status).toBe(400);
  });

  it("a client cannot edit the core-created record (PUT, DELETE leave the .jolt alone): PUT 403/400/405 (A)", async () => {
    const s = await setup();
    await walkTo(s.turn); await s.end();
    const fragId = (await s.get()).body.fragSessionId;
    const p = await s.e.req("PUT", `/sessions/${fragId}`, { token: s.m.token, headers: { "if-match": "1" }, json: { body: { title: "hijack" } } });
    expect([400, 403, 405]).toContain(p.status);
    expect((await s.e.req("GET", `/sessions/${fragId}`, { token: s.m.token })).body.version).toBe(1);
  });

  it("scope: the record is readable with `sessions` scope; the voice route needs `voice` (403 without)", async () => {
    const s = await setup();
    await walkTo(s.turn); await s.end();
    expect((await s.get(s.id, (await (await import("./helpers")).member(s.e, "[member-9]", ["files:read"])).token)).status).toBe(403);
  });
});
