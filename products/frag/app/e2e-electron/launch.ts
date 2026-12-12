import { _electron as electron, type ElectronApplication } from "@playwright/test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Starts the Frag Electron app for a test (modelled on Collide's e2e-electron/launch.ts).
//
// What the app must provide:
//   - `FRAG_E2E=1` (set here; the main process ignores it in a packaged app): the main process exposes
//     globalThis.__fragMain, read only through electronApp.evaluate, documented in reference/HOOK.md:
//       { tray: Electron.Tray, trayToolTip: string, trayIcon: string, windowIcon: string }
//     tray is the app's Tray, trayToolTip the text passed to tray.setToolTip, trayIcon and windowIcon the absolute
//     paths given to new Tray(...) and to new BrowserWindow({ icon }). Electron has no getters for these.
//   - `FRAG_DEV_URL`: load the shell from the Vite dev server (Collide's COLLIDE_DEV_URL, renamed).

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
  /** Extra environment for the app (T4: FRAG_CLAUDE_BIN, FAKE_CLAUDE_*). The inherited ones listed in SCRUBBED are removed first. */
  env?: Record<string, string>;
  /** T6 (Lydia): start again in the temporary home of an earlier launch (`first.home`, closed with `close({ keep: true })`), so
   *  its user-data folder (settings, captures, threads) is the same. close() of this launch deletes the home as before. */
  home?: string;
}

/** Never inherited from the test runner's shell, so a launch is the same on every machine. */
const SCRUBBED = ["FRAG_DEV_URL", "FRAG_E2E", "FRAG_CLAUDE_BIN", "FAKE_CLAUDE_SIGNED_OUT", "FAKE_CLAUDE_MODE"];

export interface Launched {
  app: ElectronApplication;
  /** The temporary home of this launch; deleted on close. */
  home: string;
  /** The config folder the default user-data folder sits in (only with defaultUserData). */
  configHome: string;
  /** Close the app; the temporary home is deleted unless `keep` (T6: to launch again on the same user-data folder). */
  close(options?: { keep?: boolean }): Promise<void>;
}

export async function launch(options: LaunchOptions = {}): Promise<Launched> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !SCRUBBED.includes(key)) env[key] = value;
  }
  Object.assign(env, options.env);
  env.FRAG_E2E = "1";
  if (options.devUrl) env.FRAG_DEV_URL = options.devUrl;

  const home = options.home ?? realpathSync(mkdtempSync(join(tmpdir(), "frag-e2e-")));
  const configHome = join(home, "config");
  const args = [appDir];
  if (options.defaultUserData) {
    mkdirSync(configHome, { recursive: true });
    if (process.platform === "win32") env.APPDATA = configHome;
    else if (process.platform === "darwin") env.HOME = configHome;
    else env.XDG_CONFIG_HOME = configHome;
  } else {
    args.push(`--user-data-dir=${join(home, "user-data")}`);
  }
  if (rootOnLinux) args.push("--no-sandbox");
  const app = await electron.launch({ args, env });
  await app.firstWindow();
  return {
    app,
    home,
    configHome,
    close: async (closeOptions = {}) => {
      await app.close().catch(() => undefined);
      if (!closeOptions.keep) rmSync(home, { recursive: true, force: true });
    },
  };
}
