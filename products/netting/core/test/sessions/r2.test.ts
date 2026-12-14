// SPDX-License-Identifier: AGPL-3.0-only
// NT08 r2 (review r1 B1-B3 + non-blocking). See TEST-CONTRACT.md "NT08 r2". Synthetic data only.
import { describe, it, expect, afterEach } from "vitest";
import {
  startSessEnv, closeAll, member, extraDevice, createOk, createSession, putSession, getSession, appendItem, openStream, drain,
  shatterBody, fragBody, at,
} from "./helpers";

afterEach(closeAll);
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

async function fresh() {
  const env = await startSessEnv();
  const m = await member(env, "[member-1]");
  const s = await createOk(env, m.token);
  return { env, m, s };
}
const putBody = (env: any, m: any, s: any, mut: (b: any) => void) => {
  const b = clone(s.body); mut(b);
  return putSession(env, m.token, s.id, s.version, { body: b });
};
const expectAppendOnly = async (env: any, m: any, s: any, r: any) => {
  expect(r.status).toBe(409);
  expect(r.body.code).toBe("append_only");
  const g = (await getSession(env, m.token, s.id)).body;
  expect(g.version).toBe(s.version);
  expect(g.body).toEqual(s.body);
};

describe("B1 - PUT is append-only: 409 append_only (A: 409, was 400 in r1 contract)", () => {
  it("changing text, role, at, or fileName of an existing message, note or shot -> 409 append_only; nothing stored", async () => {
    const { env, m, s } = await fresh();
    for (const mut of [
      (b: any) => { b.messages[0].text = "edited"; },
      (b: any) => { b.messages[0].role = "assistant"; },
      (b: any) => { b.messages[1].at = at(999999); },
      (b: any) => { b.notes[0].text = "edited note"; },
      (b: any) => { b.shots[0].fileName = "b.png"; },
    ]) await expectAppendOnly(env, m, s, await putBody(env, m, s, mut));
  });
  it("changing an existing item's id (rename) or removing one -> 409 append_only", async () => {
    const { env, m, s } = await fresh();
    await expectAppendOnly(env, m, s, await putBody(env, m, s, (b) => { b.messages[0].id = "m-renamed"; }));
    await expectAppendOnly(env, m, s, await putBody(env, m, s, (b) => { b.messages.pop(); }));
    await expectAppendOnly(env, m, s, await putBody(env, m, s, (b) => { b.notes = []; }));
  });
  it("reordering existing items -> 409 append_only", async () => {
    const { env, m, s } = await fresh();
    await expectAppendOnly(env, m, s, await putBody(env, m, s, (b) => { b.messages.reverse(); }));
  });
  it("(A) PUT cannot add items either: a body with a new message, note or shot -> 409 append_only; items come only from POST /sessions/{id}/items", async () => {
    const { env, m, s } = await fresh();
    await expectAppendOnly(env, m, s, await putBody(env, m, s, (b) => { b.messages.push({ id: "m-new", role: "user", text: "new", at: at(5000) }); }));
    await expectAppendOnly(env, m, s, await putBody(env, m, s, (b) => { b.notes.push({ id: "n-new", text: "new", at: at(5000) }); }));
    await expectAppendOnly(env, m, s, await putBody(env, m, s, (b) => { b.shots.push({ id: "s-new", fileName: "c.png", at: at(5000) }); }));
    const a = await appendItem(env, m.token, s.id, { type: "note", text: "via items" });
    expect(a.status).toBe(201);
  });
  it("a PUT that changes only non-item fields (title, summary) with items identical still works (200, version +1); after an /items append the new item must be echoed unchanged", async () => {
    const { env, m, s } = await fresh();
    const r = await putBody(env, m, s, (b) => { b.title = "[renamed]"; b.summary = "s2"; });
    expect(r.status).toBe(200);
    expect(r.body.version).toBe(s.version + 1);
    const a = await appendItem(env, m.token, s.id, { type: "note", text: "n2" });
    const cur = (await getSession(env, m.token, s.id)).body;
    expect(a.status).toBe(201);
    const ok = await putSession(env, m.token, s.id, cur.version, { body: { ...cur.body, title: "[t3]" } });
    expect(ok.status).toBe(200);
    expect(ok.body.body.notes.map((x: any) => x.text)).toEqual(["synthetic note 1", "n2"]);
  });
  it("(A) the same rule on a stale version still gives 412 first or 409; never 200 (a stale rewrite is not stored)", async () => {
    const { env, m, s } = await fresh();
    const r = await putSession(env, m.token, s.id, 99, { body: { ...clone(s.body), messages: [] } });
    expect([409, 412]).toContain(r.status);
    expect((await getSession(env, m.token, s.id)).body.body).toEqual(s.body);
  });
});

