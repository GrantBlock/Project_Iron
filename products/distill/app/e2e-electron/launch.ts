// SPDX-License-Identifier: AGPL-3.0-only
import { _electron as electron, type ElectronApplication } from "@playwright/test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Starts the Distill Electron app for a test (modelled on Frag's e2e-electron/launch.ts).
//
// What the app must provide:
//   - `DISTILL_E2E=1` (set here; ignored by the main process of a packaged app): the main process exposes
//     globalThis.__distillMain, read only through electronApp.evaluate, documented in reference/HOOK.md:
//       { windowIcon: string }   the absolute path given to new BrowserWindow({ icon }).
//     Electron has no getter for it. Without DISTILL_E2E=1, or in a packaged app, the global does not exist.
//   - `DISTILL_DEV_URL`: load the shell from the Vite dev server (Collide's dev-URL variable, renamed).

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
  /** Set DISTILL_E2E=1 (default true). False starts the app the way a user does: no main-process test hook. */
  e2e?: boolean;
  /** Extra environment for the app. The inherited ones listed in SCRUBBED are removed first. */
  env?: Record<string, string>;
  /** T16: extra Chromium switches (the fake microphone: `--use-fake-ui-for-media-stream`, `--use-fake-device-for-media-stream`). */
  chromiumArgs?: string[];
  /** Start again in the temporary home of an earlier launch (`first.home`, closed with `close({ keep: true })`). */
  home?: string;
}

/** Never inherited from the test runner's shell, so a launch is the same on every machine. */
const SCRUBBED = ["DISTILL_DEV_URL", "DISTILL_E2E"];

export interface Launched {
  app: ElectronApplication;
  /** The temporary home of this launch; deleted on close. */
  home: string;
  /** The config folder the default user-data folder sits in (only with defaultUserData). */
  configHome: string;
  /** Close the app; the temporary home is deleted unless `keep`. */
  close(options?: { keep?: boolean }): Promise<void>;
}

export async function launch(options: LaunchOptions = {}): Promise<Launched> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !SCRUBBED.includes(key)) env[key] = value;
  }
  Object.assign(env, options.env);
  if (options.e2e !== false) env.DISTILL_E2E = "1";
  if (options.devUrl) env.DISTILL_DEV_URL = options.devUrl;

  const home = options.home ?? realpathSync(mkdtempSync(join(tmpdir(), "distill-e2e-")));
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
  if (options.chromiumArgs) args.push(...options.chromiumArgs);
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
