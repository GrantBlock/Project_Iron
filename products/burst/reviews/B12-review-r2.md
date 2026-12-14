<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B12 review r2 (Farengar)

Commit `26af789` ("B12: review r1 fixes") against `reviews/B12-review-r1.md`. Ran `pnpm test` (29 files, 293 tests pass) and `pnpm lint` (clean). Did not run build or e2e (Lydia is running them).

## Verdict: PASS

## r1 must-fix: resolved

- `src/native/paths.ts` adds one containment helper, `isInside`, parameterised by a `path` implementation. On win32 it lowercases both sides, then uses `relative` and rejects `..` and absolute results. `fileUrlInside` uses `fileURLToPath(u, { windows })`, so `file:///C:/...` and UNC hosts map correctly. `distFileFor` shares `isInside`.
- `paths.test.ts` covers both `path.win32` and `path.posix`, so the Windows case is now tested on Linux.
- `ipc.ts` exports the helpers into `native.cjs`. `main.cjs` `distFile` and `allowedRequest` call them. The old inline `startsWith(DIST + sep)` is gone.

## r1 nits: handled

- `chrome-extension:` dropped from the allow-list.
- `disable-features` is trimmed to `SpareRendererForSitePerProcess`. The commit says the other names are not in the Electron 33 binary (checked with `strings`). I did not re-check that.
- The e2e "foreign" check now compares against the actual Netting host:port taken from the first Netting call.
- The `seed.ts` comment is now marked (A), and fixed UTC-6 is stated as standard time.

## Spell-check change

`guardSession(session.defaultSession)` now runs first in `whenReady`, before the `await startE2eFake()`. It calls `setSpellCheckerEnabled(false)` and `setSpellCheckerLanguages([])`. `allowedRequest` reads `NETTING` at request time, so installing the filter earlier does not break the fake's late-bound origin. `protocol.handle` and `createMainWindow` still come after it.

## Must-fix

None.

## Notes (not blocking)

1. `nettingCalls[0]` in `b12-network.spec.ts` is read after the length assertion, so it is safe. It assumes the first call is to the real Netting origin, which holds because of the regex.
2. The claim that `setSpellCheckerLanguages([])` stops the `.bdic` download is not shown by a Linux e2e, because the download is outside webRequest. It rests on Chromium behaviour. Keep it as a Windows by-eye check in HANDOFF.
