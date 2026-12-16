// SPDX-License-Identifier: AGPL-3.0-only
// Jolt — Electron main process (T1, the Collide shell's main process renamed and cut down to the shell).
// Opens the shell in a native-frame window with a locked-down page (contextIsolation on, sandbox on, no Node in the
// page), serves the Vite build from its own jolt:// origin, exposes `window.jolt` (electron/preload.cjs), keeps
// settings.json in the user-data folder (%APPDATA%/Jolt/, the demo flavour %APPDATA%/Jolt Demo/; T12) and shows the tray icon.
// This file only creates windows and passes Electron's modules on: the logic lives in src/native/ (TypeScript,
// unit-tested), bundled to dist-electron/native.cjs by `pnpm build:electron`.
"use strict";

const { app, BrowserWindow, Menu, Tray, clipboard, dialog, ipcMain, nativeImage, net, protocol, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

function loadNative() {
  try {
    return require("../dist-electron/native.cjs");
  } catch (e) {
    throw new Error('dist-electron/native.cjs is missing or broken: run "pnpm build:electron" and start Jolt again.', { cause: e });
  }
}
const native = loadNative();

const APP_ID = "com.blockconcepts.jolt";
const APP_ID_DEMO = "com.blockconcepts.jolt.demo"; // electron-builder.demo.cjs appId
const SCHEME = native.SCHEME;
const APP_URL = `${SCHEME}://app/`;
const DIST = path.join(__dirname, "..", "dist");
const ICONS = path.join(__dirname, "icons");

// Dev only: `pnpm electron:dev` passes the Vite server's address. Only plain http on this machine is accepted.
// A packaged app never reads it and always serves its own build.
const devUrl = app.isPackaged ? undefined : native.devServerUrl(process.env.JOLT_DEV_URL);
const startUrl = devUrl || APP_URL;

// Tests only (e2e-electron/launch.ts): JOLT_E2E=1 records what the tray and the window were given on
// globalThis.__joltMain (reference/HOOK.md). A packaged app never reads it.
const testHook = native.testHookEnabled(app.isPackaged, process.env);

// T2, tests and dev only: JOLT_FAKES=1 starts the fake Netting core and Agent in this process (test/fakes, bundled to
// dist-electron/fakes.cjs, which a packaged app does not contain) and points the Agent client at the fake Agent.
const useFakesDev = native.fakesEnabled(app.isPackaged, process.env);
// T10 (ISSUES 26): the demo build only (`pnpm dist:offline:demo` puts `joltDemo: true` in the packaged package.json and
// keeps fakes.cjs): packaged and launched with --jolt-demo or JOLT_DEMO=1, the same fakes start and the page shows the
// "Demo data" badge. A normal packaged build has neither, so it never starts fakes.
function readJoltDemo() {
  if (!app.isPackaged) return undefined;
  try {
    return native.joltDemoOf(require("../package.json"));
  } catch {
    return undefined;
  }
}
const demo = native.demoEnabled(app.isPackaged, readJoltDemo(), process.argv, process.env);
// T12 (ISSUES 26): the packaged demo flavour keeps its own user-data folder (%APPDATA%/Jolt Demo/), with or without the
// switch, so it never touches the real app's settings, cache or tokens (%APPDATA%/Jolt/). Set before anything reads it.
const userDataFolder = native.userDataName({ packaged: app.isPackaged, joltDemo: readJoltDemo(), argv: process.argv, env: process.env });
// Only packaged: dev and unpackaged runs keep Electron's default folder. An explicit --user-data-dir (Chromium switch)
// wins only unpackaged or with the JOLT_E2E test hook, so a packaged demo can never be pointed at the real Jolt folder.
const userDataDirGiven = (!app.isPackaged || testHook) && app.commandLine.hasSwitch("user-data-dir");
if (app.isPackaged && !userDataDirGiven) app.setPath("userData", path.join(app.getPath("appData"), userDataFolder));
// T12, Planner (A): the demo flavour (packaged and joltDemo, as userDataName) has its own Windows AppUserModelId, so it
// does not group with the real app on the taskbar.
const demoFlavour = app.isPackaged && readJoltDemo() === true;
const useFakes = useFakesDev || demo;
// T3, tests and dev only: JOLT_AGENT_URL=<loopback http> joins another Agent (a second Jolt instance on the first one's
// fakes); with it set no fakes start. A packaged app never reads it.
const agentOverride = native.agentUrlFromEnv(app.isPackaged, process.env);
function loadFakes() {
  try {
    return require("../dist-electron/fakes.cjs");
  } catch (e) {
    throw new Error(demo ? "This Jolt build has no demo data: install the demo build (Jolt-Setup-<version>-offline-demo.exe)." : 'JOLT_FAKES=1 needs dist-electron/fakes.cjs: run "pnpm build:electron" and start Jolt again.', { cause: e });
  }
}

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

let main = null;
let tray = null;
let agentClient = null;
let fakes = null;
let pickers = null;
const windowIcon = path.join(ICONS, native.WINDOW_ICON_FILE);

// The same locked-down page for every window (the main one and each picker): no Node, isolated, sandboxed.
// R2-7: `extra` = the main window's additionalArguments (DEMO_CONTROL_ARG only while the fakes run: the preload then
// exposes window.jolt.demo, the "Netting offline" switch); a picker window never gets it.
const webPreferences = (extra = []) => ({
  preload: path.join(__dirname, "preload.cjs"),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  ...(extra.length ? { additionalArguments: extra } : {}),
});

function createMainWindow() {
  const win = new BrowserWindow({
    title: native.APP_NAME,
    width: 1440,
    height: 900,
    useContentSize: true,
    minWidth: 720,
    minHeight: 480,
    autoHideMenuBar: true,
    show: false,
    icon: windowIcon,
    webPreferences: webPreferences(fakes ? [native.DEMO_CONTROL_ARG] : []),
  });
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => {
    main = null;
  });
  void win.loadURL(demo ? native.demoStartUrl(startUrl) : startUrl);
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

if (process.platform === "win32") app.setAppUserModelId(demoFlavour ? APP_ID_DEMO : APP_ID);

app.whenReady().then(async () => {
  protocol.handle(SCHEME, serveDist);
  if (useFakes) fakes = await loadFakes().startFakes();
  // settings.json sits in the user-data folder (%APPDATA%/Jolt/, from productName); a missing file is written with the
  // defaults here, at the first start.
  const settings = native.createSettings({ fs, path, userData: () => app.getPath("userData") });
  // The Agent on this PC: the fake one with JOLT_FAKES=1 (or JOLT_AGENT_URL), else the saved address (T9, default
  // 127.0.0.1:3800, A, ISSUES 2). Every caller below gets the base "" and `agentFetch`, which sends its /v1/ path to the
  // address in use, so saving another address in Settings moves all of them at once (src/native/settingsMain.ts).
  const route = native.createAgentRoute(native.startAgentUrl(settings.get(), agentOverride || (fakes ? fakes.agent.url : undefined)));
  const agentFetch = route.wrap((url, init) => globalThis.fetch(url, init));
  const agentUrl = "";
  agentClient = native.createAgentClient({ fetch: agentFetch, agentUrl });
  // T3: Shared through the Agent's /v1/core/* relay, never core directly.
  const shared = native.createHttpApi(agentFetch, agentUrl);
  // T4: This PC through the Agent's /v1/local/* (Jolt never touches the disk for This PC itself), and the key-file log (J8).
  // T9: made again when the Agent changes (it caches the Agent's Local root); the bridge reaches the current one.
  let localApi = native.createHttpLocalApi(agentFetch, agentUrl);
  const local = new Proxy({}, { get: (_t, key) => (typeof localApi[key] === "function" ? localApi[key].bind(localApi) : localApi[key]) });
  const keyfile = native.createKeyfileLog();
  // Jolt's own session downloads nothing and grants no permission (Jolt asks for none in T1).
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on("will-download", (event) => event.preventDefault());
  const explorer = native.createExplorerStore({ fs, path, userData: () => app.getPath("userData") });
  const files = native.createFilesBridge({
    fs,
    path,
    api: shared,
    showOpen: async () => {
      const opts = { title: "Add files to Shared", properties: ["openFile", "multiSelections"] };
      const r = main && !main.isDestroyed() ? await dialog.showOpenDialog(main, opts) : await dialog.showOpenDialog(opts);
      return r.canceled ? [] : r.filePaths;
    },
    // T9b: Add photos (several) / Add snip (one): images only.
    showOpenImages: async (multiple) => {
      const opts = {
        title: multiple ? "Add photos to the session" : "Add a snip to the session",
        properties: multiple ? ["openFile", "multiSelections"] : ["openFile"],
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp"] }],
      };
      const r = main && !main.isDestroyed() ? await dialog.showOpenDialog(main, opts) : await dialog.showOpenDialog(opts);
      return r.canceled ? [] : r.filePaths;
    },
    showSave: async (name) => {
      const opts = { title: "Download", defaultPath: name };
      const r = main && !main.isDestroyed() ? await dialog.showSaveDialog(main, opts) : await dialog.showSaveDialog(opts);
      return r.canceled || !r.filePath ? null : r.filePath;
    },
    isOffline: () => agentClient.status().state === "unreachable",
  });
  const contents = () => (main && !main.isDestroyed() ? main.webContents : null);
  const asker = native.createConflictAsker((id, view) => native.sendConflictRequest(contents, isAppUrl, id, view));
  const resolveConflict = native.createResolveConflict({ api: shared, ask: asker.ask });
  // T6: the clip history; Copy goes to Electron's clipboard. JOLT_E2E records what crossed on jolt:clipboard-* (HOOK.md).
  const clips = native.createClipboardMain({
    fetch: agentFetch,
    agentUrl,
    writeText: (text) => clipboard.writeText(text),
    writeImage: (png) => {
      const image = nativeImage.createFromBuffer(Buffer.from(png));
      if (image.isEmpty()) throw new Error("The image could not be read.");
      clipboard.writeImage(image);
    },
  });
  // T7: pins and other PCs' clips through the Agent's core relay; the main process pins its own copy of a clip.
  const pinsMain = native.createPinsMain({
    fetch: agentFetch,
    agentUrl,
    clipboard: clips,
    thisDevice: async () => (await shared.thisDevice()).id,
    netting: () => agentClient.status().state,
  });
  const clipLog = [];
  const ipcLog = testHook ? (channel, value) => clipLog.push(Object.freeze({ channel, json: JSON.stringify(value) })) : undefined;
  // T8: one separate always-on-top window per Save request (src/native/picker.ts, until R2-3); the approval prompt and `open`
  // go to the main window. R2-2: a pick request has no window: the main window is shown and its page opens a request tab;
  // Open in <Host> sends references, which picker.ts looks up again in this process's own listings.
  pickers = native.createPickerHost({
    fetch: agentFetch,
    agentUrl,
    events: agentClient,
    resolve: { listShared: (p) => shared.list(p), local, clips: () => clips.list() },
    onPickRequest: () => showMain(),
    onRequestsChanged: () => native.sendRequestsChanged(contents, isAppUrl),
    openWindow: (req, title, onClosed) => {
      const win = new BrowserWindow({ ...native.pickerWindowOptions(title), icon: windowIcon, webPreferences: webPreferences() });
      // The window keeps the picker's title (the page sets the same text).
      win.on("page-title-updated", (event) => event.preventDefault());
      win.once("ready-to-show", () => {
        win.show();
        win.focus();
      });
      const senderId = win.webContents.id;
      win.on("closed", onClosed);
      void win.loadURL(native.pickerUrl(startUrl, req.requestId));
      return {
        senderId,
        close: () => {
          if (!win.isDestroyed()) win.close();
        },
      };
    },
  });
  const hostApps = native.httpHostApps(agentFetch, agentUrl, agentClient);
  // T9: Settings: settings.json (checked in the main process), a changed address moves every Agent caller, the saved clip
  // limits go to the Agent on Save and again on every (re)connect; window.jolt.agent for the Netting and Device cards.
  const settingsMain = native.createSettingsMain({
    store: settings,
    route,
    fetch: (url, init) => globalThis.fetch(url, init),
    client: agentClient,
    onSwitch: () => {
      localApi = native.createHttpLocalApi(agentFetch, agentUrl);
    },
  });
  // R2-7: the "Netting offline" demo switch, only while the fakes run (unpackaged JOLT_FAKES=1 or the packaged demo flavour
  // with its switch): the fake Agent's demo-only route. Without fakes the channels refuse and the preload exposes nothing.
  const demoControl = fakes ? native.createDemoControl({ fetch: (url, init) => globalThis.fetch(url, init), fakeAgentUrl: fakes.agent.url }) : undefined;
  native.registerBridge({ demo: demoControl, ipcMain, isTrusted: isAppUrl, settings: settingsMain, agent: settingsMain.agent, netting: agentClient, shared, explorer, files, conflict: asker, clipboard: clips, picker: pickers, hostApps, local, keyfile, pins: pinsMain, ipcLog });
  native.forwardHostApps(hostApps, contents, isAppUrl, () => {
    if (main && !main.isDestroyed()) showMain();
  });
  native.forwardNetting(agentClient, contents, isAppUrl);
  native.forwardItemChanged(agentClient, contents, isAppUrl);
  native.forwardClipChanges(agentClient, clips, contents, isAppUrl, ipcLog);
  native.forwardPins(agentClient, pinsMain, contents, isAppUrl);
  agentClient.start();
  // The packaged app has no menu bar; dev keeps Electron's default menu for reload and DevTools.
  if (app.isPackaged) Menu.setApplicationMenu(null);
  main = createMainWindow();
  // After the main window, so a request already waiting at start finds it (its page reads the open picks when it loads).
  pickers.start();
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
    const hook = { tray, trayToolTip: created.toolTip, trayIcon: created.icon, windowIcon };
    // T2: the fakes' own controllers (stop/start/setOnline, capture), only with JOLT_FAKES=1 as well.
    if (fakes) hook.fakes = Object.freeze({ core: fakes.core, agent: fakes.agent });
    // T3: the next Add files uses these paths instead of the native dialog; resolveConflict as the Agent will call it.
    hook.setNextPick = (paths) => files.setNextPick(paths);
    hook.resolveConflict = (request) => resolveConflict(request);
    // T6: what the main process last handed to Electron's clipboard, and the log of the jolt:clipboard-* channels.
    hook.lastClipboardWrite = () => clips.lastWrite();
    hook.clipboardIpcLog = () => clipLog.map((e) => ({ channel: e.channel, json: e.json }));
    // T4: a copy of the key-file log ({ at, pattern, action }[]).
    hook.keyfileLog = () => keyfile.entries();
    globalThis.__joltMain = Object.freeze(hook);
  }
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => {
  if (tray && !tray.isDestroyed()) tray.destroy();
  pickers?.stop();
  agentClient?.stop();
  if (fakes) {
    void fakes.agent.stop();
    void fakes.core.stop();
  }
});
