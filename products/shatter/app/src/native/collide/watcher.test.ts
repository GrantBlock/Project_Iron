// @vitest-environment node
// T4 acceptance (Lydia, written before the code): the Collide folder watcher, with an in-memory fs, a fake fs.watch
// and Vitest's fake timers. Collide's markup layout as it is today (products/collide/app/src/native/markups.ts,
// read only): <Collide folder>/<markup folder>/{source.png, annotations.json, export.png}; Collide writes them in that
// order. The fixture annotations.json is in Collide's current format (tests/fixtures/collide/).
//
// What the app must provide:
//   `src/native/collide/index.ts`
//     DEBOUNCE_MS = 500 (A)              an item is sent only once its files have not changed for this long
//     RESCAN_MS   = 2000 (A)             a full rescan this often, for changes fs.watch missed
//     PIN_LIMIT_BYTES = 100 * 1024 * 1024 (D20) a file larger than this is not read or pinned: the item is sent
//                                        with pullOnly: true (listed for peer pull only)
//     createCollideWatcher(deps: {
//       fs: {                             the part of node:fs used (the real one in the app)
//         existsSync(p: string): boolean;
//         readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean; isFile(): boolean }[];
//         statSync(p: string): { size: number; mtimeMs: number; isDirectory(): boolean; isFile(): boolean };
//         readFileSync(p: string): Uint8Array; readFileSync(p: string, encoding: "utf8"): string;
//         writeFileSync(p: string, data: string, encoding: "utf8"): void;   only ever for seenFile
//         mkdirSync(p: string, o: { recursive: true }): unknown;             only ever for seenFile's folder
//         renameSync(from: string, to: string): void;                         only inside seenFile's folder
//         watch(dir: string, o: { recursive?: boolean }, listener: (event: string, filename: string | null) => void): { close(): void };
//       };
//       path: typeof import("node:path");
//       folders: string[];                the Collide folders (Settings → Collide folders); a missing one is skipped
//       seenFile: string;                 the seen-index (JSON, in Shatter's user-data folder, never in a Collide folder)
//       send(item: CollideItem): Promise<void> | void;
//       onFlagged?(item: { kind: "markdown"; name: string; path: string; reasons: string[]; masked: string }): void;
//       timers?: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };  default: globals
//       debounceMs?: number; rescanMs?: number;
//     }): { start(): void; stop(): void }
//
//     CollideItem = {
//       kind: "snip" | "markdown";
//       name: string;                     the markup folder's name, or the .md file's name ("notes.md")
//       path: string;                     the markup folder, or the .md file (absolute)
//       folder: string;                   the watched Collide folder it is in
//       files: { name: string; path: string; size: number }[];
//                                         snip: source.png, annotations.json and export.png if present (in that order);
//                                         markdown: the one .md file
//       size: number;                     the files' total bytes
//       pullOnly: boolean;                true when a file is larger than PIN_LIMIT_BYTES: no file content is read
//       annotations?: unknown;            snip, not pullOnly: annotations.json parsed
//       text?: string;                    markdown, not pullOnly: the file's text
//     }
//
// Rules pinned here:
//   - Direct children of each folder only: a sub-folder with source.png + annotations.json (valid JSON) is a snip;
//     a "*.md" file is a markdown item. Anything else (other files, folders without both files, a folder holding only
//     export.png, "*.md.tmp") is ignored.
//   - Stable before sent: an item is sent only once its files' sizes and mtimes have not changed for debounceMs and it is
//     complete (annotations.json parses). A change resets the wait. It is sent within 3 × debounceMs after the last
//     change when fs.watch reports it, or within rescanMs + 3 × debounceMs when only the rescan sees it.
//   - Each version of an item is sent once: a watch event and a rescan for the same item never send it twice. After
//     send resolves the item (path + size + mtime of its files) goes into the seen-index; a restart never sends it
//     again; a changed item (Collide saved it again) is sent again (A). A send that rejects is retried later.
//   - First start (no seen-index yet): the items already there are recorded as seen and not sent (A: no flood of old
//     markups); items that appear later, or while Shatter was closed (after the first start), are sent.
//   - Safety: a .md whose text classify() (src/native/safety.ts) flags is never sent; onFlagged gets it with the
//     reasons and the masked text.
//   - Never writes into a Collide folder: every write goes to the seen-index (or a temp file beside it).
//   - stop() closes every fs.watch handle and leaves no timer running.
import nodePath from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCollideWatcher, DEBOUNCE_MS, PIN_LIMIT_BYTES, RESCAN_MS, type CollideItem } from "./index";

