# `@netting/clip-filter` — acceptance contract (T5, Lydia, Team A)

Written before any code. The tests in this folder are the definition of done; the Coder never edits them. Anything marked (A) is an assumption for Grant to confirm. Licence: Apache-2.0, SPDX line `// SPDX-License-Identifier: Apache-2.0` first in every `src/` and `test/` `.ts` file.

## API (`src/index.ts` exports exactly these names)

```ts
export type ClipType = "text" | "markdown" | "image" | "file" | "snip";

export interface FilterInput {
  type: ClipType;
  text?: string;            // text/markdown content; may be absent for other types
  size?: number;            // bytes; if absent, the UTF-8 byte length of text (0 if no text)
  sourceApp: string;        // informational only; never used for matching
  processName?: string;     // e.g. "KeePassXC.exe"; the only field the denylist matches
  osFlags?: {
    excludeFromMonitor?: boolean;   // true = private
    canIncludeInHistory?: boolean;  // false = private
    canUploadToCloud?: boolean;     // false = private
  };
}

export interface FilterSettings {
  denylist?: string[];                              // process names, added to DEFAULT_DENYLIST
  extraPatterns?: { id: string; pattern: string }[]; // RegExp sources, run after the built-in rules
  maxBytes?: number;                                // default 10 MiB (A)
}

export interface FilterResult {
  status: "clean" | "masked" | "blocked";
  reason?: "os-private" | "app-denylist" | "secret-pattern" | "size-limit";
  rule?: string;            // only with reason "secret-pattern"
}

export function filterClip(input: FilterInput, settings?: FilterSettings): FilterResult;
export const RULES: ReadonlyArray<{ id: string; description: string }>;
export const DEFAULT_DENYLIST: ReadonlyArray<string>;
```

- Pure and synchronous: no I/O, no clock, no randomness, no Node built-ins, no imports outside `src/`, no runtime dependencies. Never mutates `input` or `settings`, never mutates `DEFAULT_DENYLIST`.
- **The result has only the keys `status`, `reason`, `rule`**, and never contains the input text or any part of a secret (the tests JSON-scan every result for 6-character pieces of the secret). `clean` is exactly `{ status: "clean" }`. `blocked` is exactly `{ status: "blocked", reason }` (no `rule`). `masked` is exactly `{ status: "masked", reason: "secret-pattern", rule }`.
- Never throws on any input, including an invalid `extraPatterns` pattern (that pattern is skipped, A).
- Linear-ish run time: 30 000-character adversarial inputs (long runs of letters, digits, hyphens, repeated `password=`, repeated `eyJ` parts and so on) finish in under 2 s each. Avoid nested quantifiers.
- `src/` must not contain the literal real-key shapes that `test/repo-scan.test.ts` hunts for, **including in regex literals**. For the key-block rules write the dashes as a repeat count, for example `/-{5}BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-{5}/`, or build the string from parts.

## Precedence (A)

`os-private` → `app-denylist` → `size-limit` → `secret-pattern`.

