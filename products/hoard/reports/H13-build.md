# H13 build report — Hrongar (Coder, Team A), 2026-12-14

Branch `hoard/H13-distill-mount` (from `hoard/run`, H1–H5, H7, H9). Ticket `tickets/H13.md` (Stretch, Draft (not yet approved by Grant), ISSUES 6), contract `app/TEST-CONTRACT.md` (H13), tests `e2e/h13-distill.spec.ts`, `e2e/helpers/distill.ts`, `e2e/shell.spec.ts` (not edited).

## What was built
- **Home:** a 4th ActionCard "Notes in Distill" (A), eyebrow Distill, doc icon (`src/screens/HomeScreen.tsx`). It opens the Distill screen, not a tab.
- **Route** `/hoard/distill` (A; `src/shell/route.ts`): Home stack, `tab` stays `home`; opening pushes a history entry, deep link and reload stay on it.
- **Distill screen** (`src/screens/DistillScreen.tsx`, `screen-distill`): full viewport at every size (iPad 820×1180 too, OPEN-14 second look, A), no header, banner or tab bar (A). Thin bar: `distill-back` (44 px, "Home") and `distill-title` "Notes". Below it `distill-frame`, an iframe with `src="/hoard/distill/"` exactly, filling the rest; the page itself does not scroll.
- **Checks before the frame:** connection not `online | relayed` → `distill-offline-notice` ("You're offline · Connect to Netting…"), no frame; a deep link waits for the first connection check. Online → one `HEAD /hoard/distill/` (`credentials: same-origin`, `cache: no-store`, no Authorization, no token): 404 → `distill-not-installed` "Distill isn't installed on Netting yet", no frame; 2xx → the frame; any other answer → the offline notice ("Netting didn't answer for Distill") (A, ISSUES 42). Back online while on the screen re-probes.
- **Back:** `history.back()` when the entry is ours and the frame added none; otherwise Home replaces the entry (A, ISSUES 42).
- `__hoard.state().distill`: `null` off the screen, else `{ status: loading | open | not-installed | offline }`.
- **Service worker** (`sw/sw.js`): `/hoard/distill/*` is never answered from Hoard's cache or shell (a 404 stays a 404).
- **Fake** (`fake/distill.mjs`, wired in `fake/server.mjs` before the static/SPA fallback, `fake/routes/index.mjs`, `fake/state.mjs`): `POST /__fake/distill { installed }` (default on after reset), `GET /__fake/distill-log`. On: `/hoard/distill/` and `/hoard/distill/index.html` answer 200 HTML with `<h1 id="distill-marker">Distill fake build</h1>`; every other path under `/hoard/distill/`, and everything when off, is 404. `/hoard/distill` (no slash) is left to Hoard's SPA (ISSUES 41).
- Unit tests `src/screens/distill.test.ts` (route round-trip, probe: HEAD, same origin, no headers; 404 / 5xx / network error).

## Same origin and storage (A, ISSUES 40, for Grant)
Distill's web build is served from Hoard's origin, so it shares Hoard's storage and service worker:
- **Distill T13 must not read or write Hoard's keys:** IndexedDB database `hoard` (device token, cache, outbox) and localStorage `hoard.*` (`hoard.theme`). It should use its own names (e.g. IndexedDB `distill`, `distill.*`) and register any service worker at scope `/hoard/distill/` only, never `/hoard/` (it would replace Hoard's).
- **`sandbox`:** a sandbox without `allow-same-origin` would break Distill: the frame gets an opaque origin, so IndexedDB and localStorage throw `SecurityError` and it has no cookies, which means no local or offline notes. With `allow-scripts allow-same-origin` a same-origin frame can remove its own sandbox, so it isolates nothing.
- **Choice (A):** no `sandbox`, `allow=""` (no camera, microphone or location delegated), no token in the frame URL, the probe or cookies. Real isolation needs Distill on its own origin (e.g. `distill.[netting-host]`, Draft (not yet approved by Grant)).

## Test results (HOARD_FAKE_PORT=4338)
- `pnpm lint` pass; `pnpm test` 293 passed (293); `pnpm build` pass.
- `e2e/h13-distill.spec.ts --project=phone-390` 15/15; `e2e/shell.spec.ts` 8/8 (phone-390).
- Full e2e (both projects): 367 passed, 1 skipped (ref, 360 by design), 0 failed (15.1 min).

## Issues
- 40 (Open): same origin, no sandbox; Distill T13 key rule.
- 41 (Open): contract line "`/hoard/distill` answers 200" conflicts with the reload test; built as the test needs.
- 42 (A): probe failure shown as offline; Back rule.
