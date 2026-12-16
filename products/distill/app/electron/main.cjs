// SPDX-License-Identifier: AGPL-3.0-only
// Distill — Electron main process (T1, the Collide shell's main process renamed and cut down to the empty frame; T5 adds
// the store IPC from dist-electron/native.cjs).
// Opens the shell in a native-frame window with a locked-down page (contextIsolation on, sandbox on, no Node in the
// page), serves the Vite build from its own distill:// origin and exposes `window.distill` (electron/preload.cjs).
// The user-data folder is named after productName ("Distill").
"use strict";

const { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { setTimeout, clearTimeout } = require("node:timers");

const APP_NAME = "Distill";
const APP_ID = "com.blockconcepts.distill";
const SCHEME = "distill";
const APP_URL = `${SCHEME}://app/`;
const DIST = path.join(__dirname, "..", "dist");
const windowIcon = path.join(__dirname, "icons", process.platform === "win32" ? "icon.ico" : "icon.png");

/** Dev only: DISTILL_DEV_URL loads the shell from the Vite dev server; only plain http on this machine. */
function devServerUrl(raw) {
  if (app.isPackaged || !raw) return undefined;
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return undefined;
    return u.href;
  } catch {
    return undefined;
  }
}
const startUrl = devServerUrl(process.env.DISTILL_DEV_URL) || APP_URL;

// Tests only (e2e-electron/launch.ts, reference/HOOK.md): DISTILL_E2E=1 and not packaged.
// T8: `sync.killDrain({ after, phase })` arms a kill: at the after-th drain step's phase ("before-send": before its PUT;
// "after-accept": after the host accepted it, before its queue entry is removed) the process ends at once (SIGKILL).
let killArm = null;
if (!app.isPackaged && process.env.DISTILL_E2E === "1") {
  const killDrain = (o) => {
    if (!o || !Number.isInteger(o.after) || o.after < 1 || !["before-send", "after-accept"].includes(o.phase)) throw new Error("killDrain needs { after: n >= 1, phase }");
    killArm = { after: o.after, phase: o.phase };
  };
  globalThis.__distillMain = Object.freeze({ windowIcon, sync: Object.freeze({ killDrain }) });
}
/** Awaited by the drain at each step (src/sync/engine.ts); only the test hook above uses it. */
function onDrainStep(step) {
  if (killArm && step.index === killArm.after && step.phase === killArm.phase) process.kill(process.pid, "SIGKILL");
}
/** T8: this PC's name for the run, from DISTILL_PC_NAME (tests only, as DISTILL_NETTING_URL); else the OS host name. */
function pcNameFromEnv() {
  if (app.isPackaged || process.env.DISTILL_E2E !== "1") return undefined;
  const n = process.env.DISTILL_PC_NAME;
  return n && /^[A-Za-z0-9 ._-]{1,64}$/.test(n) ? n : undefined;
}

/**
 * Tests only (T4, A): the Netting host of Shared libraries from DISTILL_NETTING_URL (loopback http(s) …/v1) and
 * DISTILL_NETTING_TOKEN, read only when not packaged and DISTILL_E2E=1. Otherwise there is no host in Run 1, and every
 * Shared library is "No Netting host". The token stays in memory.
 */
