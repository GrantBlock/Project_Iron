import { _electron as electron, type ElectronApplication } from "@playwright/test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Starts the Shatter Electron app for a test (modelled on Collide's e2e-electron/launch.ts).
//
// What the app must provide:
//   - `SHATTER_E2E=1` (set here; the main process ignores it in a packaged app): the main process exposes
//     globalThis.__shatterMain, read only through electronApp.evaluate, documented in reference/HOOK.md:
//       { tray: Electron.Tray, trayToolTip: string, trayIcon: string, windowIcon: string }
//     tray is the app's Tray, trayToolTip the text passed to tray.setToolTip, trayIcon and windowIcon the absolute
//     paths given to new Tray(...) and to new BrowserWindow({ icon }). Electron has no getters for these.
//   - `SHATTER_DEV_URL`: load the shell from the Vite dev server (Collide's COLLIDE_DEV_URL, renamed).

const appDir = fileURLToPath(new URL("..", import.meta.url));

// Chromium's own sandbox can't start as root on Linux (the cloud box, some CI).
const rootOnLinux = process.platform === "linux" && process.getuid?.() === 0;

export interface LaunchOptions {
  /** Load the shell from the Vite dev server. */
  devUrl?: string;
  /**
   * Leave Electron's user-data folder at its default (no --user-data-dir), under a temporary config home
   * (XDG_CONFIG_HOME on Linux, APPDATA on Windows, HOME on macOS), to check the folder's name.
   */
  defaultUserData?: boolean;
  /** T3: extra environment for the app (e.g. SHATTER_TAILSCALE_BIN, SHATTER_FAKE_TAILSCALE_STATE). */
  env?: Record<string, string>;
  /**
   * T2: written as settings.json in the user-data folder before the app starts (not with defaultUserData), e.g.
   * { saveLocation: "/tmp/x", port: 4xxxx }, or a function of this launch's temp home (to point inside it). The app
   * reads it on start (src/native/settings.ts).
   */
  settings?: Record<string, unknown> | ((home: string) => Record<string, unknown>);
  /**
   * T2: point the user's home folder at `<home>/home` (HOME on Linux and macOS, USERPROFILE on Windows), so the
   * default save location (<home>/Shatter/sessions (A)) is a temp folder.
   */
  isolateHome?: boolean;
}

export interface Launched {
  app: ElectronApplication;
  /** The temporary home of this launch; deleted on close. */
  home: string;
  /** The config folder the default user-data folder sits in (only with defaultUserData). */
  configHome: string;
  /** The user-data folder given with --user-data-dir (not with defaultUserData). */
  userData: string;
  /** The user's home folder of this launch (only with isolateHome). */
  userHome: string;
  close(): Promise<void>;
}

export async function launch(options: LaunchOptions = {}): Promise<Launched> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "SHATTER_DEV_URL" && key !== "SHATTER_E2E") env[key] = value;
  }
  env.SHATTER_E2E = "1";
  if (options.devUrl) env.SHATTER_DEV_URL = options.devUrl;
  Object.assign(env, options.env ?? {});

  const home = realpathSync(mkdtempSync(join(tmpdir(), "shatter-e2e-")));
  const configHome = join(home, "config");
  const userData = join(home, "user-data");
  const userHome = join(home, "home");
  const args = [appDir];
  if (options.isolateHome) {
    mkdirSync(userHome, { recursive: true });
    if (process.platform === "win32") env.USERPROFILE = userHome;
    else env.HOME = userHome;
  }
  if (options.defaultUserData) {
    mkdirSync(configHome, { recursive: true });
    if (process.platform === "win32") env.APPDATA = configHome;
    else if (process.platform === "darwin") env.HOME = configHome;
    else env.XDG_CONFIG_HOME = configHome;
  } else {
    args.push(`--user-data-dir=${userData}`);
    if (options.settings) {
      mkdirSync(userData, { recursive: true });
      writeFileSync(join(userData, "settings.json"), `${JSON.stringify(typeof options.settings === "function" ? options.settings(home) : options.settings, null, 2)}\n`, "utf8");
    }
  }
  if (rootOnLinux) args.push("--no-sandbox");
  const app = await electron.launch({ args, env });
  await app.firstWindow();
  return {
    app,
    home,
    configHome,
    userData,
    userHome,
    close: async () => {
      await app.close().catch(() => undefined);
      rmSync(home, { recursive: true, force: true });
    },
  };
}