const path = nodePath.posix;
const fixtures = fileURLToPath(new URL("../../../tests/fixtures/collide/", import.meta.url));
const ANNOTATIONS = readFileSync(fixtures + "annotations.json", "utf8");
const NOTES = readFileSync(fixtures + "notes.md", "utf8");
const PNG = new Uint8Array(readFileSync(fileURLToPath(new URL("../../../../../collide/app/tests/fixtures/sample-400x300.png", import.meta.url))));

const COLLIDE = "/home/pc2/Documents/Collide/Markups";
const OTHER = "/home/pc2/Collide2";
const USERDATA = "/home/pc2/AppData/Shatter";
const SEEN = `${USERDATA}/collide-seen.json`;

type Node = { kind: "file"; data: Uint8Array; mtimeMs: number; fakeSize?: number } | { kind: "dir"; mtimeMs: number };

/** An in-memory fs (posix paths) with fake fs.watch handles; records every write and every read. */
function memFs() {
  const nodes = new Map<string, Node>();
  const writes: string[] = [];
  const reads: string[] = [];
  const watchers: { dir: string; listener: (e: string, f: string | null) => void; closed: boolean }[] = [];
  let clock = 1_000;
  const tick = () => (clock += 1);
  const enoent = (p: string) => Object.assign(new Error(`ENOENT: no such file or directory, '${p}'`), { code: "ENOENT" });
  const mkdirp = (p: string) => {
    const parts = p.split("/").filter(Boolean);
    let cur = "";
    for (const part of parts) {
      cur += "/" + part;
      if (!nodes.has(cur)) nodes.set(cur, { kind: "dir", mtimeMs: tick() });
    }
  };
  const fs = {
    existsSync: (p: string) => nodes.has(path.resolve(p)),
    readdirSync(p: string) {
      const dir = path.resolve(p);
      const n = nodes.get(dir);
      if (!n || n.kind !== "dir") throw enoent(p);
      return [...nodes.entries()]
        .filter(([k]) => path.dirname(k) === dir && k !== dir)
        .map(([k, v]) => ({ name: path.basename(k), isDirectory: () => v.kind === "dir", isFile: () => v.kind === "file" }));
    },
    statSync(p: string) {
      const n = nodes.get(path.resolve(p));
      if (!n) throw enoent(p);
      const size = n.kind === "file" ? (n.fakeSize ?? n.data.length) : 0;
      return { size, mtimeMs: n.mtimeMs, isDirectory: () => n.kind === "dir", isFile: () => n.kind === "file" };
    },
    readFileSync(p: string, enc?: "utf8"): never {
      const n = nodes.get(path.resolve(p));
      reads.push(path.resolve(p));
      if (!n || n.kind !== "file") throw enoent(p);
      return (enc ? new TextDecoder().decode(n.data) : n.data) as never;
    },
    writeFileSync(p: string, data: string | Uint8Array) {
      writes.push(path.resolve(p));
      put(p, data);
    },
    mkdirSync(p: string) {
      writes.push(path.resolve(p));
      mkdirp(path.resolve(p));
    },
    renameSync(from: string, to: string) {
      writes.push(path.resolve(from), path.resolve(to));
      const n = nodes.get(path.resolve(from));
      if (!n) throw enoent(from);
      nodes.delete(path.resolve(from));
      nodes.set(path.resolve(to), n);
    },
    unlinkSync(p: string) {
      writes.push(path.resolve(p));
      nodes.delete(path.resolve(p));
    },
    rmSync(p: string) {
      writes.push(path.resolve(p));
      nodes.delete(path.resolve(p));
    },
    appendFileSync(p: string) {
      writes.push(path.resolve(p));
    },
    copyFileSync(_a: string, b: string) {
      writes.push(path.resolve(b));
    },
    watch(dir: string, _o: { recursive?: boolean }, listener: (e: string, f: string | null) => void) {
      const w = { dir: path.resolve(dir), listener, closed: false };
      watchers.push(w);
      return { close: () => void (w.closed = true) };
    },
  };
  /** Test-side write (as Collide or the user would): no watch event unless `fire` is called. */
  function put(p: string, data: string | Uint8Array, fakeSize?: number) {
    const full = path.resolve(p);
    mkdirp(path.dirname(full));
    nodes.set(full, { kind: "file", data: typeof data === "string" ? new TextEncoder().encode(data) : data, mtimeMs: tick(), fakeSize });
  }
  /** fs.watch reports a change of `p` to every open handle whose folder holds it. */
  function fire(p: string) {
    const full = path.resolve(p);
    for (const w of watchers) {
      if (w.closed) continue;
      if (full === w.dir || full.startsWith(w.dir + "/")) w.listener("change", path.relative(w.dir, full) || null);
    }
  }
  return { fs, nodes, writes, reads, watchers, put, fire, mkdirp };
}

