// @vitest-environment node
// T6 review round 1 (Hrongar): save() refuses oversized threads and Windows device names as ids; a Shared text-only thread
// keeps this PC's shots in localShots / localImagePath, and list() puts their pictures back.
import { describe, expect, it } from "vitest";
import path from "node:path";
import { createThreads, LIMITS } from "./threads";

function setup() {
  const files = new Map<string, string>();
  const fs = {
    existsSync: (p: string) => files.has(p) || [...files.keys()].some((f) => f.startsWith(`${p}/`)),
    mkdirSync: () => undefined,
    writeFileSync: (p: string, d: string) => void files.set(p, d),
    readFileSync: (p: string) => {
      const v = files.get(p);
      if (v === undefined) throw new Error("ENOENT");
      return v;
    },
    readdirSync: (p: string) => [...new Set([...files.keys()].filter((f) => f.startsWith(`${p}/`)).map((f) => f.slice(p.length + 1).split("/")[0]))],
  };
  const store = createThreads({ fs, path: path.posix, userData: () => "/ud", ownerPc: () => "PC", now: () => new Date("2026-12-12T10:00:00Z"), readDataUrl: (f) => `data:image/png;base64,${path.posix.basename(f)}` });
  return { files, store };
}
const base = (extra: Record<string, unknown> = {}) => ({ id: "session-1", title: "Session 1", scope: "local", current: null, shots: [], messages: [], ...extra });
const msg = (extra: Record<string, unknown> = {}) => ({ id: "m", role: "frag", text: "t", at: 1, ...extra });
const shot = (i: number, p = `/ud/Local/captures/snap-${i}.png`) => ({ id: `s${i}`, name: `Shot ${i}`, path: p, takenAt: "t" });

describe("limits", () => {
  it.each([
    ["over 5 MB", base({ messages: [msg({ text: "x".repeat(LIMITS.text) }), ...Array.from({ length: 30 }, () => msg({ text: "y".repeat(LIMITS.text) }))] }), /larger than 5 MB/],
    ["too many messages", base({ messages: Array.from({ length: LIMITS.messages + 1 }, () => msg()) }), /more than 5000 messages/],
    ["too many shots", base({ shots: Array.from({ length: LIMITS.shots + 1 }, (_, i) => shot(i)) }), /more than 500 shots/],
    ["too many local shots", base({ scope: "shared", localShots: Array.from({ length: LIMITS.shots + 1 }, (_, i) => shot(i)) }), /more than 500 shots/],
    ["a long message", base({ messages: [msg({ text: "x".repeat(LIMITS.text + 1) })] }), /message is longer/],
    ["a long title", base({ title: "x".repeat(LIMITS.title + 1) }), /title is longer/],
    ["a long Seen list", base({ messages: [msg({ seen: Array.from({ length: 201 }, () => "a") })] }), /more than 200 items/],
    ["a long Assumed list", base({ messages: [msg({ assumed: Array.from({ length: 201 }, () => "a") })] }), /more than 200 items/],
    ["a long shot path", base({ shots: [shot(1, `/${"p".repeat(LIMITS.path)}.png`)] }), /path is longer/],
    ["a long image path", base({ messages: [msg({ imagePath: `/${"p".repeat(LIMITS.path)}` })] }), /path is longer/],
  ])("refuses %s with a plain message and writes nothing", (_name, value, re) => {
    const { files, store } = setup();
    expect(() => store.save(value)).toThrow(re);
    expect(() => store.save(value)).toThrow(/^Frag could not save the thread/);
    expect(files.size).toBe(0);
  });

  it("refuses Windows device names as ids, in any case", () => {
    const { files, store } = setup();
    for (const id of ["CON", "prn", "Aux", "nul", "COM1", "com9", "LPT1", "lpt9"]) expect(() => store.save(base({ id })), id).toThrow(/thread/);
    expect(files.size).toBe(0);
    expect(store.save(base({ id: "COM10" })).id).toBe("COM10");
    expect(store.save(base({ id: "console" })).id).toBe("console");
  });

  it("an owner PC with a line break is replaced by this PC's name", () => {
    const { store } = setup();
    expect(store.save(base({ ownerPc: "A\nB" })).ownerPc).toBe("PC");
  });
});

describe("Shared text only keeps this PC's shots", () => {
  it("save keeps localShots and localImagePath for a Shared thread, drops localShots for a Local one", () => {
    const { store } = setup();
    const t = store.save(base({ scope: "shared", localShots: [shot(1)], messages: [msg({ role: "grant", localImagePath: shot(1).path })] }));
    expect(t.shots).toEqual([]);
    expect(t.localShots).toEqual([shot(1)]);
    expect(t.messages[0].localImagePath).toBe(shot(1).path);
    expect("localShots" in store.save(base({ localShots: [shot(1)] }))).toBe(false);
  });

  it("list puts the pictures back on localShots and on messages with a localImagePath", () => {
    const { store } = setup();
    store.save(base({ scope: "shared", localShots: [shot(1)], messages: [msg({ role: "grant", localImagePath: shot(1).path })] }));
    const [t] = store.list();
    expect(t.localShots).toEqual([{ ...shot(1), dataUrl: "data:image/png;base64,snap-1.png" }]);
    expect(t.messages[0]).toMatchObject({ localImagePath: shot(1).path, image: "data:image/png;base64,snap-1.png" });
    expect(t.messages[0].imagePath).toBeUndefined();
  });
});
