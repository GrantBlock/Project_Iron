// @vitest-environment node
// T8b (Lydia, written before the code): electron/frag-main.cjs, Frag's wiring in Shatter's main process, run against fakes (no Electron, no window,
// no child process). It is what keeps "an unpackaged Shatter never reaches a real `claude`" true (Collide's twin has no such test; Shatter's has).
//
// ===================== THE CONTRACT (for Hrongar) =====================
// electron/frag-main.cjs (plain CommonJS) exports { setupFrag }:
//   setupFrag({ app, session, ipcMain, native, isAppUrl, getMain, clips, sourcePC })
//     app: Electron's app (isPackaged, getPath("userData"));  session: Electron's `session` module;  ipcMain;
//     native: the bundle dist-electron/native.cjs (createFragEngine, createFragMain, registerFragIpc, windowsSpawnPlan);
//     isAppUrl(url): is it Shatter's own page (main.cjs's);  getMain(): the main BrowserWindow or null;
//     clips: runtime.clips (only .add is used, for Pin);  sourcePC(): this PC's name.
//   It is called once from app.whenReady() in electron/main.cjs, AFTER runtime and sourcePC exist and BEFORE main = createMainWindow().
//   1. native.createFragEngine({ env, isPackaged: app.isPackaged, userData, spawn, fetch, timers, path, realpath, stat, platform, killTree, now }):
//        - Not packaged and process.env.FRAG_CLAUDE_BIN is unset or empty: env.FRAG_CLAUDE_BIN = <userData>/no-claude-in-dev (a program that does not exist: AI off),
//          every other variable of process.env kept. Not packaged and FRAG_CLAUDE_BIN set: env is process.env as it is (the e2e's fake). Packaged: process.env as it is
//          (the engine itself ignores FRAG_CLAUDE_BIN when packaged).
//        - `spawn` is a function (the child-process wrapper as in Collide's frag-main.cjs: a .mjs/.cjs/.js FRAG_CLAUDE_BIN runs with Electron's own Node
//          and ELECTRON_RUN_AS_NODE=1 when not packaged).
//   2. native.createFragMain({ engine, capturePage, contentSize, fs, path, userData, now, addClip, sourcePC }):
//        - capturePage(rect): null when there is no main window, it is destroyed or not visible. Else webContents.capturePage of EXACTLY the rect scaled by the page's
//          zoom factor (x, y floor; width, height ceil) of the MAIN window only (never another window, never desktopCapturer), null when the image is empty,
//          else { png: image.toPNG(), width, height } with the width and height read from the PNG's own IHDR.
//        - contentSize(): the window's content size divided by the zoom factor; null without a window.
//        - addClip(sessionId, clip): clips.add(sessionId, clip);  sourcePC: the function given.
//   3. native.registerFragIpc({ ipcMain, isTrusted, main }): isTrusted(url) is isAppUrl(url) for a string url, false for anything else (a web view guest's page is not Shatter's).
//   4. session.defaultSession.setPreloads([...session.defaultSession.getPreloads(), <the folder of frag-main.cjs>/frag-preload.cjs]) (second preload, Shatter's own
//      preload.cjs stays as it is). It is not applied to the "shatter-web" partition the web views use.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const require_ = createRequire(import.meta.url);
const fragMainPath = resolve(process.cwd(), "electron/frag-main.cjs");
const { setupFrag } = require_(fragMainPath) as { setupFrag: (deps: Record<string, unknown>) => unknown };

