// @vitest-environment node
// T5 acceptance (Lydia, written before the code): automatic clipboard capture on this PC (D6, D7, D29, improvement 9,
// success criterion 2). Everything Windows- or Electron-specific is an adapter passed in; the tests use fakes and a
// hand-driven timer (RUN.md: no Windows in the cloud; TESTER-NOTES lists the Windows checks).
//
// What the app must provide, exported from `src/native/clipboard/index.ts` (this file, history.test.ts,
// markdown.test.ts and peer.test.ts pin the whole module):
//   POLL_MS = 500                                         (A, SPEC "Adapters")
//   ClipboardSnapshot = {                                 what the clipboard holds right now
//     text: string;                                       "" when absent
//     html: string;                                       "" when absent
//     image: Uint8Array | null;                           PNG bytes, null when absent
//     files: { path: string; size: number }[];            copied files (Explorer), [] when none
//   }
//   LocalClip = {                                         one entry of this PC's local clip history (Copies)
//     id: string;                                         [A-Za-z0-9_-]{1,128}, unique
//     sessionId: string;                                  the session in front when the copy was seen
//     type: "text" | "markdown" | "image" | "file";
//     origin: "claude-app" | "chatgpt-app" | "claude-code" | "other-app";   originFor(foreground) (markdown.test.ts)
//     name: string;                                       text/markdown: the first non-empty line with leading Markdown
//                                                         markers ("#", ">", "-", "*", "1.") and spaces stripped, at
//                                                         most 80 characters; image: "image.png"; file: its base name
//     preview: string;                                    text/markdown: the first 200 characters of `text`; else ""
//     text: string | null;                                text/markdown: the content (masked when flagged); else null
//     files: { name: string; size: number }[];            text: [{ "clip.txt", bytes }]; markdown: [{ "clip.md", bytes }];
//                                                         image: [{ "image.png", bytes }]; file: [{ base name, size }]
//     size: number;                                       bytes counted toward the storage limit: UTF-8 bytes of text,
//                                                         PNG bytes; 0 for a file (kept by reference, A)
//     sourcePC: string; createdAt: string (ISO 8601 of now()); scope: "local";
//     flagged: boolean; reasons: string[];                classify() (src/native/safety.ts): flagged → text masked
//   }
//   HistoryEntry = { clip: LocalClip; data: Uint8Array | null; path: string | null }
//     data: the UTF-8 bytes of `text` (masked when flagged) or the PNG; null for a file. path: a file clip's path.
//   createClipboardCapture(opts: {
//     clipboard: { read(): ClipboardSnapshot };           Electron clipboard + a file-list adapter
//     foreground: { current(): ForegroundApp | null };    the foreground window's process name and title
//     privacy: { isPrivate(): boolean };                  Windows "ExcludeClipboardContentFromMonitorProcessing" on
//                                                         the current clipboard content (password managers set it)
//     timers: { setInterval(fn: () => void, ms: number): unknown; clearInterval(handle: unknown): void };
//     now: () => number;
//     sessionId: () => string | null;                     the session tab in front; null: the copy is not kept (A)
//     sourcePC: string;                                   this PC's node name
//     history: ClipHistory;                               history.test.ts
//     onClip?: (clip: LocalClip) => void;                 called after the clip is in the history
//   }): { start(): void; stop(): void; poll(): void }
//     start(): reads the clipboard once as the baseline (content already there is NOT captured, A) and calls
//              setInterval(poll, POLL_MS) once. stop(): clearInterval with that handle. poll(): one check (the timer's fn).
//     New content only: a poll whose snapshot equals the last one seen (text, html, image bytes, file paths) adds
//       nothing, whatever app is in front. Copy A, copy B, copy A again → three clips.
//     Richest format kept (D6, D29): files (one "file" clip per copied file, in order) > HTML (type "markdown",
//       text = htmlToMarkdown(html)) > text > image (only when there is no text, A). Plain text with no HTML is type
//       "markdown" verbatim when the origin is claude-app, chatgpt-app or claude-code (A: their copy buttons put the
//       Markdown source in plain text; success criterion 2), else type "text". Whitespace-only text adds nothing.
//     Safety (improvement 9): privacy.isPrivate() true when new content is seen → nothing kept, and that content
//       stays "seen" (never captured later). Text that classify() flags is kept masked: flagged true, reasons set,
//       the secret is in none of text, preview, name or data.
//     Shatter's own copies (foreground name "Shatter" or "Shatter.exe", any case) are not captured (A).
//     A clipboard read that throws is skipped; polling goes on.
import { describe, expect, it } from "vitest";
import { classify } from "../safety";
import { POLL_MS, createClipHistory, createClipboardCapture, type ClipboardSnapshot, type ForegroundApp, type LocalClip } from "./index";

