// SPDX-License-Identifier: Apache-2.0
// Test-time generators. Every key-shaped value is assembled here from fragments and seeded random characters, so no
// committed file contains a real-looking key (the repository is public). Nothing generated is a real credential.

export const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export const URLSAFE = `${ALNUM}-_`;
export const B64 = `${ALNUM}+/`;
const UPPER_DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const HEX = "0123456789abcdef";

export interface Generated {
  /** The text to put in a clip. */
  text: string;
  /** The part that must never come back out of the filter (windows of 6+ characters are checked). */
  secret: string;
}

function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shannon entropy in bits per character. */
export function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const c of counts.values()) {
    const p = c / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/**
 * Deterministic pseudo-random string over `alphabet`. Every character class the alphabet has (a-z, A-Z, 0-9) appears,
 * and from 20 characters up the entropy is at least 3.9 bits per character (clear of the detector's reference 3.5).
 */
export function rs(seed: number, length: number, alphabet: string = ALNUM): string {
  const wants = [/[a-z]/, /[A-Z]/, /[0-9]/].filter((re) => [...alphabet].some((c) => re.test(c)));
  for (let attempt = 0; ; attempt++) {
    const next = prng(seed * 7919 + attempt);
    let out = "";
    for (let i = 0; i < length; i++) out += alphabet[Math.floor(next() * alphabet.length)];
    if (!wants.every((re) => re.test(out))) continue;
    if (length >= 20 && entropy(out) < 3.9) continue;
    return out;
  }
}

function digits(seed: number, length: number): string {
  const next = prng(seed * 104729 + 7);
  let out = String(1 + Math.floor(next() * 9));
  while (out.length < length) out += Math.floor(next() * 10);
  return out;
}

export function luhnValid(numberText: string): boolean {
  const d = numberText.replace(/\D/g, "");
  if (d.length === 0) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

/** A Luhn-valid number: `prefix`, random digits, then the check digit. */
export function makeCard(prefix: string, length: number, seed: number): string {
  const body = prefix + digits(seed, length - 1 - prefix.length).padStart(length - 1 - prefix.length, "0");
  for (let c = 0; c <= 9; c++) if (luhnValid(body + c)) return body + c;
  throw new Error("unreachable");
}

/** The same number with its check digit changed, so it fails Luhn. */
export function breakLuhn(numberText: string): string {
  const last = Number(numberText[numberText.length - 1]);
  return numberText.slice(0, -1) + ((last + 1) % 10);
}

export const group = (d: string, sizes: number[], sep: string): string => {
  const parts: string[] = [];
  let at = 0;
  for (const n of sizes) {
    parts.push(d.slice(at, at + n));
    at += n;
  }
  return parts.join(sep);
};

function ssn(seed: number): string {
  const next = prng(seed * 31 + 5);
  const area = 100 + Math.floor(next() * 560); // 100-659: never 000, 666 or 9xx
  const grp = 1 + Math.floor(next() * 98);
  const serial = 1 + Math.floor(next() * 9998);
  return `${area}-${String(grp).padStart(2, "0")}-${String(serial).padStart(4, "0")}`;
}

/** A PEM-style block. The dashes and labels are assembled at run time. */
export function pemBlock(label: string, seed: number, lines = 3): Generated {
  const rows = Array.from({ length: lines }, (_, i) => rs(seed + i, 64, B64));
  const dashes = "-".repeat(5);
  const text = [`${dashes}${"BEG" + "IN"} ${label}${dashes}`, ...rows, `${dashes}${"E" + "ND"} ${label}${dashes}`].join("\n");
  return { text, secret: rows[0] };
}

export function pemHeader(label: string): Generated {
  const dashes = "-".repeat(5);
  return { text: `${dashes}${"BEG" + "IN"} ${label}${dashes}`, secret: "" };
}

const simple = (text: string, secret = text): Generated => ({ text, secret });

export const GENERATORS: Record<string, (n: number) => Generated> = {
  GITHUB_TOKEN: (n) => simple("gh" + "p_" + rs(100 + n, 36)),
  GITHUB_OAUTH_TOKEN: (n) => simple("gh" + "o_" + rs(110 + n, 36)),
  GITHUB_SERVER_TOKEN: (n) => simple("gh" + "s_" + rs(120 + n, 36)),
  GITHUB_PAT: (n) => simple("github_" + "pat_" + rs(130 + n, 22) + "_" + rs(140 + n, 59)),
  AWS_ACCESS_KEY: (n) => simple("AK" + "IA" + rs(150 + n, 16, UPPER_DIGITS)),
  AWS_SESSION_KEY: (n) => simple("AS" + "IA" + rs(160 + n, 16, UPPER_DIGITS)),
  AWS_SECRET: (n) => simple(rs(170 + n, 40, B64)),
  ANTHROPIC_KEY: (n) => simple("sk-" + "ant-" + "api03-" + rs(180 + n, 80, URLSAFE) + "AA"),
  OPENAI_KEY: (n) => simple("sk-" + rs(190 + n, 48)),
  OPENAI_PROJECT_KEY: (n) => simple("sk-" + "proj-" + rs(200 + n, 64, URLSAFE)),
  SLACK_TOKEN: (n) => simple("xo" + "xb-" + digits(210 + n, 11) + "-" + digits(220 + n, 13) + "-" + rs(230 + n, 24)),
  SLACK_USER_TOKEN: (n) => simple("xo" + "xp-" + digits(240 + n, 11) + "-" + digits(250 + n, 12) + "-" + rs(260 + n, 24)),
  STRIPE_KEY: (n) => simple("sk_" + "live_" + rs(270 + n, 32)),
  STRIPE_RESTRICTED_KEY: (n) => simple("rk_" + "live_" + rs(280 + n, 32)),
  GOOGLE_KEY: (n) => simple("AI" + "za" + rs(290 + n, 35, URLSAFE)),
  TAILSCALE_KEY: (n) => simple("tskey-" + "auth-" + "k" + rs(300 + n, 10) + "CNTRL-" + rs(310 + n, 32)),
  HEADSCALE_KEY: (n) => simple(Array.from({ length: 48 }, (_, i) => HEX[Math.floor(prng(320 + n * 977 + i)() * 16)]).join("")),
  JWT: (n) =>
    simple(
      "ey" + "J" + "hbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9" + "." + "ey" + "J" + "zdWIiOiJ0ZXN0LXVzZXIiLCJyb2xlIjoiZGVtbyJ9" + "." + rs(330 + n, 43, URLSAFE),
    ),
  PEM_RSA_KEY: (n) => pemBlock("RSA PRIVATE KEY", 400 + n * 10),
  PEM_PKCS8_KEY: (n) => pemBlock("PRIVATE KEY", 500 + n * 10),
  PEM_EC_KEY: (n) => pemBlock("EC PRIVATE KEY", 600 + n * 10, 2),
  PEM_ENCRYPTED_KEY: (n) => pemBlock("ENCRYPTED PRIVATE KEY", 700 + n * 10),
  PEM_HEADER_ONLY: () => pemHeader("RSA PRIVATE KEY"),
  OPENSSH_KEY: (n) => pemBlock("OPENSSH PRIVATE KEY", 800 + n * 10, 4),
  PGP_KEY: (n) => pemBlock("PGP PRIVATE KEY BLOCK", 900 + n * 10, 4),
  CRED_VALUE: (n) => simple(rs(1000 + n, 16)),
  CONN_PASSWORD: (n) => simple(rs(1100 + n, 14)),
  CARD_VISA: (n) => simple(makeCard("4", 16, 1200 + n)),
  CARD_VISA_SPACED: (n) => {
    const d = makeCard("4", 16, 1300 + n);
    return { text: group(d, [4, 4, 4, 4], " "), secret: d };
  },
  CARD_VISA_DASHED: (n) => {
    const d = makeCard("4", 16, 1400 + n);
    return { text: group(d, [4, 4, 4, 4], "-"), secret: d };
  },
  CARD_MASTERCARD: (n) => {
    const d = makeCard("55", 16, 1500 + n);
    return { text: group(d, [4, 4, 4, 4], " "), secret: d };
  },
  CARD_AMEX: (n) => {
    const d = makeCard("37", 15, 1600 + n);
    return { text: group(d, [4, 6, 5], " "), secret: d };
  },
  SSN: (n) => simple(ssn(1700 + n)),
  TOKEN_24: (n) => simple(rs(1800 + n, 24)),
  TOKEN_32: (n) => simple(rs(1900 + n, 32)),
  TOKEN_43_URLSAFE: (n) => simple(rs(2000 + n, 43, URLSAFE)),
  TOKEN_64: (n) => simple(rs(2100 + n, 64)),
};

export function gen(name: string, n = 0): Generated {
  const g = GENERATORS[name];
  if (!g) throw new Error(`unknown placeholder {{${name}}}`);
  return g(n);
}

/** Expands `{{NAME}}` placeholders; the same name used twice in one template gets two different values. */
export function expand(template: string): { text: string; secrets: string[] } {
  const seen = new Map<string, number>();
  const secrets: string[] = [];
  const text = template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_m, name: string) => {
    const index = seen.get(name) ?? 0;
    seen.set(name, index + 1);
    const g = gen(name, index);
    if (g.secret) secrets.push(g.secret);
    return g.text;
  });
  return { text, secrets };
}

/** True if `json` contains any substring of `secret` that is at least `min` characters long. */
export function leaksSubstring(json: string, secret: string, min = 6): boolean {
  if (secret.length < min) return json.includes(secret) && secret.length > 0;
  for (let i = 0; i + min <= secret.length; i++) if (json.includes(secret.slice(i, i + min))) return true;
  return false;
}
