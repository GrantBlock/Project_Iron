// Shatter — Electron main process (T1, the snip tool's main process renamed and cut down to the shell).
// Opens the shell in a native-frame window with a locked-down page (contextIsolation on, sandbox on, no Node in the
// page), serves the Vite build from its own shatter:// origin, exposes `window.shatter` (electron/preload.cjs), keeps
// settings.json in the user-data folder (%APPDATA%/Shatter/), runs the sessions and the Shatter host server (T2) and
// shows the tray icon.
// This file only creates windows and passes Electron's modules on: the logic lives in src/native/ (TypeScript,
// unit-tested), bundled to dist-electron/native.cjs by `pnpm build:electron`.
"use strict";

const { app, BrowserWindow, Menu, Tray, clipboard, dialog, globalShortcut, ipcMain, net, protocol, safeStorage, session, shell, webContents } = require("electron");
const { execFile, spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const nodeNet = require("node:net");
const os = require("node:os");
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
// T8b: Frag in the right sidebar (the engine, the capture, Pin to Clipboard, the frag:* IPC and preload live there).
const { setupFrag } = require("./frag-main.cjs");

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

/** This PC's node name: Tailscale Self, else the computer's name (T4), cut to the characters peer pull accepts. */
function sourcePC() {
  const name = (vpn && vpn.current().self && vpn.current().self.name) || os.hostname();
  return String(name).replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 128) || "pc";
}

const webPreferences = {
  preload: path.join(__dirname, "preload.cjs"),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  // T7: web sources show in an Electron <webview> in the viewing area. Every guest is locked down in
  // will-attach-webview below (no preload, no Node, sandboxed, http/https only, its own partition).
  webviewTag: true,
};

// T7: web sources (the <webview> guests and their own windows) live in a separate in-memory partition, so a page never
// shares storage or cookies with Shatter's own page; they get no permissions (camera, notifications, ...).
const WEB_PARTITION = "shatter-web";
// webContents ids of the windows opened for a web source that could not be embedded (they may navigate on http/https).
const webWindows = new Set();
// SHATTER_E2E=1 only: each path the app would pass to shell.openPath (nothing is really opened then), and each
// Open / Cancel question asked for a shortcut made on another PC (answered Cancel then).
const openedPaths = [];
const confirmPrompts = [];
// Review round 1: the <webview> guests whose view is in Control (keyboard allowed); every other guest gets no keys.
const guestControl = new Map();

let main = null;
let tray = null;
let runtime = null;
let vpn = null;
let collide = null;
let clipboardService = null;
let handoff = null;
let foreground = null;
let vncService = null;
let portsService = null;

// T3: runs the Tailscale CLI without a shell. ENOENT (not installed) rejects; any exit code resolves with the output.
const runCli = (cmd, args) =>
  new Promise((resolve, reject) => {
    // status must answer within 5 s (the adapter also gives up then); up and down may wait on Tailscale longer.
    execFile(cmd, args, { windowsHide: true, timeout: args[0] === "status" ? 5_000 : 60_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== "number") return reject(err);
      resolve({ stdout: String(stdout), stderr: String(stderr), code: err ? Number(err.code) : 0 });
    });
  });
const windowIcon = path.join(ICONS, native.WINDOW_ICON_FILE);

// T8: a program run without a shell, `input` on its stdin (Credential Manager's secret never goes in the arguments).
const runWithInput = (cmd, args, input) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, shell: false, timeout: 20_000, stdio: ["pipe", "pipe", "ignore"] });
    let stdout = "";
    child.stdout.on("data", (d) => (stdout += String(d)));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout, code: typeof code === "number" ? code : 1 }));
    child.stdin.on("error", () => undefined);
    child.stdin.end(input === undefined ? "" : input);
  });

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
    // T8: the window's VNC views end with it (and the helper's server with them).
    if (vncService) void vncService.closeAll();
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

