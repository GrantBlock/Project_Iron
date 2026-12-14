// @vitest-environment node
// T6 acceptance (Lydia, written before the code): the inbox router (D27, R10b). Each PC has an inbox folder
// (`%USERPROFILE%\Shatter\inbox\`, SPEC "Architecture"); Claude Code's session-end hook and the `shatter` command drop
// `.md` files and images there, and the router hands each one to the right session. In-memory fs, fake fs.watch and
// Vitest's fake timers (the same pattern as T4's collide/watcher.test.ts).
//
// What the app must provide, exported from `src/native/inbox/index.ts`:
//   INBOX_DEBOUNCE_MS = 500 (A)       a file is handled only once its size and mtime have not changed for this long
//   INBOX_RESCAN_MS   = 2000 (A)      a full rescan this often, for changes fs.watch missed (and retries)
//   DONE_DIR = "done", UNSORTED_DIR = "unsorted", REFUSED_DIR = "refused"   sub-folders of the inbox (A)
//   SessionRef = { id: string; name: string; slug: string }
//   parseFrontMatter(text: string): { data: Record<string, string>; body: string }
//     A block at the very start: a line "---", lines "key: value", a line "---". Values may be wrapped in "" (JSON
//     string, so \" and \\ work) or ''; keys are lower-cased. body = the text after the closing line. No block (or an
//     unclosed one): data {} and body = the whole text.
//   matchSession(requested: string, sessions: SessionRef[]): SessionRef | null
//     In this order: an exact id; an exact slug; the name, case-insensitive with surrounding spaces ignored;
//     slugify(requested) (src/native/session.ts) equal to a slug. Else null; a blank name never matches.
//   InboxItem =
//     | { kind: "summary"; file: string; name: string; session: string | null; sessionId: string;
//         source: "hook" | "pasted" | "grant"; body: string }
//     | { kind: "clip"; file: string; name: string; session: string | null; sessionId: string;
//         type: "markdown" | "image" | "file"; data: Uint8Array }
//       file: the absolute path in the inbox when handed over; name: the file's base name without the "<session>__"
//       prefix; session: the session named by the file (front-matter or prefix), null when none; sessionId: where it goes.
//       summary body / markdown clip data: the text without its front-matter block. source: front-matter "source:",
//       default "hook".
//   UnsortedItem = { file: string; name: string; kind: "summary" | "clip"; session: string | null }
//       file: its path in <inbox>/unsorted/
//   createInboxRouter(deps: {
//     fs: { existsSync; readdirSync(p, { withFileTypes: true }); statSync(p) → { size, mtimeMs, isFile(), isDirectory() };
//           readFileSync(p): Uint8Array; readFileSync(p, "utf8"): string; mkdirSync(p, { recursive: true });
//           renameSync(from, to); watch(dir, {}, listener(event, filename)) → { close() } };
//     path: typeof import("node:path");
//     inbox: string;                         the inbox folder (absolute)
//     sessions(): SessionRef[] | Promise<SessionRef[]>;   the host's sessions, asked for each file
//     activeSession?(): string | null;       the session tab in front (for a clip that names no session)
//     deliver(item: InboxItem): Promise<void> | void;
//     onUnsorted?(item: UnsortedItem): void;
//     onFlagged?(f: { file: string; name: string; reasons: string[]; masked: string }): void;
//     timers?: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };  default globals
//     debounceMs?: number; rescanMs?: number;
//   }): { start(): void; stop(): void; unsorted(): UnsortedItem[] }
//
// Rules pinned here:
//   - start() makes the inbox (and done/) if missing, watches the inbox (not recursive) and handles the files already
//     there (they are pending work, unlike T4's first start). Direct children only; sub-folders are never read.
//   - Kinds: "*.md" → a summary, unless its front-matter says "type: clip" (then a markdown clip; what `shatter pin`
//     writes). "*.png" → an image clip; "*.jpg", "*.jpeg", "*.gif", "*.webp" → a file clip (A: T5 pins PNG as
//     image). Anything else, hidden files (leading "."), and partial-write names ("*.tmp", "*.part", "*.crdownload",
//     "*~") are ignored and left where they are.
//   - The session: front-matter "session:" first, then the file name prefix "<session>__name.md", matched with
//     matchSession. A named session that does not match → Unsorted. No session named: a summary → Unsorted; a clip →
//     activeSession() if it gives one, else Unsorted.
//   - Partial writes are waited out: a file is read only once its size and mtime have not changed for debounceMs; a
//     change resets the wait. Handled within 3 × debounceMs after the last change when fs.watch reports it, or within
//     rescanMs + 3 × debounceMs when only the rescan sees it.
//   - Once: after deliver resolves the file moves to <inbox>/done/ (same name; if taken, the Coder picks a new name
//     that starts with the file's stem and keeps its extension). A watch event and a rescan never deliver it twice.
//     deliver rejecting → the file stays in the inbox and is tried again by a later rescan.
//   - Unsorted: the file moves to <inbox>/unsorted/ (not delivered); onUnsorted gets it; unsorted() lists every file
//     in <inbox>/unsorted/ (so the list survives a restart).
//   - Safety (T4 classify, src/native/safety.ts): a summary or markdown clip whose text is flagged is never delivered;
//     it moves to <inbox>/refused/ and onFlagged gets the reasons and the masked text.
//   - Every write (mkdir, rename) is inside the inbox. stop() closes every watch handle and leaves no timer running.
//
// Secret-looking strings are built at run time here, so the public repository never holds one.
import nodePath from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DONE_DIR,
  INBOX_DEBOUNCE_MS,
  INBOX_RESCAN_MS,
  REFUSED_DIR,
  UNSORTED_DIR,
  createInboxRouter,
  matchSession,
  parseFrontMatter,
  type InboxItem,
  type SessionRef,
  type UnsortedItem,
} from "./index";

