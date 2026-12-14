# T5 review, round 1: `@netting/clip-filter`

Reviewer: Farengar (Reviewer, Team A). Branch `jolt/T5-clip-filter` at 0aba09f (Lydia's tests b1e48e4, Hrongar's build 0aba09f). Reviewed against `tickets/T5.md`, SPEC "Security", `clip-filter/test/CONTRACT.md` and `ISSUES.md`.

## Checks run

- `pnpm test` in `clip-filter`: 5 files, 366 tests, all pass. `npx tsc --noEmit -p .`: clean. `pnpm test` in `app`: 12 files, 124 tests, all pass.
- Lydia's files (`test/**`) are byte-identical between b1e48e4 and 0aba09f (`git diff --stat` empty). Tests were not weakened.
- Lane: the only files outside `products/jolt/clip-filter/` are `products/jolt/ISSUES.md` (row 11). The clip-filter tests are not wired into `app` (allowed, not required; ISSUES 11 says so).
- No literal key shapes in `src/`, README or fixtures; my own grep finds only the `-----BEGIN CERTIFICATE/PUBLIC KEY-----` negative fixtures and the scan regex in `repo-scan.test.ts` (not key material). SPDX `Apache-2.0` on every `src/` and `test/` `.ts` file; README states the licence; `package.json` has `"license": "Apache-2.0"`.
- Purity: `src/` has only relative imports, no `node:`, `process`, `Buffer` or `require`. `tsconfig` has `types: ["node"]` (needed for tests; `src/` does not use it). Fine.
- Result shape: only `status`, `reason`, `rule` are ever built; no matched text. `rule` for `extraPatterns` is the caller's own id.
- Scratch probes (outside the repo; the probe file was copied in briefly and deleted, `git status` clean).

## Probe results (synthetic)

Flagged correctly: AWS key at start, end, in quotes, after `=`; PEM with CRLF; JWT in a URL query and after `=`; card with mixed separators (`4111 1111-1111 1111`); `password: hunter2xyz`; `"password": "hunter2xyz"`; `password = hunter2xyz`; `export API_KEY="abcdef123456"` (both quote kinds, and unquoted `OPENAI_API_KEY=`); DB URL with password, empty user; SSN; GitHub token after `=`; OpenAI key; Slack; Stripe; Google; Tailscale; Headscale key after `--authkey `.
Correctly clean: `password: abc`, `$VAR`, `<placeholder>`, `{{x}}`, `******`, `password=""`, `https://user@host/x`, `host:8080/path`, nine-digit SSN, bare 48-hex, UUID, `risk-assessment-...`, `gh` + `p_` run touching `_` or too long, lower-case `-----begin private key-----`.
ReDoS: 19 adversarial 100 000-character inputs (letters, hyphens, `1 `, digits, repeated `password=`, `eyJ`, `BEGIN A `, `a://`+colons, `authkey `, `123-`, `1-`, spaces and tabs) each finished in 0 to 8 ms. Built-in rules are linear.

## Required changes

1. **[Coder] The filter does not fail closed.** `filterClip` has no try/catch. If anything inside a rule or a settings/input accessor throws (I triggered it with a throwing `text` getter, a throwing `settings.denylist` getter and a throwing `settings.maxBytes` getter), the call throws. A caller that wraps the call and treats an exception as "nothing found" would store the secret; CONTRACT also says it "never throws on any input". Wrap the whole body in try/catch and return a non-clean result. Since `reason` is a closed union and `masked` needs a rule, use `{ status: "masked", reason: "secret-pattern", rule: "filter-error" }` and document the id in the README, or ask Grant/Lydia to add a reason. Needs Grant's approval of the shape; until then do the masked form as (A) and log it in ISSUES.
2. **[Coder] Malformed input fails open.** `filterClip(null)` and any non-object input returns `clean`, and a clip whose `type` is not one of the five (e.g. `"html"`) with `password=hunter2xyz` returns `clean` without scanning. Treat an unrecognised `type` as text for scanning (scan anything with a string `text`) and treat a non-object input as filtered (same non-clean result as change 1). Note this goes beyond CONTRACT step 4 for the unknown-type case, which only says `image`/`file`/`snip` text is ignored, so it does not contradict the tests.
3. **[Tester] Add tests for changes 1 and 2** (throwing getter returns non-clean and does not throw; `null` input; unknown type with a secret). Lydia owns the test files; the Coder must not add them.
4. **[Coder] `extraPatterns` is unbounded (ReDoS by settings).** `(a+)+$` against 41 characters ran 80 seconds, and `new RegExp(p.pattern)` is compiled on every call. The patterns are Grant's own settings, so this is not remote, but a hang in the Agent's clipboard path is a denial of service on capture. At minimum: cap the scanned text length for extra patterns (e.g. first 64 KiB, A) and reject patterns longer than a small limit, and document in the README that extra patterns are the user's responsibility. If Grant prefers, record it in ISSUES as an accepted risk instead; either way it must be written down.

## Nits (no change required for approval)

1. `headscale-preauth-key` allows exactly one separator character, so `preauth-key: '<48 hex>'` and `authkey = <48 hex>` are not flagged (verified). Matches the contract's wording, but real shell and YAML often have `: ` or ` = `. Suggest `[ \t]*[=:]?[ \t]*` and an optional quote, with a test.
2. `high-entropy-token` masks a whole base64 image data URL (`data:image/png;base64,...`) as a secret. The negative set only covers the header line (ticket item 3). Masking a copied inline image is probably wrong, but a long base64 blob is also what a leaked key file looks like. Grant to say; consider skipping runs preceded by `base64,`.
3. Payment card: groups separated by two spaces or a newline are not detected (`4111  1111 1111 1111`, one group per line). Contract says single separators, so it is as specified.
4. `pgp-private-key` and `openssh-private-key` are case-sensitive and need exact single spaces (`-----BEGIN  PRIVATE KEY-----` is clean); fine for real PEM, which is strict.
5. `DEFAULT_DENYLIST` omits the Netting/Headscale admin UI that SPEC Security and T5 item 2 list (A). Documented in ISSUES 11 as a Grant question; accepted for Run 1.
6. A non-finite `size` is ignored and a string `size` is ignored (falls back to text length or 0). A string `size` bigger than the limit would not block. Harmless for a typed caller; the Agent should pass a number.
7. `matchExtraPatterns` recompiles each `RegExp` per call; cache by source if the filter becomes hot (J9).
8. `package.json` has no `engines`/`exports`; fine for a private workspace package, T6/J9 will need an `exports` entry.

## Verdict

**Changes requested.** The build meets the ticket and contract on every rule, the tests are untouched, the lane and licence are right, no key shapes are committed, the built-in rules are linear-time and results never leak text. It is held back by the fail-open paths (required changes 1 and 2) and the unbounded extra-pattern run time (4). Counts: 4 required changes (3 [Coder], 1 [Tester]), 8 nits.

Farengar (Reviewer, Team A)
