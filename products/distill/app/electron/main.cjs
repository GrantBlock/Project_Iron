// SPDX-License-Identifier: AGPL-3.0-only
// Distill — Electron main process (T1, the Collide shell's main process renamed and cut down to the empty frame).
// Opens the shell in a native-frame window with a locked-down page (contextIsolation on, sandbox on, no Node in the
// page), serves the Vite build from its own distill:// origin and exposes `window.distill` (electron/preload.cjs).
// The user-data folder is named after productName ("Distill").
"use strict";

const { app, BrowserWindow, ipcMain, net, protocol } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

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
if (!app.isPackaged && process.env.DISTILL_E2E === "1") {
  globalThis.__distillMain = Object.freeze({ windowIcon });
}

protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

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

async function serveDist(request) {
  const file = distFile(request.url);
  if (!file) return new Response("Not found", { status: 404 });
  try {
    return await net.fetch(pathToFileURL(file).toString());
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

ipcMain.handle("distill:info", () => ({ ok: true, value: { kind: "desktop", version: app.getVersion() } }));

// T3 (A, ISSUES row): a read-only view of <userData>/libraries.json for the sidebar. The full store
// (src/native/libraries.ts, src/store/) is TypeScript; bundling it into the main process is the next step, so this
// mirrors its checks in plain CommonJS. No Netting host is configured in T3, so Shared libraries are unreachable.
const HIDDEN_DIRS = new Set([".obsidian", ".distill"]); // compared lower-case, as src/store/paths.ts does
function readLibraries() {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "libraries.json"), "utf8"));
  } catch {
    return [];
  }
  if (!raw || raw.version !== 1 || !Array.isArray(raw.libraries)) return [];
  const str = (v) => typeof v === "string" && v.length > 0;
  return raw.libraries.filter(
    (l) => l && str(l.id) && str(l.name) && str(l.root) && (l.scope === "local" || l.scope === "shared") && typeof l.isObsidianVault === "boolean",
  );
}
function listNotes(root) {
  const out = [];
  const walk = (dir, rel, depth) => {
    if (depth > 32 || out.length >= 5000) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!HIDDEN_DIRS.has(e.name.toLowerCase())) walk(path.join(dir, e.name), r, depth + 1);
      } else if (e.isFile() && e.name.toLowerCase().endsWith(".md")) out.push(r);
    }
  };
  walk(root, "", 0);
  return out.sort();
}
ipcMain.handle("distill:libraries", () => {
  const value = readLibraries().map((l) => {
    const base = { id: l.id, name: l.name, scope: l.scope, isObsidianVault: l.isObsidianVault };
    if (l.scope === "shared") return { ...base, reachable: false, status: "no-host", notes: [] };
    try {
      return { ...base, reachable: true, status: "local", notes: listNotes(l.root) };
    } catch {
      return { ...base, reachable: false, status: "local", notes: [] };
    }
  });
  return { ok: true, value };
});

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
  void win.loadURL(startUrl);
  return win;
}

app.whenReady().then(() => {
  protocol.handle(SCHEME, serveDist);
  createMainWindow();
});

app.on("window-all-closed", () => app.quit());
