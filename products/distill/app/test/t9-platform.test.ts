// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, it } from "vitest";
import { desktop } from "../src/platform/desktop";
import { web } from "../src/platform/web";
import { PNG_BLUE, PNG_RED, SECRET_TEXT, TEXT_CLIP, hostClips, fragSessions, PICK_LOCAL, PICK_SHARED } from "./t9-fixtures";

// T9 acceptance (Lydia, before the code): the Agent calls and the core routes are reached only through `platform.integrations` (SPEC "Tech stack"), so the
// real Netting Agent replaces the fakes with no change in the app. Replies are checked on the way in; a clip flagged secret never gets past it.
// Contract: test/T9-CONTRACT.md "Platform and bridge".
type Bridge = Record<string, unknown>;
const set = (b: Bridge | undefined) => Object.defineProperty(window, "distill", { value: b, configurable: true, writable: true });
afterEach(() => set(undefined));

function bridge(over: Record<string, unknown> = {}) {
  const calls: { api: string; args: unknown[] }[] = [];
  const rec = (api: string, answer: unknown) => async (...args: unknown[]) => (calls.push({ api, args }), typeof answer === "function" ? (answer as (...a: unknown[]) => unknown)(...args) : answer);
  const integrations = {
    status: rec("status", { agent: true, host: true }),
    jolt: { pick: rec("pick", PICK_SHARED), reveal: rec("reveal", undefined) },
    apps: { open: rec("open", undefined) },
    clips: rec("clips", hostClips(Date.parse("2026-12-14T12:00:00Z"))),
    frag: { sessions: rec("sessions", fragSessions().map((s) => ({ id: s.id, title: s.title, startedAt: s.startedAt, ...(s.endedAt ? { endedAt: s.endedAt } : {}), device: s.device, shots: s.shots.length }))), session: rec("session", (id: unknown) => fragSessions().find((s) => s.id === id)) },
    ...over,
  };
  set({ integrations });
  return calls;
}

describe("platform.integrations exists on both platforms", () => {
  it("desktop and web have status, jolt.pick, jolt.reveal, apps.open, clips, frag.sessions and frag.session", () => {
    for (const p of [desktop, web]) {
      const i = p.integrations;
      expect(typeof i?.status).toBe("function");
      expect(typeof i?.jolt?.pick).toBe("function");
      expect(typeof i?.jolt?.reveal).toBe("function");
      expect(typeof i?.apps?.open).toBe("function");
      expect(typeof i?.clips).toBe("function");
      expect(typeof i?.frag?.sessions).toBe("function");
      expect(typeof i?.frag?.session).toBe("function");
    }
  });
});

describe("status", () => {
  it("returns the bridge's { agent, host }", async () => {
    bridge({ status: async () => ({ agent: true, host: false }) });
    expect(await desktop.integrations.status()).toEqual({ agent: true, host: false });
  });
  it("a bridge with no integrations member (the web build, the browser tests' older fake bridges) is { agent: false, host: false }", async () => {
    set({});
    expect(await desktop.integrations.status()).toEqual({ agent: false, host: false });
    set(undefined);
    expect(await web.integrations.status()).toEqual({ agent: false, host: false });
  });
  it("never throws: a bridge that rejects, or answers something that is not the shape, is { agent: false, host: false }", async () => {
    for (const bad of [async () => Promise.reject(new Error("io: gone")), async () => ({ agent: "yes", host: 1 }), async () => null, async () => ({ agent: true })]) {
      bridge({ status: bad });
      expect(await desktop.integrations.status()).toEqual({ agent: false, host: false });
    }
  });
});

