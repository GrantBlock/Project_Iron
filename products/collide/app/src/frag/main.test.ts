// @vitest-environment node
// T8a (Lydia, written before the code): the main-process side of Collide's Frag adapter. Every dependency is passed in (like
// src/native/*.ts); nothing here opens a window or runs a real `claude`.
//
// ===================== THE CONTRACT (for Hrongar) =====================
// src/frag/main.ts (bundled into dist-electron/native.cjs: add `export { createFragEngine, createFragMain, registerFragIpc, FRAG_CHANNELS } from "../frag/main";`
// to src/native/index.ts). It imports createEngine and the engine types from packages/frag.
//
//   export const FRAG_CHANNELS = { capture: "frag:capture", ask: "frag:ask", status: "frag:status" } as const;
//
//   export function createFragEngine(deps: {
//     env: Record<string, string | undefined>;  isPackaged: boolean;  userData: () => string;
//     spawn: EngineDeps["spawn"];  fetch: EngineDeps["fetch"];  timers: EngineDeps["timers"];
//     path: EngineDeps["path"] & { join(...p: string[]): string };
//     settings?: EngineDeps["settings"];     // default () => ({ nettingHost: "", claudePath: "" })  (A: Collide has no Frag settings in Run 1)
//     realpath?, stat?, platform?, killTree?, now?                                  // passed on to createEngine
//   }): Engine
//     = createEngine with capturesDir = <userData>/Frag/Local/captures (A, ISSUES "Frag/Local/captures/" in Collide's user data) and the
//     given env and isPackaged, so FRAG_CLAUDE_BIN is honoured only when not packaged, exactly as in the Frag app.
//
//   export function createFragMain(deps: {
//     engine: Engine;
//     /** Collide's editor window: webContents.capturePage(rect) -> { png: image.toPNG(), width, height }; null when the window is gone or hidden. */
//     capturePage: (rect: Rect) => Promise<{ png: Uint8Array; width: number; height: number } | null>;
//     /** The editor window's content size in CSS px (win.getContentSize()), or null when there is no window. */
//     contentSize: () => { width: number; height: number } | null;
//     fs: { mkdirSync(p: string, o: { recursive: true }): unknown; writeFileSync(p: string, data: Uint8Array): void };
//     path: { join(...p: string[]): string };
//     userData: () => string;  now: () => Date;
//   }): { capture(rect: unknown): Promise<{ path: string; dataUrl: string; width: number; height: number }>; ask(req: unknown): Promise<Answer>; status(): Promise<EngineStatus> }
//
//   capture(rect): the rect comes from the page, so it is checked: an object with finite numbers x, y >= 0 and width, height > 0, each
//     side at most 8192, and inside the window's content (x + width <= content width + 1, y + height <= content height + 1) else Error
//     with a message containing "viewing area" and nothing is captured. capturePage is called with exactly that rect; a null result ->
//     Error containing "viewing area". The PNG is written (mkdirSync recursive first) to
//     <userData>/Frag/Local/captures/collide-YYYYMMDD-HHMMSS.png (local time from now(); a second capture in the same second gets
//     "-2", "-3", ...), and the result is { path, dataUrl: "data:image/png;base64,<the PNG>", width, height } of the captured image.
//     Only this window is ever captured: no desktopCapturer, no other window.
//   ask(req) / status(): straight to engine.ask / engine.status (the engine checks the prompt and that imagePath is inside the captures folder).
//
//   export function registerFragIpc(deps: { ipcMain: { handle(channel: string, fn: (event: { senderFrame?: { url: string } | null }, ...args: unknown[]) => unknown): void };
//     isTrusted: (url: string) => boolean; main: Pick<FragMain, "capture" | "ask" | "status"> }): string[]
//     registers the three FRAG_CHANNELS and returns them. Each handler answers { ok: true, value } or { ok: false, error: <message> }
//     (the shape of Collide's other channels), and answers { ok: false, error } WITHOUT calling `main` when the sender's frame url is not
//     trusted (any other page of the app: the overlay is trusted too, it is Collide's own page).
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createFragEngine, createFragMain, FRAG_CHANNELS, registerFragIpc } from "./main";

