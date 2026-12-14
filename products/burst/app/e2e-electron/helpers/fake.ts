// SPDX-License-Identifier: AGPL-3.0-only
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";

// B13 (Planner-approved fixture change): the Electron tests start the fake Netting server themselves and give its URL and
// token to the launched app (BURST_NETTING_URL / BURST_NETTING_TOKEN). The release main process starts no child.
const appDir = fileURLToPath(new URL("../..", import.meta.url));
export const FAKE_TOKEN = "test-token";

export interface RunningFake {
  url: string;
  stop(): Promise<void>;
}

/** Starts `node --experimental-strip-types fake/cli.ts` on a free port (BURST_FAKE_PORT=0) and reads the printed URL. */
export async function startFake(): Promise<RunningFake> {
  const child: ChildProcess = spawn(
    process.execPath,
    ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "fake/cli.ts"],
    { cwd: appDir, env: { ...process.env, BURST_FAKE_PORT: "0" }, stdio: ["ignore", "pipe", "inherit"] },
  );
  const url = await new Promise<string>((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => reject(new Error("fake did not print its URL within 15 s")), 15_000);
    child.stdout!.on("data", (d) => {
      buf += String(d);
      const m = /(http:\/\/127\.0\.0\.1:\d+)/.exec(buf);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    child.on("error", (e) => reject(e));
    child.on("exit", (code) => reject(new Error(`fake exited early (${code})`)));
  });
  return {
    url,
    stop: () =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once("exit", () => resolve());
        child.kill("SIGTERM");
        setTimeout(() => child.kill("SIGKILL"), 3000).unref();
      }),
  };
}

/** Environment for electron.launch: BURST_NETTING_URL / BURST_NETTING_TOKEN set, BURST_E2E and BURST_DEV_URL removed. */
export function appEnv(fake: RunningFake, extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  delete env.BURST_DEV_URL;
  delete env.BURST_E2E;
  env.BURST_NETTING_URL = fake.url;
  env.BURST_NETTING_TOKEN = FAKE_TOKEN;
  return { ...env, ...extra };
}
