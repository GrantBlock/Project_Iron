// @vitest-environment node
// T6 (Lydia, written before the code): thread.json, saved by the main process (ticket T6 item 3, SPEC "Local and Shared").
//
// Contract for Hrongar (Coder), src/native/threads.ts (export createThreads from src/native/index.ts too):
//   createThreads(deps: ThreadsDeps): ThreadStore
//     ThreadsDeps = {
//       fs:   { existsSync(p), mkdirSync(p, { recursive: true }), writeFileSync(p, data: string, "utf8"),
//               readFileSync(p, "utf8"): string, readdirSync(p): string[] }            // node:fs shapes; fakes in this test
//       path: { join(...parts: string[]): string }
//       userData: () => string                    // Electron's user-data folder
//       ownerPc: () => string                     // this PC's name (main.cjs: os.hostname()), stamped on a thread without one
//       now: () => Date                           // stamps updatedAt (ISO string)
//       readDataUrl: (file: string) => string | null   // a capture file as a data: URL, null when it cannot be read (A: main.cjs reads it)
//     }
//     ThreadStore = { save(value: unknown): Thread; list(): Thread[] }     // sync, like settings.ts; ipc.ts awaits them
//   The file: `<userData>/Local/threads/<id>/thread.json` (all scopes are saved here in Run 1: Shared on the host is T7), JSON,
//   2-space indented, with a trailing newline. Shots are referenced by their capture path and NEVER copied: no data: URL
//   (no `image`, no `dataUrl`) is ever written to the file.
//   Thread = {
//     id: string                       // the session id, "session-1"; 1-64 of A-Z a-z 0-9 _ - ; anything else is refused (no path trick)
//     title: string                    // the tab title, "Session 1" (A: restored tabs use it, and the next new session continues after the highest number)
//     scope: "local" | "shared"        // anything else reads as "local"
//     ownerPc: string                  // kept when the thread has one, else deps.ownerPc()
//     updatedAt: string                // ISO, always = deps.now() at save
//     current: string | null           // id of the shot in the viewing area (a shot id of `shots`), else null
//     shots: { id: string; name: string; path: string; takenAt: string }[]   // only shots that have a capture path (photos have none and are not saved, A)
//     messages: { id; role: "grant" | "frag"; text: string; at: number; error?: true; note?: string; imageName?: string;
//                 imagePath?: string; seen?: string[]; assumed?: string[]; characterId?: string; subjectId?: string }[]
//   }
//   save(value) checks the value (anything not an object with a valid id is refused with a plain message naming "thread"), drops
//   unknown fields and any `image`/`dataUrl`, writes the file, and returns the Thread as written. Pending messages are not saved
//   (the shell does not hand them over; a `pending` field is dropped). A write failure names the file and the fix, like settings.ts.
//   list() reads every folder of Local/threads that has a thread.json, oldest `updatedAt` first, and answers each Thread with
//     the pictures put back for the page: each shot gets `dataUrl` (readDataUrl(path)); each message with an imagePath gets `image`
//     (the same data URL). A shot whose file cannot be read is left out of `shots` (A) and its messages get no `image`. A folder
//     without a thread.json, a file that is not valid JSON, or one with an invalid shape is skipped, never thrown. No Local/threads
//     folder = []. list() does not write anything.
import { describe, expect, it } from "vitest";
import path from "node:path";
import { createThreads, type ThreadsDeps } from "./threads";

const USER = "/ud";
const NOW = new Date("2026-12-12T20:30:00.000Z");

function fakeFs(initial: Record<string, string> = {}, failWrite = false) {
  const files = new Map(Object.entries(initial));
  const dirs = new Set<string>();
  const fs = {
    existsSync: (p: string) => files.has(p) || dirs.has(p) || [...files.keys()].some((f) => f.startsWith(`${p}/`)),
    mkdirSync: (p: string) => void dirs.add(p),
    writeFileSync: (p: string, data: string) => {
      if (failWrite) throw new Error("EACCES");
      files.set(p, data);
    },
    readFileSync: (p: string) => {
      const v = files.get(p);
      if (v === undefined) throw new Error(`ENOENT ${p}`);
      return v;
    },
    readdirSync: (p: string) => [...new Set([...files.keys()].filter((f) => f.startsWith(`${p}/`)).map((f) => f.slice(p.length + 1).split("/")[0]))],
  };
  return { fs, files, dirs };
}