const UD = "/ud";
const CAPTURES = "/ud/Frag/Local/captures";
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const RECORDED = { answer: "Fake Claude: the shot shows the Frag window.", seen: ["the Frag window"], assumed: ["a test run"] };
const claudeResult = (text: string) => JSON.stringify({ type: "result", subtype: "success", is_error: false, result: text, session_id: "s" });

interface Call {
  command: string;
  args: string[];
  cwd: string;
  stdin: string;
}

/** A fake spawn: `auth status` signs in, `-p` answers RECORDED. */
function fakeSpawn(calls: Call[], signedIn = true) {
  return ((command: string, args: string[], options: { cwd: string }) => {
    const call: Call = { command, args, cwd: options.cwd, stdin: "" };
    calls.push(call);
    const cb: { out?: (s: string) => void; exit?: (c: number | null) => void } = {};
    setTimeout(() => {
      if (args[0] === "auth") return cb.exit?.(signedIn ? 0 : 1);
      cb.out?.(claudeResult(JSON.stringify(RECORDED)));
      cb.exit?.(0);
    }, 2);
    return {
      writeStdin: (t: string) => void (call.stdin += t),
      closeStdin: () => undefined,
      onStdout: (f: (s: string) => void) => void (cb.out = f),
      onStderr: () => undefined,
      onExit: (f: (c: number | null) => void) => void (cb.exit = f),
      onError: () => undefined,
      kill: () => undefined,
    };
  }) as unknown as Parameters<typeof createFragEngine>[0]["spawn"];
}

function engineWith(over: { env?: Record<string, string | undefined>; isPackaged?: boolean; signedIn?: boolean } = {}) {
  const calls: Call[] = [];
  const engine = createFragEngine({
    env: over.env ?? {},
    isPackaged: over.isPackaged ?? false,
    userData: () => UD,
    spawn: fakeSpawn(calls, over.signedIn),
    fetch: async () => {
      throw new Error("no network in this test");
    },
    timers: { setTimeout: () => 0, clearTimeout: () => undefined },
    path: { ...path.posix, join: path.posix.join },
  });
  return { engine, calls };
}

describe("createFragEngine: the shared engine in Collide's main process", () => {
  it("asks through Claude Code with the captures folder as its working folder; the answer is the recorded one", async () => {
    const { engine, calls } = engineWith();
    expect((await engine.status()).route).toBe("claude");
    const answer = await engine.ask({ prompt: "What is this?", imagePath: `${CAPTURES}/collide-20261212-101500.png` });
    expect(answer).toEqual(RECORDED);
    const ask = calls.find((c) => c.args.includes("-p"))!;
    expect(ask.cwd).toBe(CAPTURES);
    expect(ask.args).toEqual(expect.arrayContaining(["--output-format", "json", "--allowedTools", "Read"]));
    expect(ask.stdin).toContain("What is this?");
    expect(ask.stdin).toContain("collide-20261212-101500.png");
  });

  it("FRAG_CLAUDE_BIN is honoured only when Collide is not packaged", async () => {
    const env = { FRAG_CLAUDE_BIN: "/fixtures/fake-claude.mjs" };
    const dev = engineWith({ env, isPackaged: false });
    await dev.engine.status();
    expect(dev.calls[0].command).toBe("/fixtures/fake-claude.mjs");
    const packaged = engineWith({ env, isPackaged: true });
    await packaged.engine.status();
    expect(packaged.calls[0].command).toBe("claude");
  });

  it("refuses a picture outside Frag/Local/captures (the engine's rule holds here too), and spawns nothing for it", async () => {
    const { engine, calls } = engineWith();
    await expect(engine.ask({ prompt: "x", imagePath: "/etc/passwd" })).rejects.toThrow(/captures folder/);
    await expect(engine.ask({ prompt: "x", imagePath: `${CAPTURES}/../secret.png` })).rejects.toThrow(/captures folder/);
    expect(calls.filter((c) => c.args.includes("-p"))).toHaveLength(0);
  });

  it("signed out and no Netting host: AI is off", async () => {
    const { engine } = engineWith({ signedIn: false });
    expect((await engine.status()).route).toBe("off");
  });
});