describe("B2 - size caps (A): item text 64 KB, whole session body 5 MB -> 413", () => {
  const KB = 1024;
  it("an item text of 64 KB is accepted, 64 KB + 1 -> 413 on POST /items (message and note); nothing appended", async () => {
    const { env, m, s } = await fresh();
    expect((await appendItem(env, m.token, s.id, { type: "note", text: "a".repeat(64 * KB) })).status).toBe(201);
    const v = (await getSession(env, m.token, s.id)).body.version;
    const big = "a".repeat(64 * KB + 1);
    expect((await appendItem(env, m.token, s.id, { type: "note", text: big })).status).toBe(413);
    expect((await appendItem(env, m.token, s.id, { type: "message", role: "user", text: big })).status).toBe(413);
    expect((await getSession(env, m.token, s.id)).body.version).toBe(v);
  });
  it("an item text over 64 KB in a create body -> 413; the session is not stored", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const b = fragBody(); b.messages[0].text = "a".repeat(64 * KB + 1);
    expect((await createSession(env, m.token, { body: b })).status).toBe(413);
    expect((await env.req("GET", "/sessions", { token: m.token })).body.items).toHaveLength(0);
  });
  it("a whole session body over 5 MB -> 413 on create (100 items of 60 KB = ~5.9 MB), nothing stored; 70 items (~4.1 MB) is accepted", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const mk = (n: number) => { const b = fragBody(); b.messages = Array.from({ length: n }, (_, i) => ({ id: `m-${i}`, role: "user" as const, text: "a".repeat(60 * KB), at: at(i) })); return b; };
    expect((await createSession(env, m.token, { body: mk(100) })).status).toBe(413);
    expect((await env.req("GET", "/sessions", { token: m.token })).body.items).toHaveLength(0);
    expect((await createSession(env, m.token, { body: mk(70) })).status).toBe(201);
  }, 30000);
  it("whole body cap: 5 MB + stored session grows via appends -> the append that would pass 5 MB gets 413 and nothing is appended", async () => {
    const { env, m, s } = await fresh();
    const chunk = "a".repeat(60 * KB);
    let last = 201, n = 0;
    while (last === 201 && n < 120) { last = (await appendItem(env, m.token, s.id, { type: "note", text: chunk })).status; n++; }
    expect(last).toBe(413);
    expect(n).toBeGreaterThan(70); // (5 MB / 60 KB = ~85)
    const g = (await getSession(env, m.token, s.id)).body;
    expect(JSON.stringify(g.body).length).toBeLessThanOrEqual(5 * 1024 * 1024);
    const v = g.version;
    expect((await appendItem(env, m.token, s.id, { type: "note", text: "small" })).status).toBe(413); // still full
    expect((await getSession(env, m.token, s.id)).body.version).toBe(v);
  }, 60000);
  it("a PUT or merge body over 5 MB -> 413 (large non-item field)", async () => {
    const { env, m, s } = await fresh();
    const huge = "a".repeat(5 * 1024 * 1024 + 10);
    const a = await putSession(env, m.token, s.id, s.version, { body: { ...clone(s.body), summary: huge } });
    expect(a.status).toBe(413);
    const b = await putSession(env, m.token, s.id, null, { body: { summary: huge } }, "?merge=1");
    expect(b.status).toBe(413);
    expect((await getSession(env, m.token, s.id)).body.version).toBe(s.version);
  }, 30000);
});

