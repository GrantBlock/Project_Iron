// @vitest-environment node
// T8b (Lydia, written before the code): the main-process side of Shatter's Frag adapter. Every dependency is passed in (like src/native/*.ts);
// nothing here opens a window or runs a real `claude`. Pattern: Collide's src/frag/main.test.ts (T8a), plus Pin to Clipboard.
//
// ===================== THE CONTRACT (for Hrongar) =====================
// src/frag/main.ts (bundled into dist-electron/native.cjs: add `export { createFragEngine, createFragMain, registerFragIpc, FRAG_CHANNELS, windowsSpawnPlan } from "../frag/main";`
// to src/native/index.ts). It imports createEngine and the engine types from packages/frag. Exactly Collide's src/frag/main.ts, with these differences:
//
//   export const FRAG_CHANNELS = { capture: "frag:capture", ask: "frag:ask", status: "frag:status", pin: "frag:pin" } as const;
//
//   createFragEngine(deps): same as Collide's: createEngine with capturesDir = <userData>/Frag/Local/captures (Shatter's own user data) and the
//     given env and isPackaged, so FRAG_CLAUDE_BIN is honoured only when Shatter is not packaged; default settings () => ({ nettingHost: "", claudePath: "" }).
//
//   createFragMain(deps): the deps of Collide's createFragMain, with `capturePage` / `contentSize` meaning Shatter's main window (the one window of
//     the app; never a web view's guest, never desktopCapturer), PLUS
//       addClip: (sessionId: string, clip: NewClip) => Promise<{ id: string; name: string }>;   // runtime.clips.add (src/native/runtime.ts ClipsApi): the existing clip API
//       sourcePC: () => string;                                                                    // the PC's name, as main.cjs already has it
//     capture(rect): as Collide's (rect checked against the window; the PNG goes to <userData>/Frag/Local/captures/shatter-YYYYMMDD-HHMMSS.png,
//       "-2", "-3" within the same second; errors contain "viewing area"; result { path, dataUrl, width, height }).
//     pin(req): NEW. req = { sessionId, text } from the page, so it is checked: sessionId a non-empty string, text a string with a non-blank character;
//       else Error whose message contains "Pin" and addClip is not called. Then addClip(sessionId, body) with
//         body = { type: "text", origin: "other-app" (A: the clip origins have no Frag; "Other app" is the nearest), name: "Frag answer: <the first line of the text, cut at 60 chars>" (1-200 chars, no line break),
//                  sourcePC: sourcePC(), files: [{ name: "frag-answer.txt", data: <the text as UTF-8, base64> }] }
//       which must pass Shatter's own NewClipSchema (src/native/clip.ts). Resolves with { id, name } of the stored clip; addClip's failure message passes through.
//       The host's clip-added event then shows the clip in the Clipboard list as for any clip (no renderer code for that).
//     ask(req) / status(): straight to the engine, as in Collide.
//
//   registerFragIpc(deps): as Collide's, with the four channels; { ok: true, value } / { ok: false, error }; a sender whose frame url is not trusted gets an error and `main`
//     is not called (deps.isTrusted is "is it Shatter's own page": a web view's guest is another page).
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { NewClipSchema } from "../native/clip";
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

