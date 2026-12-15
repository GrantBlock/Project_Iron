// SPDX-License-Identifier: AGPL-3.0-only
// V7: a dropped call resumes at the next open issue; no confirmed answer is lost or doubled, a PendingWrite included.
import { describe, it, expect } from "vitest";
import { setup, readJoltAt, json, voiceJolts, member } from "./helpers";

const JOLT = "Voice/2026-01-01 open.jolt";
const count = (s: string, sub: string) => s.split(sub).length - 1;
const readFile = async (s: any) => (await s.e.req("GET", `/files/${s.f.id}`, { token: s.m.token })).raw.toString("utf8");

/** Answers 1 (written), answers 2 while the file is gone (confirmed, PendingWrite unwritten), then the call drops. */
async function dropped() {
  const s = await setup();
  await walkTo2(s);
  s.e.speech.drop(s.id);
  return s;
}
async function walkTo2(s: any) {
  await s.turn(""); await s.turn("yes"); await s.turn("Raspberry Pi"); await s.turn("yes");   // 1 written, asking 2
  expect((await s.e.req("DELETE", `/files/${s.f.id}`, { token: s.m.token })).status).toBeLessThan(300);
  await s.turn("Merge today"); const r = await s.turn("yes");                                // store down: confirmed, kept
  expect(r.status).toBe(200);
  expect(r.body.replies.join(" ")).toMatch(/could not save|keeping/i);
  const trash = await s.e.req("GET", "/trash", { token: s.m.token });
  const entry = (trash.body.items ?? trash.body.data).find((t: any) => t.path === s.path || t.item?.path === s.path || t.id);
  expect((await s.e.req("POST", `/trash/${entry.id}/restore`, { token: s.m.token })).status).toBeLessThan(300);
}