describe("jolt.pick, jolt.reveal, apps.open (the Agent)", () => {
  it("pick({ types }) sends exactly { types } and returns the pick; null (Jolt's window closed) stays null", async () => {
    const calls = bridge();
    expect(await desktop.integrations.jolt.pick({ types: ["*"] })).toEqual(PICK_SHARED);
    expect(calls.find((c) => c.api === "pick")!.args).toEqual([{ types: ["*"] }]);
    bridge({ jolt: { pick: async () => null, reveal: async () => undefined } });
    expect(await desktop.integrations.jolt.pick({ types: ["*"] })).toBeNull();
    bridge({ jolt: { pick: async () => PICK_LOCAL, reveal: async () => undefined } });
    expect(await desktop.integrations.jolt.pick({ types: ["*"] })).toEqual(PICK_LOCAL);
  });
  it("pick refuses a reply that is not a JoltPick: unknown scope, no name, empty path, a path with '..' or a backslash", async () => {
    for (const bad of [{ ...PICK_SHARED, scope: "everywhere" }, { scope: "shared", path: "A/x.pdf" }, { ...PICK_SHARED, path: "" }, { ...PICK_SHARED, path: "A/../x.pdf" }, { ...PICK_SHARED, path: "A\\x.pdf" }, "x", 3]) {
      bridge({ jolt: { pick: async () => bad, reveal: async () => undefined } });
      await expect(desktop.integrations.jolt.pick({ types: ["*"] }), JSON.stringify(bad)).rejects.toThrow();
    }
  });
  it("pick with no types, or types that are not text, throws before the bridge is called", async () => {
    const calls = bridge();
    await expect(desktop.integrations.jolt.pick({ types: [] })).rejects.toThrow();
    await expect(desktop.integrations.jolt.pick({ types: [1 as never] })).rejects.toThrow();
    expect(calls.filter((c) => c.api === "pick")).toEqual([]);
  });
  it("reveal({ library, path }) sends exactly those two fields; a library root is the empty path", async () => {
    const calls = bridge();
    await desktop.integrations.jolt.reveal({ library: "lib-local", path: "Projects/Pump skid notes.md" });
    await desktop.integrations.jolt.reveal({ library: "lib-local", path: "" });
    expect(calls.filter((c) => c.api === "reveal").map((c) => c.args)).toEqual([[{ library: "lib-local", path: "Projects/Pump skid notes.md" }], [{ library: "lib-local", path: "" }]]);
  });
  it("apps.open sends exactly { app: 'collide', library, path } and nothing else, even when given more", async () => {
    const calls = bridge();
    await desktop.integrations.apps.open({ app: "collide", library: "lib-local", path: "Line 3 guides.md", text: "the note's text", markup: [1] } as never);
    expect(calls.find((c) => c.api === "open")!.args).toEqual([{ app: "collide", library: "lib-local", path: "Line 3 guides.md" }]);
  });
  it("apps.open for any app but collide, or with no path, throws before the bridge is called", async () => {
    const calls = bridge();
    await expect(desktop.integrations.apps.open({ app: "shatter", library: "l", path: "a.md" } as never)).rejects.toThrow();
    await expect(desktop.integrations.apps.open({ app: "collide", library: "l", path: "" } as never)).rejects.toThrow();
    expect(calls.filter((c) => c.api === "open")).toEqual([]);
  });
  it("nothing comes back (O12): whatever the bridge answers to apps.open, the platform resolves undefined", async () => {
    bridge({ apps: { open: async () => ({ callouts: ["Move the guide"], markupFile: "x.png", text: "changed" }) } });
    expect(await desktop.integrations.apps.open({ app: "collide", library: "l", path: "a.md" })).toBeUndefined();
  });
  it("a rejection of the bridge is the platform's rejection, with its message", async () => {
    bridge({ jolt: { pick: async () => Promise.reject(new Error("unavailable: no Netting Agent")), reveal: async () => Promise.reject(new Error("unavailable: no Netting Agent")) } });
    await expect(desktop.integrations.jolt.pick({ types: ["*"] })).rejects.toThrow(/unavailable/);
    await expect(desktop.integrations.jolt.reveal({ library: "l", path: "a.md" })).rejects.toThrow(/unavailable/);
  });
  it("a bridge with no integrations member rejects every call with 'not available'", async () => {
    set({});
    await expect(desktop.integrations.jolt.pick({ types: ["*"] })).rejects.toThrow(/not available/i);
    await expect(desktop.integrations.jolt.reveal({ library: "l", path: "a.md" })).rejects.toThrow(/not available/i);
    await expect(desktop.integrations.apps.open({ app: "collide", library: "l", path: "a.md" })).rejects.toThrow(/not available/i);
    await expect(desktop.integrations.clips()).rejects.toThrow(/not available/i);
    await expect(desktop.integrations.frag.sessions()).rejects.toThrow(/not available/i);
    await expect(desktop.integrations.frag.session("L3-jam")).rejects.toThrow(/not available/i);
  });
});

