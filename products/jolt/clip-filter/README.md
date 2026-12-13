# @netting/clip-filter

Pure TypeScript secret detector for clipboard clips (Jolt, T5). It decides whether a clip is **clean**, **masked** (the content is dropped before storage and only the stub is kept) or **blocked** (never captured). The result never contains the clip text or any part of a secret.

No runtime dependencies, no Node built-ins, no I/O, no clock, no randomness: it runs the same in the browser, in Electron and in Node.

Licence: [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0). Every source file starts with `// SPDX-License-Identifier: Apache-2.0`.

## API

```ts
import { filterClip, RULES, DEFAULT_DENYLIST } from "@netting/clip-filter";

filterClip(
  { type: "text", text: "…", sourceApp: "other-app", processName: "notepad.exe", osFlags: {} },
  { denylist: ["Example-Vault.exe"], extraPatterns: [{ id: "project-codename", pattern: "ZEPHYR-\\d{4}" }], maxBytes: 10 * 1024 * 1024 },
);
// → { status: "clean" }
// → { status: "masked", reason: "secret-pattern", rule: "<rule id>" }
// → { status: "blocked", reason: "os-private" | "app-denylist" | "size-limit" }
```

- `input.type`: `"text" | "markdown" | "image" | "file" | "snip"`. `text` and `markdown` clips are pattern-scanned; the `text` of an `image`, `file` or `snip` clip is a name or path and is ignored (A). A clip of an unknown type with a string `text` is scanned like text (fail closed).
- `input.size`: bytes; if absent, the UTF-8 byte length of `text` (0 if there is no text).
- `input.sourceApp`: informational only, never matched. `input.processName` is the only field the denylist matches.
- `input.osFlags`: `excludeFromMonitor: true`, `canIncludeInHistory: false` or `canUploadToCloud: false` marks the clip private.
- `settings.denylist`: process names added to `DEFAULT_DENYLIST`. Matched trimmed, case-insensitively, on the whole name.
- `settings.extraPatterns`: regular-expression sources run after the built-in rules, in the order given. Bounded (A), see below. An invalid or refused pattern is skipped, never thrown.
- `settings.maxBytes`: default 10 MiB (A). A clip of exactly `maxBytes` is allowed.
- `RULES`: the built-in rules (`id`, `description`) in the order they are tried.
- `DEFAULT_DENYLIST` (A): KeePassXC, KeePass, 1Password, Bitwarden, LastPass, Dashlane, Enpass, NordPass, Keeper, RoboForm and the Windows Credential UI (`CredentialUIBroker.exe`).

`filterClip` is synchronous, never throws, and never mutates its input, its settings or `DEFAULT_DENYLIST`.

### Fail closed (A)

Any internal error (for example a throwing `text` or settings getter) and any malformed input (`null`, a non-object, an object without a string `type`) returns `{ status: "masked", reason: "secret-pattern", rule: "filter-error" }`. `filter-error` is not in `RULES`; a caller treats it like any masked clip (content dropped, stub kept).

### Extra-pattern bounds (A)

JavaScript regular expressions cannot be interrupted, so extra patterns are bounded and checked before they run. Extra patterns are the user's responsibility.

- They look only at the first 4096 characters of the clip.
- A pattern longer than 256 characters is skipped.
- A pattern that could backtrack badly is refused (skipped like an invalid one):
  - any backreference (`\1`…`\9`, `\k<name>`);
  - a quantified group that contains a quantifier or an alternation, such as `(a+)+` or `(a|aa)*`;
  - quantifiers that multiply to too much work: in practice at most one unbounded quantifier (`*`, `+`, `{n,}`) per pattern plus small bounded ones such as `\d{4}` or `x?`. So `ZEPHYR-\d{4}` and `ghp_\w+` run, `a*a*$` and `\w+@\w+\.\w+` are refused.

### Precedence (A)

