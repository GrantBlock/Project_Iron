# H7 build report — Hrongar (Coder, Team A), 2026-12-14

Branch `hoard/H7-ports`. Ticket `tickets/H7.md`, contract `app/TEST-CONTRACT.md` (H7), tests `e2e/h7-ports.spec.ts` (not edited).

## What was built
- S4 Ports (`src/screens/PortsScreen.tsx`, `src/ports/store.ts`): `GET /ports?mobile=true` (H2 cache) + `GET /nodes` for computer names; grouped by project (sorted), label, `[pc] · :port`, health dot (up gold, down red, unknown grey). Live on every tab from `port.added/status/removed`; refetched each time the stream opens, events during the fetch re-applied; changes written back to the cache. No create-port UI. Offline tap: `port-offline-notice`, no `/open`.
- S4a Port view (`src/screens/PortScreen.tsx`): `POST /ports/{id}/open` once (no retry), full screen (no header/tab bar), bar with back, label + host, reload (frame remount), Open in browser (`target=_blank rel=noopener`). Refused: header probe, 8 s load timeout, or a violation message → design card with Open in browser (ISSUES 18). Own history entry. `__hoard.state()` gains `ports`, `portView`.
- Fake: `fake/portproxy.mjs` — `<id>.ports.localhost` proxy before static/API, grants from `/open`, 401/502/404, test app + hand-written RFC 6455 echo on `upgrade`, refusing app, port log; `/__fake/ports`, `/status`, `/remove`, `/port-log`; seed `proxyUrl` on the fake's port.
- Unit tests: `src/ports/framing.test.ts`, `src/ports/store.test.ts`.

## Decisions (A)
See ISSUES 18 (probe + CORS, sandbox flags, `lastChecked` on `port.status`, `localhost-dns.ts` for the tests' Node client, history entry).

## Test results (HOARD_FAKE_PORT=4338)
- `pnpm lint` pass; `pnpm test` 231/231; `pnpm build` pass.
- `e2e/h7-ports.spec.ts`: 36/36 (both projects).
- Full e2e: 143 passed, 1 skipped, 2 failed — `h3r1-coder.spec.ts` "shows the server's host" hard-codes `localhost:4318`, so it fails on any other `HOARD_FAKE_PORT` (pre-existing, not H7).
- Computer detail's ports placeholder (H4) is wired later, once H4 is merged.
