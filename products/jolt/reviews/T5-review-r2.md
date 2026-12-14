# T5 review, round 2 (final): `@netting/clip-filter`

Reviewer: Farengar (Reviewer, Team A). Branch `jolt/T5-clip-filter` at 2ffbf36 (Lydia's new tests aeb7c48, Hrongar's fixes 2ffbf36). Round 1 is `T5-review-r1.md`.

## Checks run

- `pnpm test` in `clip-filter`: 6 files, 385 tests pass. `npx tsc --noEmit -p .`: clean. `pnpm test` in `app`: 12 files, 124 tests pass.
- The Coder did not edit `test/`: `git diff aeb7c48 2ffbf36 -- test` is empty. Lane unchanged (`clip-filter/` + ISSUES.md only in round 1; round 2 touches `src/` and docs in the package).
- Scratch probes were run from a temporary test file inside the package (deleted afterwards; `git status` clean, nothing scratch committed).

## Round 1 required changes

1. **Fail closed: fixed.** `filterClip` now wraps the body in try/catch and returns `{ status: "masked", reason: "secret-pattern", rule: "filter-error" }`. Verified with throwing getters on `text`, `type`, `settings.denylist`, `settings.maxBytes` and `settings.extraPatterns`, and with a throwing Proxy as input: all return `filter-error`, none throw. The id is not in `RULES` and is marked (A) in the code.
2. **Malformed input: fixed.** `null`, `undefined`, `5` and an input with no `type` return `filter-error`. `{ type: "html", text: "password=hunter2xyz" }` is now scanned and masked (`credential-pair`); `{ type: "html", text: "hello" }` is clean; `image` text stays ignored.
3. **[Tester] tests: done** (aeb7c48, `fail-closed.test.ts`, contract note).
4. **Extra-pattern bound: fixed.** `src/extra.ts`: scan only the first 4096 characters, skip patterns over 256 characters, and a static check (`isSafePattern`) refuses backreferences, a quantified group containing a quantifier or alternation, and patterns whose quantifiers multiply past a work budget (in practice one unbounded quantifier plus small bounded ones). Refused patterns are skipped like invalid ones.

Nit 1 (Headscale separators): **fixed.** `preauth-key: '<48 hex>'`, `authkey = <48 hex>`, `--authkey <hex>`, `authkey=<hex>` and `AUTHKEY:  "<hex>"` are all flagged; a bare 48-hex string, `authkey` with no value and 49 hex characters stay clean; 100 000 characters of `authkey` plus whitespace ran in 3 ms in total.

## Bypass attempts on `isSafePattern`

38 hand-written catastrophic or borderline patterns, including `(a|a)*$`, `(.*a){10}`, `(?:a+)+`, `(a*)*b`, `\s*\s*\s*$`, lookahead tricks (`(?=(a+)+$)`, `(?=a+)+b`, `(?!(a+)+)x`, `(?<=a+)+b`), nested and named groups, bounded blow-ups (`a{0,4000}a{0,4000}b`, `(a{1,100}){1,100}b`, `(a?){30}a{30}`), `a*a*b`, `a*[a-z]*$`, backreferences and `a**`: **37 refused**; the one allowed, `(?:)*`, is an empty group and runs in 1 ms. None bypassed. I also fuzzed 3 000 random patterns built from quantifier, group, lookahead and alternation atoms: 1 030 were allowed (the valid ones) and each ran on six adversarial 4096-character texts in at most 52 ms (worst `\w*a?(a|b)a?a(a|b)!`). No pattern allowed by the check came near 2 s.

## New findings

None required. Nits, no change needed:

1. The check is conservative: `(foo|bar)+` and `a*b*` style patterns (two unbounded quantifiers) are refused, and the user gets no message, so a legitimate extra pattern is silently skipped. Worth a line in the README (the code comment already says refused = skipped) and, in T6, a settings-side warning.
2. Extra patterns see only the first 4096 characters, so a secret later in a long clip is not caught by them (built-in rules scan everything). Documented (A); Grant to confirm.
3. `filter-error` is masked with a rule id outside `RULES`. The Agent (J9) must store it like any masked stub and may want to log it. Grant to confirm the shape (ISSUES row).
4. Round 1 nits 2 (base64 image data URL masked by `high-entropy-token`), 3, 5 to 8 are unchanged and remain open questions for Grant, not blockers.

## Verdict

**Approved** (review passed). All four required changes and nit 1 are fixed, tests were not edited by the Coder, suites and type check are green, the extra-pattern safety check held against every bypass I tried, and the filter fails closed. Counts: 0 required changes, 4 nits.

Farengar (Reviewer, Team A)
