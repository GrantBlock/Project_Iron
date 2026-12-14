// SPDX-License-Identifier: AGPL-3.0-only
// LOCAL-SHARED 7-8 merge rules. (A) the merge call is `PUT /sessions/{id}?merge=1` with `{ body: <any subset of top-level body fields>, changedAt?: ISO }`;
// If-Match is optional there (ignored). Without ?merge the PUT is the strict If-Match call (crud.test.ts).
import { describe, it, expect, afterEach } from "vitest";
import {
  startSessEnv, closeAll, member, extraDevice, createOk, putSession, getSession, appendItem, openStream, drain,
  shatterBody, fragBody, SessionRecord, FragSessionBody, T0, at,
} from "./helpers";

afterEach(closeAll);
const merge = (env: any, token: string, id: string, body: unknown, changedAt?: string, extra: object = {}) =>
  putSession(env, token, id, null, { body, ...(changedAt ? { changedAt } : {}), ...extra }, "?merge=1");

async function twoDevices() {
  const env = await startSessEnv();
  const m = await member(env, "[member-1]");
  const d2 = await extraDevice(env, m.userId, "[pc-2]");
  return { env, m, d1: m.token, d2: d2.token, dev1: m.deviceId, dev2: d2.deviceId };
}

describe("merge (LOCAL-SHARED 7, 8) - owner device, last writer per single field, messages append-only", () => {
  it("the owner device is the device that created the session; a later change from another device never changes it, and a body or envelope ownerDevice is ignored", async () => {
    const { env, m, d1, d2, dev1, dev2 } = await twoDevices();
    const s = await createOk(env, d1);
    expect(s.ownerDevice).toBe(dev1);
    env.clock.advance(1000);
    const r = await merge(env, d2, s.id, { title: "[from pc-2]" }, undefined, { ownerDevice: dev2 });
    expect(r.status).toBe(200);
    expect(SessionRecord.parse(r.body).ownerDevice).toBe(dev1);
    const r2 = await putSession(env, d2, s.id, 2, { body: { ...r.body.body, summary: "x" }, ownerDevice: dev2 });
    expect(r2.status).toBe(200);
    expect((await getSession(env, d1, s.id)).body.ownerDevice).toBe(dev1);
    expect(m.userId).toBe(r2.body.userId);
  });
  it("two devices edit different fields (title on pc-1, summary on pc-2) with no coordination: both survive, version counts both, no 412", async () => {
    const { env, d1, d2 } = await twoDevices();
    const s = await createOk(env, d1);
    env.clock.advance(1000);
    const a = await merge(env, d1, s.id, { title: "[title by pc-1]" });
    env.clock.advance(1000);
    const b = await merge(env, d2, s.id, { summary: "summary by pc-2" });
    expect([a.status, b.status]).toEqual([200, 200]);
    const g = (await getSession(env, d1, s.id)).body;
    expect(g.body.title).toBe("[title by pc-1]");
    expect(g.body.summary).toBe("summary by pc-2");
    expect(g.body.messages).toEqual(fragBody().messages);
    expect(g.version).toBe(3);
    expect(FragSessionBody.parse(g.body)).toBeTruthy();
  });
  it("two devices edit different Shatter fields (name, tags) on a shared session: both survive; the shatterFile and nodes are untouched", async () => {
    const { env, d1, d2 } = await twoDevices();
    const s = await createOk(env, d1, { kind: "shatter", ownerApp: "shatter", body: shatterBody() });
    env.clock.advance(1000);
    await merge(env, d1, s.id, { name: "[session-1 renamed]" });
    await merge(env, d2, s.id, { tags: ["synthetic", "added-by-pc-2"] });
    const g = (await getSession(env, d1, s.id)).body.body;
    expect(g).toEqual({ ...shatterBody(), name: "[session-1 renamed]", tags: ["synthetic", "added-by-pc-2"] });
  });
  it("same field: the later changedAt wins whatever the arrival order; an old queued change does not overwrite a newer one", async () => {
    const { env, d1, d2 } = await twoDevices();
    const s = await createOk(env, d1);
    env.clock.advance(60_000);
    await merge(env, d1, s.id, { title: "[newer, pc-1]" }, at(50_000));
    const old = await merge(env, d2, s.id, { title: "[older, pc-2, queued]" }, at(10_000));
    expect(old.status).toBe(200);
    expect(old.body.body.title).toBe("[newer, pc-1]");
    const newest = await merge(env, d2, s.id, { title: "[newest, pc-2]" }, at(55_000));
    expect(newest.body.body.title).toBe("[newest, pc-2]");
  });
  it("a tie on the change time goes to the incoming change; a missing changedAt means the clock's now (A)", async () => {
    const { env, d1, d2 } = await twoDevices();
    const s = await createOk(env, d1);
    env.clock.advance(5000);
    await merge(env, d1, s.id, { title: "[first]" }, at(5000));
    expect((await merge(env, d2, s.id, { title: "[tie, incoming]" }, at(5000))).body.body.title).toBe("[tie, incoming]");
    env.clock.advance(1000);
    expect((await merge(env, d1, s.id, { title: "[no changedAt]" })).body.body.title).toBe("[no changedAt]");
  });
  it("a field is per-field: an old title change loses while a field it did not conflict on (summary) still lands in the same call", async () => {
    const { env, d1, d2 } = await twoDevices();
    const s = await createOk(env, d1);
    env.clock.advance(60_000);
    await merge(env, d1, s.id, { title: "[newer title]" }, at(50_000));
    const r = await merge(env, d2, s.id, { title: "[older title]", summary: "older summary, no rival" }, at(20_000));
    expect(r.body.body.title).toBe("[newer title]");
    expect(r.body.body.summary).toBe("older summary, no rival");
  });
  it("messages are append-only: the union by id, ordered by time; an old queued copy that lacks newer messages never removes them", async () => {
    const { env, d1, d2 } = await twoDevices();
    const s = await createOk(env, d1);
    env.clock.advance(100_000);
    await appendItem(env, d1, s.id, { type: "message", id: "m-pc1", role: "user", text: "from pc-1" });
    const stale = { ...fragBody(), messages: [fragBody().messages[0], { id: "m-pc2", role: "user", text: "from pc-2 (queued)", at: at(500) }] };
    const r = await merge(env, d2, s.id, stale, at(500));
    expect(r.status).toBe(200);
    expect(r.body.body.messages.map((x: any) => x.id)).toEqual(["m-1", "m-pc2", "m-2", "m-pc1"]);
    const again = await merge(env, d2, s.id, stale, at(500));
    expect(again.body.body.messages.map((x: any) => x.id), "the same queued copy twice adds nothing").toEqual(["m-1", "m-pc2", "m-2", "m-pc1"]);
  });
  it("a message both sides hold takes the copy with the later change time (edit of a message text by changedAt), but is never removed; same for notes and shots", async () => {
    const { env, d1, d2 } = await twoDevices();
    const s = await createOk(env, d1);
    env.clock.advance(60_000);
    const edit = (text: string) => ({ ...fragBody(), messages: fragBody().messages.map((x) => (x.id === "m-1" ? { ...x, text } : x)) });
    await merge(env, d1, s.id, edit("m-1 by pc-1, later"), at(40_000));
    const r = await merge(env, d2, s.id, edit("m-1 by pc-2, earlier"), at(30_000));
    expect(r.body.body.messages.find((x: any) => x.id === "m-1").text).toBe("m-1 by pc-1, later");
    const r2 = await merge(env, d2, s.id, { notes: [], shots: [] }, at(50_000));
    expect(r2.body.body.notes).toHaveLength(1);
    expect(r2.body.body.shots).toHaveLength(1);
  });
  it("modifiedAt is the later of the two: a stale queued change does not move it back; version still rises", async () => {
    const { env, d1, d2 } = await twoDevices();
    const s = await createOk(env, d1);
    env.clock.advance(100_000);
    const a = await merge(env, d1, s.id, { title: "[t]" });
    const nowIso = a.body.modifiedAt;
    env.clock.advance(100_000);
    const b = await merge(env, d2, s.id, { summary: "queued" }, at(1000));
    expect(Date.parse(b.body.modifiedAt)).toBeGreaterThanOrEqual(Date.parse(nowIso));
    expect(b.body.version).toBe(3);
  });
  it("merge validates the result (400, nothing changes), unknown id is 404, scope \"local\" is 400, kind in the envelope cannot change", async () => {
    const { env, d1 } = await twoDevices();
    const s = await createOk(env, d1);
    expect((await merge(env, d1, s.id, { title: 7 })).status).toBe(400);
    expect((await merge(env, d1, s.id, { shots: [{ id: "s2", fileName: "a.png", dataUrl: "data:x" }] })).status).toBe(400);
    expect((await merge(env, d1, "nope", { title: "x" })).status).toBe(404);
    expect((await merge(env, d1, s.id, { title: "x" }, undefined, { scope: "local" })).status).toBe(400);
    expect((await getSession(env, d1, s.id)).body.version).toBe(1);
  });
  it("session.updated is emitted once per merge with the new version; the merge by another device of the same user reaches a stream of the first device", async () => {
    const { env, d1, d2, m } = await twoDevices();
    const s = await createOk(env, d1);
    const st = await openStream(env.url, d1, "sessions");
    await merge(env, d2, s.id, { title: "[t]" });
    const f = await st.next((x) => x.event === "session.updated");
    expect(f.data.payload.version).toBe(2);
    expect(f.data.userId).toBe(m.userId);
    expect((await drain(st, 300)).filter((x) => x.event === "session.updated")).toHaveLength(0);
  });
  it("Shatter and Frag fixtures survive a merge of themselves unchanged (idempotent merge)", async () => {
    const { env, d1, d2 } = await twoDevices();
    const f = await createOk(env, d1);
    const sh = await createOk(env, d1, { kind: "shatter", ownerApp: "shatter", body: shatterBody() });
    expect((await merge(env, d2, f.id, fragBody(), T0)).body.body).toEqual(fragBody());
    expect((await merge(env, d2, sh.id, shatterBody(), T0)).body.body).toEqual(shatterBody());
  });
});