describe("clips (the core)", () => {
  it("asks the bridge for 50 by default and passes a limit through", async () => {
    const calls = bridge();
    await desktop.integrations.clips();
    await desktop.integrations.clips(10);
    expect(calls.filter((c) => c.api === "clips").map((c) => c.args)).toEqual([[50], [10]]);
  });
  it("a clip flagged secret never gets past the platform, and its text is in nothing it returns (defence in depth, A)", async () => {
    bridge();
    const clips = await desktop.integrations.clips();
    expect(clips.map((c) => c.id)).toEqual(["clip-text", "clip-image", "clip-code", "clip-md", "clip-image-2", "clip-hoard"]);
    expect(JSON.stringify(clips)).not.toContain(SECRET_TEXT);
    expect(clips.every((c) => !("secret" in c))).toBe(true);
  });
  it("a text clip keeps its text exactly; an image clip's base64 becomes bytes, unchanged", async () => {
    bridge();
    const clips = await desktop.integrations.clips();
    const text = clips.find((c) => c.id === "clip-text")!;
    expect(text).toMatchObject({ kind: "text", text: TEXT_CLIP, app: "Collide", device: "pc-2" });
    const red = clips.find((c) => c.id === "clip-image")!;
    expect(red.kind).toBe("image");
    expect(red.mime).toBe("image/png");
    expect(Buffer.from(red.bytes!).equals(PNG_RED)).toBe(true);
    expect(Buffer.from(clips.find((c) => c.id === "clip-image-2")!.bytes!).equals(PNG_BLUE)).toBe(true);
  });
  it("a malformed clip (unknown kind, an image with no data, no id) rejects the whole reply", async () => {
    const good = hostClips()[0];
    for (const bad of [{ ...good, kind: "video" }, { ...good, kind: "image", text: "x" }, { ...good, id: undefined }, "x"]) {
      bridge({ clips: async () => [good, bad] });
      await expect(desktop.integrations.clips(), JSON.stringify(bad)).rejects.toThrow();
    }
  });
  it("the web build rejects 'not available on web'", async () => {
    await expect(web.integrations.clips()).rejects.toThrow(/not available on web/);
    await expect(web.integrations.jolt.pick({ types: ["*"] })).rejects.toThrow(/not available on web/);
    await expect(web.integrations.apps.open({ app: "collide", library: "l", path: "a.md" })).rejects.toThrow(/not available on web/);
  });
});

describe("frag (the core)", () => {
  it("sessions() lists { id, title, startedAt, endedAt?, device, shots: count }", async () => {
    bridge();
    expect(await desktop.integrations.frag.sessions()).toEqual([
      { id: "L3-jam", title: "Line 3 jam review", startedAt: "2026-12-11T14:05:00Z", endedAt: "2026-12-11T14:40:00Z", device: "pc-3", shots: 2 },
      { id: "L3-drive", title: "Drive sizing", startedAt: "2026-12-10T09:00:00Z", endedAt: "2026-12-10T09:20:00Z", device: "pc-2", shots: 0 },
    ]);
  });
  it("session(id) returns the summary exactly and each shot's base64 as bytes, unchanged", async () => {
    const calls = bridge();
    const s = await desktop.integrations.frag.session("L3-jam");
    expect(calls.find((c) => c.api === "session")!.args).toEqual(["L3-jam"]);
    expect(s.summary).toBe(fragSessions()[0].summary);
    expect(s.shots.map((x) => [x.id, x.name, x.mime])).toEqual([["shot-1", "jam-shot-1.png", "image/png"], ["shot-2", "jam-shot-2.png", "image/png"]]);
    expect(Buffer.from(s.shots[0].bytes).equals(PNG_RED)).toBe(true);
    expect(Buffer.from(s.shots[1].bytes).equals(PNG_BLUE)).toBe(true);
  });
  it("an unknown id rejects with the bridge's message; an empty id throws before the bridge is called", async () => {
    const asked: string[] = [];
    bridge({ frag: { sessions: async () => [], session: async (id: string) => (asked.push(id), Promise.reject(new Error("not-found: nope"))) } });
    await expect(desktop.integrations.frag.session("nope")).rejects.toThrow(/not-found/);
    await expect(desktop.integrations.frag.session("")).rejects.toThrow();
    expect(asked).toEqual(["nope"]);
  });
  it("a session whose shot has no data or whose summary is not text is refused", async () => {
    const s = fragSessions()[0];
    for (const bad of [{ ...s, summary: 5 }, { ...s, shots: [{ id: "x", name: "a.png", mime: "image/png" }] }, { ...s, id: "" }]) {
      bridge({ frag: { sessions: async () => [], session: async () => bad } });
      await expect(desktop.integrations.frag.session("L3-jam"), JSON.stringify(bad).slice(0, 60)).rejects.toThrow();
    }
  });
});
