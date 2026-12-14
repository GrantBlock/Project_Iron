// SPDX-License-Identifier: AGPL-3.0-only
// NT15 / NA12: every outbound call goes through assertAllowedEgress. Exact host match only; never a pattern.
export class EgressBlockedError extends Error {
  constructor(message: string) { super(message); this.name = "EgressBlockedError"; }
}

const strip = (h: string) => {
  let s = h.trim().toLowerCase();
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  return s.endsWith(".") ? s.slice(0, -1) : s;
};

/** Throws EgressBlockedError unless `url` is http(s), has no userinfo, and its host is exactly in `allowlist`. */
export function assertAllowedEgress(url: string, allowlist: string[]): void {
  let u: URL;
  try { u = new URL(String(url)); } catch { throw new EgressBlockedError("Egress blocked: not a valid absolute URL"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new EgressBlockedError(`Egress blocked: scheme ${u.protocol} is not allowed`);
  const host = strip(u.hostname);
  if (u.username || u.password) throw new EgressBlockedError(`Egress blocked: credentials in the URL for ${host}`);
  const allowed = allowlist.map(strip).filter((h) => h !== "" && !/[*?]/.test(h));
  if (host === "" || !allowed.includes(host)) throw new EgressBlockedError(`Egress blocked: ${host || "(no host)"} is not on the allowlist`);
}

export const DEFAULT_AI_EGRESS = ["api.anthropic.com", "api.openai.com"]; // (A) Planner 2026-12-14

/** kind `local`: only an http(s) IP literal on loopback (127/8, ::1) or the tailnet range 100.64.0.0/10. */
export function assertLocalEndpoint(url: string): void {
  let u: URL;
  try { u = new URL(String(url)); } catch { throw new EgressBlockedError("Egress blocked: not a valid absolute URL"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new EgressBlockedError(`Egress blocked: scheme ${u.protocol} is not allowed`);
  if (u.username || u.password) throw new EgressBlockedError("Egress blocked: credentials in the URL");
  const h = u.hostname.toLowerCase();
  if (h === "[::1]") return;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 127) return;
    if (a === 100 && b >= 64 && b <= 127) return;
  }
  throw new EgressBlockedError(`Egress blocked: ${h} is not loopback or a tailnet address`);
}

/** The AI endpoint check: `local` -> loopback/tailnet only; other kinds -> exact allowlist. */
export function assertAiEndpoint(kind: string, url: string, allowlist: string[]): void {
  if (kind === "local") assertLocalEndpoint(url);
  else assertAllowedEgress(url, allowlist);
}