let mem: ReturnType<typeof memFs>;
let sent: CollideItem[];
let flagged: { name: string; reasons: string[]; masked: string }[];
const live: { stop(): void }[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  mem = memFs();
  mem.mkdirp(COLLIDE);
  mem.mkdirp(USERDATA);
  sent = [];
  flagged = [];
});
afterEach(() => {
  for (const w of live.splice(0)) w.stop();
  vi.useRealTimers();
});

const timers = { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };

function watcher(over: Partial<Parameters<typeof createCollideWatcher>[0]> = {}) {
  const w = createCollideWatcher({
    fs: mem.fs as never,
    path,
    folders: [COLLIDE],
    seenFile: SEEN,
    send: (item) => void sent.push(item),
    onFlagged: (item) => void flagged.push(item),
    timers,
    debounceMs: 500,
    rescanMs: 60_000,
    ...over,
  });
  live.push(w);
  return w;
}

/** Start on an empty Collide folder (the first start's baseline is empty), so every later item is new. */
function started(over: Partial<Parameters<typeof createCollideWatcher>[0]> = {}) {
  const w = watcher(over);
  w.start();
  return w;
}

/** Write a markup folder as Collide's save does (source.png, annotations.json, export.png), firing fs.watch. */
function saveMarkup(name: string, folder = COLLIDE, withExport = true) {
  const dir = `${folder}/${name}`;
  for (const [f, data] of [["source.png", PNG], ["annotations.json", ANNOTATIONS], ...(withExport ? [["export.png", PNG]] : [])] as const) {
    mem.put(`${dir}/${f}`, data);
    mem.fire(`${dir}/${f}`);
  }
  return dir;
}