/** A PNG header: signature, IHDR length and type, then width and height at bytes 16 and 20. */
function png(width: number, height: number) {
  const b = Buffer.alloc(33);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(b);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

const savedEnv = { ...process.env };
afterEach(() => {
  for (const k of Object.keys(process.env)) if (!(k in savedEnv)) delete process.env[k];
  Object.assign(process.env, savedEnv);
});

function setup(over: { packaged?: boolean; claudeBin?: string | null; win?: unknown } = {}) {
  if (over.claudeBin === null || over.claudeBin === undefined) delete process.env.FRAG_CLAUDE_BIN;
  else process.env.FRAG_CLAUDE_BIN = over.claudeBin;
  process.env.SHATTER_FRAG_TEST_MARK = "kept";
  const engine = { status: vi.fn(), ask: vi.fn() };
  const native = {
    createFragEngine: vi.fn(() => engine),
    createFragMain: vi.fn(() => ({ capture: vi.fn(), ask: vi.fn(), status: vi.fn(), pin: vi.fn() })),
    registerFragIpc: vi.fn(() => []),
    windowsSpawnPlan: vi.fn(),
  };
  const defaultSession = { getPreloads: vi.fn(() => ["/x/existing.js"]), setPreloads: vi.fn() };
  const clips = { add: vi.fn(async (_s: string, c: { name: string }) => ({ id: "c1", name: c.name })) };
  const win = over.win === undefined ? null : over.win;
  setupFrag({
    app: { isPackaged: over.packaged ?? false, getPath: (n: string) => (n === "userData" ? "/ud" : "/other") },
    session: { defaultSession },
    ipcMain: { handle: vi.fn() },
    native,
    isAppUrl: (u: string) => u.startsWith("shatter://app/"),
    getMain: () => win,
    clips,
    sourcePC: () => "PC-1",
  });
  const engineDeps = (native.createFragEngine.mock.calls[0] as unknown[])[0] as { env: Record<string, string | undefined>; isPackaged: boolean; userData: () => string; spawn: unknown };
  const mainDeps = (native.createFragMain.mock.calls[0] as unknown[])[0] as Record<string, (...a: unknown[]) => unknown> & { engine: unknown };
  const ipcDeps = (native.registerFragIpc.mock.calls[0] as unknown[])[0] as { isTrusted: (u: unknown) => boolean; main: unknown; ipcMain: unknown };
  return { native, engine, engineDeps, mainDeps, ipcDeps, defaultSession, clips };
}

describe("setupFrag: an unpackaged Shatter never reaches a real claude", () => {
  it("without FRAG_CLAUDE_BIN: a program that does not exist, under user data, and the rest of the environment kept", () => {
    for (const empty of [null, ""]) {
      const { engineDeps } = setup({ claudeBin: empty });
      expect(engineDeps.isPackaged).toBe(false);
      expect(engineDeps.env.FRAG_CLAUDE_BIN).toMatch(/^\/ud[\\/]no-claude-in-dev$/);
      expect(engineDeps.env.SHATTER_FRAG_TEST_MARK).toBe("kept");
    }
  });

  it("with FRAG_CLAUDE_BIN (the e2e's fake): passed on as it is", () => {
    const { engineDeps } = setup({ claudeBin: "/fixtures/fake-claude.mjs" });
    expect(engineDeps.env.FRAG_CLAUDE_BIN).toBe("/fixtures/fake-claude.mjs");
  });

  it("packaged: the environment as it is (the engine ignores FRAG_CLAUDE_BIN itself)", () => {
    const { engineDeps } = setup({ packaged: true, claudeBin: null });
    expect(engineDeps.isPackaged).toBe(true);
    expect(engineDeps.env.FRAG_CLAUDE_BIN).toBeUndefined();
  });

  it("gives the engine a spawn function and Shatter's own user data", () => {
    const { engineDeps } = setup();
    expect(typeof engineDeps.spawn).toBe("function");
    expect(engineDeps.userData()).toBe("/ud");
  });
});

describe("setupFrag: capture, pin, IPC and the preload", () => {
  it("passes the engine, the clip API and the PC name to createFragMain; Pin goes to clips.add", async () => {
    const { mainDeps, engine, clips } = setup();
    expect(mainDeps.engine).toBe(engine);
    expect(mainDeps.sourcePC()).toBe("PC-1");
    const clip = { type: "text", name: "Frag answer: x" };
    await mainDeps.addClip("s-1", clip);
    expect(clips.add).toHaveBeenCalledWith("s-1", clip);
  });

  it("capturePage and contentSize are null without a usable main window", async () => {
    expect(await setup({ win: null }).mainDeps.capturePage({ x: 0, y: 0, width: 10, height: 10 })).toBeNull();
    expect(setup({ win: null }).mainDeps.contentSize()).toBeNull();
    const gone = { isDestroyed: () => true, isVisible: () => true, getContentSize: () => [800, 600], webContents: { getZoomFactor: () => 1, capturePage: vi.fn() } };
    expect(await setup({ win: gone }).mainDeps.capturePage({ x: 0, y: 0, width: 10, height: 10 })).toBeNull();
    const hidden = { isDestroyed: () => false, isVisible: () => false, getContentSize: () => [800, 600], webContents: { getZoomFactor: () => 1, capturePage: vi.fn() } };
    expect(await setup({ win: hidden }).mainDeps.capturePage({ x: 0, y: 0, width: 10, height: 10 })).toBeNull();
    expect(hidden.webContents.capturePage).not.toHaveBeenCalled();
  });

  it("capturePage takes only the rect of the main window, scaled by the zoom and rounded outward, and reads the PNG's own size", async () => {
    const bytes = png(1600, 1120);
    const capturePage = vi.fn(async () => ({ isEmpty: () => false, toPNG: () => bytes }));
    const win = { isDestroyed: () => false, isVisible: () => true, getContentSize: () => [1280, 800], webContents: { getZoomFactor: () => 1.5, capturePage } };
    const { mainDeps } = setup({ win });
    const shot = (await mainDeps.capturePage({ x: 300.4, y: 48.2, width: 799.2, height: 559.6 })) as { png: Uint8Array; width: number; height: number };
    expect(capturePage).toHaveBeenCalledTimes(1);
    expect(capturePage).toHaveBeenCalledWith({ x: Math.floor(300.4 * 1.5), y: Math.floor(48.2 * 1.5), width: Math.ceil(799.2 * 1.5), height: Math.ceil(559.6 * 1.5) });
    expect(shot.png).toBe(bytes);
    expect([shot.width, shot.height]).toEqual([1600, 1120]);
    expect(mainDeps.contentSize()).toEqual({ width: 1280 / 1.5, height: 800 / 1.5 });
  });

  it("an empty image is no picture", async () => {
    const win = { isDestroyed: () => false, isVisible: () => true, getContentSize: () => [1280, 800], webContents: { getZoomFactor: () => 1, capturePage: async () => ({ isEmpty: () => true, toPNG: () => Buffer.alloc(0) }) } };
    expect(await setup({ win }).mainDeps.capturePage({ x: 0, y: 0, width: 10, height: 10 })).toBeNull();
  });

  it("registers the IPC for Shatter's own page only", () => {
    const { ipcDeps, native } = setup();
    expect(native.registerFragIpc).toHaveBeenCalledTimes(1);
    expect(ipcDeps.isTrusted("shatter://app/index.html")).toBe(true);
    for (const url of ["https://evil.example/", "http://127.0.0.1:1234/", "", undefined, null]) expect(ipcDeps.isTrusted(url)).toBe(false);
  });

  it("adds Frag's preload after the existing ones, next to frag-main.cjs", () => {
    const { defaultSession } = setup();
    expect(defaultSession.setPreloads).toHaveBeenCalledTimes(1);
    const list = (defaultSession.setPreloads.mock.calls[0] as unknown[])[0] as string[];
    expect(list[0]).toBe("/x/existing.js");
    expect(list).toHaveLength(2);
    expect(list[1]).toBe(resolve(fragMainPath, "..", "frag-preload.cjs"));
  });
});
