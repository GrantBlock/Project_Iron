// H7 S4a: does a port's app refuse to be framed by Hoard? A browser hides a refused frame from the parent (Chromium
// fires `load` on its error page and sends the parent no violation event), so the load timeout alone cannot tell
// (ISSUES 18, A). Hoard therefore also reads the port's framing headers with one HEAD request to the proxy URL; that
// needs the proxy to expose them to the Hoard origin (CORS with credentials; the fake does, Netting's proxy would).
// Without that the probe answers "unknown" and the load timeout and the frame's own message are the only signals.

export type FrameProbe = "refused" | "allowed" | "unknown";

/** Load timeout (TEST-CONTRACT H7: at most 8 s, A). */
export const FRAME_LOAD_TIMEOUT_MS = 8000;
/** How long the header probe may take before it counts as "unknown". */
export const PROBE_TIMEOUT_MS = 3000;

const originOf = (u: string): string | null => {
  try {
    return new URL(u).origin;
  } catch {
    return null;
  }
};

/** One CSP host-source (or scheme-source / keyword) against the parent origin. `self` is the framed app's origin. */
function sourceMatches(src: string, parent: URL, self: string | null): boolean {
  const s = src.toLowerCase();
  if (s === "*") return parent.protocol === "http:" || parent.protocol === "https:";
  if (s === "'self'") return self !== null && self === parent.origin;
  if (s.startsWith("'")) return false; // 'none' and other keywords never match
  if (/^[a-z][a-z0-9+.-]*:$/.test(s)) return parent.protocol === s || (s === "http:" && parent.protocol === "https:");
  const m = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([a-z0-9.-]+)(?::(\d+|\*))?(?:\/.*)?$/.exec(s);
  if (!m) return false;
  const [, scheme, wild, host, port] = m;
  if (scheme && `${scheme}:` !== parent.protocol && !(scheme === "http" && parent.protocol === "https:")) return false;
  if (!scheme && parent.protocol !== "http:" && parent.protocol !== "https:") return false;
  const h = parent.hostname.toLowerCase();
  if (wild ? !h.endsWith(`.${host}`) : h !== host) return false;
  if (port === "*") return true;
  const parentPort = parent.port || (parent.protocol === "https:" ? "443" : "80");
  const want = port ?? (scheme === "https" || (!scheme && parent.protocol === "https:") ? "443" : "80");
  return parentPort === want;
}

/**
 * Would a browser refuse to show `frameUrl` inside `parentOrigin`, given the response headers?
 * CSP `frame-ancestors` (every policy must allow the parent) wins over `X-Frame-Options`; XFO DENY or SAMEORIGIN
 * (the app is never Hoard's origin) refuses; an unknown XFO value (ALLOW-FROM, typos) is ignored, as browsers do.
 */
export function refusesFraming(headers: { xfo: string | null; csp: string | null }, parentOrigin: string, frameUrl: string): boolean {
  let parent: URL;
  try {
    parent = new URL(parentOrigin);
  } catch {
    return false;
  }
  const self = originOf(frameUrl);
  const policies = (headers.csp ?? "").split(",");
  let sawFrameAncestors = false;
  for (const policy of policies) {
    for (const directive of policy.split(";")) {
      const [name, ...sources] = directive.trim().split(/\s+/);
      if (name?.toLowerCase() !== "frame-ancestors") continue;
      sawFrameAncestors = true;
      if (!sources.some((src) => sourceMatches(src, parent, self))) return true;
      break; // only the first frame-ancestors of a policy counts
    }
  }
  if (sawFrameAncestors) return false;
  const xfo = (headers.xfo ?? "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (xfo.includes("deny")) return true;
  if (xfo.includes("sameorigin")) return self === null || self !== parent.origin;
  return false;
}

/** HEAD the proxy URL (no Authorization, no token: a plain browser request with the port's own cookies) and read
 *  its framing headers. Any failure, CORS included, is "unknown". */
export async function probeFraming(proxyUrl: string, parentOrigin: string, fetchFn: typeof fetch = (i, init) => window.fetch(i, init)): Promise<FrameProbe> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetchFn(proxyUrl, { method: "HEAD", mode: "cors", credentials: "include", cache: "no-store", signal: ctl.signal });
    if (!res.ok) return "unknown";
    const headers = { xfo: res.headers.get("x-frame-options"), csp: res.headers.get("content-security-policy") };
    return refusesFraming(headers, parentOrigin, proxyUrl) ? "refused" : "allowed";
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
}

const PORT_ID = /^[a-z0-9-]+$/;

/**
 * Review r1 must-fix 1: the only proxy URL Hoard frames or links to is the port's own subdomain of the paired server,
 * `https://<port-id>.ports.<server host>[:server port]/...` (`http:` only when the server is `localhost`, the fake and
 * dev). The id must be the opened port's id (one DNS label), no userinfo, same port as the server, and never Hoard's
 * own origin or the server's (a same-origin frame could read Hoard's IndexedDB). Returns the URL, or null to refuse.
 */
export function checkProxyUrl(proxyUrl: string, portId: string, serverOrigin: string, hoardOrigin: string): string | null {
  let u: URL;
  let server: URL;
  try {
    u = new URL(proxyUrl);
    server = new URL(serverOrigin);
  } catch {
    return null;
  }
  if (!PORT_ID.test(portId)) return null;
  if (u.username || u.password) return null;
  const localServer = server.hostname === "localhost";
  if (u.protocol !== server.protocol) return null;
  if (u.protocol !== "https:" && !(u.protocol === "http:" && localServer)) return null;
  if (u.hostname !== `${portId}.ports.${server.hostname}`) return null;
  if (u.port !== server.port) return null;
  if (u.origin === hoardOrigin || u.origin === server.origin) return null;
  return u.href;
}
