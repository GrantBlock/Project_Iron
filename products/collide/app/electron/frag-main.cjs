// T8a: Frag in Collide's main process (src/frag/main.ts does the logic): the engine with its child processes, the capture of
// the editor window's viewing area, the frag:* IPC and the Frag preload. Kept out of main.cjs, which touches no file itself
// (src/native/markups.test.ts). Plain CommonJS run by Electron.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const timers = require("node:timers");
const { spawn } = require("node:child_process");

/** The Frag engine's child processes (packages/frag/engine.ts), as in products/frag/app/electron/main.cjs: spawn behind the
 *  small ChildLike interface; the captures folder (the working directory) is made first. Dev only: a FRAG_CLAUDE_BIN that is
 *  a .mjs/.cjs/.js script (the tests' fake claude) runs with Electron's own Node. Windows: native.windowsSpawnPlan. */
function spawnFragChild(app, native, command, args, options) {
  fs.mkdirSync(options.cwd, { recursive: true });
  let file = command;
  let argv = args;
  let env = options.env;
  let verbatim = false;
  if (!app.isPackaged && /\.(mjs|cjs|js)$/i.test(command)) {
    file = process.execPath;
    argv = [command, ...args];
    env = { ...env, ELECTRON_RUN_AS_NODE: "1" };
  } else if (process.platform === "win32") {
    const plan = native.windowsSpawnPlan(command, args, env, (p) => fs.existsSync(p), path.join);
    if (plan.error) throw Object.assign(new Error("spawn EINVAL"), { code: plan.error });
    file = plan.file;
    argv = plan.args;
    verbatim = plan.verbatim;
  }
  const child = spawn(file, argv, { cwd: options.cwd, env, windowsHide: true, windowsVerbatimArguments: verbatim, stdio: ["pipe", "pipe", "pipe"] });
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  // A program that exits before reading its stdin must not crash the main process (EPIPE).
  child.stdin.on("error", () => undefined);
  return {
    pid: child.pid,
    writeStdin: (text) => child.stdin.write(text),
    closeStdin: () => child.stdin.end(),
    onStdout: (cb) => child.stdout.on("data", cb),
    onStderr: (cb) => child.stderr.on("data", cb),
    onExit: (cb) => child.once("close", (code) => cb(code)),
    onError: (cb) => child.once("error", (err) => cb({ code: err && err.code, message: err ? err.message : "spawn failed" })),
    kill: (signal) => child.kill(signal),
  };
}

/** Windows: end a timed-out child and everything it started. */
function killFragTree(pid) {
  try {
    const k = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    k.on("error", () => undefined);
  } catch {
    /* already gone */
  }
}

/** The editor's page, not the capture overlay (overlay.html): only it may use Frag. */
function isEditorPage(isAppUrl, url) {
  if (!isAppUrl(url)) return false;
  try {
    return !/\/overlay\.html$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/** Call once in app.whenReady(), before the editor window opens. */
function setupFrag({ app, session, ipcMain, native, isAppUrl, getEditor }) {
  const userData = () => app.getPath("userData");
  const engine = native.createFragEngine({
    // A Collide that is not packaged (dev, every e2e) never reaches a real `claude`: without FRAG_CLAUDE_BIN it gets a
    // program that does not exist, so AI is off. A packaged Collide ignores FRAG_CLAUDE_BIN and uses `claude` on PATH.
    env: !app.isPackaged && !process.env.FRAG_CLAUDE_BIN ? { ...process.env, FRAG_CLAUDE_BIN: path.join(userData(), "no-claude-in-dev") } : process.env,
    isPackaged: app.isPackaged,
    userData,
    spawn: (command, args, options) => spawnFragChild(app, native, command, args, options),
    fetch: (url, init) => globalThis.fetch(url, init),
    timers: { setTimeout: (fn, ms) => timers.setTimeout(fn, ms), clearTimeout: (h) => timers.clearTimeout(h) },
    path,
    realpath: (p) => fs.promises.realpath(p),
    stat: (p) => fs.promises.stat(p),
    platform: process.platform,
    killTree: killFragTree,
    now: () => Date.now(),
  });
  const editor = () => {
    const win = getEditor();
    return win && !win.isDestroyed() ? win : null;
  };
  // The page's rect is in CSS px; capturePage takes the window's own (DIP) coordinates, so both sides use the zoom factor.
  const zoom = () => (editor() ? editor().webContents.getZoomFactor() : 1);
  const main = native.createFragMain({
    engine,
    // Only Collide's own editor window, only the viewing area's rect: never desktopCapturer, never another window.
    capturePage: async (rect) => {
      const win = editor();
      if (!win || !win.isVisible()) return null;
      const z = zoom();
      const image = await win.webContents.capturePage({ x: Math.floor(rect.x * z), y: Math.floor(rect.y * z), width: Math.ceil(rect.width * z), height: Math.ceil(rect.height * z) });
      if (image.isEmpty()) return null;
      const png = image.toPNG();
      // The PNG's own pixel size (IHDR): the screen's pixels at its scale.
      return { png, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
    },
    contentSize: () => {
      const win = editor();
      if (!win) return null;
      const [width, height] = win.getContentSize();
      const z = zoom();
      return { width: width / z, height: height / z };
    },
    fs,
    path,
    userData,
    now: () => new Date(),
  });
  native.registerFragIpc({ ipcMain, isTrusted: (url) => isEditorPage(isAppUrl, url), main });
  // window.fragHost: a second preload, because Collide's windows share one webPreferences.preload (preload.cjs, which stays as
  // it is) and Electron 33 has no per-window extra preload. Session-wide, so frag-preload.cjs itself exposes nothing on
  // overlay.html, and the IPC above refuses that page too.
  session.defaultSession.setPreloads([...session.defaultSession.getPreloads(), path.join(__dirname, "frag-preload.cjs")]);
}

module.exports = { setupFrag, isEditorPage };
