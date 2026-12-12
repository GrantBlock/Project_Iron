// T4: the safety filter, first version (SPEC "Rules for every task", R2, improvement 9): text that holds a password,
// key or token is flagged and masked; a flagged clip is never synced or pinned. The Collide watcher runs it on every
// `.md` before it is sent, and the host runs it on every markdown clip it is given. T5 extends it.
// No Node or Electron imports: the renderer may use it too.

export type SafetyReason = "private-key" | "api-token" | "password";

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
  // A password assignment: "password: x", "PASSWORD=x", "db password = x".
  { reason: "password", pattern: /\b(pass(?:word|wd)|pwd)(\s*[:=]\s*)(\S+)/gi, replace: (_m, key: string, sep: string) => `${key}${sep}${MASK}` },
];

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
  if (!reasons.size) return { flagged: false, reasons: [], masked: text };
  return { flagged: true, reasons: [...reasons], masked };
}