function mainWith(over: { size?: { width: number; height: number } | null; page?: { png: Uint8Array; width: number; height: number } | null; now?: Date } = {}) {
  const written: { path: string; data: Uint8Array }[] = [];
  const made: string[] = [];
  const capturePage = vi.fn(async () => (over.page === undefined ? { png: PNG, width: 800, height: 560 } : over.page));
  const engine = { status: vi.fn(async () => ({ route: "claude" as const, detail: "Claude Code (claude)" })), ask: vi.fn(async () => RECORDED) };
  const main = createFragMain({
    engine,
    capturePage,
    contentSize: () => (over.size === undefined ? { width: 1280, height: 800 } : over.size),
    fs: { mkdirSync: (p: string) => void made.push(p), writeFileSync: (p: string, data: Uint8Array) => void written.push({ path: p, data }) },
    path: path.posix,
    userData: () => UD,
    now: () => over.now ?? new Date(2026, 11, 12, 10, 15, 0),
  });
  return { main, capturePage, engine, written, made };
}

const AREA = { x: 240, y: 0, width: 800, height: 560 };

describe("createFragMain: capture", () => {
  it("captures exactly the rect from Collide's own window and saves the PNG in Frag/Local/captures", async () => {
    const { main, capturePage, written, made } = mainWith();
    const shot = await main.capture(AREA);
    expect(capturePage).toHaveBeenCalledTimes(1);
    expect(capturePage).toHaveBeenCalledWith(AREA);
    expect(made).toContain(CAPTURES);
    expect(written).toHaveLength(1);
    expect(written[0].path).toBe(`${CAPTURES}/collide-20261212-101500.png`);
    expect(written[0].data).toBe(PNG);
    expect(shot).toEqual({ path: written[0].path, dataUrl: `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`, width: 800, height: 560 });
  });

  it("two captures in the same second get different files", async () => {
    const { main, written } = mainWith();
    const a = await main.capture(AREA);
    const b = await main.capture(AREA);
    expect(a.path).not.toBe(b.path);
    expect(b.path).toBe(`${CAPTURES}/collide-20261212-101500-2.png`);
    expect(written.map((w) => w.path)).toEqual([a.path, b.path]);
  });

  it.each([
    ["not an object", "rect"],
    ["null", null],
    ["a missing side", { x: 0, y: 0, width: 10 }],
    ["NaN", { x: Number.NaN, y: 0, width: 10, height: 10 }],
    ["a string number", { x: "0", y: 0, width: 10, height: 10 }],
    ["zero width", { x: 0, y: 0, width: 0, height: 10 }],
    ["negative x", { x: -5, y: 0, width: 10, height: 10 }],
    ["wider than the window", { x: 0, y: 0, width: 1300, height: 100 }],
    ["past the bottom", { x: 0, y: 700, width: 100, height: 200 }],
    ["huge", { x: 0, y: 0, width: 9000, height: 9000 }],
  ])("refuses %s and captures nothing", async (_name, rect) => {
    const { main, capturePage, written } = mainWith();
    await expect(main.capture(rect)).rejects.toThrow(/viewing area/);
    expect(capturePage).not.toHaveBeenCalled();
    expect(written).toHaveLength(0);
  });

  it("a rect that touches the window's edge (+1 px tolerance) is fine", async () => {
    const { main, capturePage } = mainWith();
    await main.capture({ x: 240, y: 0, width: 1041, height: 801 });
    expect(capturePage).toHaveBeenCalledTimes(1);
  });

  it("no window, or a window that gave no picture: a plain error, nothing written", async () => {
    const noWindow = mainWith({ size: null });
    await expect(noWindow.main.capture(AREA)).rejects.toThrow(/viewing area/);
    const noPicture = mainWith({ page: null });
    await expect(noPicture.main.capture(AREA)).rejects.toThrow(/viewing area/);
    expect(noWindow.written).toHaveLength(0);
    expect(noPicture.written).toHaveLength(0);
  });
});

