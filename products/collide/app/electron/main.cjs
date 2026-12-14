// Collide — Electron main process.
// T13: shell. Opens the editor in a native-frame window with a locked-down page
// (contextIsolation on, sandbox on, no Node in the page).
// T14: the `window.collide` bridge (electron/preload.cjs). Capture and crop.
// T15: the snip's window moves, the overlay window, settings.json and the global
// hotkey, copyImage.
// T16: markup folders under Documents/Collide/Markups and the Open folder dialog.
// RUN3 T35: Collide files (.collide) in the same folder, and the Open dialog for them and for markups.
// RUN3 T36: storage on the server PC (Server mode): this main process is the Node side; no network port yet.
// Updates (Grant 2026-11-17): the installed app checks Collide's release folder on Cloudflare (src/native/updates.ts;
// electron-updater in dist-electron/updater.cjs, loaded only when this copy can update itself).
// T8a: Frag (packages/frag) docked in the editor: the engine and the capture of Collide's own viewing area (src/frag/main.ts),
// its IPC, and a second preload (frag-preload.cjs, window.fragHost) for Collide's pages.
// This file only creates windows and passes Electron's modules on: the logic
// lives in src/native/ and src/snip/crop.ts (TypeScript, unit-tested) and is
// bundled to dist-electron/native.cjs by `pnpm build:electron`.
"use strict";

const { app, BrowserWindow, Menu, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, nativeImage, net, protocol, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { execFile } = require("node:child_process");
// T8a: Frag's wiring lives in frag-main.cjs (engine, capture, IPC, preload), so this file still touches no file itself.
const { setupFrag } = require("./frag-main.cjs");

function loadNative() {
  try {
    return require("../dist-electron/native.cjs");
  } catch (e) {
    throw new Error('dist-electron/native.cjs is missing or broken — run "pnpm build:electron" and start Collide again.', { cause: e });
  }
}
const native = loadNative();

const APP_ID = "com.blockconcepts.collide";
const SCHEME = "collide";
const APP_URL = `${SCHEME}://app/`;
const DIST = path.join(__dirname, "..", "dist");

// Dev only: `pnpm electron:dev` passes the Vite server's address. Only plain
// http on this machine is accepted. A packaged app never reads it and always
// serves its own build.
const devUrl = app.isPackaged ? undefined : native.devServerUrl(process.env.COLLIDE_DEV_URL);
const startUrl = devUrl || APP_URL;

// The Vite build uses absolute asset paths (/assets/...), so it is served from
// its own secure origin instead of file://.
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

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

// Test only: `COLLIDE_FAKE_CAPTURE=1` swaps the screen grab for a fixed pattern
// (src/native/fakeCapturer.ts) so the snip can run end to end without a real
// screen. A packaged app never reads it.
const fakeCapture = !app.isPackaged && process.env.COLLIDE_FAKE_CAPTURE === "1";

const webPreferences = {
  preload: path.join(__dirname, "preload.cjs"),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
};

let editor = null;
/** { window, loaded } once a snip has needed it. */
let overlay = null;
let quitting = false;
/** What loading settings.json and registering the hotkey gave (the page reads it at startup). */
let settingsStatus = null;

function createEditorWindow(screen) {
  const win = new BrowserWindow({
    title: native.APP_NAME,
    // T50: 1280 x 800 and the minimum are the page area (content size), not the outer window.
    width: 1280,
    height: 800,
    useContentSize: true,
    minWidth: native.MIN_WIDTH,
    minHeight: native.MIN_HEIGHT,
    // T50 (A): no menu bar taking page height in a dev build (Alt shows it); the packaged app has no menu at all.
    autoHideMenuBar: true,
    show: false,
    icon: path.join(__dirname, "icons", "icon.png"),
    webPreferences,
  });

  // T50 review (A): on a small or high-scaling screen keep the window and its minimum inside the work area.
  native.fitWindow(win, screen.getDisplayMatching(win.getBounds()).workArea);
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => {
    editor = null;
    // The overlay is never the last window: without the editor there is nothing to snip for.
    if (overlay && !overlay.window.isDestroyed()) overlay.window.destroy();
  });
  void win.loadURL(startUrl);
  return win;
}

// The capture overlay, as the Rust shell configured it: transparent, frameless,
// always on top, not in the taskbar, hidden until a snip shows it. Not OS-
// fullscreen: that would pick the monitor the window is on, not the captured one.
function createOverlayWindow() {
  const win = new BrowserWindow({
    title: "Collide overlay",
    show: false,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    fullscreenable: false,
    hasShadow: false,
    // The page decodes and shows the frozen frame while the window is still hidden.
    webPreferences: { ...webPreferences, backgroundThrottling: false },
  });
  const loaded = new Promise((resolve) => {
    win.webContents.once("did-finish-load", resolve);
    win.webContents.once("did-fail-load", resolve);
    win.once("closed", resolve);
  });
  // Alt+F4 on the overlay must not strand a snip with the editor hidden: Esc cancels instead.
  win.on("close", (event) => {
    if (!quitting && editor && !editor.isDestroyed()) event.preventDefault();
  });
  win.on("closed", () => {
    if (overlay && overlay.window === win) overlay = null;
  });
  void win.loadURL(new URL("overlay.html", startUrl).toString());
  return { window: win, loaded };
}

function broadcast(channel, ...args) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, ...args);
  }
}

// Every page, present and future, stays on the app: no pop-ups, no webviews,
// no navigation or redirect to anywhere else.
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