function setup(initial: Record<string, string> = {}, over: Partial<ThreadsDeps> = {}, failWrite = false) {
  const f = fakeFs(initial, failWrite);
  const store = createThreads({
    fs: f.fs,
    path: path.posix,
    userData: () => USER,
    ownerPc: () => "PC-ONE",
    now: () => NOW,
    readDataUrl: (file) => {
      return file.endsWith("missing.png") ? null : `data:image/png;base64,${path.posix.basename(file)}`;
    },
    ...over,
  });
  return { ...f, store };
}

const file = (id: string) => `${USER}/Local/threads/${id}/thread.json`;
const CAP = `${USER}/Local/captures/snap-1.png`;
const incoming = () => ({
  id: "session-1",
  title: "Session 1",
  scope: "local",
  current: "s1",
  shots: [
    { id: "s1", name: "Shot 1 · 10:00:00 AM", path: CAP, takenAt: "2026-12-12T10:00:00.000Z", dataUrl: "data:image/png;base64,HUGE" },
    { id: "s2", name: "Photo · a.png", takenAt: "2026-12-12T10:01:00.000Z" },
  ],
  messages: [
    { id: "m1", role: "grant", text: "What is open?", at: 1, imagePath: CAP, imageName: "Shot 1 · 10:00:00 AM", image: "data:image/png;base64,HUGE", subjectId: "cad", note: "n" },
    { id: "m2", role: "frag", text: "A window.", at: 2, seen: ["a window"], assumed: [], characterId: "frag", subjectId: "cad", imagePath: CAP, imageName: "Shot 1 · 10:00:00 AM", pending: true },
  ],
  junk: "dropped",
});

describe("save", () => {
  it("writes <user data>/Local/threads/<id>/thread.json: path references only, no data URL, only shots with a path", () => {
    const { store, files } = setup();
    const saved = store.save(incoming());
    expect(files.has(file("session-1"))).toBe(true);
    const text = files.get(file("session-1"))!;
    expect(text.endsWith("}\n")).toBe(true);
    expect(text).not.toContain("data:");
    expect(text).not.toContain("HUGE");
    expect(text).not.toContain("junk");
    expect(JSON.parse(text)).toEqual(saved);
    expect(saved).toEqual({
      id: "session-1",
      title: "Session 1",
      scope: "local",
      ownerPc: "PC-ONE",
      updatedAt: "2026-12-12T20:30:00.000Z",
      current: "s1",
      shots: [{ id: "s1", name: "Shot 1 · 10:00:00 AM", path: CAP, takenAt: "2026-12-12T10:00:00.000Z" }],
      messages: [
        { id: "m1", role: "grant", text: "What is open?", at: 1, imagePath: CAP, imageName: "Shot 1 · 10:00:00 AM", subjectId: "cad", note: "n" },
        { id: "m2", role: "frag", text: "A window.", at: 2, seen: ["a window"], assumed: [], characterId: "frag", subjectId: "cad", imagePath: CAP, imageName: "Shot 1 · 10:00:00 AM" },
      ],
    });
  });

  it("keeps an owner PC the thread already has; always stamps updatedAt; a bad scope reads as local; current of a photo or unknown shot is null", () => {
    const { store } = setup();
    const a = store.save({ ...incoming(), ownerPc: "PC-OTHER", scope: "everyone", current: "s2" });
    expect(a).toMatchObject({ ownerPc: "PC-OTHER", scope: "local", updatedAt: "2026-12-12T20:30:00.000Z", current: null });
    expect(store.save({ ...incoming(), scope: "shared" }).scope).toBe("shared");
  });

  it("saving again replaces the file", () => {
    const { store, files } = setup();
    store.save(incoming());
    store.save({ ...incoming(), messages: [] });
    expect(JSON.parse(files.get(file("session-1"))!).messages).toEqual([]);
  });

  it("refuses a value that is not a thread, and an id that could leave the folder, with a plain message and writes nothing", () => {
    const { store, files } = setup();
    for (const bad of [null, "x", [1], {}, { id: "" }, { id: "../evil" }, { id: "a/b" }, { id: "a\\b" }, { id: "x".repeat(65) }, { id: 5 }]) {
      expect(() => store.save(bad), JSON.stringify(bad)).toThrow(/thread/i);
    }
    expect(files.size).toBe(0);
  });

  it("a write that fails names the file and the fix", () => {
    const { store } = setup({}, {}, true);
    expect(() => store.save(incoming())).toThrow(/thread\.json \(EACCES\)/);
  });
});