1. `os-private`: any OS private flag. Every clip type.
2. `app-denylist`: `processName` on the denylist. Every clip type.
3. `size-limit`: size over `maxBytes`.
4. `secret-pattern`: the first built-in rule in `RULES` order that matches, then the first matching `extraPatterns` entry. The result carries that `rule` id.

## Rules

Tried in this order; the first match wins. Every rule has a boundary, so it does not fire inside a longer word or run. All patterns are linear-time (no nested quantifiers); Luhn and entropy are computed in code.

| # | id | Flags |
| --- | --- | --- |
| 1 | `openssh-private-key` | The header line of an OpenSSH private key block (the header alone is enough). |
| 2 | `pgp-private-key` | The header line of a PGP private key block. |
| 3 | `private-key-pem` | Any other private key block header: five dashes, `BEGIN`, zero or more upper-case words, `PRIVATE KEY`, five dashes (RSA, EC, DSA, PKCS#8, encrypted). Public keys and certificates are clean. |
| 4 | `aws-access-key` | `AKIA` or `ASIA` plus exactly 16 upper-case letters or digits, not part of a longer run. |
| 5 | `github-token` | `ghp_`, `gho_`, `ghs_` plus 36 alphanumerics; `github_pat_` plus 22 or more of `[A-Za-z0-9_]`. |
| 6 | `anthropic-key` | `sk-ant-` plus 20 or more of `[A-Za-z0-9_-]`. |
| 7 | `openai-key` | `sk-` (or `sk-proj-`) plus 32 or more of `[A-Za-z0-9_-]`, with a boundary before `sk-`. |
| 8 | `slack-token` | `xoxb-`, `xoxa-`, `xoxp-`, `xoxr-` plus digits, a dash and a tail of 10 or more characters. |
| 9 | `stripe-live-key` | `sk_live_` or `rk_live_` plus 16 or more alphanumerics. |
| 10 | `google-api-key` | `AIza` plus 35 of `[A-Za-z0-9_-]`. |
| 11 | `tailscale-key` | `tskey-` plus `auth`, `api` or `client`, a dash and 8 or more alphanumerics. |
| 12 | `headscale-preauth-key` | Exactly 48 hex characters straight after `authkey`, `auth-key`, `preauthkey` or `preauth-key` (any case, then `=`, `:` or a space, optional quote). A bare 48-hex string is clean. |
| 13 | `jwt` | Three base64url parts joined by dots, the first two starting `eyJ`, each 10 or more characters. |
| 14 | `credential-pair` | A name ending in `password`, `passwd`, `pwd`, `secret`, `token`, `api_key`, `api-key` or `apikey` (any case), optional closing quote, `=` or `:`, optional quote, then 6 or more non-space characters not starting with `$`, `<`, `{`, `%` or `*`. Placeholders and masked values are clean; `token_count` and `max_tokens` are not names. |
| 15 | `connection-string-password` | `scheme://user:password@host`, user may be empty, password 3 or more characters not starting with `$`, `<`, `{` or `%`. |
| 16 | `payment-card` | 13 to 19 digits, optionally grouped by single spaces or dashes, not touching other digits, passing the Luhn check (A: no brand-prefix check). |
| 17 | `us-ssn` | `ddd-dd-dddd`, area not `000`, `666` or `9xx`, group not `00`, serial not `0000`, not touching other digits or dashes. |
| 18 | `high-entropy-token` | A run of 20 or more of `[A-Za-z0-9+/=_-]` with a lower-case letter, an upper-case letter and a digit, and Shannon entropy of at least 3.5 bits per character (A). UUIDs, hex hashes, single-case identifiers and repeating patterns are clean. |

## Tests

```sh
pnpm install
pnpm test               # Vitest: rules, fixtures, privacy, repo scan, purity
npx tsc --noEmit -p .
```

The acceptance tests and fixtures in `test/` are written by the Tester (`test/CONTRACT.md`). Fixtures are synthetic only: key-shaped values are generated at test time from fragments, never committed (the repository is public).
