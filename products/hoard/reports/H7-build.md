# H7 build report — Hrongar (Coder, Team A), 2026-12-14

Branch `hoard/H7-ports`. Ticket `tickets/H7.md`, contract `app/TEST-CONTRACT.md` (H7), tests `e2e/h7-ports.spec.ts` (not edited).

## What was built
- S4 Ports (`src/screens/PortsScreen.tsx`, `src/ports/store.ts`): `GET /ports?mobile=true` (H2 cache) + `GET /nodes` for computer names; grouped by project (sorted), label, `[pc] · :port`, health dot (up gold, down red, unknown grey). Live on every tab from `port.added/status/removed`; refetched each time the stream opens, events during the fetch re-applied; changes written back to the cache. No create-port UI. Offline tap: `port-offline-notice`, no `/open`.
- S4a Port view (`src/screens/PortScreen.tsx`): `POST /ports/{id}/open` once (no retry), full screen (no header/tab bar), bar with back, label + host, reload (frame remount), Open in browser (`target=_blank rel=noopener`). Refused: header probe, 8 s load timeout, or a violation message → design card with Open in browser (ISSUES 20). Own history entry. `__hoard.state()` gains `ports`, `portView`.
- Fake: `fake/portproxy.mjs` — `<id>.ports.localhost` proxy before static/API, grants from `/open`, 401/502/404, test app + hand-written RFC 6455 echo on `upgrade`, refusing app, port log; `/__fake/ports`, `/status`, `/remove`, `/port-log`; seed `proxyUrl` on the fake's port.
- Unit tests: `src/ports/framing.test.ts`, `src/ports/store.test.ts`.

## Decisions (A)
See ISSUES 20 (probe + CORS, sandbox flags, `lastChecked` on `port.status`, `localhost-dns.ts` for the tests' Node client, history entry).

## Test results (HOARD_FAKE_PORT=4338)
- `pnpm lint` pass; `pnpm test` 231/231; `pnpm build` pass.
- `e2e/h7-ports.spec.ts`: 36/36 (both projects).
- Full e2e: 143 passed, 1 skipped, 2 failed — `h3r1-coder.spec.ts` "shows the server's host" hard-codes `localhost:4318`, so it fails on any other `HOARD_FAKE_PORT` (pre-existing, not H7).
- Computer detail's ports placeholder (H4) is wired later, once H4 is merged.

## Review r1 fixes (2026-12-14)
- Must-fix 1: `checkProxyUrl` (`src/ports/framing.ts`): `https:` (`http:` only for a `localhost` server), host exactly `<port-id>.ports.<server host>` with the opened port's id (one label), no userinfo, the server's port, never Hoard's or the server's origin. Otherwise nothing is framed or linked and `port-open-error` explains. Unit tests + `e2e/h7r1-coder.spec.ts` (hostile `/open` answers).
- Must-fix 2: the store writes the cache only from a complete server list (then with events merged); events before the first list wait and merge into it; a cached list is never written back. Unit tests in `src/ports/store.test.ts`.
- Nits: a cached list (`fromCache`) shows grey dots and "as of [time]"; Reload re-probes and stays enabled on the refused card; Open in browser links `noopener noreferrer`; iframe `referrerpolicy="no-referrer"`, `allow=""`; the violation message must come from the frame's own window.

## For the Netting core team
- **Port proxy CORS for the HEAD probe:** for requests with `Origin: <Hoard origin>` (`https://[netting-host]`), the port proxy at `<id>.ports.[netting-host]` answers `HEAD` (and `GET`) with `Access-Control-Allow-Origin: <Hoard origin>` (exact, never `*`), `Access-Control-Allow-Credentials: true`, `Access-Control-Expose-Headers: x-frame-options, content-security-policy`, `Vary: Origin`. Without it, Hoard cannot tell an app that refuses framing: it shows the browser's error page in the frame and relies on the bar's Open in browser (Grant: please note).
- **Port cookie scoping:** `POST /ports/{id}/open` is called on `[netting-host]`, and a cookie set there reaches `<id>.ports.[netting-host]` only with `Domain=ports.[netting-host]` (or wider), which then goes to every port. Per-port scoping needs the cookie to be set by the port host itself, e.g. `/open` returns a one-time URL on `<id>.ports.[netting-host]` that sets a host-only `HttpOnly; Secure; SameSite=None` cookie (the frame is cross-site to Hoard only if the sites differ; same-site here) and redirects. The fake grants by port id instead (TEST-CONTRACT H7).
- **`proxyUrl`** must be exactly `https://<port-id>.ports.<the Netting host>[:same port]/...`; Hoard refuses anything else.
- `port.status` events carry `lastChecked` (the zod `PortStatusChange` requires it).
