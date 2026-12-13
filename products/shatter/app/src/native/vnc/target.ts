// T8: VNC targets ("host", "host:port", "[v6]:port") and Grant's Settings field "VNC ports". Pure: shared by the
// renderer (the port filled in for a shortcut without one) and main (the bridge and the helper check the same way).

export interface VncTarget {
  host: string;
  port: number;
}

/** The port used when a shortcut has none and Settings → VNC ports is empty (A). */
export const DEFAULT_VNC_PORT = 5900;

const HOST = /^[A-Za-z0-9._-]+$/;
const V6 = /^[0-9A-Fa-f:.]+$/;
const PORT = /^\d{1,5}$/;

const portOf = (text: string): number | null => {
  if (!PORT.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= 65535 ? n : null;
};

/** "host", "host:port", "a.b.c.d[:port]" or "[v6]:port"; anything else is null. */
export function parseVncTarget(target: string, defaultPort: number): VncTarget | null {
  if (typeof target !== "string" || !target) return null;
  if (target.startsWith("[")) {
    const m = /^\[([^\]]+)\](?::(.*))?$/.exec(target);
    if (!m || !V6.test(m[1]) || !m[1].includes(":")) return null;
    if (m[2] === undefined) return { host: m[1], port: defaultPort };
    const port = portOf(m[2]);
    return port === null ? null : { host: m[1], port };
  }
  const parts = target.split(":");
  if (parts.length > 2) return null;
  const [host, rawPort] = parts;
  if (!host || !HOST.test(host)) return null;
  if (rawPort === undefined) return { host, port: defaultPort };
  const port = portOf(rawPort);
  return port === null ? null : { host, port };
}

/** "host:port", with an IPv6 address in brackets. */
export function formatVncTarget(t: VncTarget): string {
  return `${t.host.includes(":") ? `[${t.host}]` : t.host}:${t.port}`;
}

/** Whether the shortcut's own target names a port ("pc-2:5901"), or leaves it to Settings ("pc-2"). */
export function hasPort(target: string): boolean {
  return target.startsWith("[") ? /\]:\d+$/.test(target) : target.includes(":");
}

/** Settings → VNC ports: numbers separated by commas and/or spaces, in order, no duplicates; "" = []; a bad token = null. */
export function parsePorts(text: string): number[] | null {
  const tokens = String(text ?? "")
    .split(/[\s,]+/)
    .filter(Boolean);
  const out: number[] = [];
  for (const t of tokens) {
    const p = portOf(t);
    if (p === null) return null;
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

/** The port for a shortcut without one: the first of Settings → VNC ports, else 5900 (A). */
export function defaultVncPort(ports: readonly number[] | null | undefined): number {
  return ports && ports.length ? ports[0] : DEFAULT_VNC_PORT;
}

/** Ports a portless shortcut may be connected on through a bridge or the helper (A): the VNC display range
 *  5900–5999, plus any port of Settings → VNC ports the window passes in. */
export function portlessPortOk(port: number, extra: readonly number[] = []): boolean {
  return (port >= 5900 && port <= 5999) || extra.includes(port);
}