describe("createFragEngine: the shared engine in Shatter's main process", () => {
  it("asks through Claude Code with the captures folder as its working folder; the answer is the recorded one", async () => {
    const { engine, calls } = engineWith();
    expect((await engine.status()).route).toBe("claude");
    const answer = await engine.ask({ prompt: "What is this?", imagePath: `${CAPTURES}/shatter-20261212-101500.png` });
    expect(answer).toEqual(RECORDED);
    const ask = calls.find((c) => c.args.includes("-p"))!;
    expect(ask.cwd).toBe(CAPTURES);
    expect(ask.args).toEqual(expect.arrayContaining(["--output-format", "json", "--allowedTools", "Read"]));
    expect(ask.stdin).toContain("What is this?");
    expect(ask.stdin).toContain("shatter-20261212-101500.png");
  });

  it("FRAG_CLAUDE_BIN is honoured only when Shatter is not packaged", async () => {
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
  const addClip = vi.fn(async (sessionId: string, clip: { name: string }) => ({ id: "clip-1", sessionId, name: clip.name }));
  const engine = { status: vi.fn(async () => ({ route: "claude" as const, detail: "Claude Code (claude)" })), ask: vi.fn(async () => RECORDED) };
  const main = createFragMain({
    engine,
    capturePage,
    contentSize: () => (over.size === undefined ? { width: 1280, height: 800 } : over.size),
    fs: { mkdirSync: (p: string) => void made.push(p), writeFileSync: (p: string, data: Uint8Array) => void written.push({ path: p, data }) },
    path: path.posix,
    userData: () => UD,
    now: () => over.now ?? new Date(2026, 11, 12, 10, 15, 0),
    addClip,
    sourcePC: () => "PC-1",
  });
  return { main, capturePage, engine, written, made, addClip };
}

const AREA = { x: 300, y: 48, width: 800, height: 560 };

describe("createFragMain: capture", () => {
  it("captures exactly the rect from Shatter's own window and saves the PNG in Frag/Local/captures", async () => {
    const { main, capturePage, written, made } = mainWith();
    const shot = await main.capture(AREA);
    expect(capturePage).toHaveBeenCalledTimes(1);
    expect(capturePage).toHaveBeenCalledWith(AREA);
    expect(made).toContain(CAPTURES);
    expect(written).toHaveLength(1);
    expect(written[0].path).toBe(`${CAPTURES}/shatter-20261212-101500.png`);
    expect(written[0].data).toBe(PNG);
    expect(shot).toEqual({ path: written[0].path, dataUrl: `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`, width: 800, height: 560 });
  });

  it("two captures in the same second get different files", async () => {
    const { main, written } = mainWith();
    const a = await main.capture(AREA);
    const b = await main.capture(AREA);
    expect(a.path).not.toBe(b.path);
    expect(b.path).toBe(`${CAPTURES}/shatter-20261212-101500-2.png`);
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
    const req = { prompt: "Q", imagePath: `${CAPTURES}/shatter-1.png` };
    expect(await main.ask(req)).toEqual(RECORDED);
    expect(engine.ask).toHaveBeenCalledWith(req);
    expect(await main.status()).toEqual({ route: "claude", detail: "Claude Code (claude)" });
  });
});

describe("registerFragIpc", () => {
  function ipc(trusted: boolean) {
    const handlers = new Map<string, (event: { senderFrame?: { url: string } | null }, ...args: unknown[]) => unknown>();
    const main = { capture: vi.fn(async (r: unknown) => ({ path: "/p.png", dataUrl: "d", width: 1, height: 1, r })), ask: vi.fn(async () => RECORDED), status: vi.fn(async () => ({ route: "off" as const, detail: "x" })), pin: vi.fn(async () => ({ id: "clip-1", name: "Frag answer: x" })) };
    const channels = registerFragIpc({ ipcMain: { handle: (c, f) => void handlers.set(c, f) }, isTrusted: (url) => trusted && url === "shatter://app/", main });
    return { handlers, main, channels };
  }
  const from = { senderFrame: { url: "shatter://app/" } };

  it("registers exactly the four channels", () => {
    expect(FRAG_CHANNELS).toEqual({ capture: "frag:capture", ask: "frag:ask", status: "frag:status", pin: "frag:pin" });
    const { channels, handlers } = ipc(true);
    expect([...channels].sort()).toEqual(["frag:ask", "frag:capture", "frag:pin", "frag:status"]);
    expect([...handlers.keys()].sort()).toEqual(["frag:ask", "frag:capture", "frag:pin", "frag:status"]);
  });

  it("answers { ok: true, value } and passes the arguments on", async () => {
    const { handlers, main } = ipc(true);
    expect(await handlers.get("frag:ask")!(from, { prompt: "Q" })).toEqual({ ok: true, value: RECORDED });
    expect(main.ask).toHaveBeenCalledWith({ prompt: "Q" });
    const cap = (await handlers.get("frag:capture")!(from, AREA)) as { ok: boolean };
    expect(cap.ok).toBe(true);
    expect(main.capture).toHaveBeenCalledWith(AREA);
    expect(await handlers.get("frag:status")!(from)).toEqual({ ok: true, value: { route: "off", detail: "x" } });
    const pin = { sessionId: "s1", text: "An answer." };
    expect(await handlers.get("frag:pin")!(from, pin)).toEqual({ ok: true, value: { id: "clip-1", name: "Frag answer: x" } });
    expect(main.pin).toHaveBeenCalledWith(pin);
  });

  it("answers { ok: false, error } with the error's own message", async () => {
    const { handlers, main } = ipc(true);
    main.capture.mockRejectedValueOnce(new Error("Frag could not capture Shatter's viewing area."));
    expect(await handlers.get("frag:capture")!(from, AREA)).toEqual({ ok: false, error: "Frag could not capture Shatter's viewing area." });
  });

  it("refuses a sender that is not Shatter's own page (a web view's guest is another page), without calling main", async () => {
    const { handlers, main } = ipc(true);
    for (const event of [{ senderFrame: { url: "https://evil.example/" } }, { senderFrame: null }, {}]) {
      for (const channel of ["frag:capture", "frag:ask", "frag:status", "frag:pin"]) {
        const reply = (await handlers.get(channel)!(event, AREA)) as { ok: boolean; error?: string };
        expect(reply.ok).toBe(false);
        expect(typeof reply.error).toBe("string");
      }
    }
    expect(main.capture).not.toHaveBeenCalled();
    expect(main.ask).not.toHaveBeenCalled();
    expect(main.status).not.toHaveBeenCalled();
    expect(main.pin).not.toHaveBeenCalled();
  });
});

describe("createFragMain: pin an answer to the session's Clipboard", () => {
  const ANSWER_TEXT = "Check the green lamp.\nThen press Start.";

  it("adds one text clip to the named session through the existing clip API, with the answer as its file", async () => {
    const { main, addClip } = mainWith();
    const stored = await main.pin({ sessionId: "s-1", text: ANSWER_TEXT });
    expect(addClip).toHaveBeenCalledTimes(1);
    const [sessionId, body] = addClip.mock.calls[0] as unknown as [string, { type: string; origin: string; name: string; sourcePC: string; files: { name: string; data: string }[] }];
    expect(sessionId).toBe("s-1");
    expect(body.type).toBe("text");
    expect(body.origin).toBe("other-app");
    expect(body.sourcePC).toBe("PC-1");
    expect(body.name).toBe("Frag answer: Check the green lamp.");
    expect(body.files).toHaveLength(1);
    expect(body.files[0].name).toBe("frag-answer.txt");
    expect(Buffer.from(body.files[0].data, "base64").toString("utf8")).toBe(ANSWER_TEXT);
    expect(NewClipSchema.safeParse(body).success).toBe(true);
    expect(stored).toMatchObject({ id: "clip-1", name: "Frag answer: Check the green lamp." });
  });

  it("keeps the name within the clip schema (a long or odd first line) and the text byte for byte", async () => {
    const { main, addClip } = mainWith();
    const text = `${"é".repeat(300)}\nsecond line`;
    await main.pin({ sessionId: "s-1", text });
    const body = addClip.mock.calls[0][1] as unknown as { name: string; files: { data: string }[] };
    expect(body.name.startsWith("Frag answer: ")).toBe(true);
    expect(body.name.length).toBeLessThanOrEqual(200);
    expect(body.name).not.toMatch(/[\r\n]/);
    expect(Buffer.from(body.files[0].data, "base64").toString("utf8")).toBe(text);
    expect(NewClipSchema.safeParse(body).success).toBe(true);
  });

  it.each([
    ["no request", undefined],
    ["a string", "text"],
    ["no session", { text: "x" }],
    ["an empty session", { sessionId: "", text: "x" }],
    ["a numeric session", { sessionId: 4, text: "x" }],
    ["no text", { sessionId: "s-1" }],
    ["blank text", { sessionId: "s-1", text: "  \n " }],
    ["non-string text", { sessionId: "s-1", text: 42 }],
  ])("refuses %s and adds nothing", async (_name, req) => {
    const { main, addClip } = mainWith();
    await expect(main.pin(req)).rejects.toThrow(/pin/i);
    expect(addClip).not.toHaveBeenCalled();
  });

  it("passes a failure of the clip API on unchanged (for example a session that is gone)", async () => {
    const { main, addClip } = mainWith();
    addClip.mockRejectedValueOnce(new Error("That session is not on the Shatter host any more."));
    await expect(main.pin({ sessionId: "gone", text: "x" })).rejects.toThrow("That session is not on the Shatter host any more.");
  });
});