const path = nodePath.posix;
const fixtures = fileURLToPath(new URL("../../../tests/fixtures/inbox/", import.meta.url));
const SUMMARY = readFileSync(fixtures + "summary.md", "utf8");
const SUMMARY_FM = readFileSync(fixtures + "summary-frontmatter.md", "utf8");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);

const HOME = "/home/pc2";
const INBOX = `${HOME}/Shatter/inbox`;
const SESSIONS: SessionRef[] = [
  { id: "s-bracket", name: "Bracket review", slug: "bracket-review" },
  { id: "s-pump", name: "Pump Housing", slug: "pump-housing" },
  { id: "s-tool", name: "tool-change", slug: "tool-change" },
];

const rnd = (n: number, alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789") =>
  Array.from({ length: n }, (_, i) => alphabet[(i * 7 + 3) % alphabet.length]).join("");
const skToken = "sk-" + "proj-" + rnd(40);

type Node = { kind: "file"; data: Uint8Array; mtimeMs: number } | { kind: "dir"; mtimeMs: number };

/** An in-memory fs (posix paths) with fake fs.watch handles; records every write. */
function memFs() {
  const nodes = new Map<string, Node>();
  const writes: string[] = [];
  const watchers: { dir: string; opts: unknown; listener: (e: string, f: string | null) => void; closed: boolean }[] = [];
  let clock = 1_000;
  const tick = () => (clock += 1);
  const enoent = (p: string) => Object.assign(new Error(`ENOENT: no such file or directory, '${p}'`), { code: "ENOENT" });
  const mkdirp = (p: string) => {
    let cur = "";
    for (const part of p.split("/").filter(Boolean)) {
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
      return { size: n.kind === "file" ? n.data.length : 0, mtimeMs: n.mtimeMs, isDirectory: () => n.kind === "dir", isFile: () => n.kind === "file" };
    },
    readFileSync(p: string, enc?: "utf8"): never {
      const n = nodes.get(path.resolve(p));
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
      if (!nodes.has(path.dirname(path.resolve(to)))) throw enoent(to);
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
    copyFileSync(_a: string, b: string) {
      writes.push(path.resolve(b));
    },
    watch(dir: string, opts: unknown, listener: (e: string, f: string | null) => void) {
      const w = { dir: path.resolve(dir), opts, listener, closed: false };
      watchers.push(w);
      return { close: () => void (w.closed = true) };
    },
  };
  /** Test-side write (as Claude Code or the user would): no watch event unless `fire` is called. */
  function put(p: string, data: string | Uint8Array) {
    const full = path.resolve(p);
    mkdirp(path.dirname(full));
    nodes.set(full, { kind: "file", data: typeof data === "string" ? new TextEncoder().encode(data) : data, mtimeMs: tick() });
  }
  function fire(p: string) {
    const full = path.resolve(p);
    for (const w of watchers) if (!w.closed && path.dirname(full) === w.dir) w.listener("rename", path.basename(full));
  }
  const filesIn = (dir: string) => [...nodes.entries()].filter(([k, v]) => v.kind === "file" && path.dirname(k) === dir).map(([k]) => path.basename(k)).sort();
  const text = (p: string) => {
    const n = nodes.get(p);
    return n && n.kind === "file" ? new TextDecoder().decode(n.data) : null;
  };
  return { fs, nodes, writes, watchers, put, fire, mkdirp, filesIn, text };
}

let mem: ReturnType<typeof memFs>;
let delivered: InboxItem[];
let unsortedSeen: UnsortedItem[];
let flagged: { file: string; name: string; reasons: string[]; masked: string }[];
const live: { stop(): void }[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  mem = memFs();
  mem.mkdirp(INBOX);
  delivered = [];
  unsortedSeen = [];
  flagged = [];
});
afterEach(() => {
  for (const r of live.splice(0)) r.stop();
  vi.useRealTimers();
});

const timers = { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };

function router(over: Partial<Parameters<typeof createInboxRouter>[0]> = {}) {
  const r = createInboxRouter({
    fs: mem.fs as never,
    path,
    inbox: INBOX,
    sessions: () => SESSIONS,
    activeSession: () => null,
    deliver: (item) => void delivered.push(item),
    onUnsorted: (u) => void unsortedSeen.push(u),
    onFlagged: (f) => void flagged.push(f),
    timers,
    ...over,
  });
  live.push(r);
  return r;
}

/** Drop a file into the inbox and report it to fs.watch. */
function drop(name: string, data: string | Uint8Array) {
  mem.put(`${INBOX}/${name}`, data);
  mem.fire(`${INBOX}/${name}`);
}
const settle = () => vi.advanceTimersByTimeAsync(3 * INBOX_DEBOUNCE_MS);
const decode = (d: Uint8Array) => new TextDecoder().decode(d);

describe("T6 inbox: constants and helpers", () => {
  it("exports the timings and folder names", () => {
    expect(INBOX_DEBOUNCE_MS).toBe(500);
    expect(INBOX_RESCAN_MS).toBe(2000);
    expect([DONE_DIR, UNSORTED_DIR, REFUSED_DIR]).toEqual(["done", "unsorted", "refused"]);
  });

  it("parseFrontMatter reads a leading block, quoted values and lower-cased keys", () => {
    expect(parseFrontMatter(SUMMARY_FM)).toEqual({
      data: { session: "Bracket review", source: "hook" },
      body: SUMMARY_FM.split("---\n").slice(2).join("---\n"),
    });
    expect(parseFrontMatter('---\nSession: \'Pump Housing\'\nname: "say \\"hi\\""\ntype: clip\n---\nBody').data).toEqual({ session: "Pump Housing", name: 'say "hi"', type: "clip" });
    expect(parseFrontMatter(SUMMARY)).toEqual({ data: {}, body: SUMMARY });
    const unclosed = "---\nsession: Bracket review\n# no closing line";
    expect(parseFrontMatter(unclosed)).toEqual({ data: {}, body: unclosed });
    const notFirst = "# Title\n---\nsession: x\n---\n";
    expect(parseFrontMatter(notFirst)).toEqual({ data: {}, body: notFirst });
  });

  it("matchSession: id, slug, name (any case), then slugified name", () => {
    expect(matchSession("s-pump", SESSIONS)?.id).toBe("s-pump");
    expect(matchSession("bracket-review", SESSIONS)?.id).toBe("s-bracket");
    expect(matchSession("  bracket REVIEW ", SESSIONS)?.id).toBe("s-bracket");
    expect(matchSession("Pump housing", SESSIONS)?.id).toBe("s-pump");
    expect(matchSession("Pump_Housing!", SESSIONS)?.id).toBe("s-pump");
    expect(matchSession("Tool Change", SESSIONS)?.id).toBe("s-tool");
    expect(matchSession("Gearbox", SESSIONS)).toBeNull();
    expect(matchSession("", SESSIONS)).toBeNull();
    expect(matchSession("bracket-review", [])).toBeNull();
  });
});

describe("T6 inbox: routing", () => {
  it("a summary with front-matter session: goes to that session, then moves to done/", async () => {
    router().start();
    drop("end-of-day.md", SUMMARY_FM);
    await settle();
    expect(delivered).toHaveLength(1);
    const it0 = delivered[0];
    expect(it0).toMatchObject({ kind: "summary", name: "end-of-day.md", session: "Bracket review", sessionId: "s-bracket", source: "hook" });
    if (it0.kind !== "summary") throw new Error("not a summary");
    expect(it0.body.trim()).toBe(parseFrontMatter(SUMMARY_FM).body.trim());
    expect(it0.body).not.toContain("session:");
    expect(it0.file).toBe(`${INBOX}/end-of-day.md`);
    expect(mem.filesIn(INBOX)).toEqual([]);
    expect(mem.filesIn(`${INBOX}/${DONE_DIR}`)).toEqual(["end-of-day.md"]);
    expect(mem.text(`${INBOX}/${DONE_DIR}/end-of-day.md`)).toBe(SUMMARY_FM);
  });

  it("a summary named <session>__name.md goes to that session (prefix by name, slug or id)", async () => {
    router().start();
    drop("Pump Housing__wrap-up.md", SUMMARY);
    drop("bracket-review__notes.md", SUMMARY);
    drop("s-tool__2026-12-11.md", SUMMARY);
    await settle();
    const got = delivered.map((d) => [d.kind, d.name, d.session, d.sessionId]).sort();
    expect(got).toEqual([
      ["summary", "2026-12-11.md", "s-tool", "s-tool"],
      ["summary", "notes.md", "bracket-review", "s-bracket"],
      ["summary", "wrap-up.md", "Pump Housing", "s-pump"],
    ].sort());
    for (const d of delivered) if (d.kind === "summary") expect(d.body).toBe(SUMMARY);
    expect(mem.filesIn(INBOX)).toEqual([]);
    expect(mem.filesIn(`${INBOX}/${DONE_DIR}`)).toHaveLength(3);
  });

  it("front-matter session: wins over the file name prefix", async () => {
    router().start();
    drop("pump-housing__summary.md", SUMMARY_FM);
    await settle();
    expect(delivered.map((d) => d.sessionId)).toEqual(["s-bracket"]);
  });

  it("source: comes from the front-matter (hook by default)", async () => {
    router().start();
    drop("a.md", '---\nsession: "Bracket review"\nsource: grant\n---\nWritten by hand.');
    drop("b.md", '---\nsession: "Bracket review"\n---\nFrom the hook.');
    await settle();
    const bySource = Object.fromEntries(delivered.map((d) => [d.name, d.kind === "summary" ? d.source : null]));
    expect(bySource).toEqual({ "a.md": "grant", "b.md": "hook" });
  });

  it("an unknown or missing session goes to Unsorted: moved to unsorted/, not delivered, listed", async () => {
    const r = router();
    r.start();
    drop("Gearbox__summary.md", SUMMARY);
    drop("no-session.md", SUMMARY);
    drop("fm-unknown.md", '---\nsession: "Gearbox"\n---\nUnknown.');
    await settle();
    expect(delivered).toEqual([]);
    expect(mem.filesIn(INBOX)).toEqual([]);
    expect(mem.filesIn(`${INBOX}/${UNSORTED_DIR}`)).toEqual(["Gearbox__summary.md", "fm-unknown.md", "no-session.md"]);
    const seen = unsortedSeen.map((u) => [u.kind, u.session, path.dirname(u.file)]).sort();
    expect(seen).toEqual([
      ["summary", "Gearbox", `${INBOX}/${UNSORTED_DIR}`],
      ["summary", "Gearbox", `${INBOX}/${UNSORTED_DIR}`],
      ["summary", null, `${INBOX}/${UNSORTED_DIR}`],
    ].sort());
    expect(r.unsorted().map((u) => path.basename(u.file)).sort()).toEqual(["Gearbox__summary.md", "fm-unknown.md", "no-session.md"]);
  });

  it("unsorted() lists what is already in unsorted/ after a restart", () => {
    mem.put(`${INBOX}/${UNSORTED_DIR}/Gearbox__old.md`, SUMMARY);
    const r = router();
    r.start();
    expect(r.unsorted()).toEqual([{ file: `${INBOX}/${UNSORTED_DIR}/Gearbox__old.md`, name: "old.md", kind: "summary", session: "Gearbox" }]);
  });

  it("images are clips: .png as an image, .jpg/.jpeg/.gif/.webp as a file; bytes unchanged", async () => {
    router().start();
    drop("bracket-review__snip.png", PNG);
    drop("Pump Housing__photo.jpg", PNG);
    drop("s-tool__anim.gif", PNG);
    drop("s-tool__shot.webp", PNG);
    drop("s-tool__shot2.jpeg", PNG);
    await settle();
    const got = delivered.map((d) => [d.kind, d.kind === "clip" ? d.type : null, d.name, d.sessionId]).sort();
    expect(got).toEqual([
      ["clip", "file", "anim.gif", "s-tool"],
      ["clip", "file", "photo.jpg", "s-pump"],
      ["clip", "file", "shot.webp", "s-tool"],
      ["clip", "file", "shot2.jpeg", "s-tool"],
      ["clip", "image", "snip.png", "s-bracket"],
    ].sort());
    for (const d of delivered) if (d.kind === "clip") expect([...d.data]).toEqual([...PNG]);
    expect(mem.filesIn(`${INBOX}/${DONE_DIR}`)).toHaveLength(5);
  });

  it("a .md with type: clip is a markdown clip (what `shatter pin` writes)", async () => {
    router().start();
    drop("pin-1.md", '---\nsession: "Pump Housing"\ntype: clip\n---\nThe seal is 2 mm.');
    await settle();
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({ kind: "clip", type: "markdown", name: "pin-1.md", sessionId: "s-pump" });
    const d = delivered[0];
    if (d.kind !== "clip") throw new Error("not a clip");
    expect(decode(d.data).trim()).toBe("The seal is 2 mm.");
  });

  it("a clip that names no session goes to the session in front; with none in front, to Unsorted", async () => {
    let active: string | null = "s-pump";
    router({ activeSession: () => active }).start();
    drop("pin-a.md", "---\ntype: clip\n---\nPinned text.");
    drop("photo.png", PNG);
    await settle();
    expect(delivered.map((d) => [d.name, d.sessionId]).sort()).toEqual([["photo.png", "s-pump"], ["pin-a.md", "s-pump"]]);
    active = null;
    drop("pin-b.md", "---\ntype: clip\n---\nLater.");
    await settle();
    expect(delivered).toHaveLength(2);
    expect(mem.filesIn(`${INBOX}/${UNSORTED_DIR}`)).toEqual(["pin-b.md"]);
    expect(unsortedSeen.map((u) => [u.name, u.kind, u.session])).toEqual([["pin-b.md", "clip", null]]);
  });

  it("a summary that names no session is Unsorted even with a session in front", async () => {
    router({ activeSession: () => "s-pump" }).start();
    drop("summary.md", SUMMARY);
    await settle();
    expect(delivered).toEqual([]);
    expect(mem.filesIn(`${INBOX}/${UNSORTED_DIR}`)).toEqual(["summary.md"]);
  });

  it("sessions() may answer with a promise (a Connected PC asks the host)", async () => {
    router({ sessions: () => Promise.resolve(SESSIONS) }).start();
    drop("bracket-review__x.md", SUMMARY);
    await settle();
    expect(delivered.map((d) => d.sessionId)).toEqual(["s-bracket"]);
  });

  it("ignores other files, hidden files, partial-write names and sub-folders, and leaves them in place", async () => {
    mem.put(`${INBOX}/sub/bracket-review__deep.md`, SUMMARY);
    router().start();
    for (const n of ["bracket-review__a.md.tmp", "bracket-review__b.md.part", "bracket-review__c.png.crdownload", "bracket-review__d.md~", ".bracket-review__e.md", "bracket-review__drawing.pdf", "bracket-review__notes.txt"]) drop(n, SUMMARY);
    await settle();
    await vi.advanceTimersByTimeAsync(INBOX_RESCAN_MS * 2);
    expect(delivered).toEqual([]);
    expect(unsortedSeen).toEqual([]);
    expect(mem.filesIn(INBOX)).toHaveLength(7);
    expect(mem.filesIn(`${INBOX}/sub`)).toEqual(["bracket-review__deep.md"]);
  });

  it("files already in the inbox at start are handled", async () => {
    mem.put(`${INBOX}/bracket-review__before-start.md`, SUMMARY);
    router().start();
    await vi.advanceTimersByTimeAsync(INBOX_RESCAN_MS + 3 * INBOX_DEBOUNCE_MS);
    expect(delivered.map((d) => d.name)).toEqual(["before-start.md"]);
  });

  it("start() makes the inbox and done/ when they are missing, and watches the inbox only", () => {
    mem.nodes.clear();
    router().start();
    expect(mem.fs.existsSync(INBOX)).toBe(true);
    expect(mem.fs.existsSync(`${INBOX}/${DONE_DIR}`)).toBe(true);
    const open = mem.watchers.filter((w) => !w.closed);
    expect(open.map((w) => w.dir)).toEqual([INBOX]);
    expect((open[0].opts as { recursive?: boolean } | undefined)?.recursive ?? false).toBe(false);
  });
});

describe("T6 inbox: timing, once only, retries", () => {
  it("waits out a partial write: only the finished text is delivered, once", async () => {
    router().start();
    const full = SUMMARY_FM;
    drop("slow.md", full.slice(0, 20));
    await vi.advanceTimersByTimeAsync(INBOX_DEBOUNCE_MS - 100);
    drop("slow.md", full.slice(0, 60));
    await vi.advanceTimersByTimeAsync(INBOX_DEBOUNCE_MS - 100);
    expect(delivered).toEqual([]);
    drop("slow.md", full);
    await vi.advanceTimersByTimeAsync(INBOX_DEBOUNCE_MS - 100);
    expect(delivered).toEqual([]);
    await vi.advanceTimersByTimeAsync(3 * INBOX_DEBOUNCE_MS);
    expect(delivered).toHaveLength(1);
    expect(delivered[0].kind === "summary" && delivered[0].body.trim()).toBe(parseFrontMatter(full).body.trim());
  });

  it("a change only the rescan sees is handled within rescanMs + 3 × debounce", async () => {
    router().start();
    mem.put(`${INBOX}/bracket-review__quiet.md`, SUMMARY);
    await vi.advanceTimersByTimeAsync(INBOX_RESCAN_MS + 3 * INBOX_DEBOUNCE_MS);
    expect(delivered.map((d) => d.name)).toEqual(["quiet.md"]);
  });

  it("a watch event and a rescan never deliver a file twice", async () => {
    router().start();
    drop("bracket-review__once.md", SUMMARY);
    mem.fire(`${INBOX}/bracket-review__once.md`);
    await vi.advanceTimersByTimeAsync(INBOX_RESCAN_MS * 3);
    expect(delivered.map((d) => d.name)).toEqual(["once.md"]);
  });

  it("a slow deliver is not started twice while it runs", async () => {
    let calls = 0;
    router({
      deliver: (item) => {
        calls += 1;
        return new Promise<void>((resolve) => setTimeout(() => (delivered.push(item), resolve()), INBOX_RESCAN_MS * 2));
      },
    }).start();
    drop("bracket-review__slow.md", SUMMARY);
    await vi.advanceTimersByTimeAsync(INBOX_RESCAN_MS * 5);
    expect(calls).toBe(1);
    expect(delivered).toHaveLength(1);
    expect(mem.filesIn(`${INBOX}/${DONE_DIR}`)).toEqual(["bracket-review__slow.md"]);
  });

  it("deliver rejecting leaves the file in the inbox; a later rescan delivers it", async () => {
    let fail = true;
    router({
      deliver: (item) => {
        if (fail) return Promise.reject(new Error("host offline"));
        delivered.push(item);
      },
    }).start();
    drop("bracket-review__retry.md", SUMMARY);
    await settle();
    expect(delivered).toEqual([]);
    expect(mem.filesIn(INBOX)).toEqual(["bracket-review__retry.md"]);
    fail = false;
    await vi.advanceTimersByTimeAsync(INBOX_RESCAN_MS + 3 * INBOX_DEBOUNCE_MS);
    expect(delivered.map((d) => d.name)).toEqual(["retry.md"]);
    expect(mem.filesIn(INBOX)).toEqual([]);
  });

  it("a name already in done/ does not overwrite it: the new file keeps its stem and extension", async () => {
    mem.put(`${INBOX}/${DONE_DIR}/bracket-review__daily.md`, "older summary");
    router().start();
    drop("bracket-review__daily.md", SUMMARY);
    await settle();
    expect(delivered).toHaveLength(1);
    const done = mem.filesIn(`${INBOX}/${DONE_DIR}`);
    expect(done).toHaveLength(2);
    expect(mem.text(`${INBOX}/${DONE_DIR}/bracket-review__daily.md`)).toBe("older summary");
    const other = done.find((n) => n !== "bracket-review__daily.md")!;
    expect(other.startsWith("bracket-review__daily")).toBe(true);
    expect(other.endsWith(".md")).toBe(true);
    expect(mem.text(`${INBOX}/${DONE_DIR}/${other}`)).toBe(SUMMARY);
  });

  it("stop() closes the watch and leaves no timer; nothing is handled after it", async () => {
    const r = router();
    r.start();
    drop("bracket-review__late.md", SUMMARY);
    r.stop();
    expect(mem.watchers.every((w) => w.closed)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(INBOX_RESCAN_MS * 3);
    expect(delivered).toEqual([]);
  });
});

describe("T6 inbox: safety and where it writes", () => {
  it("a summary holding a secret is refused: never delivered, moved to refused/, reported masked", async () => {
    router().start();
    drop("bracket-review__leak.md", `# Summary\n\nThe deploy key is ${skToken} for now.\n`);
    await settle();
    expect(delivered).toEqual([]);
    expect(mem.filesIn(INBOX)).toEqual([]);
    expect(mem.filesIn(`${INBOX}/${REFUSED_DIR}`)).toEqual(["bracket-review__leak.md"]);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].reasons).toContain("api-token");
    expect(flagged[0].masked).not.toContain(skToken);
    expect(flagged[0].masked).toContain("# Summary");
    expect(path.dirname(flagged[0].file)).toBe(`${INBOX}/${REFUSED_DIR}`);
  });

  it("a markdown clip holding a secret is refused the same way", async () => {
    router({ activeSession: () => "s-pump" }).start();
    drop("pin-leak.md", `---\ntype: clip\n---\npassword: ${rnd(14)}`);
    await settle();
    expect(delivered).toEqual([]);
    expect(mem.filesIn(`${INBOX}/${REFUSED_DIR}`)).toEqual(["pin-leak.md"]);
    expect(flagged.map((f) => f.reasons)).toEqual([["password"]]);
  });

  it("every write stays inside the inbox", async () => {
    router({ activeSession: () => "s-pump" }).start();
    drop("bracket-review__ok.md", SUMMARY);
    drop("Gearbox__lost.md", SUMMARY);
    drop("leak.md", `---\nsession: Pump Housing\n---\n${skToken}`);
    drop("snip.png", PNG);
    await settle();
    expect(mem.writes.length).toBeGreaterThan(0);
    for (const w of mem.writes) expect(w === INBOX || w.startsWith(INBOX + "/"), w).toBe(true);
  });
});