describe("T4 Collide watcher: detection", () => {
  it("exports the pinned constants", () => {
    expect(DEBOUNCE_MS).toBe(500);
    expect(RESCAN_MS).toBe(2000);
    expect(PIN_LIMIT_BYTES).toBe(100 * 1024 * 1024);
  });

  it("a markup folder becomes one snip item: image + callouts JSON", async () => {
    started();
    const dir = saveMarkup("markup-2026-12-11-0930");
    await vi.advanceTimersByTimeAsync(1500);
    expect(sent).toHaveLength(1);
    const item = sent[0];
    expect(item).toMatchObject({ kind: "snip", name: "markup-2026-12-11-0930", path: dir, folder: COLLIDE, pullOnly: false });
    expect(item.files).toEqual([
      { name: "source.png", path: `${dir}/source.png`, size: PNG.length },
      { name: "annotations.json", path: `${dir}/annotations.json`, size: new TextEncoder().encode(ANNOTATIONS).length },
      { name: "export.png", path: `${dir}/export.png`, size: PNG.length },
    ]);
    expect(item.size).toBe(PNG.length * 2 + new TextEncoder().encode(ANNOTATIONS).length);
    expect(item.annotations).toEqual(JSON.parse(ANNOTATIONS));
    expect(item.text).toBeUndefined();
  });

  it("export.png is optional", async () => {
    started();
    saveMarkup("no-export", COLLIDE, false);
    await vi.advanceTimersByTimeAsync(1500);
    expect(sent.map((s) => [s.kind, s.name, s.files.map((f) => f.name)])).toEqual([["snip", "no-export", ["source.png", "annotations.json"]]]);
  });

  it("a .md file becomes one markdown item with its text", async () => {
    started();
    mem.put(`${COLLIDE}/notes.md`, NOTES);
    mem.fire(`${COLLIDE}/notes.md`);
    await vi.advanceTimersByTimeAsync(1500);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: "markdown", name: "notes.md", path: `${COLLIDE}/notes.md`, folder: COLLIDE, pullOnly: false, text: NOTES });
    expect(sent[0].files).toEqual([{ name: "notes.md", path: `${COLLIDE}/notes.md`, size: new TextEncoder().encode(NOTES).length }]);
    expect(sent[0].annotations).toBeUndefined();
  });

  it("ignores everything that is not a markup folder or a .md", async () => {
    started();
    for (const [p, data] of [
      [`${COLLIDE}/readme.txt`, "x"],
      [`${COLLIDE}/plan.collide`, "x"],
      [`${COLLIDE}/draft.md.tmp`, "# x"],
      [`${COLLIDE}/only-export/export.png`, PNG],
      [`${COLLIDE}/only-source/source.png`, PNG],
      [`${COLLIDE}/only-annotations/annotations.json`, ANNOTATIONS],
      [`${COLLIDE}/random/picture.png`, PNG],
    ] as const) {
      mem.put(p, data);
      mem.fire(p);
    }
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toEqual([]);
  });

  it("watches every Collide folder and skips a missing one", async () => {
    mem.mkdirp(OTHER);
    started({ folders: [COLLIDE, "/nowhere/Collide", OTHER] });
    saveMarkup("a", COLLIDE);
    saveMarkup("b", OTHER);
    await vi.advanceTimersByTimeAsync(1500);
    expect(sent.map((s) => `${s.folder}|${s.name}`).sort()).toEqual([`${COLLIDE}|a`, `${OTHER}|b`].sort());
  });
});

describe("T4 Collide watcher: partial writes wait until stable", () => {
  it("nothing is sent while files keep changing; once stable, it is sent once with the final content", async () => {
    started();
    const dir = `${COLLIDE}/growing`;
    const half = PNG.slice(0, Math.floor(PNG.length / 2));
    mem.put(`${dir}/source.png`, half);
    mem.fire(`${dir}/source.png`);
    await vi.advanceTimersByTimeAsync(300);
    mem.put(`${dir}/source.png`, PNG);
    mem.fire(`${dir}/source.png`);
    await vi.advanceTimersByTimeAsync(300);
    mem.put(`${dir}/annotations.json`, ANNOTATIONS.slice(0, 40));
    mem.fire(`${dir}/annotations.json`);
    await vi.advanceTimersByTimeAsync(300);
    mem.put(`${dir}/annotations.json`, ANNOTATIONS);
    mem.fire(`${dir}/annotations.json`);
    await vi.advanceTimersByTimeAsync(400);
    expect(sent, "sent before debounceMs had passed since the last change").toEqual([]);
    await vi.advanceTimersByTimeAsync(1100);
    expect(sent).toHaveLength(1);
    expect(sent[0].files.find((f) => f.name === "source.png")?.size).toBe(PNG.length);
    expect(sent[0].annotations).toEqual(JSON.parse(ANNOTATIONS));
  });

  it("an annotations.json that does not parse is never sent, however long it stays", async () => {
    started();
    const dir = `${COLLIDE}/broken`;
    mem.put(`${dir}/source.png`, PNG);
    mem.put(`${dir}/annotations.json`, ANNOTATIONS.slice(0, 50));
    mem.fire(`${dir}/annotations.json`);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toEqual([]);
    mem.put(`${dir}/annotations.json`, ANNOTATIONS);
    mem.fire(`${dir}/annotations.json`);
    await vi.advanceTimersByTimeAsync(1500);
    expect(sent.map((s) => s.name)).toEqual(["broken"]);
  });

  it("a .md still being written is sent once, with the full text", async () => {
    started();
    const p = `${COLLIDE}/long.md`;
    for (let i = 1; i <= 6; i++) {
      mem.put(p, NOTES.repeat(i));
      mem.fire(p);
      await vi.advanceTimersByTimeAsync(250);
    }
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1500);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(NOTES.repeat(6));
  });

  it("the rescan finds an item fs.watch never reported", async () => {
    started({ rescanMs: 2000 });
    mem.put(`${COLLIDE}/quiet/source.png`, PNG);
    mem.put(`${COLLIDE}/quiet/annotations.json`, ANNOTATIONS);
    mem.put(`${COLLIDE}/quiet.md`, NOTES);
    await vi.advanceTimersByTimeAsync(2000 + 3 * 500);
    expect(sent.map((s) => s.name).sort()).toEqual(["quiet", "quiet.md"]);
  });

  it("uses DEBOUNCE_MS and RESCAN_MS when none are given", async () => {
    const w = createCollideWatcher({ fs: mem.fs as never, path, folders: [COLLIDE], seenFile: SEEN, send: (i) => void sent.push(i), timers });
    live.push(w);
    w.start();
    mem.put(`${COLLIDE}/n.md`, NOTES);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(RESCAN_MS + 3 * DEBOUNCE_MS);
    expect(sent.map((s) => s.name)).toEqual(["n.md"]);
  });
});

