// SPDX-License-Identifier: AGPL-3.0-only
// Copied unchanged from products/jolt/clip-filter/src/rules.ts (@netting/clip-filter), licensed Apache-2.0 (http://www.apache.org/licenses/LICENSE-2.0); used in core under AGPL-3.0-only, notice kept (A). Edit there first.
// Built-in secret rules, most specific first: the first rule that matches a clip wins.
//
// Every pattern starts behind a look-behind boundary (so it never fires inside a longer word or run and the engine never
// restarts inside one), and none has a nested quantifier, so run time stays linear in the clip length. Luhn and entropy
// are checked in code. The repository is public: no pattern here is written as a literal key shape (key-block dashes are
// a repeat count, token bodies are character classes).

import { hasMixedClasses, passesLuhn, shannonEntropy } from "./checks";

export interface Rule {
  id: string;
  description: string;
  matches(text: string): boolean;
}

const regexRule = (id: string, description: string, re: RegExp): Rule => ({
  id,
  description,
  matches: (text) => re.test(text),
});

/** Card candidates: maximal runs of digits joined by single spaces or dashes, not touching other digits. */
const DIGIT_RUN = /(?<![0-9])[0-9](?:[ -]?[0-9])*/g;

function hasPaymentCard(text: string): boolean {
  for (const m of text.matchAll(DIGIT_RUN)) {
    const run = m[0];
    if (run.length < 13) continue;
    const digits = run.replace(/[ -]/g, "");
    if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) return true;
  }
  return false;
}

/** Token candidates: maximal runs of base64 / base64url / token characters, 20 or more long. */
const TOKEN_RUN = /(?<![A-Za-z0-9+/=_-])[A-Za-z0-9+/=_-]{20,}/g;

/** Bits per character a token needs to count as a generic secret (A, tuned against the fixtures). */
export const ENTROPY_THRESHOLD = 3.5;

function hasHighEntropyToken(text: string): boolean {
  for (const m of text.matchAll(TOKEN_RUN)) {
    const token = m[0];
    if (hasMixedClasses(token) && shannonEntropy(token) >= ENTROPY_THRESHOLD) return true;
  }
  return false;
}

export const BUILT_IN_RULES: ReadonlyArray<Rule> = [
  regexRule("openssh-private-key", "OpenSSH private key block (the header line alone is enough).", /-{5}BEGIN OPENSSH PRIVATE KEY-{5}/),
  regexRule("pgp-private-key", "PGP private key block.", /-{5}BEGIN PGP PRIVATE KEY BLOCK-{5}/),
  regexRule(
    "private-key-pem",
    "Any other PEM private key block (RSA, EC, DSA, PKCS#8, encrypted); public keys and certificates are not flagged.",
    /-{5}BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-{5}/,
  ),
  regexRule(
    "aws-access-key",
    "AWS access key id: the long-term or temporary prefix plus exactly 16 upper-case letters or digits.",
    /(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])/,
  ),
  regexRule(
    "github-token",
    "GitHub personal, OAuth or server token, or a fine-grained personal access token.",
    /(?<![A-Za-z0-9_])(?:gh[pos]_[A-Za-z0-9]{36}(?![A-Za-z0-9])|github_pat_[A-Za-z0-9_]{22,})/,
  ),
  regexRule("anthropic-key", "Anthropic API key.", /(?<![A-Za-z0-9_-])sk-ant-[A-Za-z0-9_-]{20,}/),
  regexRule("openai-key", "OpenAI API key, including project keys.", /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{32,}/),
  regexRule("slack-token", "Slack bot, app, user or refresh token.", /(?<![A-Za-z0-9_-])xox[abpr]-[0-9]+-[A-Za-z0-9-]{10,}/),
  regexRule("stripe-live-key", "Stripe live secret or restricted key.", /(?<![A-Za-z0-9_])[sr]k_live_[A-Za-z0-9]{16,}/),
  regexRule("google-api-key", "Google API key.", /(?<![A-Za-z0-9_-])AIza[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/),
  regexRule(
    "tailscale-key",
    "Tailscale auth, API or OAuth client key.",
    /(?<![A-Za-z0-9_-])tskey-(?:auth|api|client)-[A-Za-z0-9]{8,}/,
  ),
  regexRule(
    "headscale-preauth-key",
    "Headscale pre-auth key: 48 hex characters after an auth-key option or variable name (=, : or spaces, optional quote).",
    /(?:pre)?auth-?key(?:[ \t]*[=:][ \t]*|[ \t]+)["']?[0-9a-f]{48}(?![0-9a-z])/i,
  ),
  regexRule(
    "jwt",
    "JSON Web Token: three base64url parts, the first two starting with a JSON object.",
    /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{7,}\.eyJ[A-Za-z0-9_-]{7,}\.[A-Za-z0-9_-]{10,}/,
  ),
  regexRule(
    "credential-pair",
    "A password, secret, token or API key name with a real-looking value (placeholders and masked values are clean).",
    /(?:password|passwd|pwd|secret|token|api[_-]?key)["']?[ \t]*[=:][ \t]*["']?[^\s$<{%*"']\S{5}/i,
  ),
  regexRule(
    "connection-string-password",
    "A URL with a password in it (scheme://user:password@host).",
    /(?<![A-Za-z0-9+.-])[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s:/@]*:[^\s$<{%/@][^\s/@]{2,}@[^\s/@]/,
  ),
  { id: "payment-card", description: "Payment card number (13 to 19 digits) that passes the Luhn check.", matches: hasPaymentCard },
  regexRule(
    "us-ssn",
    "US social security number in the ddd-dd-dddd form with a valid area, group and serial.",
    /(?<![0-9-])(?!000|666|9)[0-9]{3}-(?!00)[0-9]{2}-(?!0000)[0-9]{4}(?![0-9-])/,
  ),
  {
    id: "high-entropy-token",
    description: "Generic secret-looking token: 20 or more token characters, mixed case and digits, high entropy.",
    matches: hasHighEntropyToken,
  },
];