// Every page, present and future, stays on the app: no pop-ups, no navigation or redirect elsewhere. T7: only
// Shatter's own page may attach a <webview>, only of an http(s) page, and the guest gets safe preferences whatever the
// page asked for; a guest (or a web source's own window) may navigate on http/https only.
app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  const web = () => contents.getType() === "webview" || webWindows.has(contents.id);
  contents.on("will-attach-webview", (event, prefs, params) => {
    if (web() || !isAppUrl(contents.getURL()) || !native.isWebUrl(params.src)) {
      event.preventDefault();
      return;
    }
    delete prefs.preload;
    delete prefs.preloadURL;
    Object.assign(prefs, {
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      plugins: false,
      experimentalFeatures: false,
      partition: WEB_PARTITION,
    });
    delete params.allowpopups;
    params.partition = WEB_PARTITION;
  });
  if (contents.getType() === "webview") {
    // View only blocks the keyboard here, whatever has focus inside the page (its own autofocus included).
    contents.on("before-input-event", (event) => {
      if (!guestControl.get(contents.id)) event.preventDefault();
    });
    const id = contents.id;
    contents.once("destroyed", () => guestControl.delete(id));
  }
  const allowed = (url) => (web() ? native.isWebUrl(url) : isAppUrl(url));
  contents.on("will-navigate", (event, url) => {
    if (!allowed(url)) event.preventDefault();
  });
  contents.on("will-redirect", (event, url) => {
    if (!allowed(url)) event.preventDefault();
  });
});

/** T7: a web source the viewing area could not embed, in a window of its own: no preload, no Node, its partition. */
function openWebWindow(url) {
  if (!native.isWebUrl(url)) throw new Error("Only http:// and https:// shortcuts open in a window of their own.");
  const win = new BrowserWindow({
    title: native.APP_NAME,
    width: 1200,
    height: 800,
    autoHideMenuBar: true,
    icon: windowIcon,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, partition: WEB_PARTITION },
  });
  const id = win.webContents.id;
  webWindows.add(id);
  win.on("closed", () => webWindows.delete(id));
  void win.loadURL(url);
}

/** Review round 1: Control (true) or View only for one guest of Shatter's own window. */
function setGuestInput(id, control) {
  const wc = webContents.fromId(id);
  if (!wc || wc.isDestroyed() || wc.getType() !== "webview" || !wc.hostWebContents || !isAppUrl(wc.hostWebContents.getURL())) return;
  guestControl.set(id, control === true);
}

/** T7 review: before an external open of a shortcut made on another PC: Open / Cancel (Cancel the default). */
async function confirmOpen(shortcut) {
  const t = native.confirmText(shortcut);
  if (testHook) {
    confirmPrompts.push({ label: shortcut.label, type: shortcut.type, target: shortcut.target, message: t.message, detail: t.detail });
    return false;
  }
  const options = { type: "warning", title: native.APP_NAME, message: t.message, detail: t.detail, buttons: t.buttons, defaultId: t.defaultId, cancelId: t.cancelId, noLink: true };
  const r = main && !main.isDestroyed() ? await dialog.showMessageBox(main, options) : await dialog.showMessageBox(options);
  return r.response === 0;
}

/** T7: folder, app and claude-code shortcuts: path checks, an existence check, then shell.openPath. */
function openShortcut(shortcut) {
  return native.openShortcut(shortcut, {
    platform: process.platform,
    stat: async (p) => {
      // Never touch a network or device path, not even with stat (it can send this PC's credentials to that server).
      if (/^[\\/]{2}/.test(p)) return null;
      try {
        const st = await fs.promises.stat(p);
        return { isDirectory: st.isDirectory(), isFile: st.isFile() };
      } catch (e) {
        if (e && (e.code === "ENOENT" || e.code === "ENOTDIR")) return null;
        throw e;
      }
    },
    openPath: async (p) => {
      if (testHook) {
        openedPaths.push(p);
        return "";
      }
      return shell.openPath(p);
    },
  });
}

if (process.platform === "win32") app.setAppUserModelId(APP_ID);

