// Shatter — Electron main process (T1, the snip tool's main process renamed and cut down to the shell).
// Opens the shell in a native-frame window with a locked-down page (contextIsolation on, sandbox on, no Node in the
// page), serves the Vite build from its own shatter:// origin, exposes `window.shatter` (electron/preload.cjs), keeps
// settings.json in the user-data folder (%APPDATA%/Shatter/) and shows the tray icon.
// This file only creates windows and passes Electron's modules on: the logic lives in src/native/ (TypeScript,
// unit-tested), bundled to dist-electron/native.cjs by `pnpm build:electron`.
"use strict";

const { app, BrowserWindow, Menu, Tray, ipcMain, net, protocol } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

function loadNative() {
  try {
    return require("../dist-electron/native.cjs");
  } catch (e) {
    throw new Error('dist-electron/native.cjs is missing or broken: run "pnpm build:electron" and start Shatter again.', { cause: e });
  }
}
const native = loadNative();

const APP_ID = "com.blockconcepts.shatter";
const SCHEME = "shatter";
const APP_URL = `${SCHEME}://app/`;
const DIST = path.join(__dirname, "..", "dist");
const ICONS = path.join(__dirname, "icons");

// Dev only: `pnpm electron:dev` passes the Vite server's address. Only plain http on this machine is accepted.
// A packaged app never reads it and always serves its own build.
const devUrl = app.isPackaged ? undefined : native.devServerUrl(process.env.SHATTER_DEV_URL);
const startUrl = devUrl || APP_URL;

// Tests only (e2e-electron/launch.ts): SHATTER_E2E=1 records what the tray and the window were given on
// globalThis.__shatterMain (reference/HOOK.md). A packaged app never reads it.
const testHook = !app.isPackaged && process.env.SHATTER_E2E === "1";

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
let tray = null;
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
  win.on("closed", () => {
    main = null;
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

// Every page, present and future, stays on the app: no pop-ups, no webviews, no navigation or redirect elsewhere.
app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  contents.on("will-redirect", (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
});

if (process.platform === "win32") app.setAppUserModelId(APP_ID);

app.whenReady().then(() => {
  protocol.handle(SCHEME, serveDist);
  native.registerBridge({
    ipcMain,
    isTrusted: isAppUrl,
    // settings.json sits in the user-data folder (%APPDATA%/Shatter/, from productName).
    settings: native.createSettings({ fs, path, userData: () => app.getPath("userData") }),
  });
  // The packaged app has no menu bar; dev keeps Electron's default menu for reload and DevTools.
  if (app.isPackaged) Menu.setApplicationMenu(null);
  main = createMainWindow();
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
    globalThis.__shatterMain = Object.freeze({ tray, trayToolTip: created.toolTip, trayIcon: created.icon, windowIcon });
  }
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => {
  if (tray && !tray.isDestroyed()) tray.destroy();
});
