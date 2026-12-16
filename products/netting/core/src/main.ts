// SPDX-License-Identifier: AGPL-3.0-only
// Core entrypoint (NT15, ISSUES 6): env -> config; wildcard binds refused; the test hook only on loopback.
// NR1: flags from the host unit (repeatable --bind host:port, --data-dir, --first-run) override the env.
// NR9: --tls-port marks binds as HTTPS from the Netting CA; NETTING_TLS_HOSTNAME + ca.key give cfg.tls.
// NR2: speechUrl (NETTING_SPEECH_URL, loopback only) and speechTokenPath (NETTING_SPEECH_TOKEN_PATH) wire speech.
import { isIP } from "node:net";
import { pathToFileURL } from "node:url";
import { isAbsolute, join } from "node:path";
import { createCore, isLoopback, type Core, type CoreOptions } from "./server";
import type { TlsOptions } from "./tls/ca";
import { httpSpeech, parseSpeechUrl } from "./adapters/speech";
import { DEFAULT_SPEECH_TOKEN_PATH } from "./speechToken";
import { assertNotWildcard, isBindableHost } from "./security";
import { DEFAULT_AI_EGRESS } from "./egress";

export interface MainConfig { host: string; port: number; dataDir: string; testHook: boolean; allowedHosts: string[]; egressAllowlist: string[]; speechUrl: string; speechTokenPath: string; tls?: TlsOptions }

/** NR2 (A): the speech service's default loopback URL (netting-speech ExecStart --port 8765). */
export const DEFAULT_SPEECH_URL = "http://127.0.0.1:8765";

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
  const speechUrl = env.NETTING_SPEECH_URL ?? DEFAULT_SPEECH_URL;
  parseSpeechUrl(speechUrl); // throws at load: not http(s), not loopback, or carries credentials
  const rawTokenPath = env.NETTING_SPEECH_TOKEN_PATH || DEFAULT_SPEECH_TOKEN_PATH;
  // NR2 r2: `..` segments are refused in absolute and relative paths alike; NUL is refused too.
  if (rawTokenPath.includes("\0") || rawTokenPath.split(/[\\/]+/).includes("..")) throw new Error("NETTING_SPEECH_TOKEN_PATH must not contain .. segments");
  // (A) relative = under the data dir (kept: the NR2 r1 test requires it).
  const speechTokenPath = isAbsolute(rawTokenPath) ? rawTokenPath : join(dataDir, rawTokenPath);
  const tls = loadTls(env);
  return { host, port, dataDir, testHook, allowedHosts, egressAllowlist, speechUrl, speechTokenPath, ...(tls ? { tls } : {}) };
}

const TLS_HOSTNAME = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;

/** NR9: NETTING_TLS_HOSTNAME (the tailnet name), NETTING_TAILNET_IP, and ca.key from NETTING_CA_KEY_PATH or $CREDENTIALS_DIRECTORY. */
function loadTls(env: Record<string, string | undefined>): TlsOptions | undefined {
  const raw = env.NETTING_TLS_HOSTNAME?.trim();
  if (!raw) return undefined;
  const hostName = raw.replace(/\.$/, "").toLowerCase();
  if (!TLS_HOSTNAME.test(hostName) || isIP(hostName)) throw new Error("NETTING_TLS_HOSTNAME is not a valid host name");
  const caKeyPath = env.NETTING_CA_KEY_PATH || (env.CREDENTIALS_DIRECTORY ? join(env.CREDENTIALS_DIRECTORY, "ca.key") : undefined);
  if (!caKeyPath) throw new Error("NETTING_TLS_HOSTNAME is set but there is no CA key: set NETTING_CA_KEY_PATH or run under systemd with LoadCredential=ca.key ($CREDENTIALS_DIRECTORY)");
  const tailnetIp = env.NETTING_TAILNET_IP?.trim() || undefined;
  if (tailnetIp && !isIP(tailnetIp)) throw new Error("NETTING_TAILNET_IP is not an IP address");
  return { caKeyPath, hostName, tailnetIp };
}

/** NR2: the one place core is built from config: httpSpeech from cfg.speechUrl and the speech token path. */
export function createConfiguredCore(cfg: MainConfig, overrides: Partial<CoreOptions> = {}): Core {
  const { speechUrl, speechTokenPath, ...rest } = cfg;
  return createCore({
    ...rest, speechTokenPath, ...overrides,
    adapters: { speech: httpSpeech(speechUrl), ...overrides.adapters },
  });
}

