// T2 (review round 1): where the Shatter host server listens. Kept in its own file, host.json in the user-data folder
// (%APPDATA%/Shatter/), beside settings.json: { "bindAddress": "<IP>" }. Default 127.0.0.1 (this PC only); T3 sets it
// to the Tailscale adapter's own address (SPEC: the tailnet address in production). A wildcard address (0.0.0.0, ::)
// is never used (A): the server would listen on every network the PC is on.
// (A) Not a field of settings.json: the T1/T2 tests pin settings.json's exact fields.

export const HOST_FILE = "host.json";
export const DEFAULT_BIND_ADDRESS = "127.0.0.1";

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-f:]+$/i;

/** One IP address the server may bind: IPv4 or IPv6, never a wildcard; anything else → null. */
export function validBindAddress(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const a = v.trim();
  if (IPV4.test(a)) return a === "0.0.0.0" ? null : a;
  if (IPV6.test(a) && a.includes(":") && a.length <= 39) return /^[0:]+$/.test(a) ? null : a.toLowerCase();
  return null;
}

export interface HostConfigDeps {
  fs: { existsSync(p: string): boolean; readFileSync(p: string, encoding: "utf8"): string };
  path: { join(...parts: string[]): string };
  userData: () => string;
}

/** The bind address from host.json; a missing, unreadable or unsafe value is the default 127.0.0.1. */
export function readBindAddress(deps: HostConfigDeps): string {
  try {
    const file = deps.path.join(deps.userData(), HOST_FILE);
    if (!deps.fs.existsSync(file)) return DEFAULT_BIND_ADDRESS;
    const v = JSON.parse(deps.fs.readFileSync(file, "utf8")) as { bindAddress?: unknown };
    return validBindAddress(v?.bindAddress) ?? DEFAULT_BIND_ADDRESS;
  } catch {
    return DEFAULT_BIND_ADDRESS;
  }
}
