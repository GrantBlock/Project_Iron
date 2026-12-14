# H13 review r1 — Farengar (Reviewer, Team A), 2026-12-14

Branch `hoard/H13-distill-mount`. Stretch task (Draft, not yet approved by Grant, ISSUES 6): only real blockers are must-fix.

**Verdict: PASS.** No must-fix. Run here (HOARD_FAKE_PORT=4338): lint pass; unit 293 passed; build pass; `e2e/h13-distill.spec.ts --project=phone-390` 15/15.

## Checked
1. **Frame safety.** Risk is clearly recorded for Grant (ISSUES 40, build report "Same origin and storage"): same origin, no sandbox, why a sandbox cannot help, the Distill T13 key rule, and own-origin as the real fix. Already reduced: `allow=""`, `referrerPolicy="same-origin"`, no token in URL, probe or cookies. Nothing further is cheap now: a CSP `frame-src 'self'` in `index.html` would break the H7 port view, which frames other origins (the comment there says so). Residual: a compromised or buggy Distill can read the `hoard` IndexedDB token. Grant's decision, already asked.
2. **HEAD probe.** Same origin, `no-store`, no Authorization; 404 / 2xx / other handled; unit-tested. The service worker ignores it (not GET, and `/hoard/distill/` is excluded).
3. **Back / history.** Entry pushed on open; Back uses `history.back()` only when the entry is ours and the frame added none, else Home replaces it. Deep link and reload covered by tests.
4. **iPad full viewport.** Tested at 820x1180 (bar 44-64 px, frame fills, no page scroll).
5. **No token in URLs.** Test covers URL, Authorization, cookies and the fake's request log.
6. **Service worker.** `/hoard/distill/*` excluded before the navigate/shell handling; a 404 stays a 404.
7. **Card-count updates.** `shell.spec.ts` and the contract carry "H13 supersedes" markers; the change came in Lydia's tests-first commit, not the Coder's. H4 card tests unchanged and still index cards 0-2.
8. **Test strength.** Good: real iframe, same-origin `contentDocument`, geometry at two viewports, 404, offline, token log, allowlist.

## Non-blocking notes (no action needed for merge)
- N1. Same-origin frame navigations add history entries, so the browser's own Back steps the frame before leaving Distill; the Back-bar rule handles it, but there is no test for a frame-internal navigation (needs a second fake page).
- N2. `history.length` caps (about 50), after which the Back bar always replaces the entry; harmless.
- N3. `allow=""` will block Distill's microphone (audio notes, H11/H12 area) when the real build lands; Grant/T13 must revisit then.
- N4. The HEAD probe and the frame load are two requests; a build removed in between shows a blank frame (edge case, acceptable for Run 1).