const rnd = (n: number, alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789") =>
  Array.from({ length: n }, (_, i) => alphabet[(i * 7 + 3) % alphabet.length]).join("");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
const empty = (): ClipboardSnapshot => ({ text: "", html: "", image: null, files: [] });
const T0 = Date.UTC(2026, 11, 11, 12, 0, 0);

function rig(opts: { session?: string | null; start?: Partial<ClipboardSnapshot> } = {}) {
  let snap: ClipboardSnapshot = { ...empty(), ...opts.start };
  let app: ForegroundApp | null = { name: "notepad.exe", title: "Untitled - Notepad" };
  let priv = false;
  let session: string | null = opts.session === undefined ? "s-1" : opts.session;
  let t = T0;
  let reads = 0;
  let failRead = false;
  const intervals: { fn: () => void; ms: number; handle: object; cleared: boolean }[] = [];
  const added: LocalClip[] = [];
  const history = createClipHistory();
  const capture = createClipboardCapture({
    clipboard: {
      read: () => {
        reads += 1;
        if (failRead) throw new Error("clipboard busy");
        return snap;
      },
    },
    foreground: { current: () => app },
    privacy: { isPrivate: () => priv },
    timers: {
      setInterval: (fn, ms) => {
        const handle = {};
        intervals.push({ fn, ms, handle, cleared: false });
        return handle;
      },
      clearInterval: (h) => {
        for (const i of intervals) if (i.handle === h) i.cleared = true;
      },
    },
    now: () => t,
    sessionId: () => session,
    sourcePC: "pc-2",
    history,
    onClip: (c) => void added.push(c),
  });
  const r = {
    capture,
    history,
    added,
    intervals,
    reads: () => reads,
    /** Put something on the clipboard from `from`, then let the timer fire once. */
    copy(s: Partial<ClipboardSnapshot>, from: ForegroundApp | null = app) {
      snap = { ...empty(), ...s };
      app = from;
      t += 1000;
      r.tick();
    },
    tick() {
      const live = intervals.filter((i) => !i.cleared);
      expect(live).toHaveLength(1);
      live[0].fn();
    },
    set: {
      private: (v: boolean) => void (priv = v),
      session: (v: string | null) => void (session = v),
      failRead: (v: boolean) => void (failRead = v),
    },
    list: (s = "s-1") => history.list(s),
  };
  return r;
}

const claude: ForegroundApp = { name: "Claude.exe", title: "Claude" };
const chatgpt: ForegroundApp = { name: "ChatGPT.exe", title: "ChatGPT" };
const terminal: ForegroundApp = { name: "WindowsTerminal.exe", title: "Claude Code" };
const notepad: ForegroundApp = { name: "notepad.exe", title: "notes - Notepad" };
const browser: ForegroundApp = { name: "chrome.exe", title: "Docs - Google Chrome" };

describe("T5 capture: polling", () => {
  it(`start() takes a baseline and polls every ${POLL_MS} ms; stop() clears the timer`, () => {
    expect(POLL_MS).toBe(500);
    const r = rig({ start: { text: "already there before Shatter started" } });
    r.capture.start();
    expect(r.intervals).toHaveLength(1);
    expect(r.intervals[0].ms).toBe(500);
    expect(r.reads()).toBeGreaterThanOrEqual(1);
    r.tick();
    expect(r.added).toEqual([]);
    expect(r.list()).toEqual([]);
    r.capture.stop();
    expect(r.intervals[0].cleared).toBe(true);
  });

  it("keeps only new content: the same clipboard twice is one clip; A, B, A again is three", () => {
    const r = rig();
    r.capture.start();
    r.copy({ text: "first copy" }, notepad);
    r.tick();
    r.tick();
    r.copy({ text: "first copy" }, browser); // same content from another app: not new
    expect(r.list().map((c) => c.text)).toEqual(["first copy"]);
    r.copy({ text: "second copy" }, notepad);
    r.copy({ text: "first copy" }, notepad);
    expect(r.list().map((c) => c.text)).toEqual(["first copy", "second copy", "first copy"]);
    expect(r.added.map((c) => c.text)).toEqual(["first copy", "second copy", "first copy"]);
  });

  it("a clipboard read that throws is skipped and polling goes on", () => {
    const r = rig();
    r.capture.start();
    r.set.failRead(true);
    expect(() => r.tick()).not.toThrow();
    r.set.failRead(false);
    r.copy({ text: "after the error" }, notepad);
    expect(r.list().map((c) => c.text)).toEqual(["after the error"]);
  });

  it("whitespace-only text and an empty clipboard add nothing", () => {
    const r = rig();
    r.capture.start();
    r.copy({ text: "   \n\t " }, notepad);
    r.copy({}, notepad);
    expect(r.list()).toEqual([]);
  });

  it("with no session in front the copy is not kept; it goes to the session in front", () => {
    const r = rig({ session: null });
    r.capture.start();
    r.copy({ text: "nowhere" }, notepad);
    expect(r.added).toEqual([]);
    r.set.session("s-2");
    r.copy({ text: "to s-2" }, notepad);
    expect(r.list("s-2").map((c) => c.text)).toEqual(["to s-2"]);
    expect(r.list("s-1")).toEqual([]);
  });

  it("Shatter's own copies are not captured", () => {
    const r = rig();
    r.capture.start();
    r.copy({ text: "copied with Shatter's Copy button" }, { name: "Shatter.exe", title: "Shatter" });
    r.copy({ text: "again" }, { name: "shatter", title: "Shatter" });
    expect(r.list()).toEqual([]);
  });
});

describe("T5 capture: the clip it keeps", () => {
  it("a Claude app reply copied as HTML is kept as Markdown, tagged claude-app, with every field", () => {
    const r = rig();
    r.capture.start();
    r.copy({ text: "Bracket review\nThe bracket needs a 3 mm fillet.", html: "<h2>Bracket review</h2><p>The bracket needs a <strong>3 mm</strong> fillet.</p>" }, claude);
    const [c] = r.list();
    const text = "## Bracket review\n\nThe bracket needs a **3 mm** fillet.";
    expect(c).toEqual({
      id: expect.stringMatching(/^[A-Za-z0-9_-]{1,128}$/),
      sessionId: "s-1",
      type: "markdown",
      origin: "claude-app",
      name: "Bracket review",
      preview: text,
      text,
      files: [{ name: "clip.md", size: Buffer.byteLength(text) }],
      size: Buffer.byteLength(text),
      sourcePC: "pc-2",
      createdAt: new Date(T0 + 1000).toISOString(),
      scope: "local",
      flagged: false,
      reasons: [],
    });
    const e = r.history.get(c.id)!;
    expect(Buffer.from(e.data!).toString("utf8")).toBe(text);
    expect(e.path).toBeNull();
    expect(r.added).toEqual([c]);
  });

  it("plain text from the ChatGPT app and Claude Code is kept as Markdown verbatim; from other apps as text", () => {
    const r = rig();
    r.capture.start();
    const md = "# Plan\n\n- step one\n- step **two**";
    r.copy({ text: md }, chatgpt);
    r.copy({ text: md + "\n- three" }, terminal);
    r.copy({ text: "just a line from Notepad" }, notepad);
    const [other, code, gpt] = r.list();
    expect(gpt).toMatchObject({ type: "markdown", origin: "chatgpt-app", text: md, name: "Plan", files: [{ name: "clip.md", size: Buffer.byteLength(md) }] });
    expect(code).toMatchObject({ type: "markdown", origin: "claude-code", text: md + "\n- three", name: "Plan" });
    expect(other).toMatchObject({ type: "text", origin: "other-app", text: "just a line from Notepad", name: "just a line from Notepad", files: [{ name: "clip.txt", size: 24 }], size: 24 });
  });

  it("HTML from any app becomes Markdown; name and preview are cut to 80 and 200 characters", () => {
    const r = rig();
    r.capture.start();
    const long = "Word ".repeat(100).trim();
    r.copy({ text: long, html: `<p>${long}</p>` }, browser);
    const [c] = r.list();
    expect(c.type).toBe("markdown");
    expect(c.origin).toBe("other-app");
    expect(c.text).toBe(long);
    expect(c.name.length).toBeLessThanOrEqual(80);
    expect(long.startsWith(c.name.replace(/\u2026$/, "").trimEnd())).toBe(true);
    expect(c.preview).toBe(long.slice(0, 200));
  });

  it("an image with no text is kept as image.png with its bytes", () => {
    const r = rig();
    r.capture.start();
    r.copy({ image: PNG }, browser);
    const [c] = r.list();
    expect(c).toMatchObject({ type: "image", origin: "other-app", name: "image.png", preview: "", text: null, files: [{ name: "image.png", size: PNG.length }], size: PNG.length, flagged: false });
    expect(Buffer.compare(Buffer.from(r.history.get(c.id)!.data!), Buffer.from(PNG))).toBe(0);
  });

  it("an image that comes with text keeps the text (A)", () => {
    const r = rig();
    r.capture.start();
    r.copy({ image: PNG, text: "caption text" }, notepad);
    expect(r.list().map((c) => [c.type, c.text])).toEqual([["text", "caption text"]]);
  });

  it("copied files: one file clip per file, by reference, files win over text", () => {
    const r = rig();
    r.capture.start();
    r.copy(
      {
        text: "drawing.dxf",
        files: [
          { path: "C:\\Users\\Example\\Desktop\\drawing.dxf", size: 52_000 },
          { path: "/home/example/specs/spec sheet.pdf", size: 1_200_000 },
        ],
      },
      { name: "explorer.exe", title: "Desktop" },
    );
    const list = r.list();
    expect(list).toHaveLength(2);
    const byName = Object.fromEntries(list.map((c) => [c.name, c]));
    expect(byName["drawing.dxf"]).toMatchObject({ type: "file", origin: "other-app", preview: "", text: null, files: [{ name: "drawing.dxf", size: 52_000 }], size: 0 });
    expect(byName["spec sheet.pdf"]).toMatchObject({ type: "file", files: [{ name: "spec sheet.pdf", size: 1_200_000 }], size: 0 });
    expect(r.history.get(byName["drawing.dxf"].id)).toMatchObject({ data: null, path: "C:\\Users\\Example\\Desktop\\drawing.dxf" });
    expect(r.history.get(byName["spec sheet.pdf"].id)).toMatchObject({ data: null, path: "/home/example/specs/spec sheet.pdf" });
    // In copy order: the newest first, so the second file is on top.
    expect(list.map((c) => c.name)).toEqual(["spec sheet.pdf", "drawing.dxf"]);
  });

  it("ids are unique", () => {
    const r = rig();
    r.capture.start();
    for (let i = 0; i < 8; i++) r.copy({ text: `copy ${i}` }, notepad);
    const ids = r.list().map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("T5 capture: safety filter (improvement 9)", () => {
  it("skips a clip Windows marks private, and never captures that content later", () => {
    const r = rig();
    r.capture.start();
    r.set.private(true);
    r.copy({ text: "from the password manager" }, { name: "1Password.exe", title: "1Password" });
    expect(r.list()).toEqual([]);
    expect(r.added).toEqual([]);
    r.set.private(false);
    r.tick();
    r.tick();
    expect(r.list()).toEqual([]);
    r.copy({ text: "an ordinary copy" }, notepad);
    expect(r.list().map((c) => c.text)).toEqual(["an ordinary copy"]);
  });

  it("masks and flags a secret-looking clip: the secret is nowhere in the history", () => {
    const r = rig();
    r.capture.start();
    const token = "sk-" + "proj-" + rnd(40);
    const text = `Use this key\n\nOPENAI_KEY=${token}\n\nthen restart.`;
    r.copy({ text }, terminal);
    const [c] = r.list();
    const masked = classify(text).masked;
    expect(c).toMatchObject({ type: "markdown", origin: "claude-code", flagged: true, text: masked });
    expect(c.reasons).toContain("api-token");
    const entry = r.history.get(c.id)!;
    const everything = JSON.stringify(c) + Buffer.from(entry.data!).toString("utf8") + JSON.stringify(r.added);
    expect(everything).not.toContain(token);
    expect(everything).not.toContain(token.slice(6, 30));
  });

  it("a secret in copied HTML is masked after the Markdown conversion", () => {
    const r = rig();
    r.capture.start();
    const token = "gh" + "p_" + rnd(36);
    r.copy({ text: token, html: `<p>token: <code>${token}</code></p>` }, claude);
    const [c] = r.list();
    expect(c.flagged).toBe(true);
    expect(c.type).toBe("markdown");
    expect(JSON.stringify(c)).not.toContain(token);
  });

  it("an ordinary clip is not flagged", () => {
    const r = rig();
    r.capture.start();
    r.copy({ text: "Remember to rotate the password monthly." }, notepad);
    expect(r.list()[0]).toMatchObject({ flagged: false, reasons: [] });
  });
});