export interface Bind { host: string; port: number; tls?: boolean }
export interface ParsedArgs { binds: Bind[]; dataDir: string | undefined; firstRun: boolean }

/** "host:port" or "[v6]:port" -> {host, port}; brackets stripped. Wildcard, empty host or bad port throw. */
export function parseBind(value: string): Bind {
  let host: string, portText: string;
  const v6 = /^\[([^\]]*)\]:(\d+)$/.exec(value);
  if (v6) { host = v6[1]!; portText = v6[2]!; }
  else {
    const i = value.lastIndexOf(":");
    if (i < 0 || value.indexOf(":") !== i) throw new Error(`--bind expects host:port or [ipv6]:port, got "${value}"`);
    host = value.slice(0, i); portText = value.slice(i + 1);
  }
  if (!host || !isBindableHost(host)) throw new Error(`Refusing to bind "${value}": not a specific IP or hostname (wildcard, empty or malformed)`);
  const port = /^\d{1,5}$/.test(portText) ? Number(portText) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`--bind "${value}": port must be 1-65535`);
  return { host, port };
}

/** NR1: argv without node and the script (process.argv.slice(2)). Unknown flags and missing values throw. */
export function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = { binds: [], dataDir: undefined, firstRun: false };
  const tlsPorts = new Set<number>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const eq = arg.startsWith("--") ? arg.indexOf("=") : -1;
    const flag = eq > 0 ? arg.slice(0, eq) : arg;
    const value = (): string => {
      if (eq > 0) return arg.slice(eq + 1);
      const next = argv[++i];
      if (next === undefined || next.startsWith("--")) throw new Error(`${flag} needs a value`);
      return next;
    };
    switch (flag) {
      case "--bind": out.binds.push(parseBind(value())); break;
      case "--data-dir": { const d = value(); if (!d) throw new Error("--data-dir needs a value"); out.dataDir = d; break; }
      case "--tls-port": {
        const v = value();
        const n = /^\d{1,5}$/.test(v) ? Number(v) : NaN;
        if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`--tls-port "${v}": port must be 1-65535`);
        tlsPorts.add(n); break;
      }
      case "--first-run": if (eq > 0) throw new Error("--first-run takes no value"); out.firstRun = true; break;
      default: throw new Error(`unknown argument: ${arg}`);
    }
  }
  for (const b of out.binds) if (tlsPorts.has(b.port)) b.tls = true;
  return out;
}

/** Starts core on every --bind (NR9: tls binds serve HTTPS from the Netting CA, plain binds are loopback only). */
export async function run(argv: string[], env: Record<string, string | undefined>): Promise<void> {
  const args = parseArgs(argv);
  const [first] = args.binds;
  const merged = { ...env };
  if (first) { merged.NETTING_BIND = first.host; merged.NETTING_PORT = String(first.port); }
  if (args.dataDir) merged.NETTING_DATA_DIR = args.dataDir;
  if (args.binds.length && !merged.NETTING_ALLOWED_HOSTS) merged.NETTING_ALLOWED_HOSTS = [...new Set([...args.binds.map((b) => b.host), "localhost"])].join(",");
  const cfg = loadConfig(merged);
  if (cfg.testHook && args.binds.some((b) => !isLoopback(b.host))) throw new Error("NETTING_TEST_HOOK=1 is only allowed when every bind is loopback");
  if (args.binds.some((b) => b.tls) && !cfg.tls) throw new Error("--tls-port needs NETTING_TLS_HOSTNAME (core.env) and the CA key");
  const core = createConfiguredCore(cfg, { firstRun: args.firstRun });
  const binds = args.binds.length ? args.binds : [{ host: cfg.host, port: cfg.port }];
  for (const b of await core.listenBinds(binds)) process.stdout.write(`netting core listening on ${b.url}\n`);
  const stop = () => { void core.close().finally(() => process.exit(0)); };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}

/** Process entry (also used by the packaged usr/lib/netting/core/main.js). */
export function start(argv: string[] = process.argv.slice(2), env: Record<string, string | undefined> = process.env): void {
  run(argv, env).catch((e) => {
    process.stderr.write(`netting core failed to start: ${(e as Error).message}\n`);
    process.exit(1);
  });
}

const isMain = typeof process !== "undefined" && process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) start();
