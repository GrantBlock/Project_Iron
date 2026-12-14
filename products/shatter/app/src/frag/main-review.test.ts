// @vitest-environment node
// T8b review round 1 (Hrongar, Coder's own tests; Lydia's are main.test.ts): capture names stay unique across restarts, and
// Pin refuses an answer longer than PIN_MAX_CHARS with a plain message.
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createFragMain, PIN_MAX_CHARS } from "./main";

const PNG = new Uint8Array([137, 80, 78, 71]);

function mainWith(existing: string[] = []) {
  const written: string[] = [];
  const addClip = vi.fn(async (_s: string, clip: { name: string }) => ({ id: "c", name: clip.name }));
  const main = createFragMain({
    engine: { status: vi.fn(), ask: vi.fn() } as never,
    capturePage: async () => ({ png: PNG, width: 10, height: 10 }),
    contentSize: () => ({ width: 1000, height: 800 }),
    fs: { mkdirSync: () => undefined, writeFileSync: (p: string) => void written.push(p), existsSync: (p: string) => existing.includes(p) || written.includes(p) },
    path: path.posix,
    userData: () => "/ud",
    now: () => new Date(2026, 11, 12, 10, 15, 0),
    addClip,
    sourcePC: () => "PC-1",
  });
  return { main, written, addClip };
}

const RECT = { x: 0, y: 0, width: 10, height: 10 };
const DIR = "/ud/Frag/Local/captures";

describe("capture names across restarts", () => {
  it("skips a name an earlier run left in the folder, and never overwrites a file", async () => {
    const { main, written } = mainWith([`${DIR}/shatter-20261212-101500.png`, `${DIR}/shatter-20261212-101500-2.png`]);
    expect((await main.capture(RECT)).path).toBe(`${DIR}/shatter-20261212-101500-3.png`);
    expect((await main.capture(RECT)).path).toBe(`${DIR}/shatter-20261212-101500-4.png`);
    expect(written).toEqual([`${DIR}/shatter-20261212-101500-3.png`, `${DIR}/shatter-20261212-101500-4.png`]);
  });
});

describe("Pin's length cap", () => {
  it("pins an answer of exactly the cap, refuses one longer with a plain message, and adds nothing", async () => {
    const { main, addClip } = mainWith();
    await main.pin({ sessionId: "s", text: "a".repeat(PIN_MAX_CHARS) });
    expect(addClip).toHaveBeenCalledTimes(1);
    await expect(main.pin({ sessionId: "s", text: "a".repeat(PIN_MAX_CHARS + 1) })).rejects.toThrow(/pin that answer: it is longer than 20,000 characters/);
    expect(addClip).toHaveBeenCalledTimes(1);
  });
});
