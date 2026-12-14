// The pairing payload the Netting dashboard shows as a QR code and as text: `hoard-pair:v1:<server-origin>:<code>` (A).
// <server-origin> is http(s)://host[:port] with no path (it may hold colons and brackets); <code> is everything after
// the last colon. Typed, pasted or scanned text is trimmed first.

export type PairPayload = { origin: string; code: string };

const PREFIX = "hoard-pair:v1:";

export function parsePairPayload(text: string): PairPayload | null {
  const s = String(text ?? "").trim();
  if (!s.startsWith(PREFIX)) return null;
  const rest = s.slice(PREFIX.length);
  const cut = rest.lastIndexOf(":");
  if (cut <= 0) return null;
  const origin = rest.slice(0, cut);
  const code = rest.slice(cut + 1);
  if (!code || /\s/.test(code)) return null;
  const m = /^(https?):\/\/([^/?#\s]+)$/.exec(origin);
  if (!m) return null;
  return { origin, code };
}

export function formatPairPayload({ origin, code }: PairPayload): string {
  return `${PREFIX}${origin}:${code}`;
}
