// @vitest-environment node
// T9 review round 1 (Hrongar, Coder's test): Shared shots are kept from retention (keptPaths), the Windows pin match,
// `missing` only when the file is gone (fileGone), and the host copy never carries documentRef.
import { describe, expect, it } from "vitest";
import path from "node:path";
import { createThreads, type Thread } from "./threads";
import { DAY_MS, pruneCaptures } from "./retention";
import { hostCopy } from "./hostSync";

const USER = "/ud";
const CAPS = `${USER}/Local/captures`;
function setup(opts: { fileGone?: (p: string) => boolean; unreadable?: string[] } = {}) {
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
  const store = createThreads({
    fs,
    path: path.posix,
    userData: () => USER,
    ownerPc: () => "PC",
    now: () => new Date("2026-12-20T10:00:00Z"),
    readDataUrl: (f) => (f.includes("gone") || opts.unreadable?.some((u) => f.endsWith(u)) ? null : "data:image/png;base64,x"),
    ...(opts.fileGone ? { fileGone: opts.fileGone } : {}),
  });
  return { files, store };
}
const shot = (n: number, extra: Record<string, unknown> = {}) => ({ id: `s${n}`, name: `Shot ${n}`, path: `${CAPS}/snap-${n}.png`, takenAt: "t", ...extra });
const thread = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: id, scope: "local", current: null, shots: [], messages: [], ...extra });

describe("keptPaths (item 1)", () => {
  it("every shot of a Shared thread (shots, localShots, imagePath, localImagePath), pinned or not, closed ones too; Local threads only pinned", () => {
    const { store, files } = setup();
    store.save(thread("session-1", { shots: [shot(1, { pinned: true }), shot(2)] }));
    store.save(thread("session-2", { scope: "shared", shots: [shot(3)], messages: [{ id: "m1", role: "grant", text: "q", at: 1, imagePath: `${CAPS}/snap-6.png` }] }));
    store.save(thread("session-3", { scope: "shared", localShots: [shot(4)], messages: [{ id: "m1", role: "grant", text: "q", at: 1, localImagePath: `${CAPS}/snap-7.png` }] }));
    files.set(`${USER}/Local/threads/session-3/thread-closed-1.json`, JSON.stringify(thread("session-3", { scope: "shared", closed: true, shots: [shot(5)] })));
    expect([...store.keptPaths()].sort()).toEqual([1, 3, 4, 5, 6, 7].map((n) => `${CAPS}/snap-${n}.png`));
    expect(store.pinnedPaths()).toEqual([`${CAPS}/snap-1.png`]);
  });
});

describe("Windows pin match (item 3)", () => {
  it("on win32 a pinned path in another case (drive letter, folders) is still kept", () => {
    const cap = "C:\\Users\\Grant\\AppData\\Roaming\\Frag\\Local\\captures";
    const deleted: string[] = [];
    const fs = {
      readdirSync: () => ["a.png", "b.png"],
      lstatSync: () => ({ isFile: () => true, isSymbolicLink: () => false, isDirectory: () => false, mtimeMs: 0 }),
      unlinkSync: (p: string) => void deleted.push(p),
    };
    const pinnedPaths = ["c:\\users\\grant\\appdata\\roaming\\frag\\local\\CAPTURES\\A.PNG"];
    const base = { fs, path: path.win32, capturesDir: cap, now: () => new Date(30 * DAY_MS), retentionDays: 7, pinnedPaths };
    expect(pruneCaptures({ ...base, platform: "win32" })).toEqual([`${cap}\\b.png`]);
    deleted.length = 0;
    expect(pruneCaptures({ ...base, platform: "linux" })).toEqual([`${cap}\\a.png`, `${cap}\\b.png`]);
  });
});

describe("missing only when the file is gone (item 4b)", () => {
  it("with fileGone: gone = missing; exists but unreadable = left out (T6)", () => {
    const { store } = setup({ fileGone: (p) => p.includes("gone"), unreadable: ["bad.png"] });
    store.save(thread("session-1", { shots: [shot(1, { path: `${CAPS}/gone.png` }), shot(2, { path: `${CAPS}/bad.png` }), shot(3)] }));
    const [t] = store.list();
    expect(t.shots.map((s) => [s.id, !!s.missing, !!s.dataUrl])).toEqual([
      ["s1", true, false],
      ["s3", false, true],
    ]);
  });
});

describe("host copy (item 2)", () => {
  it("never carries documentRef", () => {
    const t = { ...thread("session-1", { scope: "shared", documentRef: "file:notes.md:61" }), ownerPc: "PC", updatedAt: "u" } as Thread;
    expect("documentRef" in hostCopy(t)).toBe(false);
  });
});