describe("T4 Collide watcher: no duplicates (seen-index)", () => {
  it("many watch events and rescans for one item send it once", async () => {
    started({ rescanMs: 1000 });
    const dir = saveMarkup("once");
    await vi.advanceTimersByTimeAsync(1500);
    for (let i = 0; i < 10; i++) {
      mem.fire(`${dir}/export.png`);
      mem.fire(`${COLLIDE}`);
      await vi.advanceTimersByTimeAsync(700);
    }
    expect(sent.map((s) => s.name)).toEqual(["once"]);
  });

  it("a restart never sends an item again; a changed item is sent again (A); a new one is sent", async () => {
    const a = started();
    saveMarkup("kept");
    mem.put(`${COLLIDE}/kept.md`, NOTES);
    mem.fire(`${COLLIDE}/kept.md`);
    await vi.advanceTimersByTimeAsync(1500);
    expect(sent.map((s) => s.name).sort()).toEqual(["kept", "kept.md"]);
    a.stop();

    sent = [];
    // While Shatter was closed: one markup saved again (Collide's Save), one new .md.
    mem.put(`${COLLIDE}/kept/annotations.json`, ANNOTATIONS.replace("Fillet radius is wrong here", "Fillet radius fixed"));
    mem.put(`${COLLIDE}/fresh.md`, NOTES);
    const b = watcher({ rescanMs: 2000 });
    b.start();
    await vi.advanceTimersByTimeAsync(2000 + 1500);
    expect(sent.map((s) => s.name).sort()).toEqual(["fresh.md", "kept"]);
    expect(JSON.stringify(sent.find((s) => s.name === "kept")?.annotations)).toContain("Fillet radius fixed");
  });

  it("first start (no seen-index): what is already there is the baseline, not sent (A)", async () => {
    saveMarkup("old-1");
    mem.put(`${COLLIDE}/old.md`, NOTES);
    expect(mem.fs.existsSync(SEEN)).toBe(false);
    const w = watcher({ rescanMs: 1000 });
    w.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toEqual([]);
    saveMarkup("new-1");
    await vi.advanceTimersByTimeAsync(1500);
    expect(sent.map((s) => s.name)).toEqual(["new-1"]);
    expect(mem.fs.existsSync(SEEN)).toBe(true);
  });

  it("a send that fails is retried and then recorded once", async () => {
    let fail = 2;
    started({
      rescanMs: 1000,
      send: (item) => {
        if (fail-- > 0) return Promise.reject(new Error("host offline"));
        sent.push(item);
      },
    });
    saveMarkup("retry");
    await vi.advanceTimersByTimeAsync(8000);
    expect(sent.map((s) => s.name)).toEqual(["retry"]);
  });
});

