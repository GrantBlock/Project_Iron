# H3 build report — Hrongar (Coder, Team A), 2026-12-14

Branch `hoard/H3-pairing`. Ticket `tickets/H3.md`, contract `app/TEST-CONTRACT.md` "H3 test contract". No acceptance test edited.

## What was built
- S0 Pair (`src/screens/PairScreen.tsx`): four numbered step rows, gold primary button, "No Google, Apple or Microsoft account", own top bar with the status dot. Step 2 trust check = `GET /health` without a token; a network error shows the iOS (full trust) and Android (CA / user certificate) help. Step 3: typed or pasted payload, camera scan through `BarcodeDetector` only where it exists (no QR library). Revoke notice on S0.
- `src/pairing/payload.ts` (parse/format `hoard-pair:v1:<origin>:<code>`), `src/pairing/session.ts` (store: paired, device name, origin, connection; check = `/health` + `/me`, no retries; revoke/forget wipe = every `hoard`/`kv` entry, outbox stopped, token dropped, then S0).
- Connection states: dot colours and the shell banner (relayed, "Open Tailscale and connect", "Netting not answering · as of HH:MM"); re-check every 10 s while visible and on `online`/`offline`/`visibilitychange`.
- S5 Settings (`src/screens/SettingsScreen.tsx`): server, device name, Forget (confirm dialog), cache size and Clear (cache only), theme Dark/Light/System, About and licenses.
- `__hoard.state()` gains `paired`, `deviceName`; `__hoard.checkConnection()` test hook.
- Client: `auth: false` request option for the open endpoints (no token header, a 401 does not fire `revoked`, still never retried). `src/client` can point the client at the payload's origin.
- Fake: `POST /__fake/pairing-code` (single use, 10 min default), `POST /__fake/connection`, re-pair after a dashboard revoke.

## Decisions (A)
- ISSUES 14 (Resolved by the Planner): the code is redeemed on the step-3 click with a suggested name; step 4 sends `PATCH /me { name }` (Draft in the contract; offline: outbox kind `rename`, A); S0 shows "Paired" for 1.2 s.
- Theme choice in `localStorage` `hoard.theme` (a convenience, not data); `html[data-theme]` drives the light tokens.
- Dot: online gold, relayed amber, no-tailnet grey (`--status-offline`), server-down / ca-untrusted / revoked red (`--status-down: #d0604c`, new token).
- "as of" = the last time Netting answered, local 24 h clock. A bad (non-JSON) answer counts as no-tailnet (captive portal).
- About: AGPLv3 + commercial licence (A, OPEN-10).

## Counts
- `pnpm build`: pass. `pnpm lint`: pass, 0 problems.
- `pnpm test`: 214 passed (20 files), incl. Lydia's h3-payload 4 and h3-hook 1, and 7 Coder tests in `src/pairing/pairing.test.ts` and `rename.test.ts`.
- `pnpm e2e`: 95 passed, 1 skipped (ref, by design), workers 1, both viewports.
