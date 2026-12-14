// The pairing payload the Netting dashboard shows as a QR code and as text: `hoard-pair:v1:<server-origin>:<code>` (A).
// <code> is everything after the last colon. Typed, pasted or scanned text is trimmed first.
// The origin is checked with `URL` (review r1, Planner 2026-12-14): `https:` only, `http:` only for localhost and
// 127.0.0.1 (tests and dev); no user or password, no path (not even "/"), no query or fragment; the text must be the
// URL's own serialised origin, so an uppercase scheme, a backslash or a trailing slash is refused too.
// Placeholder hosts in brackets (`https://[netting-host]`, ISSUES 3) are checked as if they were a plain host name.

export type PairPayload = { origin: string; code: string };

const PREFIX = "hoard-pair:v1:";
const LOCAL_HTTP = new Set(["localhost", "127.0.0.1"]);
const PLACEHOLDER = /^(https:\/\/)\[([a-z][a-z0-9-]*)\]((?::\d+)?)$/;

/** The origin if it is one Hoard may pair with, else null. */
export function checkOrigin(text: string): string | null {
  const ph = PLACEHOLDER.exec(text);
  const probe = ph ? `${ph[1]}${ph[2]}.invalid${ph[3]}` : text;
  let u: URL;
  try {
    u = new URL(probe);
  } catch {
    return null;
  }
  if (u.username || u.password || u.search || u.hash) return null;
  if (u.protocol === "http:") {
    if (!LOCAL_HTTP.has(u.hostname)) return null;
  } else if (u.protocol !== "https:") return null;
  if (u.origin !== probe) return null; // a path, a trailing slash, odd case or characters
  return text;
}

export function parsePairPayload(text: string): PairPayload | null {
  const s = String(text ?? "").trim();
  if (!s.startsWith(PREFIX)) return null;
  const rest = s.slice(PREFIX.length);
  const cut = rest.lastIndexOf(":");
  if (cut <= 0) return null;
  const code = rest.slice(cut + 1);
  if (!/^[\w-]+$/.test(code)) return null;
  const origin = checkOrigin(rest.slice(0, cut));
  return origin ? { origin, code } : null;
}

export function formatPairPayload({ origin, code }: PairPayload): string {
  return `${PREFIX}${origin}:${code}`;
}
