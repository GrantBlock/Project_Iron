// Frag — Electron main process (T1, the snip tool's main process renamed and cut down to the shell).
// Opens the shell in a native-frame window with a locked-down page (contextIsolation on, sandbox on, no Node in the
// page), serves the Vite build from its own frag:// origin, exposes `window.frag` (electron/preload.cjs), keeps
// settings.json in the user-data folder (%APPDATA%/Frag/) and shows the tray icon. The Frag circle (Grant 2026-12-11)
// is a second, always-on-top window: pressing it takes a snapshot of its screen (src/native/snap.ts).
// This file only creates windows and passes Electron's modules on: the logic lives in src/native/ (TypeScript,
// unit-tested), bundled to dist-electron/native.cjs by `pnpm build:electron`.
"use strict";
/* global fetch, setTimeout, clearTimeout, setInterval, clearInterval */

const { app, BrowserWindow, Menu, Tray, desktopCapturer, ipcMain, nativeImage, net, protocol, safeStorage, screen, session } = require("electron");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const { setTimeout: wait } = require("node:timers/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

function loadNative() {
  try {
    return require("../dist-electron/native.cjs");
  } catch (e) {
    throw new Error('dist-electron/native.cjs is missing or broken: run "pnpm build:electron" and start Frag again.', { cause: e });
  }
}
const native = loadNative();

const APP_ID = "com.blockconcepts.frag";
const SCHEME = "frag";
const APP_URL = `${SCHEME}://app/`;
const DIST = path.join(__dirname, "..", "dist");
const ICONS = path.join(__dirname, "icons");

// Dev only: `pnpm electron:dev` passes the Vite server's address. Only plain http on this machine is accepted.
// A packaged app never reads it and always serves its own build.
const devUrl = app.isPackaged ? undefined : native.devServerUrl(process.env.FRAG_DEV_URL);
const startUrl = devUrl || APP_URL;

// Tests only (e2e-electron/launch.ts): FRAG_E2E=1 records what the tray and the window were given on
// globalThis.__fragMain (reference/HOOK.md). A packaged app never reads it.
const testHook = !app.isPackaged && process.env.FRAG_E2E === "1";

// The Vite build uses absolute asset paths (/assets/...), so it is served from its own secure origin instead of file://.
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

async function serveDist(request) {
  const file = native.distFile(path, DIST, request.url);
  if (!file) return new Response("Not found", { status: 404 });
  try {
    return await net.fetch(pathToFileURL(file).toString());
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

const isAppUrl = (url) => native.sameOrigin(url, startUrl);

const webPreferences = {
  preload: path.join(__dirname, "preload.cjs"),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
};

let main = null;
let overlay = null;
// True while a shot is being taken: minimizing Frag for the shot must not bring up the circle.
let shooting = false;
let tray = null;
/** T7: the Shared threads' host server or client (src/native/hostSync.ts). */
let hostSync = null;
/** T9: the retention schedule (src/native/retention.ts). */
let retention = null;
const windowIcon = path.join(ICONS, native.WINDOW_ICON_FILE);

function createMainWindow() {
  const win = new BrowserWindow({
    title: native.APP_NAME,
    width: 1280,
    height: 800,
    useContentSize: true,
    minWidth: 720,
    minHeight: 480,
    autoHideMenuBar: true,
    show: false,
    icon: windowIcon,
    webPreferences,
  });
  win.once("ready-to-show", () => win.show());
  // The Frag circle shows only while this window is minimized.
  win.on("minimize", () => {
    if (!shooting && overlay && !overlay.isDestroyed()) overlay.showInactive();
  });
  for (const back of ["restore", "show"]) {
    win.on(back, () => {
      if (overlay && !overlay.isDestroyed() && !win.isMinimized()) overlay.hide();
    });
  }
  win.on("closed", () => {
    main = null;
    // Closing Frag's window closes the circle too, so the app quits as before.
    if (overlay && !overlay.isDestroyed()) overlay.destroy();
  });
  void win.loadURL(startUrl);
  return win;
}

function showMain() {
  if (!main || main.isDestroyed()) main = createMainWindow();
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
}

// The Frag circle: the same page with #overlay, in a small frameless, transparent, always-on-top window, shown
// only while Frag's window is minimized; pressing it takes a shot.
function createOverlay() {
  const win = new BrowserWindow({ ...native.overlayOptions(screen.getPrimaryDisplay().workArea), title: `${native.APP_NAME} circle`, icon: windowIcon, webPreferences });
  win.setAlwaysOnTop(true, "screen-saver");
  win.on("page-title-updated", (event) => event.preventDefault());
  // Shown only while Frag's window is minimized (Grant 2026-12-11).
  win.once("ready-to-show", () => {
    if (main && !main.isDestroyed() && main.isMinimized()) win.showInactive();
  });
  win.on("closed", () => {
    overlay = null;
  });
  void win.loadURL(`${startUrl}#overlay`);
  return win;
}

/** Send the snapshot to Frag's page once it can hear it. */
function deliverSnapshot(snapshot) {
  if (!main || main.isDestroyed()) return;
  const send = () => main.webContents.send("frag:snap-taken", snapshot);
  if (main.webContents.isLoading()) main.webContents.once("did-finish-load", send);
  else send();
}

async function snap() {
  if (shooting) throw new Error("A shot is already being taken.");
  shooting = true;
  // The screen to shoot: the circle's when it was pressed, else the screen Frag's window is on.
  const from = overlay && !overlay.isDestroyed() && overlay.isVisible() ? overlay : main && !main.isDestroyed() ? main : null;
  const target = from ? screen.getDisplayMatching(from.getBounds()) : screen.getPrimaryDisplay();
  let snapshot;
  try {
    snapshot = await native.takeSnapshot({
      main: () => main,
      overlay: () => overlay,
      display: () => target,
      getSources: (opts) => desktopCapturer.getSources(opts),
      fs,
      path,
      userData: () => app.getPath("userData"),
      wait: (ms) => wait(ms),
      now: () => new Date(),
    });
  } finally {
    shooting = false;
  }
  showMain();
  // Frag is back, so the circle goes away.
  if (overlay && !overlay.isDestroyed()) overlay.hide();
  deliverSnapshot(snapshot);
  return snapshot;
}

// T4: the Engine adapter's child processes (src/native/engine.ts): node:child_process.spawn behind the small ChildLike
// interface. The captures folder (the working directory) is made first, or spawn would report it as a missing program.
// Dev only: a FRAG_CLAUDE_BIN that is a .mjs/.cjs/.js script (the tests' fake claude) runs with Electron's own Node.
// Windows: a bare `claude` is looked up on PATH (claude.exe first); a claude.cmd/.bat runs through cmd.exe with a fixed,
// quoted command line (native.windowsSpawnPlan; the prompt is on stdin, never on the command line). Untested on Windows (A).
function spawnChild(command, args, options) {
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
    // "close" comes after all the output.
    onExit: (cb) => child.once("close", (code) => cb(code)),
    onError: (cb) => child.once("error", (err) => cb({ code: err && err.code, message: err ? err.message : "spawn failed" })),
    kill: (signal) => child.kill(signal),
  };
}

/** T6: a shot of a saved thread as a data: URL for the page: only a regular .png of at most 20 MB inside Local/captures
 *  (both paths through realpath), else null. Read on list(), all at once (lazy loading: ISSUES 10). */
const MAX_SHOT_BYTES = 20 * 1024 * 1024;
function readDataUrl(file) {
  try {
    const captures = fs.realpathSync.native(path.join(app.getPath("userData"), "Local", "captures"));
    const real = fs.realpathSync.native(String(file));
    if (!real.startsWith(captures + path.sep) || path.extname(real).toLowerCase() !== ".png") return null;
    const st = fs.statSync(real);
    if (!st.isFile() || st.size > MAX_SHOT_BYTES) return null;
    return `data:image/png;base64,${fs.readFileSync(real).toString("base64")}`;
  } catch {
    return null;
  }
}

/** Windows: end a timed-out child and everything it started. */
function killTree(pid) {
  try {
    const k = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    k.on("error", () => undefined);
  } catch {
    /* already gone */
  }
}

// T7: the hidden pages that load a web address for its capture (Open web page). They may follow the address's own
// redirects (http(s) only); nothing else about the rule below changes for them.
const capturePages = new WeakSet();
const isWebUrl = (url) => /^https?:\/\//i.test(String(url));

// Every page, present and future, stays on the app: no pop-ups, no webviews, no navigation or redirect elsewhere.
app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  contents.on("will-redirect", (event, url) => {
    if (capturePages.has(contents) && isWebUrl(url)) return;
    if (!isAppUrl(url)) event.preventDefault();
  });
});

