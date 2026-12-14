// SPDX-License-Identifier: AGPL-3.0-only
// Burst — Electron main process (B01: the Distill / shared shell's main process renamed and cut down to the empty
// frame). Opens the shell in a native-frame window with a locked-down page (contextIsolation on, sandbox on, no Node in
// the page), serves the Vite build from its own burst:// origin and exposes `window.burst` (electron/preload.cjs).
// The user-data folder is named after productName ("Burst"). No update feed.
"use strict";

const { app, BrowserWindow, ipcMain, net, protocol } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const APP_NAME = "Burst";
const APP_ID = "com.blockconcepts.burst";
const SCHEME = "burst";
const APP_URL = `${SCHEME}://app/`;
const DIST = path.join(__dirname, "..", "dist");
const windowIcon = path.join(__dirname, "icons", process.platform === "win32" ? "icon.ico" : "icon.png");

/** Dev only: BURST_DEV_URL loads the shell from the Vite dev server; only plain http on this machine. */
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
const startUrl = devServerUrl(process.env.BURST_DEV_URL) || APP_URL;

protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

/** The file of dist/ a burst://app/ request names, or null if it leaves dist/. */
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

// A minimal Content-Security-Policy on the app's pages: only the app's own scripts, styles and images; no network.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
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
// IPC callers must be the app's own page. A custom scheme's URL origin is "null", so compare the URL's start instead.
const isAppPage = (url) => typeof url === "string" && url.startsWith(startUrl);

app.setName(APP_NAME);
if (process.platform === "win32") app.setAppUserModelId(APP_ID);

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
});

// The main process's logic is TypeScript (src/native/ipc.ts), bundled to dist-electron/native.cjs by `pnpm build`.
const { registerIpc } = require(path.join(__dirname, "..", "dist-electron", "native.cjs"));
let ipc = null;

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
  // Keep the window title "Burst" whatever the page sets.
  win.on("page-title-updated", (event) => event.preventDefault());
  void win.loadURL(startUrl);
  return win;
}

app.whenReady().then(() => {
  protocol.handle(SCHEME, serveDist);
  ipc = registerIpc({ ipcMain, version: app.getVersion(), isAppUrl: isAppPage });
  createMainWindow();
});

app.on("window-all-closed", () => {
  ipc?.closeAll();
  app.quit();
});
