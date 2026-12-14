// SPDX-License-Identifier: AGPL-3.0-only
// Burst — Electron main process (B01: the Distill / shared shell's main process renamed and cut down to the empty
// frame). Opens the shell in a native-frame window with a locked-down page (contextIsolation on, sandbox on, no Node in
// the page), serves the Vite build from its own burst:// origin and exposes `window.burst` (electron/preload.cjs).
// The user-data folder is named after productName ("Burst"). No update feed.
"use strict";

const { app, BrowserWindow, ipcMain, net, protocol, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { setTimeout } = require("node:timers");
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

// The main process's logic is TypeScript (src/native/ipc.ts), bundled to dist-electron/native.cjs by `pnpm build`.
const { registerIpc, nettingOrigin, contentSecurityPolicy, parseFakeBanner, externalLinks, distFileFor, fileUrlInside } = require(path.join(__dirname, "..", "dist-electron", "native.cjs"));

/** The file of dist/ a burst://app/ request names, or null if it leaves dist/ (src/native/paths.ts). */
const distFile = (url) => distFileFor(url, DIST, path);

// B04: the one Netting origin the page may reach (dev: loopback only, BURST_NETTING_URL or the fake's 127.0.0.1:4317;
// packaged: none yet). The CSP allows only the app itself plus that origin for connect-src; no other network.
let NETTING = nettingOrigin(process.env.BURST_NETTING_URL, app.isPackaged);
let CSP = contentSecurityPolicy(NETTING);
// Dev only: the Netting token comes from BURST_NETTING_TOKEN (e.g. the fake's token); never a literal, never when packaged.
let DEV_TOKEN = app.isPackaged ? null : process.env.BURST_NETTING_TOKEN || null;
// B06: dev only, "this device" for the Local scope (else the page uses the first device Netting lists).
const THIS_DEVICE = app.isPackaged ? null : process.env.BURST_THIS_DEVICE || null;

// B06, e2e only (BURST_E2E=1, not packaged, no BURST_NETTING_URL / _TOKEN given): start the fake Netting server
// (`fake/cli.ts`, Node's type stripping) on a free loopback port and use the URL and token it prints, so the Electron
// tests load agents with no extra env. The child is stopped when Burst quits.
let fakeChild = null;
function startE2eFake() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    try {
      fakeChild = spawn("node", ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", path.join(__dirname, "..", "fake", "cli.ts")], {
        env: { ...process.env, BURST_FAKE_PORT: "0" },
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      return finish(null);
    }
    let buf = "";
    fakeChild.stdout.on("data", (d) => {
      buf += String(d);
      const hit = parseFakeBanner(buf);
      if (hit) finish(hit);
    });
    fakeChild.on("error", () => finish(null));
    fakeChild.on("exit", () => finish(null));
    setTimeout(() => finish(null), 10_000);
  });
}
const wantsE2eFake = () => !app.isPackaged && process.env.BURST_E2E === "1" && !process.env.BURST_NETTING_URL && !process.env.BURST_NETTING_TOKEN;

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

// B12 (A12): no background Chromium networking (component updater to redirector.gvt1.com, safe-browsing, domain
// reliability, hyperlink auditing pings, metrics, spell-check dictionaries: guardSession). Must run before "ready".
for (const sw of ["disable-component-update", "disable-background-networking", "no-pings", "disable-domain-reliability", "disable-breakpad", "no-default-browser-check", "no-first-run"]) {
  app.commandLine.appendSwitch(sw);
}
// Only feature names the Electron 33 binary contains (checked with `strings`); MediaRouter, OptimizationHints,
// AutofillServerCommunication and CertificateTransparencyComponentUpdater are not in it, so they were dropped (r1 nit).
app.commandLine.appendSwitch("disable-features", "SpareRendererForSitePerProcess");

/** B12 (A12): the only origins a request of the app's session may reach: burst://, dist/ files, the dev server, Netting. */
function allowedRequest(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === `${SCHEME}:` || ["data:", "blob:", "devtools:"].includes(u.protocol)) return true;
  // fileURLToPath + case-insensitive compare on Windows (src/native/paths.ts; review r1 must-fix).
  if (u.protocol === "file:") return fileUrlInside(url, DIST, path);
  const httpOrigin = `${u.protocol === "ws:" ? "http:" : u.protocol === "wss:" ? "https:" : u.protocol}//${u.host}`;
  if (startUrl !== APP_URL && httpOrigin === new URL(startUrl).origin) return true;
  return Boolean(NETTING) && httpOrigin === new URL(NETTING).origin;
}
// BURST_E2E only (not packaged): every request the session saw and every one it cancelled, read by the Electron e2e
// through `electronApp.evaluate(() => globalThis.__burstNet)`.
const netLog = !app.isPackaged && process.env.BURST_E2E === "1" ? { seen: [], blocked: [] } : null;
if (netLog) globalThis.__burstNet = netLog;
function guardSession(ses) {
  ses.webRequest.onBeforeRequest((details, callback) => {
    const ok = allowedRequest(details.url);
    if (netLog) {
      netLog.seen.push(details.url);
      if (!ok) netLog.blocked.push(details.url);
    }
    callback({ cancel: !ok });
  });
  // No spell-check dictionary downloads (Chromium fetches them from a Google CDN).
  // Turning spell-check off is not enough: Chromium still fetches the dictionary of every spell-check language
  // (redirector.gvt1.com/edgedl/chrome/dict/en-us-10-1.bdic, outside webRequest). No languages, no download (B12 r2).
  ses.setSpellCheckerEnabled?.(false);
  ses.setSpellCheckerLanguages?.([]);
}

app.setName(APP_NAME);
if (process.platform === "win32") app.setAppUserModelId(APP_ID);

// B07: links open in the system browser only when they pass src/native/links.ts (this repository's issues, pull
// requests and branch trees on https://github.com); every new window is denied and every other navigation blocked.
const links = externalLinks(shell);

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(links.openWindow);
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    links.open(url);
  });
});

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

app.whenReady().then(async () => {
  // First, before any await: Chromium starts the spell-check dictionary download (redirector.gvt1.com/edgedl/chrome/
  // dict/*.bdic) as soon as the session is up, so spell-check must be off and the filter on before anything else.
  guardSession(session.defaultSession);
  if (wantsE2eFake()) {
    const fake = await startE2eFake();
    const origin = fake ? nettingOrigin(fake.url, app.isPackaged) : null;
    if (fake && origin) {
      NETTING = origin;
      DEV_TOKEN = fake.token;
      CSP = contentSecurityPolicy(NETTING);
    }
  }
  protocol.handle(SCHEME, serveDist);
  ipc = registerIpc({
    ipcMain,
    version: app.getVersion(),
    isAppUrl: isAppPage,
    netting: NETTING && DEV_TOKEN ? { url: NETTING, token: DEV_TOKEN } : null,
    settings: { dir: app.getPath("userData"), io: { fs, path } },
    thisDeviceId: THIS_DEVICE,
  });
  createMainWindow();
});

process.on("exit", () => fakeChild?.kill());
app.on("will-quit", () => {
  fakeChild?.kill();
});

app.on("window-all-closed", () => {
  ipc?.closeAll();
  app.quit();
});
