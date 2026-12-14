// @vitest-environment node
// T5 (Hrongar): the main-process clipboard service with fakes: capture into Copies for the session in front, Pin
// moves a copy to Clipboard (A), Ctrl+Shift+P pins the newest, a pull lands in Copies, the limits file.
import { mkdtempSync, rmSync } from "node:fs";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Clip, NewClip } from "../clip";
import { LIMITS_FILE, createClipboardService } from "./service";
import type { ClipboardSnapshot } from "./types";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function rig() {
  const dir = mkdtempSync(path.join(tmpdir(), "shatter-t5-svc-"));
  dirs.push(dir);
  let snap: ClipboardSnapshot = { text: "", html: "", image: null, files: [] };
  let tick: () => void = () => undefined;
  const added: { sessionId: string; body: NewClip }[] = [];
  let changes = 0;
  const svc = createClipboardService({
    clipboard: { read: () => snap },
    foreground: { current: () => ({ name: "Claude.exe", title: "Claude" }) },
    privacy: { isPrivate: () => false },
    timers: { setInterval: (fn) => ((tick = fn), 1), clearInterval: () => undefined },
    fs,
    path,
    userData: () => dir,
    tempDir: () => dir,
    clips: {
      add: async (sessionId, body) => {
        added.push({ sessionId, body });
        return { id: `host-${added.length}`, sessionId } as Clip;
      },
      list: async () => [],
      remove: async () => undefined,
      file: async () => new Uint8Array(),
      peers: async () => ["pc-3"],
      peerClips: async () => [],
      pull: async (sessionId, pc, clipId) => ({
        clip: { id: clipId, sessionId, type: "markdown", origin: "chatgpt-app", name: "Run notes", preview: "## Run notes", sourcePC: pc, createdAt: new Date().toISOString(), size: 12, files: [{ name: "clip.md", size: 12 }] },
        text: "## Run notes",
        files: [{ name: "clip.md", data: new TextEncoder().encode("## Run notes") }],
      }),
    },
    sourcePC: () => "pc-2",
    onChanged: () => void (changes += 1),
  });
  return { svc, dir, added, changes: () => changes, copy: (text: string) => ((snap = { ...snap, text }), tick()) };
}

describe("T5 clipboard service", () => {
  it("captures into the session in front; Pin moves the copy to Clipboard; Ctrl+Shift+P pins the newest", async () => {
    const r = rig();
    r.svc.start();
    r.copy("before any session");
    r.svc.setActive("s-1");
    r.copy("## First");
    r.copy("## Second");
    expect(r.svc.copies("s-1").map((c) => c.name)).toEqual(["Second", "First"]);
    expect(r.changes()).toBe(2);
    const first = r.svc.copies("s-1")[1];
    await r.svc.pin(first.id);
    expect(r.added[0]).toMatchObject({ sessionId: "s-1", body: { type: "markdown", origin: "claude-app", name: "First", sourcePC: "pc-2" } });
    expect(r.svc.copies("s-1").map((c) => c.name)).toEqual(["Second"]);
    expect(await r.svc.pinLatest()).toMatchObject({ id: "host-2" });
    expect(r.svc.copies("s-1")).toEqual([]);
    expect(await r.svc.pinLatest()).toBeNull();
    // Pinned copies stay in the history for the other PCs' pulls.
    expect(await r.svc.answer({ requestId: "q", kind: "list", sessionId: "s-1" })).toMatchObject({ ok: true, clips: [{ name: "Second" }, { name: "First" }] });
  });

  it("a pull lands in Copies with the PC it came from", async () => {
    const r = rig();
    const c = await r.svc.pull("s-1", "pc-3", "x1");
    expect(c).toMatchObject({ sessionId: "s-1", type: "markdown", origin: "chatgpt-app", name: "Run notes", sourcePC: "pc-3", text: "## Run notes", scope: "local", flagged: false });
    expect(r.svc.copies("s-1").map((x) => x.id)).toEqual([c.id]);
  });

  it("keeps the clip limits in clipboard.json and applies them at once", () => {
    const r = rig();
    expect(r.svc.limits()).toEqual({ clipCount: 10, storageLimitMB: 250 });
    r.svc.start();
    r.svc.setActive("s-1");
    for (let i = 0; i < 8; i++) r.copy(`copy ${i}`);
    expect(r.svc.setLimits({ clipCount: 5, storageLimitMB: 100 })).toEqual({ clipCount: 5, storageLimitMB: 100 });
    expect(r.svc.copies("s-1")).toHaveLength(5);
    expect(JSON.parse(fs.readFileSync(path.join(r.dir, LIMITS_FILE), "utf8"))).toEqual({ clipCount: 5, storageLimitMB: 100 });
    expect(r.svc.setLimits({ clipCount: 99, storageLimitMB: -1 })).toEqual({ clipCount: 15, storageLimitMB: 250 });
  });
});
