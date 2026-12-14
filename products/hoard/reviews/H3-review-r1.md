# H3 review r1: Farengar (Reviewer, Team A), 2026-12-14

Branch `hoard/H3-pairing` against `hoard/run`. Ran in `products/hoard/app`: `pnpm lint` clean, `pnpm test` 214 passed, `pnpm build` clean, `pnpm e2e` 95 passed, 1 skipped (ref, by design). No acceptance test was edited. Lane is respected (only `products/hoard`). No secrets in the diff.

**Verdict: CHANGES.** The flow, states and tests are in good shape. Four problems in token and data wiping and in origin handling need fixing first. 1 and 2 are found by reading the code; I did not reproduce them in a browser, and no existing test covers them.

## Must-fix

1. **Forget and revoke can leave data behind when a request or flush is still running.** `wipe()` (`src/pairing/session.ts`) stops the outbox, clears the token, then deletes every storage key. Two in-flight writers can still write afterwards:
   - `Outbox.pass()` (`packages/netting-client/src/outbox.ts`, about lines 172-180): a send that fails after the wipe runs `storage.set(row.key, {…attempts + 1})` or writes a `rejected` row. That puts a note, upload or rename from the old pairing back in IndexedDB. The `generation` counter that `stop()` bumps is never checked inside `pass()`. When the phone is paired again, possibly to another server, the old item is replayed under the new token.
   - `Cache.readThrough` and `putJson` (`cache.ts`) are not serialised with `wipe()`. A `GET` that was already sent when the 401 or Forget came back can call `putJson` after the wipe and re-store server data on an unpaired phone.
   
   Fix: check the generation, or a "wiped" flag, before every storage write in the outbox and cache, and drop the result. Add a test: start a slow request or a failing flush, wipe, let it finish, then assert `keys()` is empty.

2. **`wipe()` reports success when it fails.** The `finally` block always sets `paired:false` and shows S0, even if `cache.wipe()` or a `storage.delete` threw. The token can still be in IndexedDB. The next `loadSession()` then finds it and the phone is paired again with the old token, so "Forget this phone" did not forget. Fix: delete the token key first, retry on error, and only drop `paired` once the token is confirmed gone. Surface a failure on the Forget dialog.

3. **The pairing payload accepts any origin.** `parsePairPayload` takes `^(https?)://([^/?#\s]+)$`, so `http://` to any host is valid in production. Userinfo, backslashes and odd hosts also pass (`https://x@evil.test`, `https://a\b`), because the host part is never parsed with `URL`. A malicious or mistyped QR makes Hoard redeem the code at that origin, and then store it as the server, so all later notes and files go there. `redeemCode` also calls `pointClient(origin, null)` before success, so a failed attempt leaves the client pointed at the attacker's host. Fix:
   - Parse with `new URL`. Require `protocol === "https:"`, no username, password, path, query or hash, and `origin === input`. Allow `http:` only for `localhost`/`127.0.0.1` in the dev and fake build, behind a build-time flag.
   - Better still, require the origin to equal the page's own origin (Hoard is served by Netting at `/hoard/`) or an origin the user confirms.
   - Show the origin on step 3 before redeeming.
   - Only repoint the client after the pair request succeeds.
   - Add payload tests for `javascript:`, `data:`, `https://user@host`, backslash, trailing slash and uppercase scheme.

4. **The Forget confirm dialog is not accessible** (`SettingsScreen.tsx`). It has `role="alertdialog"` and `aria-modal`, but:
   - Focus is not moved into the dialog on open.
   - Focus is not returned to "Forget this phone" on close.
   - Escape does not cancel.
   - Focus is not trapped; Tab reaches the page behind the backdrop.
   
   Fix: focus Cancel on open (the safe default), handle Escape, trap Tab, restore focus on close. Add e2e tests for Escape, initial focus and focus return. The test contract asks for an accessible confirm, and none of the current tests check it.

## Should-fix (not blocking if Grant accepts them as A)

5. `classify()` maps a 403 on the paired probe to `server-down`. A 403 is an auth failure, not "Netting not answering". Show a distinct, honest state, or map it as the SPEC table says. It is correctly never retried and does not wipe.
6. The 44px test list in `h3-settings.spec.ts` omits `settings-back`, the dialog buttons (`forget-cancel`, `forget-confirm`) and the S0 `pair-link` ("Scan with the camera", "Close camera"). The CSS gives them `--touch` heights; add them to the test so they stay that way.
7. S0 offers no way to cancel a camera scan result that is not a Hoard code except by typing, and the scan only matches the `hoard-pair:` prefix. Fine, but the scanned text then goes through the same parser, so fix 3 covers it.

## Checked and fine

- Token: IndexedDB `hoard`/`kv` only, in memory in the client, never in URL, DOM, localStorage, `__hoard.state()` or console. Test covers all of these. `core.ts` redacts the token (and its URL-encoded form) from error messages.
- `auth:false`: it omits the `Authorization` header, skips `guard()` and does not call `authFailed`. A 401 on it never fires `revoked` and is not retried. A unit test checks the header is absent and that `revoked` stays false. It cannot leak the token.
- 401/403 never retried: the client throws before the retry check, and the probes and the pair call pass `retries: 0`. An e2e test covers the pair call.
- Fake: pairing codes are single use, expiring and refused with a 400 (not a 401, so fail2ban is unaffected). Unit tests cover reuse and an expired code (`ttlS: 0`).
- `__hoard.checkConnection` runs the same check the app already runs every 10 s. It reads no secret and sends no extra privilege. Acceptable in production. Optional: strip it from production builds like other test hooks if a build flag exists.
- Connection states match the SPEC table: online gold, relayed amber with "relayed", no-tailnet "Open Tailscale and connect", server-down "Netting not answering · as of HH:MM", CA-untrusted on S0 step 2 with iOS and Android help, revoked (401 wipes then S0 with notice). A 5xx or network error never unpairs.
- Pairing takes 4 steps (3 for the user plus the typed code); the e2e checks ≤ 6.

## Test strength

Good coverage of the happy paths, error paths and the token-out-of-sight check. Gaps:
- Nothing tests a wipe racing an in-flight request or flush (item 1) or a failing wipe (item 2).
- The payload tests have no hostile-origin cases (item 3).
- No Escape or focus test for the dialog (item 4).
- The revoke e2e checks that the keys are gone at one moment, not that they stay gone.

## Nits

- `Cache` wipe does not need to reset `index` after the writer fix; confirm both writers use the same guard.
- `PairScreen` `act()` has no catch around `redeemCode`; a thrown non-Netting error leaves `busy` handled by `finally`, but shows no message.
- The `justPaired` 1.2 s pause exists only for the test helper; note it in the ISSUES row so Grant can drop it later.

Questions for Grant: (a) may the payload origin be any https host, or must it equal the origin Hoard was served from? (b) Should `http://` be allowed outside the dev build?
