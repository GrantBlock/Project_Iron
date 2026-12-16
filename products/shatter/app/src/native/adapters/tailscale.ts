// T3: the Tailscale CLI adapter (`tailscale status --json`, `up`, `down`). The program runner is passed in (main.cjs
// gives it node:child_process execFile, no shell), so this is unit-tested with fakes and tests/fixtures/fake-tailscale.mjs.
// Never stores the Tailscale login (R4): parseStatus keeps only node names, addresses, online marks and OS; `up` is
// run with no auth key (S1: only `--login-server <url>` when a Headscale server is set); signing in stays in Tailscale's own app.
import { z } from "zod";
import { checkHeadscaleUrl } from "../headscale";

export type ExecResult = { stdout: string; stderr: string; code: number };
/** Runs a program (no shell). Resolves with its output and exit code; rejects with an error whose `code` is
 *  "ENOENT" when the program is not found. */
export type Exec = (cmd: string, args: string[]) => Promise<ExecResult>;

/** Tailscale's BackendState: "Running", "Stopped", "NeedsLogin", "Starting", … */
export type Backend = string;
export interface VpnNode {
  name: string;
  address: string;
  online: boolean;
  os: string;
  self: boolean;
}
export interface ParsedStatus {
  backend: Backend;
  self: VpnNode | null;
  nodes: VpnNode[];
}

export type AdapterState = "connected" | "connecting" | "off" | "not-installed";
export interface TailscaleReading {
  state: AdapterState;
  backend: Backend | null;
  self: VpnNode | null;
  nodes: VpnNode[];
  message?: string;
}

export interface TailscaleAdapter {
  status(): Promise<TailscaleReading>;
  up(): Promise<void>;
  down(): Promise<void>;
}

export const NOT_INSTALLED_MESSAGE = "Tailscale is not installed on this PC. Install Tailscale, then restart Shatter.";
export const NEEDS_LOGIN_MESSAGE = "Log in to Tailscale in its own app, then press Connect.";

// Only the fields Shatter shows; zod drops the rest (User, AuthURL, keys, …).
const NodeSchema = z.object({
  HostName: z.string().catch(""),
  DNSName: z.string().optional().catch(undefined),
  TailscaleIPs: z.array(z.string()).nullish().catch(null),
  Online: z.boolean().catch(false),
  OS: z.string().catch(""),
});
const StatusSchema = z.object({
  BackendState: z.string(),
  Self: NodeSchema.nullish(),
  Peer: z.record(z.string(), NodeSchema).nullish(),
});
type RawNode = z.infer<typeof NodeSchema>;

const toNode = (n: RawNode, self: boolean): VpnNode => ({
  name: n.HostName || (n.DNSName ?? "").split(".")[0] || "[unnamed]",
  address: n.TailscaleIPs?.[0] ?? "",
  online: n.Online,
  os: n.OS,
  self,
});

/** Parses `tailscale status --json`. Throws on bad JSON or a missing BackendState. Self first, then peers by name. */
export function parseStatus(json: string): ParsedStatus {
  const s = StatusSchema.parse(JSON.parse(json));
  const self = s.Self ? toNode(s.Self, true) : null;
  const peers = Object.values(s.Peer ?? {})
    .map((p) => toNode(p, false))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { backend: s.BackendState, self, nodes: self ? [self, ...peers] : peers };
}

/** The CLI: env SHATTER_TAILSCALE_BIN (A) when set and non-empty, else "tailscale" (on PATH). The override is for
 *  tests and development only: a packaged app always runs "tailscale". */
export function tailscaleBin(env: Record<string, string | undefined>, packaged = false): string {
  if (packaged) return "tailscale";
  const v = env.SHATTER_TAILSCALE_BIN;
  return v && v.trim() ? v : "tailscale";
}

const isMissing = (e: unknown) => !!e && typeof e === "object" && (e as { code?: unknown }).code === "ENOENT";

function stateOf(backend: Backend): { state: AdapterState; message?: string } {
  switch (backend) {
    case "Running":
      return { state: "connected" };
    case "Starting":
      return { state: "connecting" };
    case "NeedsLogin":
    case "NeedsMachineAuth":
      return { state: "off", message: NEEDS_LOGIN_MESSAGE };
    default:
      return { state: "off" };
  }
}

/** (A) How long `status --json` may take before it counts as a failure (a hung daemon must not stall the watcher). */
export const STATUS_TIMEOUT_MS = 5000;

/** S1: argv of `up`: ["up"] when no Headscale server is set or the value fails the check (checked again here, so a
 *  bad value can never reach the CLI), else ["up", "--login-server", "<url>"]. Never one string, never a shell. */
export function upArgs(headscaleUrl?: () => string): string[] {
  let raw: unknown;
  try {
    raw = headscaleUrl?.() ?? "";
  } catch {
    raw = "";
  }
  const c = typeof raw === "string" ? checkHeadscaleUrl(raw) : null;
  return c && c.ok && c.value ? ["up", "--login-server", c.value] : ["up"];
}

export function createTailscale(deps: { exec: Exec; bin?: string; statusTimeoutMs?: number; headscaleUrl?: () => string }): TailscaleAdapter {
  const bin = deps.bin ?? "tailscale";
  const limit = deps.statusTimeoutMs ?? STATUS_TIMEOUT_MS;
  const timed = <T>(p: Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`Tailscale did not answer within ${Math.round(limit / 1000)} s. Check that Tailscale is running.`)), limit);
      p.then(
        (v) => {
          clearTimeout(t);
          resolve(v);
        },
        (e: unknown) => {
          clearTimeout(t);
          reject(e);
        },
      );
    });
  const run = async (args: string[], what: string) => {
    const r = await deps.exec(bin, args).catch((e: unknown) => Promise.reject(isMissing(e) ? new Error(NOT_INSTALLED_MESSAGE) : e));
    if (r.code !== 0) {
      const why = (r.stderr || r.stdout).trim() || `exit code ${r.code}`;
      throw new Error(`Tailscale could not ${what} (${why}). On Windows, Shatter may need to run as administrator.`);
    }
  };
  return {
    async status() {
      let r: ExecResult;
      try {
        r = await timed(deps.exec(bin, ["status", "--json"]));
      } catch (e) {
        if (isMissing(e)) return { state: "not-installed", backend: null, self: null, nodes: [], message: NOT_INSTALLED_MESSAGE };
        throw e;
      }
      let parsed: ParsedStatus | null = null;
      try {
        parsed = parseStatus(r.stdout);
      } catch {
        // Not JSON, or no BackendState: the daemon did not answer (below).
      }
      if (!parsed) throw new Error(`Tailscale did not answer (${(r.stderr || "no status").trim()}). Check that Tailscale is running.`);
      const m = stateOf(parsed.backend);
      const reading: TailscaleReading = { state: m.state, backend: parsed.backend, self: parsed.self, nodes: parsed.nodes };
      if (m.message) reading.message = m.message;
      return reading;
    },
    up: () => run(upArgs(deps.headscaleUrl), "connect"),
    down: () => run(["down"], "disconnect"),
  };
}