/** T7 review round 1 (item 8): a session that grants nothing and downloads nothing. */
function lockDown(ses, allow = () => false) {
  ses.setPermissionRequestHandler((_contents, permission, callback, details) => callback(allow(details && details.requestingUrl, permission)));
  ses.setPermissionCheckHandler((_contents, permission, origin) => allow(origin, permission));
  ses.on("will-download", (event) => event.preventDefault());
}

/** At most this many hidden capture pages at once (A). */
const MAX_CAPTURE_PAGES = 2;
let capturePagesOpen = 0;
let captureSeq = 0;

/** T7: an http(s) address loaded in a hidden, sandboxed page of the stage's size, captured with capturePage, then closed.
 *  Each capture has a fresh in-memory session (no cookies or storage kept, cleared after) that grants no permission and
 *  downloads nothing; at most MAX_CAPTURE_PAGES at once. Never a screen or another app's window. 15 s to load (A). */
async function capturePageUrl(url, size) {
  if (capturePagesOpen >= MAX_CAPTURE_PAGES) throw new Error("Frag is already capturing two web pages. Wait a moment, then open the page again.");
  capturePagesOpen++;
  const ses = session.fromPartition(`frag-view-${++captureSeq}`);
  lockDown(ses);
  let win = null;
  try {
    win = new BrowserWindow({
      show: false,
      width: size.width,
      height: size.height,
      useContentSize: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, session: ses, backgroundThrottling: false },
    });
    capturePages.add(win.webContents);
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("The page took too long to load.")), 15_000);
    });
    try {
      await Promise.race([win.loadURL(url), timeout]);
    } finally {
      clearTimeout(timer);
    }
    await wait(500);
    const image = await win.webContents.capturePage({ x: 0, y: 0, width: size.width, height: size.height }, { stayHidden: true });
    return image.isEmpty() ? null : image.toPNG();
  } finally {
    capturePagesOpen--;
    if (win && !win.isDestroyed()) win.destroy();
    void ses.clearStorageData().catch(() => undefined);
    void ses.clearCache().catch(() => undefined);
  }
}