describe("list", () => {
  it("no threads folder is an empty list and nothing is written", () => {
    const { store, files, dirs } = setup();
    expect(store.list()).toEqual([]);
    expect(files.size + dirs.size).toBe(0);
  });

  it("reads every thread, oldest updatedAt first, with the pictures put back (shots' dataUrl, messages' image) from the capture paths", () => {
    const times = ["2026-12-12T09:00:00.000Z", "2026-12-12T08:00:00.000Z"];
    let t = 0;
    const { store, files } = setup({}, { now: () => new Date(times[t++]) });
    store.save({ ...incoming(), id: "session-2", title: "Session 2" });
    store.save({ ...incoming(), id: "session-1" });
    const listed = store.list();
    expect(listed.map((x) => x.id)).toEqual(["session-1", "session-2"]);
    expect(listed[0].shots).toEqual([{ id: "s1", name: "Shot 1 · 10:00:00 AM", path: CAP, takenAt: "2026-12-12T10:00:00.000Z", dataUrl: "data:image/png;base64,snap-1.png" }]);
    expect(listed[0].messages[0]).toMatchObject({ imagePath: CAP, image: "data:image/png;base64,snap-1.png", text: "What is open?", subjectId: "cad" });
    expect(listed[0].messages[1]).toMatchObject({ role: "frag", seen: ["a window"], assumed: [], characterId: "frag" });
    // the file on disk still has no picture
    expect(files.get(file("session-1"))).not.toContain("data:");
  });

  it("a shot whose file cannot be read stays in the list with missing: true and no dataUrl (T9: pruned by retention), and its messages get no image", () => {
    const { store } = setup();
    const missing = `${USER}/Local/captures/missing.png`;
    store.save({ id: "session-1", title: "Session 1", scope: "local", current: "s1", shots: [{ id: "s1", name: "Shot 1", path: missing, takenAt: "t" }], messages: [{ id: "m1", role: "grant", text: "q", at: 1, imagePath: missing, imageName: "Shot 1" }] });
    const [t] = store.list();
    expect(t.shots).toEqual([{ id: "s1", name: "Shot 1", path: missing, takenAt: "t", missing: true }]);
    expect(t.current).toBe("s1");
    expect(t.messages[0].image).toBeUndefined();
    expect(t.messages[0]).toMatchObject({ imagePath: missing, imageName: "Shot 1" });
  });

  it("skips a folder without thread.json, corrupt JSON and a wrong shape; never throws", () => {
    const good = JSON.stringify({ id: "session-1", title: "Session 1", scope: "shared", ownerPc: "PC", updatedAt: "2026-12-12T08:00:00.000Z", current: null, shots: [], messages: [] });
    const { store } = setup({
      [file("session-1")]: good,
      [file("broken")]: "{not json",
      [file("shape")]: JSON.stringify({ hello: 1 }),
      [file("wrongid")]: JSON.stringify({ id: "../x", title: "t", scope: "local", messages: [] }),
      [`${USER}/Local/threads/empty/notes.txt`]: "x",
    });
    const listed = store.list();
    expect(listed.map((x) => x.id)).toEqual(["session-1"]);
    expect(listed[0].scope).toBe("shared");
  });
});