/** Put a file on the clipboard as a file (pastes as an attachment): PowerShell on Windows, AppleScript on macOS, a URI list on Linux. */
function putFileOnClipboard(file) {
  const run = native.fileClipboardCommand(process.platform, file);
  if (!run) {
    clipboard.writeBuffer("text/uri-list", Buffer.from(`${pathToFileURL(file).href}\r\n`));
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    execFile(run.command, run.args, { env: { ...process.env, ...(run.env || {}) }, windowsHide: true, timeout: 15000 }, (err, _out, stderr) =>
      err ? reject(new Error(String(stderr || err.message).trim())) : resolve(),
    );
  });
}

app.whenReady().then(() => {
  protocol.handle(SCHEME, serveDist);
  setupFrag({ app, session, ipcMain, native, isAppUrl, getEditor: () => editor });
  // `screen` can only be used once the app is ready.
  const { screen } = require("electron");
  const decodePng = (png) => nativeImage.createFromBuffer(Buffer.from(png.buffer, png.byteOffset, png.byteLength));
  const markups = native.createMarkups({
    fs,
    path,
    documents: () => app.getPath("documents"),
    showOpenDialog: (options) => (editor && !editor.isDestroyed() ? dialog.showOpenDialog(editor, options) : dialog.showOpenDialog(options)),
  });
  // T48: the compact view: the page area becomes the panel's width and the compact block's height, docked right.
  const collapse = native.createCollapse({
    editor: () => editor,
    workArea: (bounds) => screen.getDisplayMatching(bounds).workArea,
    zoom: () => (editor && !editor.isDestroyed() ? editor.webContents.getZoomFactor() : 1),
    // T50: Expand puts back the full view's minimum (src/native/minSize.ts).
    minimum: () => ({ width: native.MIN_WIDTH, height: native.MIN_HEIGHT }),
  });
  // Updates: only the installed Windows app updates itself; the portable exe and dev builds say why not.
  const updateBlocked = native.cannotUpdate({ packaged: app.isPackaged, platform: process.platform, portable: !!process.env.PORTABLE_EXECUTABLE_DIR });
  let updater = null;
  let updaterFailed = null;
  if (!updateBlocked) {
    try {
      updater = require("../dist-electron/updater.cjs").autoUpdater;
    } catch (e) {
      updaterFailed = `Collide's updater did not load (${e && e.message ? e.message : e}). Download the newest installer.`;
    }
  }
  const updates = native.createUpdates({
    updater,
    unsupported: updateBlocked || updaterFailed || undefined,
    current: app.getVersion(),
    fs,
    path,
    userData: () => app.getPath("userData"),
    now: () => new Date(),
    broadcast: (status) => broadcast(native.UPDATE_STATUS_CHANNEL, status),
    setInterval,
    setTimeout,
  });
  native.registerBridge({
    ipcMain,
    screen,
    desktopCapturer,
    decodePng,
    isTrusted: isAppUrl,
    broadcast,
    windows: native.createChoreography({
      editor: () => editor,
      overlay: () => {
        if (!overlay || overlay.window.isDestroyed()) overlay = createOverlayWindow();
        return overlay;
      },
    }),
    copyImage: (png) => native.copyImage(png, { imageFromPng: decodePng, writeImage: (image) => clipboard.writeImage(image) }),
    settingsStatus: () => settingsStatus,
    // T31, T48: collapsed, the window becomes the compact view at the right of its screen (src/native/collapse.ts).
    collapse: collapse.apply,
    // Files only under Documents/Collide/Markups: src/native/markups.ts checks every path.
    markups,
    // RUN3 T35: .collide files in the same folder, checked the same way (src/native/collideFiles.ts).
    collideFiles: native.createCollideFiles({
      fs,
      path,
      documents: () => app.getPath("documents"),
      showOpenDialog: (options) => (editor && !editor.isDestroyed() ? dialog.showOpenDialog(editor, options) : dialog.showOpenDialog(options)),
    }),
    // Grant 2026-12-12: Save into Downloads, Save as (the save dialog), Copy a file onto the clipboard (src/native/downloads.ts).
    downloads: native.createDownloads({
      fs,
      path,
      downloads: () => app.getPath("downloads"),
      temp: () => app.getPath("temp"),
      showSaveDialog: (options) => (editor && !editor.isDestroyed() ? dialog.showSaveDialog(editor, options) : dialog.showSaveDialog(options)),
      putFile: (file) => putFileOnClipboard(file),
    }),
    // RUN3 T36: the storage folder's size and count, and keep the newest N (storage.json and storage.log in user data).
    storage: native.createStorage({ fs, path, documents: () => app.getPath("documents"), userData: () => app.getPath("userData"), now: () => new Date(), markups }),
    updates,
    capturer: fakeCapture
      ? native.fakeCapturer({
          screen,
          createBitmap: (bgra, size) => nativeImage.createFromBitmap(Buffer.from(bgra.buffer, bgra.byteOffset, bgra.byteLength), size),
        })
      : undefined,
  });
  // settings.json sits in the user-data folder; the hotkey in it (default Ctrl+Alt+S) asks the editor for a snip.
  settingsStatus = native.setupHotkey(app.getPath("userData"), { fs, path, mac: process.platform === "darwin" }, globalShortcut, () =>
    broadcast(native.SNIP_REQUEST_CHANNEL),
  );
  // Same as the Rust shell's window: the native frame only, no menu bar.
  // Dev keeps Electron's default menu for reload and DevTools.
  if (app.isPackaged) Menu.setApplicationMenu(null);
  editor = createEditorWindow(screen);
  updates.start();
});

app.on("before-quit", () => {
  quitting = true;
});
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("window-all-closed", () => app.quit());