1. Any OS flag marks the clip private: `excludeFromMonitor === true`, `canIncludeInHistory === false` or `canUploadToCloud === false` → `blocked`, `os-private`. Applies to every clip type.
2. `processName` matches the denylist (trimmed, case-insensitive, whole name; `DEFAULT_DENYLIST` plus `settings.denylist`) → `blocked`, `app-denylist`. Applies to every clip type. `sourceApp` is never matched.
3. Size over the limit (`size ?? utf8ByteLength(text)` greater than `maxBytes ?? 10 * 1024 * 1024`; equal is allowed) → `blocked`, `size-limit`.
4. Only `text` and `markdown` clips are pattern-scanned (A: an `image`, `file` or `snip` clip's `text`, if any, is a name or path and is ignored). First built-in rule in `RULES` order that matches wins, then the `extraPatterns` in the order given → `masked`, `secret-pattern`, `rule` = that id.

Default denylist (A): password managers, the Windows Credential UI and the Netting/Headscale admin UI. It must contain at least (lowercase compare) `keepassxc.exe`, `1password.exe`, `bitwarden.exe`, `credentialuibroker.exe`. Every entry is a non-empty string.

## Fail closed and bounds (A, added after review round 1; Planner approved, logged for Grant)

- **Fail closed:** `filterClip` never throws. Any internal error, including a throwing `text`, `settings.denylist` or `settings.maxBytes` getter, returns `{ status: "masked", reason: "secret-pattern", rule: "filter-error" }`. `filter-error` is not in `RULES`.
- **Malformed input:** `null`, `undefined`, a number or an object without `type` returns the same `filter-error` result. A clip with an unknown `type` (for example `"html"`) and a string `text` is scanned like text.
- **extraPatterns are bounded:** extra patterns are tried only on the first 4096 characters and patterns over 256 characters are skipped (A). A catastrophic pattern such as `(a+)+$` on 41 characters returns within 2 s, and a valid pattern within the bound still masks. Extra patterns are the user's responsibility.
- `headscale-preauth-key` also matches `preauth-key: '<48 hex>'` and `authkey = <48 hex>` (spaces around `=` or `:`, optional quote). Tested in `rules.test.ts`.
- Tested in `fail-closed.test.ts`.

## Rule ids, in `RULES` order (the order is tested; the first matching rule wins)

Reference shapes are (A): the fixtures decide, not the regexes below. Every rule needs a boundary so that it does not fire inside a longer word or run.

| # | id | Flags | Reference shape |
| --- | --- | --- | --- |
| 1 | `openssh-private-key` | OpenSSH private key block | header line for an OPENSSH private key (the header alone is enough) |
| 2 | `pgp-private-key` | PGP private key block | header line for a PGP private key block |
| 3 | `private-key-pem` | Any other private key block (RSA, EC, DSA, PKCS#8, encrypted) | `BEGIN`, zero or more upper-case words, `PRIVATE KEY`, between five dashes. Public keys and certificates are not flagged |
| 4 | `aws-access-key` | AWS access key id | `AKIA` or `ASIA` plus exactly 16 of `[A-Z0-9]`, not part of a longer `[A-Z0-9]` run |
| 5 | `github-token` | GitHub tokens | `ghp_`, `gho_`, `ghs_` plus 36 alphanumerics; `github_pat_` plus 22 or more of `[A-Za-z0-9_]` |
| 6 | `anthropic-key` | Anthropic key | `sk-ant-` plus 20 or more of `[A-Za-z0-9_-]` (before `openai-key`) |
| 7 | `openai-key` | OpenAI key | `sk-` or `sk-proj-` plus 32 or more of `[A-Za-z0-9_-]`, with a word boundary before `sk-` (so `risk-assessment...` is clean) |
| 8 | `slack-token` | Slack token | `xoxb-`, `xoxa-`, `xoxp-`, `xoxr-` plus digits, dash and a 10+ character tail |
| 9 | `stripe-live-key` | Stripe live key | `sk_live_` or `rk_live_` plus 16 or more alphanumerics |
| 10 | `google-api-key` | Google API key | `AIza` plus 35 of `[A-Za-z0-9_-]` |
| 11 | `tailscale-key` | Tailscale key | `tskey-` plus a kind word (`auth`, `api`, `client`), dash and 8 or more alphanumerics |
| 12 | `headscale-preauth-key` | Headscale pre-auth key | exactly 48 hex characters straight after `authkey`, `auth-key`, `preauthkey` or `preauth-key` (any case, then `=`, `:` or space, optional quote). A bare 48-hex string is clean |
| 13 | `jwt` | JSON Web Token | `eyJ...` `.` `eyJ...` `.` signature, each part 10 or more `[A-Za-z0-9_-]` |
| 14 | `credential-pair` | Name/value credential | a name ending in `password`, `passwd`, `pwd`, `secret`, `token`, `api_key`, `api-key` or `apikey` (any case, so `DB_PASSWORD`, `client_secret` and `access_token` count; `token_count` and `max_tokens` do not), optional closing quote, `=` or `:`, optional quote, then a value of 6 or more non-space characters that does not start with `$`, `<`, `{`, `%` or `*` (placeholders and masked values are clean) |
| 15 | `connection-string-password` | Password inside a URL | `scheme://user:password@host`, user may be empty, password 3 or more characters not starting with `$`, `<`, `{` or `%`. `https://host/path`, `https://user@host` and `host:port` URLs are clean |
| 16 | `payment-card` | Payment card number | 13 to 19 digits, optionally in groups separated by single spaces or dashes, not touching other digits, passing Luhn (A: no brand-prefix check) |
| 17 | `us-ssn` | US social security number | `ddd-dd-dddd`, area not `000`, `666` or `9xx`, group not `00`, serial not `0000`, not touching other digits or dashes. Nine digits without dashes are clean |
| 18 | `high-entropy-token` | Generic secret-looking token | a run of 20 or more `[A-Za-z0-9+/=_-]` with a lower-case letter, an upper-case letter and a digit, and Shannon entropy of at least 3.5 bits per character (A, tune against the fixtures). Clean by construction: UUIDs, hex hashes, single-case identifiers, camelCase without digits, paths without upper-case, repeating patterns, anything under 20 characters |

`RULES[i].description` is a non-empty human-readable sentence (more than 3 characters). It never includes a real key.

## Test files

| File | What it proves |
| --- | --- |
| `rules.test.ts` | `RULES` ids and order; every positive case in `cases.ts` returns `{ status: "masked", reason: "secret-pattern", rule: <id> }`; every near miss returns `{ status: "clean" }`; precedence between rules; markdown, multi-line, non-ASCII, non-text clips; no catastrophic backtracking |
| `fixtures.test.ts` | `fixtures/positive/*.txt` (33 files; first line `# rule: <id>`, then a template whose `{{PLACEHOLDER}}`s are expanded with generated values) are all flagged with the expected rule; `fixtures/negative/*.txt` (30 files of prose, code and config without secrets) are all clean |
| `privacy.test.ts` | results never contain the text or a 6+ character piece of the secret; OS flags; denylist (default, case-insensitive, `settings.denylist`); size limit (UTF-8 bytes, `size`, default); `extraPatterns`; precedence of the four reasons |
| `repo-scan.test.ts` | no file in the package (tests, fixtures, docs, `src/`) contains a literal real-key shape (AWS, GitHub, Anthropic, OpenAI, Slack, Stripe, Google, Tailscale, private key blocks) |
| `purity.test.ts` | `src/**/*.ts` imports nothing from `node:` or a Node built-in, no non-relative import, nothing from `app`, no `process`/`Buffer`/`require`; SPDX header on every `src/` and `test/` `.ts` file |
| `generate.ts`, `cases.ts` | helpers: every key-shaped value is built at test time from fragments and seeded random characters. Not tests |

## Generated values

Key-shaped positives are never committed. `generate.ts` assembles them from fragments (`"gh" + "p_" + ...`) and seeded pseudo-random characters (mixed case and digits, entropy of at least 3.9 bits per character from 20 characters up). Card numbers are made Luhn-valid at run time; near-miss numbers have their check digit broken. Fixture templates only hold `{{PLACEHOLDER}}` names.

## Out of scope

The Agent's capture and the UI (T6). Wiring these tests into `app`'s `pnpm test` is allowed (A) but not required.

## How to run

`cd products/jolt/clip-filter && pnpm install && pnpm test`. The Coder adds `src/index.ts` (and any helper files under `src/`); `pnpm test` stays red until every file above passes. Lydia validated the tests against a throwaway reference implementation of the shapes above (not committed): every case, fixture and near miss passed, so the shapes are consistent.
