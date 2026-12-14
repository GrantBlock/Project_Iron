// SPDX-License-Identifier: AGPL-3.0-only
// V7: audio never leaves core (egress), per-user isolation of the record, the .jolt and the Frag session.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { setup, walkTo, readJoltAt, voiceJolts, member, AUDIO } from "./helpers";
import { openStream, drain, sleep } from "../helpers";

describe("V7 audio never leaves core", () => {
  it("ending a session makes no outbound call; the audio bytes reach only the .jolt asset (not events, GET bodies, the record, or the AI request)", async () => {
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    const s = await setup();
    const stream = await openStream(s.e.url, s.m.token, "sessions,files,speech");
    const net = await import("node:net"); const realConnect = net.Socket.prototype.connect;
    globalThis.fetch = (async (...a: any[]) => { calls.push(String(a[0]?.url ?? a[0])); return realFetch(...(a as [any])); }) as any;
    (net.Socket.prototype as any).connect = function (this: any, ...a: any[]) { calls.push("connect:" + JSON.stringify(a[0]?.host ?? a[0])); return (realConnect as any).apply(this, a); };
    let g: any, sessions: any, frames: any[];
    try {
      await walkTo(s.turn); await s.end();
      await sleep(100);
      g = await s.get();
      sessions = await s.e.req("GET", `/sessions/${g.body.fragSessionId}`, { token: s.m.token });
      frames = await drain(stream, 100);
    } finally { globalThis.fetch = realFetch; (net.Socket.prototype as any).connect = realConnect; }
    expect(calls.filter((c) => !/127\.0\.0\.1|localhost|::1/.test(c))).toEqual([]);
    const marker = AUDIO.toString("latin1");
    for (const [name, v] of Object.entries({ get: g.text, record: sessions.text, events: JSON.stringify(frames.map((f) => f.data)), ai: JSON.stringify((s.e.ai as any).calls) }))
      expect(v, name).not.toContain(marker);
    const { files } = await readJoltAt(s.e, s.m.token, "Voice/2026-01-01 open.jolt");
    expect(files.get("assets/audio.opus")!.equals(AUDIO)).toBe(true);
    // the speech adapter is only asked for the recording (loopback); core never sends audio back to it or to anything else
    expect(s.e.speech.submits).toHaveLength(0);
  });

  it("on disk the audio bytes exist only inside the user's .jolt under shared/<userId>/ (no copy elsewhere in dataDir)", async () => {
    const s = await setup();
    await walkTo(s.turn); await s.end();
    const hits: string[] = [];
    const raw = AUDIO.toString("latin1");
    const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (readFileSync(p).toString("latin1").includes(raw)) hits.push(p); } };
    walk(s.e.dataDir);
    // the .jolt may deflate the audio (then no raw hit); any raw hit must be inside shared/<userId>/
    for (const h of hits) expect(h).toContain(join("shared", s.m.userId));
  });

  it("source scan: nothing new under core/src/voice opens a network path or names a voice vendor", () => {
    const dir = join(__dirname, "../../../src/voice");
    const files: string[] = [];
    const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") && files.push(p); } };
    walk(dir);
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/from\s+["'](node:)?(http|https|http2|net|tls|dgram|dns)["']|\bfetch\s*\(|XMLHttpRequest|WebSocket|ElevenLabs|elevenlabs/);
  });
});

describe("V7 per-user isolation", () => {
  it("another user cannot read the voice session, the Frag record or the .jolt; their Voice/ folder stays empty; admin sees none of it", async () => {
    const s = await setup();
    await walkTo(s.turn); await s.end();
    const fragId = (await s.get()).body.fragSessionId;
    const other = await member(s.e, "[member-2]", ["voice", "files:read", "files:write", "sessions"]);
    for (const token of [other.token, s.e.adminToken]) {
      expect((await s.get(s.id, token)).status).toBe(404);
      expect((await s.e.req("GET", `/sessions/${fragId}`, { token })).status).toBe(404);
      expect(await voiceJolts(s.e, token)).toEqual([]);
      expect((await s.e.req("GET", `/files/by-path?path=${encodeURIComponent("Voice/2026-01-01 open.jolt")}`, { token })).status).toBe(404);
      const l = await s.e.req("GET", "/sessions?app=frag", { token });
      expect((l.body?.items ?? []).filter((x: any) => x.kind === "voice")).toEqual([]);
    }
    const item = (await readJoltAt(s.e, s.m.token, "Voice/2026-01-01 open.jolt")).item;
    expect((await s.e.req("GET", `/files/${item.id}`, { token: other.token })).status).toBe(404);
  });

  it("two users with the same issues file name each get their own .jolt and record, with only their own answers", async () => {
    const a = await setup();
    const b = await setup({ e: a.e, name: "[member-2]", text: "# Open\n\n1. Which colour?\n2. Which size?\n" });
    await walkTo(a.turn); await a.end();
    await b.turn(""); await b.turn("yes"); await b.turn("Blue"); await b.turn("yes"); await b.end();
    const ja = await readJoltAt(a.e, a.m.token, "Voice/2026-01-01 open.jolt");
    const jb = await readJoltAt(b.e, b.m.token, "Voice/2026-01-01 open.jolt");
    expect(ja.files.get("content/decisions.json")!.toString()).toContain("Raspberry Pi");
    expect(ja.files.get("content/decisions.json")!.toString()).not.toContain("Blue");
    expect(jb.files.get("content/decisions.json")!.toString()).toContain("Blue");
    expect(jb.files.get("content/decisions.json")!.toString()).not.toContain("Raspberry");
    expect((await a.get()).body.fragSessionId).not.toBe((await b.get()).body.fragSessionId);
  });
});