describe("T4 Collide watcher: big files, safety, read only", () => {
  it("a file over 100 MB is listed for peer pull only: not read, pullOnly true (D20)", async () => {
    started();
    const big = `${COLLIDE}/huge.md`;
    mem.put(big, "# big", PIN_LIMIT_BYTES + 1);
    mem.fire(big);
    const dir = `${COLLIDE}/huge-markup`;
    mem.put(`${dir}/source.png`, PNG, 200 * 1024 * 1024);
    mem.put(`${dir}/annotations.json`, ANNOTATIONS);
    mem.fire(`${dir}/annotations.json`);
    // Exactly at the limit is still pinned.
    mem.put(`${COLLIDE}/edge.md`, "# edge", PIN_LIMIT_BYTES);
    mem.fire(`${COLLIDE}/edge.md`);
    await vi.advanceTimersByTimeAsync(1500);
    const by = Object.fromEntries(sent.map((s) => [s.name, s]));
    expect(Object.keys(by).sort()).toEqual(["edge.md", "huge-markup", "huge.md"]);
    expect(by["huge.md"]).toMatchObject({ kind: "markdown", pullOnly: true, size: PIN_LIMIT_BYTES + 1 });
    expect(by["huge.md"].text).toBeUndefined();
    expect(by["huge-markup"]).toMatchObject({ kind: "snip", pullOnly: true });
    expect(by["huge-markup"].files.find((f) => f.name === "source.png")?.size).toBe(200 * 1024 * 1024);
    expect(mem.reads).not.toContain(big);
    expect(mem.reads).not.toContain(`${dir}/source.png`);
    expect(by["edge.md"].pullOnly).toBe(false);
  });

  it("a .md holding a private key or an sk- token is flagged, masked and never sent", async () => {
    started();
    const token = "sk-" + "live-" + "Q".repeat(12) + "7f3k9Zt2LmVw" + "x".repeat(8);
    const pemBody = "MIIEv" + "Q".repeat(60);
    const pem = ["-----BEGIN " + "PRIVATE KEY-----", pemBody, "-----END " + "PRIVATE KEY-----"].join("\n");
    mem.put(`${COLLIDE}/token.md`, `# Notes\n\nAPI: ${token}\n`);
    mem.put(`${COLLIDE}/key.md`, `# Deploy\n\n${pem}\n`);
    mem.put(`${COLLIDE}/fine.md`, NOTES);
    mem.fire(`${COLLIDE}/token.md`);
    mem.fire(`${COLLIDE}/key.md`);
    mem.fire(`${COLLIDE}/fine.md`);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent.map((s) => s.name)).toEqual(["fine.md"]);
    const f = Object.fromEntries(flagged.map((x) => [x.name, x]));
    expect(Object.keys(f).sort()).toEqual(["key.md", "token.md"]);
    expect(f["token.md"].reasons).toContain("api-token");
    expect(f["token.md"].masked).not.toContain(token);
    expect(f["key.md"].reasons).toContain("private-key");
    expect(f["key.md"].masked).not.toContain(pemBody);
    for (const s of sent) expect(JSON.stringify(s)).not.toContain(token);
  });

  it("never writes into a Collide folder; only the seen-index", async () => {
    mem.mkdirp(OTHER);
    started({ folders: [COLLIDE, OTHER], rescanMs: 1000 });
    saveMarkup("a");
    saveMarkup("b", OTHER);
    mem.put(`${COLLIDE}/n.md`, NOTES);
    mem.fire(`${COLLIDE}/n.md`);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toHaveLength(3);
    const outside = mem.writes.filter((w) => w !== USERDATA && !w.startsWith(USERDATA + "/"));
    expect(outside).toEqual([]);
    expect(mem.writes.length).toBeGreaterThan(0);
  });

  it("stop() closes the watch handles and leaves no timer", async () => {
    const w = started({ rescanMs: 1000 });
    expect(mem.watchers.length).toBeGreaterThan(0);
    w.stop();
    expect(mem.watchers.every((x) => x.closed)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    saveMarkup("after-stop");
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toEqual([]);
  });
});