if (process.platform === "win32") app.setAppUserModelId(APP_ID);

app.whenReady().then(() => {
  protocol.handle(SCHEME, serveDist);
  // T7 review round 1 (item 8): Frag's own session downloads nothing, and a web page in the viewing area's frame gets no
  // permission (only Frag's own pages may be asked; Frag asks for none today).
  lockDown(session.defaultSession, (origin) => !!origin && isAppUrl(String(origin)));
  // settings.json sits in the user-data folder (%APPDATA%/Frag/, from productName).
  const settings = native.createSettings({ fs, path, userData: () => app.getPath("userData") });
  const engine = native.createEngine({
    settings: () => settings.get(),
    fetch: (url, init) => fetch(url, init),
    spawn: spawnChild,
    // Tests only: an e2e launch (FRAG_E2E=1) without FRAG_CLAUDE_BIN gets a program that does not exist, so no test
    // ever reaches a real `claude` on PATH. A packaged app never reads either.
    env: testHook && !process.env.FRAG_CLAUDE_BIN ? { ...process.env, FRAG_CLAUDE_BIN: path.join(app.getPath("userData"), "no-claude-in-e2e") } : process.env,
    isPackaged: app.isPackaged,
    capturesDir: path.join(app.getPath("userData"), "Local", "captures"),
    path,
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h) },
    realpath: (p) => fs.promises.realpath(p),
    stat: (p) => fs.promises.stat(p),
    platform: process.platform,
    killTree,
    now: () => Date.now(),
  });
  // T6: thread.json per session in <user data>/Local/threads (src/native/threads.ts).
  // A shot is "missing" only when its file is gone (ENOENT); one that exists but cannot be read is left out (review round 1).
  const fileGone = (p) => {
    try {
      fs.lstatSync(String(p));
      return false;
    } catch (e) {
      return !!e && e.code === "ENOENT";
    }
  };
  const threads = native.createThreads({ fs, path, userData: () => app.getPath("userData"), ownerPc: () => os.hostname(), now: () => new Date(), readDataUrl, fileGone });
  // T9 (D6): Local shots older than Settings retentionDays (default 7) are deleted unless a thread pinned them, on start
  // (before the window lists the threads, so a removed shot shows its placeholder) and every 24 h. Only Frag's own
  // <user data>/Local/captures; Collide's and Shatter's Frag captures are not pruned in Run 1 (ISSUES). An invalid value prunes nothing.
  let retentionDays = settings.get().retentionDays;
  // Kept: pinned shots and every shot of a Shared thread (review round 1). A daily run tells the open window what it deleted.
  const prune = () => {
    const deleted = native.pruneCaptures({ fs, path, platform: process.platform, capturesDir: path.join(app.getPath("userData"), "Local", "captures"), now: () => new Date(), retentionDays, pinnedPaths: threads.keptPaths() });
    if (deleted.length && main && !main.isDestroyed() && !main.webContents.isLoading()) main.webContents.send("frag:retention-pruned", deleted);
    return deleted;
  };
  retention = native.scheduleRetention(prune, { setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (h) => clearInterval(h) });
  // Settings save: the next run uses the saved retentionDays.
  const settingsBridge = {
    get: () => settings.get(),
    save: (value) => {
      const saved = settings.save(value);
      retentionDays = saved.retentionDays;
      return saved;
    },
  };
  // T7: Frag sees what its own viewing area shows (src/native/view.ts): an image file as it is, capturePage of the stage's
  // rect in Frag's window (PDF, Markdown), or a hidden page for a web address. Never desktopCapturer.
  const view = native.createViewCapture({
    imageToPng: (dataUrl) => {
      const image = nativeImage.createFromDataURL(dataUrl);
      return image.isEmpty() ? null : image.toPNG();
    },
    captureWindow: async (rect) => {
      if (!main || main.isDestroyed()) return null;
      const image = await main.webContents.capturePage(rect);
      return image.isEmpty() ? null : image.toPNG();
    },
    capturePage: capturePageUrl,
    fs,
    path,
    userData: () => app.getPath("userData"),
    now: () => new Date(),
  });
  // T7: the Shared threads (src/native/hostSync.ts): the host server on the Settings port in Frag host mode (bound to
  // 127.0.0.1 in Run 1: no tailnet address is known yet, A), the sync client on a Connected PC.
  hostSync = native.createHostSync({
    settings: () => settings.get(),
    http,
    crypto,
    fs,
    path,
    userData: () => app.getPath("userData"),
    pcName: () => os.hostname(),
    secrets: safeStorage,
    fetch: (url, init) => fetch(url, init),
    tailnetAddress: () => null,
  });
  hostSync.onChange(() => {
    if (main && !main.isDestroyed() && !main.webContents.isLoading()) main.webContents.send("frag:sync-changed");
  });
  void hostSync.apply().catch(() => undefined);
  // T11: Settings shows these read-only (Save location = the user data folder in Run 1, A).
  const paths = () => {
    const userData = app.getPath("userData");
    return { saveLocation: userData, capturesDir: path.join(userData, "Local", "captures") };
  };
  native.registerBridge({ ipcMain, isTrusted: isAppUrl, settings: settingsBridge, paths, snap, engine, threads, view, sync: hostSync });
  // The packaged app has no menu bar; dev keeps Electron's default menu for reload and DevTools.
  if (app.isPackaged) Menu.setApplicationMenu(null);
  main = createMainWindow();
  // The circle comes second, once Frag's window is up, so Frag's window is always the first window.
  main.once("ready-to-show", () => {
    if (!overlay) overlay = createOverlay();
  });
  const created = native.createTray({
    createTray: (icon) => new Tray(icon),
    buildMenu: (template) => Menu.buildFromTemplate(template),
    iconsDir: ICONS,
    path,
    platform: process.platform,
    showWindow: showMain,
    quit: () => app.quit(),
  });
  tray = created.tray;
  if (testHook) {
    globalThis.__fragMain = Object.freeze({ tray, trayToolTip: created.toolTip, trayIcon: created.icon, windowIcon, overlay: () => overlay, main: () => main });
  }
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => {
  if (retention) retention.stop();
  if (tray && !tray.isDestroyed()) tray.destroy();
  if (hostSync) void hostSync.stop().catch(() => undefined);
});