describe("B3 - no picture data in Frag or Shatter bodies (A: 400; images go through /files uploads, referenced by id)", () => {
  const img = "data:image/png;base64,iVBORw0KGgo=";
  const variants: Array<[string, (b: any) => void]> = [
    ["message.image", (b) => { b.messages[0].image = img; }],
    ["message.dataUrl", (b) => { b.messages[0].dataUrl = img; }],
    ["note.image", (b) => { b.notes[0].image = img; }],
    ["note.dataUrl", (b) => { b.notes[0].dataUrl = img; }],
    ["shot.dataUrl", (b) => { b.shots[0].dataUrl = img; }],
    ["top-level dataUrl", (b) => { b.dataUrl = img; }],
    ["top-level image", (b) => { b.image = img; }],
    ["nested localImagePath", (b) => { b.messages[1].localImagePath = "C:\\x\\a.png"; }],
  ];
  it("create refuses every variant with 400; nothing stored", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    for (const [, mut] of variants) {
      const b = fragBody(); mut(b);
      expect((await createSession(env, m.token, { body: b })).status).toBe(400);
    }
    expect((await env.req("GET", "/sessions", { token: m.token })).body.items).toHaveLength(0);
  });
  it("PUT refuses every variant with 400 (existing items unchanged otherwise); stored body untouched", async () => {
    const { env, m, s } = await fresh();
    for (const [, mut] of variants) {
      const r = await putBody(env, m, s, mut);
      expect(r.status).toBe(400);
    }
    expect((await getSession(env, m.token, s.id)).body.body).toEqual(s.body);
  });
  it("merge refuses top-level image/dataUrl and items carrying them with 400", async () => {
    const { env, m, s } = await fresh();
    for (const body of [
      { dataUrl: img }, { image: img },
      { messages: [{ id: "m-x", role: "user", text: "t", at: at(9), image: img }] },
      { notes: [{ id: "n-x", text: "t", at: at(9), dataUrl: img }] },
    ]) expect((await putSession(env, m.token, s.id, null, { body }, "?merge=1")).status).toBe(400);
    expect((await getSession(env, m.token, s.id)).body.body).toEqual(s.body);
  });
  it("Shatter bodies: image/dataUrl at the top level or inside a node/connection/shortcut -> 400 on create", async () => {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const mk = (mut: (b: any) => void) => { const b: any = shatterBody(); mut(b); return b; };
    for (const b of [
      mk((x) => { x.dataUrl = img; }), mk((x) => { x.image = img; }),
      mk((x) => { x.nodes[0].image = img; }), mk((x) => { x.shortcuts[0].dataUrl = img; }),
    ]) expect((await createSession(env, m.token, { kind: "shatter", ownerApp: "shatter", body: b })).status).toBe(400);
  });
  it("the allowed route: a shot references an uploaded file by name (no picture data) and is accepted via /items", async () => {
    const { env, m, s } = await fresh();
    const r = await appendItem(env, m.token, s.id, { type: "shot", fileName: "uploaded-1.png" });
    expect(r.status).toBe(201);
  });
});

