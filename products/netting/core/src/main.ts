// SPDX-License-Identifier: AGPL-3.0-only
// Core entrypoint (NT15, ISSUES 6): env -> config; wildcard binds refused; the test hook only on loopback.
import { pathToFileURL } from "node:url";
import { createCore, isLoopback } from "./server";
import { assertNotWildcard } from "./security";
import { DEFAULT_AI_EGRESS } from "./egress";

export interface MainConfig { host: string; port: number; dataDir: string; testHook: boolean; allowedHosts: string[]; egressAllowlist: string[] }

export function loadConfig(env: Record<string, string | undefined>): MainConfig {
  const host = env.NETTING_BIND ?? "127.0.0.1";
  assertNotWildcard(host);
  const dataDir = env.NETTING_DATA_DIR;
  if (!dataDir) throw new Error("NETTING_DATA_DIR is required");
  const port = env.NETTING_PORT ? Number(env.NETTING_PORT) : 3800; // (A)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("NETTING_PORT is not a valid port");
  const testHook = env.NETTING_TEST_HOOK === "1";
  if (testHook && !isLoopback(host)) throw new Error("NETTING_TEST_HOOK=1 is only allowed with a loopback NETTING_BIND");
  const allowedHosts = env.NETTING_ALLOWED_HOSTS
    ? env.NETTING_ALLOWED_HOSTS.split(",").map((s) => s.trim()).filter(Boolean)
    : [host, "localhost"];
  // Egress default-deny (A, Planner 2026-12-14): always a list; an unset or empty env never means allow-all.
  const extra = (env.NETTING_EGRESS_ALLOWLIST ?? "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => s && !/[*?]/.test(s));
  const egressAllowlist = [...new Set([...DEFAULT_AI_EGRESS, ...extra])];
  return { host, port, dataDir, testHook, allowedHosts, egressAllowlist };
}

const isMain = typeof process !== "undefined" && process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const cfg = loadConfig(process.env);
  const core = createCore(cfg);
  core.listen().then(({ url }) => process.stdout.write(`netting core listening on ${url}\n`), (e) => {
    process.stderr.write(`netting core failed to start: ${(e as Error).message}\n`);
    process.exit(1);
  });
}
