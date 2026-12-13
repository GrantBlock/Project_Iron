// T4: the safety filter, first version (SPEC "Rules for every task", R2, improvement 9): text that holds a password,
// key or token is flagged and masked; a flagged clip is never synced or pinned. The Collide watcher runs it on every
// `.md` before it is sent, and the host runs it on every markdown clip it is given. T5 extends it.
// No Node or Electron imports: the renderer may use it too.

export type SafetyReason = "private-key" | "api-token" | "password" | "high-entropy";

export interface SafetyResult {
  flagged: boolean;
  reasons: SafetyReason[];
  /** The text with every secret value replaced; the rest is kept. Equal to the text when not flagged. */
  masked: string;
}

export const MASK = "[hidden by Shatter]";

const RULES: { reason: SafetyReason; pattern: RegExp; replace: (match: string, ...groups: string[]) => string }[] = [
  // A PEM private key block (RSA, EC, OPENSSH, PKCS#8, ...); an unterminated one is masked to the end.
  { reason: "private-key", pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$(?![\s\S]))/g, replace: () => MASK },
  // API tokens: OpenAI-style "sk-" keys, GitHub tokens, AWS access key ids.
  { reason: "api-token", pattern: /\bsk-[A-Za-z0-9_-]{20,}/g, replace: () => MASK },
  { reason: "api-token", pattern: /\bgh[pousr]_[A-Za-z0-9]{30,}/g, replace: () => MASK },
  { reason: "api-token", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, replace: () => MASK },
  // T5: a JSON Web Token (three base64url parts, the header starting "eyJ").
  { reason: "api-token", pattern: /\beyJ[A-Za-z0-9_-]{7,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, replace: () => MASK },
  // A password assignment: "password: x", "PASSWORD=x", "db password = x".
  { reason: "password", pattern: /\b(pass(?:word|wd)|pwd)(\s*[:=]\s*)(\S+)/gi, replace: (_m, key: string, sep: string) => `${key}${sep}${MASK}` },
];

/** T5: a run of token characters long enough to be a secret (checked one by one with looksRandom). */
const TOKEN_RUN = /(?<![A-Za-z0-9+/=_-])[A-Za-z0-9+/=_-]{32,}(?![A-Za-z0-9+/=_-])/g;
/** Bits per character from which a mixed-case token with digits counts as random (A). */
export const ENTROPY_BITS = 4;

function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/** A long random-looking token: upper case, lower case and digits mixed, high entropy, not words joined by - or /. */
export function looksRandom(token: string): boolean {
  if (!/[A-Z]/.test(token) || !/[a-z]/.test(token) || !/[0-9]/.test(token)) return false;
  const core = token.replace(/=+$/, "");
  // A URL or path made of words: every part between "/", "-" or "_" is short.
  if (core.split(/[/_-]+/).every((part) => part.length < 16)) return false;
  return entropy(core) >= ENTROPY_BITS;
}

/** Flag and mask secret-looking values in `text`. */
export function classify(text: string): SafetyResult {
  const reasons = new Set<SafetyReason>();
  let masked = typeof text === "string" ? text : "";
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    if (!rule.pattern.test(masked)) continue;
    rule.pattern.lastIndex = 0;
    reasons.add(rule.reason);
    masked = masked.replace(rule.pattern, rule.replace as (m: string, ...g: string[]) => string);
  }
  let random = false;
  masked = masked.replace(TOKEN_RUN, (m) => {
    if (!looksRandom(m)) return m;
    random = true;
    return MASK;
  });
  if (random) reasons.add("high-entropy");
  if (!reasons.size) return { flagged: false, reasons: [], masked: text };
  return { flagged: true, reasons: [...reasons], masked };
}