describe("non-blocking r1 items (A)", () => {
  async function two() {
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    const d2 = await extraDevice(env, m.userId, "[pc-2]");
    const s = await createOk(env, m.token);
    return { env, m, d1: m.token, d2: d2.token, s };
  }
  const merge = (env: any, token: string, id: string, body: unknown, changedAt?: string) =>
    putSession(env, token, id, null, { body, ...(changedAt ? { changedAt } : {}) }, "?merge=1");

  it("changedAt more than 5 min in the future is clamped to server time: a far-future change does not pin the field; a later honest change wins", async () => {
    const { env, d1, d2, s } = await two();
    env.clock.advance(1000);
    const r = await merge(env, d1, s.id, { title: "[future]" }, "2099-01-01T00:00:00.000Z");
    expect(r.status).toBe(200);
    env.clock.advance(60_000);
    const r2 = await merge(env, d2, s.id, { title: "[honest]" }); // changedAt = server now, 60 s after the clamped one
    expect(r2.status).toBe(200);
    expect((await getSession(env, d1, s.id)).body.body.title).toBe("[honest]");
    // modifiedAt is never in the future of the server clock
    const g = (await getSession(env, d1, s.id)).body;
    expect(Date.parse(g.modifiedAt)).toBeLessThan(Date.parse("2098-01-01T00:00:00Z"));
  });
  it("changedAt within 5 min of the future is honoured (small skew allowed)", async () => {
    const { env, d1, d2, s } = await two();
    env.clock.advance(1000);
    await merge(env, d1, s.id, { title: "[skew +2min]" }, new Date(Date.parse(at(1000)) + 120_000).toISOString());
    env.clock.advance(1000);
    await merge(env, d2, s.id, { title: "[now]" }); // earlier than d1's changedAt, within skew: d1 stays
    expect((await getSession(env, d1, s.id)).body.body.title).toBe("[skew +2min]");
  });
  it("__proto__ / constructor as a field name cannot pollute: no inherited props in the merge result, Object.prototype untouched, session stays readable", async () => {
    const { env, d1, d2, s } = await two();
    env.clock.advance(1000);
    const evil = JSON.parse('{"__proto__":{"polluted":"yes"},"title":"[ok]"}');
    const r = await putSession(env, d1, s.id, null, { body: evil }, "?merge=1");
    expect([200, 400]).toContain(r.status);
    expect(({} as any).polluted).toBeUndefined();
    const evil2 = JSON.parse('{"constructor":{"prototype":{"polluted2":"yes"}}}');
    const r2 = await putSession(env, d2, s.id, null, { body: evil2 }, "?merge=1");
    expect([200, 400]).toContain(r2.status);
    expect(({} as any).polluted2).toBeUndefined();
    const g = await getSession(env, d1, s.id);
    expect(g.status).toBe(200);
    expect(Object.getPrototypeOf(g.body.body)).toBe(Object.prototype);
    expect((g.body.body as any).polluted).toBeUndefined();
    if (r.status === 200) expect(g.body.body.title).toBe("[ok]");
    // a second merge of a plain field still works afterwards
    env.clock.advance(1000);
    expect((await merge(env, d2, s.id, { summary: "after" })).status).toBe(200);
  });
  it("a plain field named toString / constructor merges like any other (last writer wins) or is refused with 400; never reads the prototype", async () => {
    const { env, d1, d2, s } = await two();
    env.clock.advance(1000);
    const a = await merge(env, d1, s.id, JSON.parse('{"toString":"v1"}'));
    env.clock.advance(1000);
    const b = await merge(env, d2, s.id, JSON.parse('{"toString":"v2"}'));
    expect([200, 400]).toContain(a.status);
    if (a.status === 200 && b.status === 200) expect((await getSession(env, d1, s.id)).body.body.toString).toBe("v2");
  });
  it("frag.delta is live only (A): a stream opened afterwards with Last-Event-ID 0 replays no frag.delta; frag.done carries ids and version only, no reply text", async () => {
    const { configureAi } = await import("./helpers");
    const env = await startSessEnv();
    const m = await member(env, "[member-1]");
    expect((await configureAi(env, m.token)).status).toBe(200);
    const s = await createOk(env, m.token, { ownerApp: "hoard" });
    const live = await openStream(env.url, m.token, "sessions");
    const r = await env.req("POST", `/sessions/${s.id}/messages`, { token: m.token, json: { text: "synthetic question 3" } });
    expect([200, 201, 202]).toContain(r.status);
    await live.next((f) => f.event === "frag.done", 3000);
    expect(live.frames.some((f) => f.event === "frag.delta")).toBe(true); // live still gets them
    const late = await openStream(env.url, m.token, "sessions", "0");
    const evs = await drain(late, 600);
    expect(evs.some((e) => e.event === "frag.delta")).toBe(false);
    for (const e of evs.filter((x) => x.event === "frag.done")) {
      expect(Object.keys(e.data.payload).sort()).toEqual(["messageId", "sessionId", "version"]);
      expect(JSON.stringify(e.data)).not.toContain("alpha");
    }
  });
});
