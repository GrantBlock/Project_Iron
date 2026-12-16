// T8b: Frag in Shatter's main process (src/frag/main.ts does the logic): the engine with its child processes, the capture of
// the main window's viewing area, Pin to Clipboard through runtime.clips, the frag:* IPC and the Frag preload. Kept out of
// main.cjs, which only calls setupFrag once. Plain CommonJS run by Electron. Pattern: Collide's electron/frag-main.cjs (T8a).
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const timers = require("node:timers");
const { spawn } = require("node:child_process");

/** The Frag engine's child processes (packages/frag/engine.ts): spawn behind the small ChildLike interface; the captures
 *  folder (the working directory) is made first. Dev only: a FRAG_CLAUDE_BIN that is a .mjs/.cjs/.js script (the tests'
 *  fake claude) runs with Electron's own Node. Windows: native.windowsSpawnPlan. */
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

/** The environment the engine sees. An unpackaged Shatter (dev, every e2e) never reaches a real `claude`: without
 *  FRAG_CLAUDE_BIN it gets a program that does not exist, so AI is off. A packaged Shatter ignores FRAG_CLAUDE_BIN. */
function fragEnv(app, userData) {
  if (!app.isPackaged && !process.env.FRAG_CLAUDE_BIN) return { ...process.env, FRAG_CLAUDE_BIN: path.join(userData, "no-claude-in-dev") };
  return process.env;
}

/** Call once in app.whenReady(), after runtime and sourcePC exist and before the main window opens.
 *  S6: `fragSettings` is Settings → Frag (src/frag/settings.ts, frag.json): the engine reads it on every call, no cache. */
function setupFrag({ app, session, ipcMain, native, isAppUrl, getMain, clips, sourcePC, fragSettings }) {
  const userData = () => app.getPath("userData");
  const engine = native.createFragEngine({
    settings: fragSettings ? () => fragSettings.read() : undefined,
    env: fragEnv(app, userData()),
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
  const win = () => {
    const w = getMain();
    return w && !w.isDestroyed() ? w : null;
  };
  // The page's rect is in CSS px; capturePage takes the window's own (DIP) coordinates, so both sides use the zoom factor.
  const zoom = (w) => w.webContents.getZoomFactor();
  const main = native.createFragMain({
    engine,
    // Only Shatter's own main window, only the viewing area's rect: never a web view's guest, never desktopCapturer.
    capturePage: async (rect) => {
      const w = win();
      if (!w || !w.isVisible()) return null;
      const z = zoom(w);
      const image = await w.webContents.capturePage({ x: Math.floor(rect.x * z), y: Math.floor(rect.y * z), width: Math.ceil(rect.width * z), height: Math.ceil(rect.height * z) });
      if (!image || image.isEmpty()) return null;
      const png = image.toPNG();
      // The PNG's own pixel size (IHDR): the screen's pixels at its scale.
      return { png, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
    },
    contentSize: () => {
      const w = win();
      if (!w) return null;
      const [width, height] = w.getContentSize();
      const z = zoom(w);
      return { width: width / z, height: height / z };
    },
    fs,
    path,
    userData,
    now: () => new Date(),
    // Pin to Clipboard: Shatter's existing clip API (the host stores it and sends clip-added to the window).
    addClip: (sessionId, clip) => clips.add(sessionId, clip),
    sourcePC,
  });
  native.registerFragIpc({ ipcMain, isTrusted: (url) => typeof url === "string" && isAppUrl(url), main });
  // window.fragHost: a second preload for the default session (Shatter's own preload.cjs stays as it is). The web views and
  // their windows use the "shatter-web" partition, which this does not touch.
  session.defaultSession.setPreloads([...session.defaultSession.getPreloads(), path.join(__dirname, "frag-preload.cjs")]);
}

module.exports = { setupFrag };