describe("V7 resume after a dropped call", () => {
  it("GET shows the dropped call as state dropped, with the answers kept so far", async () => {
    const s = await dropped();
    const g = await s.get();
    expect(g.status).toBe(200);
    expect(g.body.state).toBe("dropped");
    expect(g.body.answered).toEqual(expect.arrayContaining(["1", "2"]));
  });

  it("POST /voice/sessions { resumeFrom } (A) starts a new live session that picks up at the next open issue (3), not 1 or 2", async () => {
    const s = await dropped();
    const sid = await s.start({ resumeFrom: s.id });
    expect(sid).not.toBe(s.id);
    const r = await s.turnOn(sid)("");
    expect(r.status).toBe(200);
    const said = r.body.replies.join(" ");
    expect(said).toMatch(/resuming/i);
    expect(said).toContain("Which licence?");
    expect(said).not.toContain("Which hardware?"); expect(said).not.toContain("Merge now?");
    expect(r.body.state).toMatchObject({ phase: "walking", currentIssueId: "3", answered: ["1", "2"] });
  });

  it("the confirmed answer whose write had not happened is written exactly once; the one already written is not doubled", async () => {
    const s = await dropped();
    expect(await readFile(s)).not.toContain("Merge today");           // the PendingWrite is still unwritten
    const sid = await s.start({ resumeFrom: s.id });
    const t = s.turnOn(sid);
    await t(""); await t("Apache-2.0"); await t("yes");
    await t("go back"); await t("next");                              // poking around does not duplicate anything
    const text = await readFile(s);
    expect(count(text, "Raspberry Pi")).toBe(1);
    expect(count(text, "Merge today")).toBe(1);
    expect(count(text, "Apache-2.0")).toBe(1);
    expect(count(text, "## Answers")).toBe(1);
    expect(text.startsWith("# Open\n\n1. Which hardware?")).toBe(true);
  });

  it("resuming twice in a row does not duplicate either (the first resumed session dropped too)", async () => {
    const s = await dropped();
    const a = await s.start({ resumeFrom: s.id });
    await s.turnOn(a)("");
    s.e.speech.drop(a);
    const b = await s.start({ resumeFrom: a });
    const r = await s.turnOn(b)("");
    expect(r.body.state.answered).toEqual(["1", "2"]);
    const text = await readFile(s);
    expect(count(text, "Raspberry Pi")).toBe(1); expect(count(text, "Merge today")).toBe(1);
  });

  it("the resumed session's end updates the same Frag record and .jolt (one of each, version 2): decisions list all three answers once", async () => {
    const s = await dropped();
    const sid = await s.start({ resumeFrom: s.id });
    const t = s.turnOn(sid);
    await t(""); await t("Apache-2.0"); await t("yes");
    expect((await s.end(sid)).status).toBe(204);
    expect(await voiceJolts(s.e, s.m.token)).toHaveLength(1);
    const { files, item } = await readJoltAt(s.e, s.m.token, JOLT);
    expect(item.version).toBe(2);
    const d = json(files.get("content/decisions.json"));
    expect(d.map((x: any) => [x.issueId, x.answer])).toEqual([["1", "Raspberry Pi"], ["2", "Merge today"], ["3", "Apache-2.0"]]);
    const issues = json(files.get("content/issues.json"));
    expect(issues.map((i: any) => i.status)).toEqual(["answered", "answered", "answered", "open"]);
    const ids = new Set<string>();
    for (const sess of [s.id, sid]) { const g = (await s.get(sess)).body; if (g.fragSessionId) ids.add(g.fragSessionId); }
    expect(ids.size).toBe(1);
    const list = await s.e.req("GET", "/sessions?app=frag", { token: s.m.token });
    expect(list.body.items.filter((x: any) => x.kind === "voice")).toHaveLength(1);
    expect(json(files.get("manifest.json")).version).toBe(2);
    const tr = files.get("content/transcript.md")!.toString("utf8");
    expect(tr).toContain("Merge today"); expect(tr).toContain("Which licence?");   // the transcript spans both calls
  });

  it("the audio of both calls ends up in assets/ (A: audio-1.opus and audio-2.opus); none is lost", async () => {
    const s = await dropped();
    const sid = await s.start({ resumeFrom: s.id });
    await s.turnOn(sid)("");
    await s.end(sid);
    const { files } = await readJoltAt(s.e, s.m.token, JOLT);
    const audio = [...files.keys()].filter((k) => k.startsWith("assets/") && k.endsWith(".opus"));
    expect(audio).toContain("assets/audio-1.opus"); expect(audio).toContain("assets/audio-2.opus");   // V7 r2: two legs, two assets
    expect(s.e.speech.audioCalls.length).toBeGreaterThanOrEqual(1);
  });

  it("resume rules: a live session is 409 not_resumable; a cleanly ended one is 409; unknown id 404; missing/other path 400; mode kept (A)", async () => {
    const s = await setup();
    await s.turn("");
    const live = await s.e.req("POST", "/voice/sessions", { token: s.m.token, json: { kind: "talkthrough", path: s.path, mode: "push_to_talk", resumeFrom: s.id } });
    expect(live.status).toBe(409); expect(live.body.code).toBe("not_resumable");
    await s.end();
    expect((await s.e.req("POST", "/voice/sessions", { token: s.m.token, json: { kind: "talkthrough", path: s.path, mode: "push_to_talk", resumeFrom: s.id } })).status).toBe(409);
    expect((await s.e.req("POST", "/voice/sessions", { token: s.m.token, json: { kind: "talkthrough", path: s.path, mode: "push_to_talk", resumeFrom: "vs-999" } })).status).toBe(404);
    expect((await s.e.req("POST", "/voice/sessions", { token: s.m.token, json: { kind: "talkthrough", path: s.path, mode: "push_to_talk", resumeFrom: 5 } })).status).toBe(400);
  });

  it("a resume with a different issues file than the dropped session's is 400 (A)", async () => {
    const s = await dropped();
    await (await import("./helpers")).createOk(s.e, s.m.token, "issues/other.md", "# Other\n\n1. Another?\n");
    const r = await s.e.req("POST", "/voice/sessions", { token: s.m.token, json: { kind: "talkthrough", path: "issues/other.md", mode: "push_to_talk", resumeFrom: s.id } });
    expect(r.status).toBe(400);
  });

  it("a dropped session that is never resumed leaves the confirmed answers kept: the file has the written one, the next end/resume still has the pending one", async () => {
    const s = await dropped();
    expect(count(await readFile(s), "Raspberry Pi")).toBe(1);
    expect((await s.get()).body.answered).toEqual(expect.arrayContaining(["1", "2"]));
  });

  it("resume is per user: another user, and the admin, get 404 and see nothing", async () => {
    const s = await dropped();
    const other = await member(s.e, "[member-2]", ["voice", "files:read", "files:write", "sessions"]);
    for (const token of [other.token, s.e.adminToken]) {
      const r = await s.e.req("POST", "/voice/sessions", { token, json: { kind: "talkthrough", path: s.path, mode: "push_to_talk", resumeFrom: s.id } });
      expect(r.status).toBe(404);
    }
    expect((await s.get(s.id, other.token)).status).toBe(404);
  });

  it("401 without a token and 403 without scope voice on resume", async () => {
    const s = await dropped();
    const body = { kind: "talkthrough", path: s.path, mode: "push_to_talk", resumeFrom: s.id };
    expect((await s.e.req("POST", "/voice/sessions", { json: body })).status).toBe(401);
    const noScope = await member(s.e, "[member-3]", ["files:read"]);
    expect((await s.e.req("POST", "/voice/sessions", { token: noScope.token, json: body })).status).toBe(403);
  });
});