describe("createFragMain: ask and status go to the engine", () => {
  it("passes the request through and returns the engine's answer", async () => {
    const { main, engine } = mainWith();
    const req = { prompt: "Q", imagePath: `${CAPTURES}/collide-1.png` };
    expect(await main.ask(req)).toEqual(RECORDED);
    expect(engine.ask).toHaveBeenCalledWith(req);
    expect(await main.status()).toEqual({ route: "claude", detail: "Claude Code (claude)" });
  });
});

describe("registerFragIpc", () => {
  function ipc(trusted: boolean) {
    const handlers = new Map<string, (event: { senderFrame?: { url: string } | null }, ...args: unknown[]) => unknown>();
    const main = { capture: vi.fn(async (r: unknown) => ({ path: "/p.png", dataUrl: "d", width: 1, height: 1, r })), ask: vi.fn(async () => RECORDED), status: vi.fn(async () => ({ route: "off" as const, detail: "x" })) };
    const channels = registerFragIpc({ ipcMain: { handle: (c, f) => void handlers.set(c, f) }, isTrusted: (url) => trusted && url === "collide://app/", main });
    return { handlers, main, channels };
  }
  const from = { senderFrame: { url: "collide://app/" } };

  it("registers exactly the three channels", () => {
    expect(FRAG_CHANNELS).toEqual({ capture: "frag:capture", ask: "frag:ask", status: "frag:status" });
    const { channels, handlers } = ipc(true);
    expect([...channels].sort()).toEqual(["frag:ask", "frag:capture", "frag:status"]);
    expect([...handlers.keys()].sort()).toEqual(["frag:ask", "frag:capture", "frag:status"]);
  });

  it("answers { ok: true, value } and passes the arguments on", async () => {
    const { handlers, main } = ipc(true);
    expect(await handlers.get("frag:ask")!(from, { prompt: "Q" })).toEqual({ ok: true, value: RECORDED });
    expect(main.ask).toHaveBeenCalledWith({ prompt: "Q" });
    const cap = (await handlers.get("frag:capture")!(from, AREA)) as { ok: boolean };
    expect(cap.ok).toBe(true);
    expect(main.capture).toHaveBeenCalledWith(AREA);
    expect(await handlers.get("frag:status")!(from)).toEqual({ ok: true, value: { route: "off", detail: "x" } });
  });

  it("answers { ok: false, error } with the error's own message", async () => {
    const { handlers, main } = ipc(true);
    main.capture.mockRejectedValueOnce(new Error("Frag could not capture Collide's viewing area."));
    expect(await handlers.get("frag:capture")!(from, AREA)).toEqual({ ok: false, error: "Frag could not capture Collide's viewing area." });
  });

  it("refuses a sender that is not one of Collide's own pages, without calling main", async () => {
    const { handlers, main } = ipc(true);
    for (const event of [{ senderFrame: { url: "https://evil.example/" } }, { senderFrame: null }, {}]) {
      for (const channel of ["frag:capture", "frag:ask", "frag:status"]) {
        const reply = (await handlers.get(channel)!(event, AREA)) as { ok: boolean; error?: string };
        expect(reply.ok).toBe(false);
        expect(typeof reply.error).toBe("string");
      }
    }
    expect(main.capture).not.toHaveBeenCalled();
    expect(main.ask).not.toHaveBeenCalled();
    expect(main.status).not.toHaveBeenCalled();
  });
});