function nettingFromEnv() {
  if (app.isPackaged || process.env.DISTILL_E2E !== "1") return null;
  const raw = process.env.DISTILL_NETTING_URL;
  const token = process.env.DISTILL_NETTING_TOKEN;
  if (!raw || !token) return null;
  try {
    const u = new URL(raw);
    if (!["http:", "https:"].includes(u.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return null;
    return { url: u.href.replace(/\/$/, ""), token };
  } catch {
    return null;
  }
}

/**
 * Tests only (T9, A): the Netting Agent from DISTILL_AGENT_URL (loopback http(s) …/api/v1) and DISTILL_AGENT_TOKEN, read only when
 * not packaged and DISTILL_E2E=1, like DISTILL_NETTING_URL. Otherwise there is no Agent in Run 1 (the real one at 127.0.0.1:3800
 * comes later), and Insert file, Send to Collide and Reveal in Jolt say so. The token stays in memory.
 */
function agentFromEnv() {
  if (app.isPackaged || process.env.DISTILL_E2E !== "1") return null;
  const raw = process.env.DISTILL_AGENT_URL;
  const token = process.env.DISTILL_AGENT_TOKEN;
  if (!raw || !token) return null;
  try {
    const u = new URL(raw);
    if (!["http:", "https:"].includes(u.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return null;
    return { url: u.href.replace(/\/$/, ""), token };
  } catch {
    return null;
  }
}

/**
 * Tests only (T10, A): the direct Claude endpoint from DISTILL_CLAUDE_URL (loopback http(s) only), read only when not packaged and
 * DISTILL_E2E=1, like DISTILL_NETTING_URL. Run 1 has no real Claude URL (ISSUES 9), so a packaged app has no Claude route. The key is
 * never in the environment: the main process reads it from the credential store at each request.
 */
function claudeFromEnv() {
  if (app.isPackaged || process.env.DISTILL_E2E !== "1") return null;
  const raw = process.env.DISTILL_CLAUDE_URL;
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (!["http:", "https:"].includes(u.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return null;
    return { url: u.href.replace(/\/$/, "") };
  } catch {
    return null;
  }
}

/**
 * T14: the OS credential store for the Claude key. Tests only (unpackaged, DISTILL_E2E=1, and DISTILL_FAKE_CREDENTIALS_FILE an
 * absolute path): the fake file store of test/T14-CONTRACT.md. Otherwise Electron safeStorage (Planner (A)); where the OS gives no real
 * encryption (no keychain, or Linux's "basic_text" fallback) a key is refused.
 */
function credentialsStore(native, userData) {
  if (!app.isPackaged && process.env.DISTILL_E2E === "1") {
    const file = process.env.DISTILL_FAKE_CREDENTIALS_FILE;
    if (file && path.isAbsolute(file)) return native.createFileCredentials(fs, file);
    if (file) return null; // refused before this is reached (fakeCredentialsRefused), never the real store in its place
  }
  // safeStorage is asked only when a key is stored or read (src/settings/credentials.ts), never at start.
  return native.createSafeStorageCredentials({ fs, settingsDir: userData, safeStorage });
}

/** T14: Settings › Libraries' Browse: the OS folder dialog, over the window that asked. */
async function pickFolder(sender) {
  const win = BrowserWindow.fromWebContents(sender);
  const r = win ? await dialog.showOpenDialog(win, { properties: ["openDirectory"] }) : await dialog.showOpenDialog({ properties: ["openDirectory"] });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
}

// T12: corsEnabled lets the page load Excalidraw's fonts from dist/excalidraw-assets/ (a font load is a CORS request); without it the
// browser falls back to Excalidraw's CDN, which the CSP refuses.
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

/** The file of dist/ a distill://app/ request names, or null if it leaves dist/. */
function distFile(url) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  const rel = pathname === "/" || pathname === "" ? "index.html" : pathname.replace(/^\/+/, "");
  const file = path.resolve(DIST, rel);
  return file.startsWith(DIST + path.sep) ? file : null;
}

// A minimal Content-Security-Policy on the app's pages (review r1 nit 12): only the app's own scripts; inline styles
// (React style props, CodeMirror's injected styles); images also from blob: (pasted images) and data:. The Collide
// design system's styles.css @imports its fonts from Google Fonts, so those two hosts stay allowed (ISSUES row).
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' blob: data:",
  // T16: the inline player plays a recording from a blob: URL.
  "media-src 'self' blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

async function serveDist(request) {
  const file = distFile(request.url);
  if (!file) return new Response("Not found", { status: 404 });
  try {
    const res = await net.fetch(pathToFileURL(file).toString());
    if (!/\.html$/i.test(file) || !res.ok) return res;
    return new Response(res.body, { status: res.status, headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": CSP } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

const isAppUrl = (url) => {
  try {
    return new URL(url).origin === new URL(startUrl).origin;
  } catch {
    return false;
  }
};

app.setName(APP_NAME);
if (process.platform === "win32") app.setAppUserModelId(APP_ID);

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
});

// The main process's logic is TypeScript (src/native/ipc.ts over the T3 store, ISSUES 21), bundled to
// dist-electron/native.cjs by `pnpm build` (vite.electron.config.ts). Every handler checks event.senderFrame's URL.
const native = require(path.join(__dirname, "..", "dist-electron", "native.cjs"));
const { registerIpc } = native;

// T15 (ISSUES 105, Jolt T10 as the model): the demo build only (`pnpm dist:offline:demo` / `dist:linux-dir:demo` put `distillDemo: true` in the
// packaged package.json and keep dist-electron/fakes.cjs): packaged and launched with --distill-demo or DISTILL_DEMO=1, the sample data starts
// (a fake Netting host with a Shared library, and a Local library) and the page shows the "Demo data" badge. A normal packaged build has neither, so
// it never loads fakes.cjs. The test variables stay ignored in a packaged app, the demo included (every reader checks !app.isPackaged).
function readDistillDemo() {
  try {
    return native.distillDemoOf(require(path.join(__dirname, "..", "package.json")));
  } catch {
    return undefined;
  }
}
const demo = native.demoEnabled(app.isPackaged, readDistillDemo(), process.argv, process.env);
// The demo keeps its own settings beside the real ones, so its sample libraries never replace a user's (A).
if (demo) app.setPath("userData", path.join(app.getPath("userData"), "demo"));
let demoFakes = null;
async function startDemo(userData) {
  let fakes;
  try {
    fakes = require(path.join(__dirname, "..", "dist-electron", "fakes.cjs"));
  } catch (e) {
    throw new Error("This Distill build has no demo data: install the demo build (Distill-Setup-<version>-offline-demo.exe).", { cause: e });
  }
  demoFakes = await fakes.startDemoFakes(userData);
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(path.join(userData, "libraries.json"), JSON.stringify({ version: 1, libraries: demoFakes.libraries }, null, 2) + "\n");
  return demoFakes.netting;
}
let ipc = null;
// IPC callers must be the app's own page. A custom scheme's URL origin is "null" (as file: URLs are), so this compares
// the URL's start with the start URL instead of the origin.
const isAppPage = (url) => typeof url === "string" && url.startsWith(startUrl);

// Close/quit flush (T5, review r1 must-fix 1). A window's close is held until its page says every note's text is on
// disk ("distill:flushed"), or FLUSH_TIMEOUT_MS has passed, so a hung page cannot block quitting (A: 5 s). If the page
// says a note could not be saved, the window stays open once (the page shows which); the next close goes ahead.
const FLUSH_TIMEOUT_MS = 5000;
let flushSeq = 0;
const flushWaits = new Map();
ipcMain.on("distill:flushed", (event, token, clean) => {
  if (!isAppPage(event.senderFrame?.url)) return;
  const wait = flushWaits.get(token);
  if (wait && wait.contents === event.sender) wait.done(clean === true ? "clean" : "unsaved");
});

/** Ask the page to save every tab now: "clean", "unsaved", "timeout" or "gone". */
function askFlush(contents) {
  return new Promise((resolve) => {
    if (contents.isDestroyed() || contents.isCrashed()) return resolve("gone");
    let timer;
    const token = ++flushSeq;
    const done = (result) => {
      clearTimeout(timer);
      flushWaits.delete(token);
      resolve(result);
    };
    timer = setTimeout(() => done("timeout"), FLUSH_TIMEOUT_MS);
    flushWaits.set(token, { contents, done });
    contents.once("destroyed", () => done("gone"));
    contents.send("distill:flush", token);
  });
}

function holdCloseUntilFlushed(win) {
  let state = "open"; // "flushing" while the page saves, "closing" once it may go
  let warned = false;
  win.on("close", (event) => {
    if (state === "closing") return;
    // Cancels this close (and an app.quit() in progress); win.close() below closes it, and window-all-closed quits.
    event.preventDefault();
    if (state === "flushing") return;
    state = "flushing";
    void askFlush(win.webContents).then((result) => {
      if (win.isDestroyed()) return;
      if (result === "unsaved" && !warned) {
        warned = true;
        state = "open";
        return;
      }
      state = "closing";
      win.close();
    });
  });
}

function createMainWindow() {
  const win = new BrowserWindow({
    title: APP_NAME,
    width: 1440,
    height: 900,
    useContentSize: true,
    minWidth: 720,
    minHeight: 480,
    autoHideMenuBar: true,
    icon: windowIcon,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // Keep the window title "Distill" whatever the page sets.
  win.on("page-title-updated", (event) => event.preventDefault());
  holdCloseUntilFlushed(win);
  void win.loadURL(demo ? native.demoStartUrl(startUrl) : startUrl);
  return win;
}

/**
 * T14 review r1 should-fix 5: in a test run (unpackaged, DISTILL_E2E=1) a DISTILL_FAKE_CREDENTIALS_FILE that is not an absolute path
 * is refused loudly: one error line that names the variable (never its value or a file's contents), and the app exits with code 2,
 * so a test never quietly runs against the real store.
 */
function fakeCredentialsRefused() {
  const file = process.env.DISTILL_FAKE_CREDENTIALS_FILE;
  if (app.isPackaged || process.env.DISTILL_E2E !== "1" || !file || path.isAbsolute(file)) return false;
  process.stderr.write("Distill: DISTILL_FAKE_CREDENTIALS_FILE must be an absolute path; it is refused and the app stops (no credential store is used).\n");
  return true;
}

app.whenReady().then(async () => {
  if (fakeCredentialsRefused()) {
    app.exit(2);
    return;
  }
  protocol.handle(SCHEME, serveDist);
  const userData = app.getPath("userData");
  const demoNetting = demo ? await startDemo(userData) : null;
  ipc = registerIpc({ ipcMain, fs, settingsDir: userData, version: app.getVersion(), isAppUrl: isAppPage, netting: demoNetting || nettingFromEnv(), agent: agentFromEnv(), claude: claudeFromEnv(), pcName: pcNameFromEnv(), onDrainStep, credentials: credentialsStore(native, userData), pickFolder });
  createMainWindow();
});

app.on("window-all-closed", () => {
  ipc?.closeAll();
  if (demoFakes) void demoFakes.stop();
  app.quit();
});