app.whenReady().then(() => {
  protocol.handle(SCHEME, serveDist);
  const webSession = session.fromPartition(WEB_PARTITION);
  webSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  webSession.setPermissionCheckHandler(() => false);
  // settings.json sits in the user-data folder (%APPDATA%/Shatter/, from productName).
  const settings = native.createSettings({ fs, path, userData: () => app.getPath("userData") });
  // T2: sessions in the save location (Shatter host) or from the host (Connected PC); the host server starts only
  // once an access password is set. Every change goes to the window.
  runtime = native.createRuntime({
    // T10 review: a saved chat to this PC's computer name is refused here (use its mesh name or address).
    localNames: () => [os.hostname()],
    fs,
    path,
    http,
    crypto,
    fetch: globalThis.fetch,
    home: () => app.getPath("home"),
    userData: () => app.getPath("userData"),
    settings,
    secrets: {
      isAvailable: () => safeStorage.isEncryptionAvailable(),
      encrypt: (text) => safeStorage.encryptString(text),
      decrypt: (data) => safeStorage.decryptString(Buffer.from(data)),
    },
    onEvent: (e) => {
      if (main && !main.isDestroyed()) main.webContents.send(native.EVENT_CHANNELS.sessions, e);
    },
    // T4: every communal clip the host stored, to the window's Clipboard.
    onClip: (clip) => {
      if (main && !main.isDestroyed()) main.webContents.send(native.EVENT_CHANNELS.clips, clip);
    },
    // T5: an Unpin on any PC; this PC's name for peer pull and its answers from the local clip history.
    onClipRemoved: (e) => {
      if (main && !main.isDestroyed()) main.webContents.send(native.EVENT_CHANNELS.clipRemoved, e);
    },
    // T6: every summary the host stored, to the window's Summaries list.
    onSummary: (summary) => {
      if (main && !main.isDestroyed()) main.webContents.send(native.EVENT_CHANNELS.summaries, summary);
    },
    pcName: () => sourcePC(),
    answerPeer: (r) => (clipboardService ? clipboardService.answer(r) : Promise.resolve({ ok: false, status: 404 })),
    // T8: the host server's /vnc bridge for Connected PCs: only configured vnc shortcuts on the mesh.
    vncAllow: (host, port) => (vncService ? vncService.bridgeAllow(host, port) : Promise.resolve(false)),
    vncResolve: (host) => (vncService ? vncService.bridgeResolve(host) : host),
  });
  // T3: the mesh VPN. While connected the host server listens on this PC's tailnet address (host.json), else 127.0.0.1.
  vpn = native.createVpnService({
    exec: runCli,
    env: process.env,
    packaged: app.isPackaged,
    onChange: (s) => {
      if (main && !main.isDestroyed()) main.webContents.send(native.EVENT_CHANNELS.vpn, s);
    },
    hostConfig: { fs, path, userData: () => app.getPath("userData") },
    applyBind: () => runtime.apply(),
    // S1: the Headscale server from Settings, read on every Connect (`up --login-server <url>`; empty = plain `up`).
    headscaleUrl: () => settings.get().headscaleUrl,
    onError: (e) => process.emitWarning(`Shatter: the host bind address did not follow the mesh VPN (${e instanceof Error ? e.message : String(e)})`),
  });
  vpn.start();
  void runtime.apply();
  // T4: the watched Collide folders (read only); new markups and .md files go to the host as communal clips of the
  // session in front, stamped with this PC's node name (Tailscale Self, else the computer's name).
  collide = native.createCollideService({
    fs,
    path,
    userData: () => app.getPath("userData"),
    documents: () => app.getPath("documents"),
    appData: () => app.getPath("appData"),
    clips: runtime.clips,
    sourcePC,
    onFlagged: (item) => process.emitWarning(`Shatter: ${item.name} holds a password, key or token (${item.reasons.join(", ")}), so it was not shared.`),
  });
  collide.start();
  // T5: clipboard capture (polled every 500 ms) into this PC's local clip history for the session in front; Pin,
  // Unpin and Pull through the runtime. Windows pieces (copied files, private clips, the foreground app) are adapters.
  foreground = native.createForegroundWatcher({ spawn, platform: process.platform });
  clipboardService = native.createClipboardService({
    clipboard: native.createClipboardReader({
      clipboard,
      platform: process.platform,
      statSize: (p) => {
        try {
          const st = fs.statSync(p);
          return st.isFile() ? st.size : null;
        } catch {
          return null;
        }
      },
    }),
    foreground,
    privacy: native.createPrivacyCheck({ clipboard, platform: process.platform }),
    fs,
    path,
    userData: () => app.getPath("userData"),
    tempDir: () => app.getPath("temp"),
    openPath: async (p) => {
      const err = await shell.openPath(p);
      if (err) throw new Error(`Shatter could not open ${path.basename(p)} (${err}).`);
    },
    clips: runtime.clips,
    sourcePC,
    onChanged: () => {
      if (main && !main.isDestroyed()) main.webContents.send(native.EVENT_CHANNELS.copies);
    },
  });
  clipboardService.start();
  // Improvement 10 (A: a global shortcut): Ctrl+Shift+P pins the newest copy of the session in front.
  try {
    globalShortcut.register("CommandOrControl+Shift+P", () => {
      clipboardService.pinLatest().catch((e) => process.emitWarning(`Shatter: the copy was not pinned (${e instanceof Error ? e.message : String(e)})`));
    });
  } catch {
    /* another app holds the shortcut: Pin in the sidebar still works */
  }
  // T9: Open port. Scans only when the window asks, only a node of the mesh as it is now (R8). Tests only
  // (SHATTER_E2E=1): SHATTER_SCAN_HOSTS / SHATTER_SCAN_PORTS (where to connect, which ports) and SHATTER_LOCAL_PORT.
  const scanEnv = testHook ? native.readScanEnv(process.env) : {};
  portsService = native.createPortsService({
    vpn: () => vpn.current(),
    net: { createConnection: (o) => nodeNet.createConnection({ host: o.host, port: o.port }) },
    scanHosts: scanEnv.scanHosts,
    scanPorts: scanEnv.scanPorts,
    onOpen: (e) => {
      if (main && !main.isDestroyed()) main.webContents.send(native.EVENT_CHANNELS.portOpen, e);
    },
  });
  const localPortEnv = testHook ? Number(process.env.SHATTER_LOCAL_PORT) : NaN;
  // T6: the Claude Code hand-off: the inbox <home>/Shatter/inbox (the `shatter` command and the SessionEnd hook drop
  // summaries and clips there) and the local-only port 127.0.0.1:3601 for `shatter sessions`.
  handoff = native.createHandoffService({
    fs,
    path,
    http,
    home: () => app.getPath("home"),
    sessions: runtime.sessions,
    clips: runtime.clips,
    summaries: runtime.summaries,
    sourcePC,
    localPort: Number.isInteger(localPortEnv) && localPortEnv >= 1 && localPortEnv <= 65535 ? localPortEnv : undefined,
    openPort: (t) => portsService.openPort(t),
    onUnsorted: (rows) => {
      if (main && !main.isDestroyed()) main.webContents.send(native.EVENT_CHANNELS.unsorted, rows);
    },
    onFlagged: (f) => process.emitWarning(`Shatter: ${f.name} in the inbox holds a password, key or token (${f.reasons.join(", ")}), so it was not shared.`),
    onError: (e) => process.emitWarning(`Shatter: inbox: ${e instanceof Error ? e.message : String(e)}`),
  });
  void handoff.start();
  // T8: embedded VNC. The Shatter helper starts this PC's VNC server on request (tests: SHATTER_VNC_BIN, bound to the
  // mesh address; Windows: UltraVNC with Grant's ultravnc.ini only, which decides its binding); its password lives only in Windows Credential Manager (tests:
  // the SHATTER_FAKE_CREDENTIALS file, honoured only with SHATTER_E2E=1).
  const credentials = native.createCredentialStore({ platform: process.platform, exec: runWithInput, fakeFile: testHook ? process.env.SHATTER_FAKE_CREDENTIALS || undefined : undefined });
  const overrideBin = testHook ? process.env.SHATTER_VNC_BIN || "" : "";
  const vncAdapter = overrideBin
    ? native.createVncServerAdapter({ bin: overrideBin, spawn, env: process.env })
    : process.platform === "win32"
      ? // UltraVNC ignores --bind/--port and the password variable: it starts only with Grant's ultravnc.ini (Settings).
        native.createVncServerAdapter({ bin: native.ULTRAVNC_BIN, spawn, env: process.env, args: native.ultravncArgs, needsSettingsFile: true })
      : { start: () => Promise.reject(new Error("this PC has no VNC server Shatter can start (UltraVNC on Windows). Start one yourself, then open the shortcut again.")), stop: () => Promise.resolve() };
  const vncHelper = native.createVncHelper({
    adapter: vncAdapter,
    credentials,
    meshAddress: () => {
      const v = vpn.current();
      return v.state === "connected" && v.self && v.self.address ? v.self.address : null;
    },
  });
  vncService = native.createVncService({
    // T9: a session's vnc PortConnections are found by id like its saved shortcuts (and checked the same way).
    // T9: a session's vnc PortConnections are found by id like its saved shortcuts (and checked the same way).
    // T10: a saved chat opens as one of them (a mesh node only).
    shortcuts: async (sessionId) => [...(await runtime.shortcuts.list(sessionId)), ...portsService.shortcuts(sessionId)],
    allShortcuts: async () => {
      const all = await runtime.sessions.list();
      const lists = await Promise.all(all.map((s) => runtime.shortcuts.list(s.id).catch(() => [])));
      return lists.flat();
    },
    vpn: () => vpn.current(),
    localNames: () => [os.hostname()],
    mode: () => settings.get().mode,
    helper: vncHelper,
    credentials,
    dial: (port, host) => nodeNet.connect({ port, host }),
    probe: (host, port) => native.probe(host, port),
    viaHost: (target) => {
      const a = runtime.bridgeAccess();
      if (!a) return Promise.reject(new Error("This PC is not connected to a Shatter host. Check Settings → This computer."));
      return native.connectWs({ request: http.request, host: a.host, port: a.port, path: `/vnc?target=${encodeURIComponent(target)}`, headers: { "x-shatter-key": a.key } });
    },
  });
  // T10: the Shatter helper that brings a saved chat to the front (D25). Tests only (SHATTER_E2E=1):
  // SHATTER_FAKE_CHAT_HELPER = a log file (one JSON line per request, nothing opened) or "off" (no helper, R9).
  // Windows: this PC's helper opens only a checked claude.ai link in the default browser; another node has no helper
  // transport yet (A), so its VNC session shows the desktop.
  const fakeChatHelper = testHook ? process.env.SHATTER_FAKE_CHAT_HELPER || "" : "";
  const chatLog = fakeChatHelper && fakeChatHelper !== "off" ? native.logChatAdapter((file, line) => fs.appendFileSync(file, line, "utf8"), fakeChatHelper) : null;
  const localChat = native.localChatAdapter({ openExternal: (url) => shell.openExternal(url) });
  const isThisPc = (node) => {
    const n = String(node).toLowerCase();
    const v = vpn.current();
    // This PC by its mesh name or address only (a saved chat's node is never loopback or the computer name).
    return !!v.self && (v.self.name.toLowerCase() === n || v.self.address.toLowerCase() === n);
  };
  const chatHelper = (node) => {
    if (fakeChatHelper) return chatLog;
    return process.platform === "win32" && isThisPc(node) ? localChat : null;
  };
  // S13: the Project Iron builds section: launcher calls only (Shatter never runs a process for it). The base is
  // http://127.0.0.1:4400; SHATTER_IRON_DEMO_URL (a loopback http URL) is read only under SHATTER_E2E=1.
  const builds = native.createBuildsService({ fetch: (...a) => globalThis.fetch(...a), env: testHook ? process.env : {} });
  // S6: Settings → Frag (frag.json in the user-data folder), one store for the bridge and the Frag engine.
  const fragSettings = native.createFragSettings({ fs, path, userData: () => app.getPath("userData") });
  native.registerBridge({
    ipcMain,
    fragSettings,
    chatHelper,
    builds,
    vnc: vncService,
    ports: portsService,
    isTrusted: isAppUrl,
    settings,
    runtime,
    vpn,
    collide,
    // S2: a Collide tab's files, only in the session's folder or a Collide folder (main checks every path, realpath too).
    collideTabs: native.createCollideTabFiles({
      fs,
      path,
      sessionFolder: (id) => (runtime && runtime.sessionFolder ? runtime.sessionFolder(id) : null),
      collideFolders: () => (collide ? collide.folders().folders : []),
    }),
    clipboard: clipboardService,
    handoff,
    openShortcut,
    openWebWindow,
    confirmOpen,
    setGuestInput,
    trust: native.createTrustStore({ fs, path, userData: () => app.getPath("userData") }),
    pcName: sourcePC,
    platform: process.platform === "win32" || process.platform === "darwin" ? process.platform : "linux",
    chooseFolder: async (current) => {
      const options = { title: "Save location", properties: ["openDirectory", "createDirectory"], defaultPath: current || undefined };
      const r = main && !main.isDestroyed() ? await dialog.showOpenDialog(main, options) : await dialog.showOpenDialog(options);
      return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
    },
    saveFile: async (name, data) => {
      const options = { title: "Export session", defaultPath: path.join(app.getPath("downloads"), name), filters: [{ name: "Zip", extensions: ["zip"] }] };
      const r = main && !main.isDestroyed() ? await dialog.showSaveDialog(main, options) : await dialog.showSaveDialog(options);
      if (r.canceled || !r.filePath) return null;
      fs.writeFileSync(r.filePath, Buffer.from(data));
      return r.filePath;
    },
  });
  setupFrag({ app, session, ipcMain, native, isAppUrl, getMain: () => main, clips: runtime.clips, sourcePC, fragSettings });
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
    globalThis.__shatterMain = Object.freeze({ tray, trayToolTip: created.toolTip, trayIcon: created.icon, windowIcon, openedPaths, confirmPrompts, buildsBase: builds.base });
  }
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => {
  if (tray && !tray.isDestroyed()) tray.destroy();
  if (vpn) vpn.stop();
  if (collide) collide.stop();
  if (clipboardService) clipboardService.stop();
  if (handoff) void handoff.stop();
  if (foreground) foreground.stop();
  if (vncService) void vncService.closeAll();
  globalShortcut.unregisterAll();
  if (runtime) void runtime.close();
});
