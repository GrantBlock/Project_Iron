// @vitest-environment node
// T6 (Hrongar): Claude Code folder auto-fill and the main-process hand-off service (inbox → host, local port).
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, realpathSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findClaudeCodeFolders } from "./claudeCode";
import { createHandoffService, inboxClip } from "./service";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const tmp = () => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-t6-handoff-")));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

describe("T6 Claude Code project folders", () => {
  it("lists the existing project folders of ~/.claude.json, sorted; [] without one", () => {
    const home = tmp();
    expect(findClaudeCodeFolders({ fs, path, home: () => home })).toEqual([]);
    const a = path.join(home, "work", "a");
    const b = path.join(home, "work", "b");
    mkdirSync(a, { recursive: true });
    mkdirSync(b, { recursive: true });
    writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ projects: { [b]: {}, [a]: {}, [path.join(home, "gone")]: {} } }));
    expect(findClaudeCodeFolders({ fs, path, home: () => home })).toEqual([a, b]);
    writeFileSync(path.join(home, ".claude.json"), "{bad");
    expect(findClaudeCodeFolders({ fs, path, home: () => home })).toEqual([]);
  });
});

describe("T6 hand-off service", () => {
  it("delivers an inbox summary to the host, lists Unsorted files, and answers the local port", async () => {
    const home = tmp();
    const added: { sessionId: string; body: string; source: string }[] = [];
    let unsortedSeen = 0;
    const svc = createHandoffService({
      fs: fs as never,
      path,
      http,
      home: () => home,
      localPort: 0,
      sessions: { list: async () => [{ id: "s-1", name: "Bracket review", slug: "bracket-review", state: "wip" } as never] },
      clips: { add: async () => ({}) as never },
      summaries: { add: async (sessionId, s) => (added.push({ sessionId, body: s.body, source: s.source }), {} as never) },
      sourcePC: () => "pc-1",
      onUnsorted: () => void (unsortedSeen += 1),
    });
    await svc.start();
    cleanups.push(() => svc.stop());
    writeFileSync(path.join(svc.inbox, "Bracket review__sum.md"), "# Done\n");
    writeFileSync(path.join(svc.inbox, "Gearbox__sum.md"), "# Lost\n");
    const deadline = Date.now() + 5000;
    while ((added.length === 0 || unsortedSeen === 0) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    expect(added).toEqual([{ sessionId: "s-1", body: "# Done\n", source: "hook" }]);
    expect(svc.unsorted()).toEqual([{ name: "Gearbox__sum.md", kind: "summary", session: "Gearbox" }]);
  });

  it("an inbox clip goes to the host as a Claude Code clip of one file", () => {
    const c = inboxClip({ kind: "clip", file: "/x/a.png", name: "a.png", session: null, sessionId: "s", type: "image", data: new Uint8Array([1, 2]) }, "pc-1");
    expect(c).toEqual({ type: "image", origin: "claude-code", name: "a.png", sourcePC: "pc-1", files: [{ name: "a.png", data: "AQI=" }] });
  });
});
