# H1 test contract (Lydia -> Hrongar)

The H1 tests (`test/`, `e2e/`) are the definition of done. Do not edit them; ask for a change in `ISSUES.md`. Everything below is what they look for.

## Commands and ports
- `pnpm test` = `vitest run` (jsdom). `pnpm e2e` = `playwright test` (Chromium, projects `phone-390` 390x844 and `phone-360` 360x800).
- Playwright `webServer` runs `pnpm build && node fake/server.mjs`. The fake listens on `HOARD_FAKE_PORT` (default **4318**) on all loopback names, serves `dist/` under **`/hoard/`** (unknown `/hoard/*` paths fall back to `index.html`; service worker file and manifest served with correct types) and `GET /api/v1/health`. `GET /api/v1/health` -> `{ ok: true, version: string, uptimeS: number, diskFreeBytes: number > 0, relay: <any>, path: "direct" }`. `pnpm fake` = `node fake/server.mjs`. `baseURL` is `http://localhost:4318`.
- The tests need `pnpm lint`/`tsc` config from you (`tsconfig.json`, `eslint.config.js`, `vite.config.ts` with `base: "/hoard/"`, `index.html`); I only wrote package.json, vitest and playwright configs.

## Files
| What | Path |
| --- | --- |
| Tokens | `src/design/tokens.css`: `--accent: #9A7420; --accent-bright: #d6b25e; --surface-page: #141416; --surface-app: #1e1e20; --surface-raised: #29292c; --text: #ececed; --text-muted: #9d9da3;` plus an `@media (prefers-color-scheme: light)` block. No `http(s)://` in it. |
| Mark | `src/components/HoardMark.tsx`, named export `HoardMark` (no required props). Renders `<svg data-testid="hoard-mark">`; every `<path d>` byte-identical to `design/app-icons/Hoard/black-on-transparent/hoard-icon-512.svg`, in order; `fill="currentColor"`, no `#rrggbb` fill. |
| App | `src/App.tsx`, default export; installs `window.__hoard` when mounted. Theme resolved at mount (and not at import). |
| Manifest | `public/manifest.webmanifest`, linked with `<link rel="manifest">`. `name` "Hoard", `start_url` "/hoard/", `display` "standalone", `theme_color`/`background_color` `#rrggbb`, icons with `sizes` `192x192` and `512x512` (PNG) and a 512x512 icon whose `purpose` contains `maskable`. Icon `src` relative to the manifest or `/hoard/...`. |
| Icons | `public/icons/` = byte copies of every file in `design/app-icons/Hoard/white-on-gold/` (same file names: `favicon-16/32/48/180/192/512.png`, `favicon.ico`, `favicon.svg`, `hoard-icon-512.svg`). Page has `<link rel~="icon">` and `<meta name="theme-color">`. |
| Fonts | `public/fonts/overpass.woff2`, `public/fonts/overpass-mono.woff2`: byte copies of `products/netting/desktop/apps/hoard/assets/`; loaded via `@font-face` from the app's own origin. |

## `window.__hoard.state()`
`{ version: string (non-empty), route: string, tab: "home"|"jolt"|"frag"|"ports", theme: "dark"|"light", connection: "unknown" }`. Extra keys allowed. Starts `tab: "home"`; `theme` is `"dark"` unless the system prefers light.

## data-testid
- `mobile-header` containing `hoard-mark`, the text HOARD, `status-dot`, `avatar-button`.
- `tab-bar` containing `tab-home`, `tab-jolt`, `tab-frag`, `tab-ports`: text exactly Home / Jolt / Frag / Ports (any case); equal widths (within 2px), each >= 44px high; the active one has `aria-current="page"`, the others not.
- `screen-home|jolt|frag|ports`: the visible screen of the active tab. `empty-state` visible on Jolt, Frag, Ports.
- Home: `home-heading` (text "WHAT ARE WE TESTING TODAY?", any case, whitespace-normalised); `action-card` x3 in order (**H13 supersedes: x4, the 4th is "Notes in Distill"**): "Ask Frag about a session", "Photo to Jolt", "Open a port" (each >= 44px high). `home-heading` is absent from other tabs.
- `composer` (light island): visible, in the viewport, above `tab-bar`, below the last card. `tab-bar` always in the viewport.
- DOM order top to bottom on Home: header, heading, cards, composer, tab bar.

## Layout and network
- No horizontal scroll (`documentElement` and `body`) at 360px wide with `html { font-size: 200% }` on every tab; use rem/flex-wrap, not fixed px widths.
- Every request (page, service worker, fonts) goes to the fake origin; nothing else, not even a CDN `<link>`. Service worker only in production builds.

## Reference test
`e2e/ref.spec.ts` (`@ref`) writes `reports/H1/Home-design-402x874.png` and `Home-app-402x874.png` (project `phone-390` only). The board is served by a tiny static server inside the test; 404s for `/_blob/*` are expected.

## Service worker (`e2e/sw.spec.ts`)
In the production build the SW controls the page; Cache Storage holds `/hoard/` (index.html), the main JS and CSS bundles and `manifest.webmanifest`; no cache entry URL contains `/api/` or `/__fake/` after `fetch("/api/v1/health")`; with `context.setOffline(true)` a reload still shows `mobile-header` and `tab-bar`. SW network requests are visible to `context.on("request")` (`request.serviceWorker()` non-null) in Chromium, so `allowlist.spec.ts` does cover them.

---

# H2 test contract (Lydia -> Hrongar)

The H2 tests are the definition of done. Do not edit them; ask for a change in `ISSUES.md`. Where the ticket left a choice, the choice made here is marked **(decided)**; Grant or the Planner can overrule it in `ISSUES.md`.

## Layout, running, aliases
- `products/hoard/packages/netting-api/` : `src/index.ts`, `openapi.yaml`, `test/`. `products/hoard/packages/netting-client/` : `src/index.ts` (may import other files in `src/`), `test/`. No `node_modules`, no `package.json` needed in the packages.
- Package tests live in `packages/*/test/*.test.ts` and run from the app: `vitest.config.ts` (already changed, Lydia) includes `../packages/*/test/**/*.test.ts`; each file starts with `// @vitest-environment node`. `pnpm test` therefore runs H1 and H2 tests. Shared fixtures: `packages/netting-api/test/fixtures.ts`; client helpers: `packages/netting-client/test/helpers.ts` (starts the fake in-process, see below).
- Aliases are in `app/aliases.ts` (Lydia, used by `vitest.config.ts`): `@hoard/netting-api` and `@hoard/netting-client` point at the two `src/index.ts`; `zod` (and `zod/...`) resolves from `app/node_modules/zod`. The Coder does `pnpm add zod` in `app/`, imports `aliases` in `vite.config.ts` (`resolve.alias`), adds the same `paths` to `tsconfig.json` plus `../packages/*/src` and `../packages/*/test` to `include`, and adds the packages to `eslint`. `tsconfig` was left alone so the H1 build stays green until the packages exist.
- Imports of the app: `src/` imports the client as `@hoard/netting-client`. The client has no DOM, no `window`, no global `localStorage`.

## netting-api (`src/index.ts`, zod)
Named exports (all zod schemas; types via `z.infer`, export them as `type Device` etc.): `Device`, `NodeStatus`, `FileEntry`, `Clip`, `FragSession`, `FragItem`, `MobilePort`, `Health`, `ApiError`, `SseEvent`, `Scope`, and the helper `Page(schema)` = `{ items: T[], nextCursor: string | null }`, plus `SseEventTypes: string[]` (the 11 names). Fields exactly as SPEC "Data model", with:
- timestamps are ISO-8601 strings (reject non-dates); `NodeStatus.lastSeen` may be `null`; `serverUrl`, `proxyUrl` plain strings (the placeholder `https://[netting-host]` is not a valid URL).
- `Device.scopes` is an array of `Scope` = `status | jolt:read | jolt:write | frag | ports`. `FileEntry.size` int >= 0. `MobilePort.port` int 1..65535. `FragItem.attachments`: `{ id, name, mime, size }[]`. `Clip.preview` string. `FragSession.summary` optional. `Health` = `{ ok: true, version, uptimeS, diskFreeBytes, relay: unknown, path: "direct" | "relayed" }`. Unknown extra keys may be stripped or kept (not tested).
- `ApiError` = `{ code: string, message: string }`. **All** `/api/v1` errors, including the fake's, are this flat shape (H1's nested `{ error: {...} }` in `fake/http.mjs` changes; H1 tests do not look at it).
- `SseEvent` = `{ id: string, type, data }`, discriminated on `type`; `data`: `node.status` NodeStatus; `clip.added` Clip; `clip.pinned` Clip; `file.changed` `{ id, path, etag }`; `frag.note.added` FragItem; `frag.delta` `{ sessionId, itemId, delta }`; `frag.done` FragItem; `frag.session.updated` FragSession; `port.added` MobilePort; `port.status` `{ id, status: up|down|unknown, lastChecked }`; `port.removed` `{ id }`.
- `openapi.yaml` (OpenAPI 3.1, block-style YAML, hand-written): `servers: - url: /api/v1`; bearer security scheme; `paths:` with 2-space-indented path keys (relative to the server, e.g. `/nodes/{id}`) and 4-space method keys; exactly the 22 paths of SPEC's table (no others); every POST has an `Idempotency-Key` header parameter; `PUT /jolt/files/{id}` documents `If-Match` and `412`; list responses document `ETag`; `GET /events` documents `Last-Event-ID` and `text/event-stream`; `components.schemas` (4-space keys) has all ten names above.

## netting-client (`src/index.ts`)
```
createClient({ baseUrl /* origin, client adds /api/v1 */, token, fetch, storage, clock?, random?, retries? }): Client
  clock = { now(): number, sleep(ms): Promise<void> }  default: Date.now and global setTimeout, looked up at call time (fake timers work)
  random = () => number in [0,1) (default Math.random); retries default 3
Client
  ready: Promise<void>                      storage hydrated (outbox, cache)
  setToken(token: string | null)            replaces the token and clears `revoked`
  revoked: { value: boolean, subscribe(fn): () => void }   fn called once on the false -> true change
  health() nodes() clips() sessions() ports()   read-through, each returns Cached<T> = { data, asOf: number, fromCache: boolean }
       (nodes/clips/sessions/ports return Page<..>; health returns Health; all parsed with the zod schemas)
  request({ method, path, body?, headers?, idempotencyKey?, retries?, schema? })  the low-level call the above use
  events.subscribe(onEvent(e: SseEvent), { onState?(s: "connecting" | "open" | "retrying" | "closed") }): () => void
  outbox: Outbox,  cache: Cache
Outbox   (also exported; the client owns one)
  enqueue(kind, payload, { idempotencyKey? }?): Promise<OutboxItem>   persisted before it resolves; key default crypto.randomUUID()
  list(): Promise<OutboxItem[]>   pendingCount: number (sync, valid after client.ready)   onChange(fn)
  flush(): Promise<{ sent, remaining, blocked: null | "network" | "auth" }>   one in-order pass, single-flight (concurrent calls share it)
  start(): void   stop(): void   idle(): Promise<void>   replay loop, see below
OutboxItem = { id, idempotencyKey, kind, payload, attempts, state: "pending" | "sending", createdAt }
Cache({ storage, clock, maxBodyBytes? })
  getJson(key) -> { data, asOf } | undefined      putJson(key, data)      readThrough(key, fetcher) -> { data, asOf, fromCache }
  putBody(id, bytes) -> boolean (false: bigger than the whole limit, nothing evicted)   getBody(id) -> Uint8Array | undefined   bodyBytes()   wipe()
DEFAULT_MAX_BODY_BYTES = 100 * 1024 * 1024
uploadFile(client, { name, mime, data: Uint8Array }, { key?, retries?, onProgress?({ confirmed, total }) }) -> { uploadId, sha256, size }
backoffDelay(attempt, random) -> ms        createMemoryStorage()        class NettingError { status, code, message }
Storage (async KV): get(key), set(key, value), delete(key), keys(prefix?)   createMemoryStorage() also has dump(): Record<string, unknown>
```
- **Errors:** every failure is a `NettingError` with `status` (0 for network), `code`: the server's `code` for HTTP errors, else `network_error`, `bad_response` (zod or JSON failure), `revoked` (call refused locally). It carries no `cause`, never the token, URL query, or headers (the underlying fetch error message is not copied). **(decided)** after `revoked` fires, every call rejects `revoked` without a request until `setToken`.
- **Retry (decided):** `request` retries network errors and 502/503/504 up to `retries` times, waiting `clock.sleep(backoffDelay(attempt, random))`, attempt from 0. Never 401/403, never other 4xx. `flush()` and `events` do their own retry (below). `bad_response` is not retried and not cached.
- **backoffDelay (decided):** `ceil = min(60000, 1000 * 2^attempt)`, `delay = ceil * (0.5 + 0.5 * random())` ("equal jitter": random 1 = 1 s, 2 s, 4 s ... 60 s; random 0 = half). Always finite.
- **Auth:** `Authorization: Bearer <token>` on every request including `/health`; token only in memory (the app keeps it elsewhere, H3); never written to storage; never in URL (Last-Event-ID is a header).
- **SSE (decided):** the client parses `text/event-stream` from `fetch` itself (native `EventSource` cannot send `Authorization`, and the token must not go in the URL), so no `eventSource` option. Sends `Accept: text/event-stream`, and `Last-Event-ID` (the last delivered id, kept in memory) on every reconnect; ignores events whose id is not greater than the last delivered one (ids are decimal strings, compare as numbers). On a dropped stream or a network/5xx failure: state `retrying`, wait `backoffDelay(attempt)` (attempt resets to 0 after an open), reconnect. 401/403: state `closed`, no retry (401 also fires `revoked`). Unsubscribe aborts and stops.
- **Outbox kinds and payloads (decided):** `note` `{ sessionId, body, uploadIds? }` -> `POST /frag/sessions/{sessionId}/notes` `{ body, uploadIds }`; `clip` `{ type: "text", body }` -> `POST /jolt/clips`; `md-save` `{ fileId, body, etag }` -> `PUT /jolt/files/{fileId}` text body, `If-Match: etag`; `upload` `{ name, mime, data: Uint8Array, folder? }` -> `uploadFile(..., { key: item.idempotencyKey })`, then, if `folder` is set, `POST /jolt/files` `{ folder, name, uploadId }`. Every request of an item uses its `idempotencyKey` (an upload uses `<key>:create`, `<key>:complete`, `<key>:place` style derived keys, stable across attempts). An item is deleted from storage only after a 2xx. `flush()` sends items in enqueue order and stops at the first failure: network/5xx -> `blocked: "network"`, `attempts + 1`, item kept; 401/403 -> `blocked: "auth"` (401 fires `revoked`). A 412 or other 4xx on an item is not tested in H2 (H8 decides conflicts).
- **Replay loop:** `start()` flushes at once; after a blocked pass it waits `backoffDelay(n)` (n counts consecutive blocked passes, reset on success) and flushes again; `enqueue` while started triggers a flush synchronously (so `idle()` called right after waits for it); it ends (and `idle()` resolves) when the queue is empty, on `stop()`, or on `blocked: "auth"` (no sleep).
- **Cache:** keys are the client's own; entries `{ data, asOf }` with `asOf = clock.now()` at the time of the successful fetch (a 304 refreshes it). `readThrough` falls back to the cached entry on `network_error` and 5xx; rethrows 401/403, `bad_response`, and when nothing is cached. List reads send `If-None-Match` with the stored ETag. Body LRU: by last `getBody`/`putBody`, evicts oldest until the total fits; a restart (new `Cache` on the same storage) knows the stored sizes. `health, nodes, clips, sessions, ports` are all cached.
- **Uploads:** `POST /uploads { name, mime, size }` (server answers `{ id, partSize, partCount }`, partSize 5 MB), `PUT /uploads/{id}/parts/{n}` (n from 1, `application/octet-stream`), `POST /uploads/{id}/complete { sha256 }` (hex, computed by the client with `crypto.subtle`). A failed part is retried (with `retries`/backoff) without re-sending confirmed parts. With `key`, the upload id and the confirmed parts are saved in storage so a new call (or a new client on the same storage) resumes; without `key`, resume works only inside the call. Empty files are rejected before any request.

## Fake server additions (`app/fake/`, in-memory; all state is in `freshState()` so `/__fake/reset` clears it, including open SSE streams)
- `createFake()` (already exported) is mounted in-process by the tests on a free port. Valid token: `FAKE_TOKEN = "hoard-fake-token-0001"` (invented). `GET /api/v1/health` needs no token (H1); every other `/api/v1/*` route does. Missing/unknown/revoked token -> 401 `{ code: "unauthorized", message }`; each 401 or 403 (also forced) counts as an auth failure.
- Seeds: nodes `pc-1` (online) and `pc-2` (offline); clips: at least 2, one `masked: true`; session `sess-1`; file `file-1` with etag `etag-1`; at least one mobile port. All must parse with the `netting-api` schemas.
- Endpoints (SPEC table): `GET /me`, `GET /nodes`, `GET /nodes/:id`, `GET /jolt/clips` and other list routes return `{ items, nextCursor }`, honour `limit` and `cursor`, send `ETag` and answer `If-None-Match` with 304. `POST /frag/sessions/:id/notes` `{ body, uploadIds? }` -> 201 FragItem (`kind: "note"`, `fromDevice: "[phone-1]"`); `POST /jolt/clips` `{ type, body }` -> 201 Clip; `PUT /jolt/files/:id` (text body) -> 200 `{ id, etag }` with a new etag, 428 `precondition_required` without `If-Match`, 412 `precondition_failed` if it is not the current etag; `POST /jolt/files` `{ folder, name, uploadId? }` -> 201 FileEntry; uploads as above (`complete` -> 422 `incomplete` or `checksum_mismatch`, else 200 `{ id, size, sha256 }`; parts are read raw, not through the 1 MB JSON reader). `GET /events` SSE: `content-type: text/event-stream`, an initial comment line to flush headers, frames `id: N\nevent: <type>\ndata: <json>\n\n`, replays the events with id > `Last-Event-ID`. Pairing, devices, jolt browse, ports/open and frag messages exist too (shapes from the schemas) but H2 tests do not call them.
- **Idempotency:** every POST needs `Idempotency-Key` (else 400 `idempotency_key_required`). The first response for (method, path, key) is stored; a repeat returns the same status and body with `Idempotent-Replay: true` and changes nothing. The check comes before `If-Match`, so a replayed `PUT` with a now-stale etag returns the stored 200. Applies to `PUT /jolt/files/:id` too.
- **Control (JSON POST, like H1):** `match` is `"METHOD /api/v1/path"`, `*` = one path segment, omitted = any `/api/v1` request; `times` default 1.
  - `POST /__fake/fail { match?, status, times? }` -> the next `times` matching requests get `status` with `{ code, message }` (`unauthorized` for 401, `forbidden` for 403, else `forced_error`); checked before auth.
  - `POST /__fake/drop { match?, when?: "before" | "mid-body" | "after-apply", times? }` -> destroy the socket: `before` = on arrival; `mid-body` = after about 1 MB of the request body has been read (before applying it); `after-apply` = apply the change (and record the idempotent response), then destroy without answering.
  - `POST /__fake/respond { match, status?, body, times? }` -> canned answer; a string `body` is sent as is (`text/html`), anything else as JSON.
  - `POST /__fake/revoke {}` -> the default token now gets 401. `POST /__fake/reset {}` clears everything (log, faults, effects, uploads, events, auth count, revocation, state).
  - `GET /__fake/log` -> `{ requests: [{ n, method, url /* path + query */, headers /* lower-case names, as received */, status /* null if dropped */ }] }`; `/__fake/*` calls are not logged.
  - `GET /__fake/auth` -> `{ failures }`. `GET /__fake/effects` -> `{ changes: [{ kind: "note" | "clip" | "md-save" | "upload" | "upload-complete" | "file", id, idempotencyKey, body? }] }`, one entry per applied change in order, none for replays (`body` = note/clip/md text).
  - `GET /__fake/uploads/:id` -> `{ id, name, size, parts: number[] /* confirmed, ascending */, complete, sha256 /* computed by the server over the assembled bytes once complete, else null */ }`.
  - `POST /__fake/events { type, data }` -> appends to the event log (ids "1", "2", ...), broadcasts to open streams, answers `{ id }`. `POST /__fake/events/drop {}` closes every open stream. `POST /__fake/events/config { overlap?: n }` -> on resume, replay starts n events before `Last-Event-ID` (an at-least-once server).

## App (H2 part)
- `src/` creates one `client` singleton (`createClient` with an IndexedDB storage adapter: database name **`hoard`**, any object stores; falls back to `createMemoryStorage()` when `indexedDB` is undefined, as in jsdom). Until pairing (H3) there is no token: no API request is made and `connection` stays `"unknown"`.
- `window.__hoard.state()` = H1 keys plus `connection` (one of `unknown | online | relayed | no-tailnet | server-down | ca-untrusted | revoked`) and `outbox: { pending: number }` (`client.outbox.pendingCount`).

## Soak
`soak.test.ts` uses a mock `fetch` (an in-memory server model with seeded flakiness) rather than the in-process fake, because real sockets and fake timers do not mix; every fake-server behaviour it relies on is covered by the other files.

## Tests (counts at hand-over)
`netting-api/test`: `schemas`, `openapi`. `netting-client/test`: `backoff`, `auth`, `outbox`, `events`, `upload`, `cache`, `soak`, `fake`. `app/test/h2-hook.test.tsx` (jsdom), `app/e2e/client.spec.ts` (Playwright, 3 tests x 2 projects).

---

# H3 test contract (Lydia -> Hrongar)

The H3 tests are the definition of done. Do not edit them; ask for a change in `ISSUES.md`. Choices the ticket left open are marked **(decided)**; Grant or the Planner can overrule them in `ISSUES.md`. Tests: `e2e/h3-pairing.spec.ts`, `e2e/h3-connection.spec.ts`, `e2e/h3-settings.spec.ts`, `test/h3-payload.test.ts`, `test/h3-hook.test.tsx`; helper `e2e/helpers/pair.ts`.

## Rules
- **The app starts unpaired.** No token, no `/api/*` request until the user acts on S0. While unpaired, S0 shows for every route (also a deep link to `/hoard/settings`) and there is no `mobile-header` and no `tab-bar`. Pairing persists across reloads.
- **Tests pair through the typed payload**: no seeding of storage. `e2e/helpers/pair.ts` `openPaired(page)` does `/__fake/reset`, mints a code, opens the app, types the payload and waits for Home. H1 specs `shell`, `allowlist`, `ref` and `sw` now use it (the only change to them); `playwright.config.ts` gets `workers: 1` because the fake's state is global.
- **Wipe (decided)** = delete every entry of IndexedDB `hoard`, object store `kv` (token, device name, cache, outbox, anything else), reset the in-memory client (`setToken(null)`, outbox stopped and emptied) and show S0. Tests seed an arbitrary key (`h3-seed/...`) and expect `kv` to be empty afterwards. "Clear cache" in Settings is **not** a wipe: it empties cached bodies and responses only; token, device name and outbox stay.
- **Token storage (decided)**: IndexedDB `hoard`/`kv` (the H2 adapter), value anywhere in it. Never in: `location.href`, DOM text or attributes, `localStorage`, `sessionStorage` (no key or value containing "token" or "bearer"), request URLs, `console.*` output, `__hoard.state()`.
- **Retries**: a 401 or 403 is never retried (pairing and everything else): exactly one `POST /devices/pair` after a 401. After the revoke wipe no further authenticated request is sent. The pair request carries an `Idempotency-Key` (the fake requires it on every POST).

## Pairing payload
`hoard-pair:v1:<server-origin>:<code>` (A). `<server-origin>` is `http(s)://host[:port]` with no path and may contain colons and brackets; `<code>` is everything after the **last** colon, non-empty. Surrounding whitespace is trimmed. Rejected: wrong prefix or version, empty origin or code, a non-http(s) origin, an origin with a path. Module `src/pairing/payload.ts`: `parsePairPayload(text): { origin, code } | null` and `formatPairPayload({ origin, code }): string`. After parsing, the app talks to the payload's origin (in e2e it is the fake's own origin, `http://localhost:4318`).

## S0 (`data-testid`)
- `screen-pair` (the screen; replaces the shell). `status-dot` is present on S0 as well (own small top bar), with `data-state` = the current connection (`unknown` before the first check).
- `pair-step-1` .. `pair-step-4`: rows in this order top to bottom, each with a title (1 Tailscale, 2 Netting CA / certificate, 3 pairing code / scan, 4 name this phone) and `data-state` = `todo | current | done | error`. Exactly one row is `current` until the end; step 2 is `error` when the trust check failed.
- `pair-primary`: the one primary button, at least 44px high, acts on the `current` step (design copy: "I've joined the tailnet", "Check certificate", "Scan pairing code", "Finish pairing"; copy is not tested).
- `pair-code-input` (text field for the payload; present while step 3 is current; a camera scan via `BarcodeDetector` may fill it) and `pair-name-input` (step 4), each inside its own step.
- `pair-error`: visible message after any failure (unreadable payload, wrong, reused or expired code, forced 401, failed trust check); S0 stays, the user can retry.
- `pair-notice`: visible on S0 after a revoke ("This phone was removed from Netting. Pair it again." or similar).
- `pair-ca-help`: the CA instructions panel, visible only while the trust check has failed; contains `pair-ca-ios` (text has "iOS" and "full trust": install the profile, then turn on full trust) and `pair-ca-android` (text has "Android" and "user certificate" or "CA certificate"). It goes away when the check passes.
- **Flow and the 6-step budget** (the helper counts each click and each fill): (1) click primary on step 1; (2) click primary on step 2 = `GET /api/v1/health` without an Authorization header; ok -> step 3; (3) fill `pair-code-input`; (4) click primary = parse payload, step 3 done; (5) fill `pair-name-input`; (6) click primary = `POST /api/v1/devices/pair { code, name }` -> 201 `{ device, token }`, store, land on Home. Merging steps is fine (fewer is better); more than 6 fails. The helper acts on whichever step is `current`.
- Errors from the fake: pair with a wrong, used or expired code -> 400 `invalid_code`; show `pair-error`, stay on S0, no automatic retry.

## State, `data-state`, banners
`__hoard.state()` adds `paired: boolean`, `deviceName: string | null` (null when unpaired) and keeps `connection` (`unknown | online | relayed | no-tailnet | server-down | ca-untrusted | revoked`). Unpaired and not yet checked: `connection: "unknown"`, `tab: "home"`. `window.__hoard.checkConnection(): Promise<void>` is a **test hook** (documented here, like `state()`): runs the connection check now, one `GET /health` plus, when paired, one authenticated `GET /me`, and resolves after `connection` and the UI are updated. The app also re-checks on its own (on `online` and `visibilitychange` events and every <= 15 s while visible; a state change shows within 5 s of the next check, so `h3-connection` "without the hook" polls up to 20 s).

| `connection` | Rule (decided where marked) | `status-dot` `data-state` | `connection-banner` (`data-state` = same) |
| --- | --- | --- | --- |
| online | health ok, `path: "direct"` | `online` (gold) | absent |
| relayed | health ok, `path: "relayed"` | `relayed` (amber) | visible, text contains "relayed" |
| no-tailnet | paired and a request fails with a network error (fetch rejects) | `no-tailnet` | text contains `Open Tailscale and connect` |
| server-down | health answers a 5xx | `server-down` | text matches `Netting not answering · as of <time>` (U+00B7) |
| ca-untrusted | **(decided)** the unauthenticated trust check on S0 step 2 fails with a network error (in a browser a TLS failure and an unreachable host look the same: a rejected fetch; on first contact the CA is the likely cause) | `ca-untrusted` (S0's dot) | `pair-ca-help` + `pair-error` on S0 step 2, no banner |
| revoked | 401 on a stored token (the `/me` call or any other) | `revoked` (S0's dot) | `pair-notice` on S0 |

`status-dot` colours differ between online, relayed and the failure states (computed style compared, no fixed values). `connection-banner` is in the shell on every tab, above the screen, and is absent when online. A network failure or 5xx never unpairs or wipes. Cached data keeps showing (H4+).

## Settings S5 (avatar-button -> `screen-settings`; the route stays `/hoard/settings`)
`settings-server` (text contains the origin's host and port), `settings-device-name` (contains the name), `settings-back` (returns to the tab it was opened from), `forget-phone`, `cache-size` (text like "0 B", "12 KB", "3.4 MB"), `cache-clear`, `theme-dark` / `theme-light` / `theme-system` (buttons with `aria-pressed`; choice applies at once, persists across reloads, `state().theme` follows), `about-link` (opens `about-panel`: names AGPL, a commercial licence and "licenses"). The photo-metadata rule row is H5's. All the buttons above are at least 44px high; no horizontal scroll at 360px.
- **Forget this phone**: `forget-phone` opens `forget-dialog` (`role="dialog"` or `alertdialog`, text contains "forget") with `forget-cancel` and `forget-confirm`. Opening it changes nothing; Cancel closes it and keeps pairing, token and cache; Confirm wipes (above) and shows S0 with `paired: false`; a reload stays on S0.

## Fake controls (all JSON POST, not logged, cleared by `/__fake/reset`)
- `POST /__fake/pairing-code { ttlS?: number, code?: string }` -> `{ code, payload, expiresAt }`. Default TTL 600 s (10 min), `ttlS <= 0` mints an already expired code; `code` default is a fresh unique invented string. `payload` = `hoard-pair:v1:<origin of the request's Host header, http>:<code>`. Codes are single use; `POST /devices/pair` with a used, expired or unknown code is 400 `invalid_code`. Several codes may be live. The old fixed `PAIR-0001` keeps working (H2 tests).
- Revoke: the existing `POST /__fake/revoke` (every token now gets 401; `/health` stays open). `DELETE /api/v1/devices/{id}` also works as the dashboard's revoke.
- `POST /__fake/connection { state: "online" | "relayed" | "no-tailnet" | "server-down" | "ca-untrusted" }` -> `{ ok: true }`, sticky until the next call or reset:
  - `online`: normal. `relayed`: `GET /health` reports `path: "relayed"`, everything else normal.
  - `server-down`: **every** `/api/v1/*` request, `/health` included, answers 503 `{ code: "server_down", message }`.
  - `no-tailnet`: **every** `/api/v1/*` request has its socket destroyed (the unreachable origin; the page and `/hoard/` assets still load).
  - `ca-untrusted`: **(decided)** a browser cannot see a TLS failure as different from an unreachable host, and an e2e run cannot install an untrusted certificate, so the fake stands in for the TLS failure: `GET /health` **without an Authorization header** has its socket destroyed; authenticated requests are unaffected. The app's rule is the one in the table above (network error on the unauthenticated trust check = ca-untrusted).
- Existing and used by H3: `POST /__fake/reset`, `/__fake/fail` (a 401 on pairing), `GET /__fake/log`, `GET /__fake/auth`.

## Viewports
Every e2e test runs at 390x844 and 360x800 (the two Playwright projects).

---

# H4 test contract (Lydia -> Hrongar)

The H4 tests are the definition of done. Do not edit them; ask for a change in `ISSUES.md`. Choices the ticket left open are marked **(decided)**; Grant or the Planner can overrule them in `ISSUES.md`. Tests: `e2e/h4-home.spec.ts`; helpers `e2e/helpers/home.ts`. Spec wins over the board (ISSUES 9); the board's "Scatter" and "History" strips are "Computers" and "Recent in Shared". Every e2e test runs at 390x844 and 360x800.

## Home (S1) `data-testid`
- Order top to bottom (H1 order kept): header, `home-heading`, `action-card` x3 (**H13 supersedes: x4**), `computers-strip`, `netting-health`, `recent-list`, `composer`, `tab-bar`. `composer` and `tab-bar` stay in the viewport (the content between scrolls). Nothing makes the page scroll sideways (also at `html { font-size: 200% }`); the strip may scroll inside itself.
- `computers-strip` holds one `computer-chip-<id>` per node from `GET /nodes` (min height 44px, a button or link). Each chip contains the node name, a status line, and `computer-dot`. `data-state`: `online` (online and path direct, gold), `relayed` (online and path relayed, amber), `offline` (not online, whatever its path, grey). The three dots have different computed colours. Status line text contains online, relayed or offline. The strip is live: SSE `node.status` updates a chip, or adds one for a new id, and the chip is right within **5 s** of the fake change (the tests measure it).
- `netting-health` (from `GET /health`, on mount and after `checkConnection()`): `health-version` (contains `version`), `health-disk` (disk free as a size, 53687091200 bytes shows `50 GB` or `50 GiB`, one decimal allowed), `health-relay` (contains `direct` or `relayed` from `path`).
- `recent-list` holds at most 5 `recent-item`, newest first by `modifiedAt`, files only (no folders), each showing the file name; loaded with `GET /api/v1/jolt/shared?recent=5` (A) and refreshed whenever Home is opened.
- `home-offline-banner`: shown on Home while `connection` is `server-down` or `no-tailnet` or the browser has no network; text `Offline · as of <time>` (U+00B7, `H:MM`, locale clock) where time is the `asOf` of the cached nodes. Absent when online. It is in addition to the shell's `connection-banner`.
- **(decided) Cached chips:** while the banner is shown, nodes come from the cache, every chip is `data-state="offline"` with `data-cached="true"` and the status line contains `as of <time>` (Netting cannot confirm anything; the board draws them grey). When Netting answers again the chips go live and lose `data-cached`. A cache miss shows the strip empty, not an error.
- ActionCards (H1 testids): card 1 sets tab `frag`, card 2 `jolt` (until H5, then S2c), card 3 `ports`; the tab bar follows (`aria-current`).
- Composer (until H6): `composer-input` (text field), `composer-send` (disabled while the draft is blank). Sending opens the Frag tab (`tab: "frag"`) and sends **nothing** (no `POST` to `/frag/*` or `/jolt/*`). The mode switch and the "To session" line stay as H1.

## Computer detail (S1a)
- A chip opens `screen-computer`, route `/hoard/computers/<id>` (A; reload and deep link stay on it; the active tab stays Home). `computer-back` returns to Home.
- `computer-name`; `computer-status` (`data-state` as the chip, text online, relayed or offline); `computer-last-seen` (a time, or "never" for `lastSeen: null`); `computer-path` (text contains `direct` or `relayed`); `computer-apps` with one `computer-app-<app>` per entry of `apps` (text: app name and `version`; `data-running="true|false"`); `computer-ports` visible with a placeholder (links to S4a once H7 exists; nothing on it is tested yet).
- Live: an open detail follows `node.status` within 5 s. Offline open: the detail draws from the cache and its text contains `as of`.

## `window.__hoard.state()`
Adds `nodes: [{ id, online, path }]` (`path`: `direct` | `relayed`), one per computer the Home currently shows, empty until loaded; keeps showing the cached nodes offline.

## Fake controls (new; all JSON POST, not logged, cleared by `/__fake/reset`; the Coder builds them in `app/fake/`)
- `POST /__fake/node { id, name?, os?, online?, path?, lastSeen?, apps? }` -> `{ ok: true }`. Upserts the node (an unknown `id` creates it with defaults: name = id, os `windows`, offline, path `direct`, `lastSeen` null, no apps; unspecified fields of an existing node are kept; `lastSeen: null` is honoured) and **broadcasts `node.status`** with the full NodeStatus to open streams. `GET /nodes` and `GET /nodes/:id` reflect it.
- `POST /__fake/recent { files: [{ name, modifiedAt?, mime?, size? }] }` -> `{ ok: true }`. Adds files under `/Shared` (ids invented; `modifiedAt` ISO, default newer than every existing file; `mime` default from the name). `GET /jolt/shared?recent=N` (new) returns the N newest **files** in the whole tree (folders excluded), newest first by `modifiedAt`, same page shape.
- Existing and used: `/__fake/state` (`{ health: { version, diskFreeBytes } }`), `/__fake/connection`, `/__fake/reset`, `/__fake/log`.
- Seeds unchanged: `pc-1` online direct with apps shatter, jolt, frag (0.1.0); `pc-2` offline, path `relayed`.

## Tests (counts at hand-over)
`e2e/h4-home.spec.ts`: 30 tests per project (strip, health, recent, offline open, cards and composer, detail, layout).

---

# H5 test contract (Lydia -> Hrongar)

The H5 tests are the definition of done. Do not edit them; ask for a change in `ISSUES.md`. Choices the ticket left open are marked **(decided)**; Grant or the Planner can overrule them in `ISSUES.md`. Tests: `e2e/h5-files.spec.ts`, `h5-preview.spec.ts`, `h5-clipboard.spec.ts`, `h5-upload.spec.ts`; helpers `e2e/helpers/jolt.ts`. All run at 390x844 and 360x800 (touch targets >= 44px high, 1px tolerance; no horizontal scroll; `tab-bar` stays in the viewport). Run the e2e on another port with `HOARD_FAKE_PORT` (the config already reads it).

## Navigation (**decided**)
Paths are full Shared paths starting `/Shared`. The Jolt tab opens on Files at `/Shared` and keeps its folder and segment when you leave the tab and come back. A file preview is a screen of its own (`screen-preview`, not a tab); `preview-back` returns to the folder it came from (and its search is not required to survive). No rename, move or delete controls or words anywhere.

## `__hoard.state().jolt`
`{ path: string /* "/Shared/..." of the folder shown; inside an archive: "<archive path>" */, segment: "files" | "clipboard", uploads: { id: string, state: "queued" | "uploading" | "done" | "failed", progress: number /* 0..100 */ }[] }`. Present from the start (`path: "/Shared"`, `segment: "files"`, `uploads: []`) once paired. No file names, clip text, tokens or EXIF in it. Masked clip text must not appear anywhere in it.

## data-testid
- **S2:** `screen-jolt`; `jolt-segment-files`, `jolt-segment-clipboard` (`role=tab`, `aria-selected`); `jolt-breadcrumb` containing `breadcrumb-segment` buttons with `data-path` (one per path part, "Shared" first); `jolt-search` (input, filters the current folder, sends `GET /jolt/shared?path=<folder>&q=<text>`); `jolt-upload-button` (opens S2c), `jolt-new-md` (visible; was disabled until H8, **H8 supersedes: enabled**); `empty-state` when a folder or search has no rows.
- **File row:** `file-row` with `data-name`, `data-path`, `data-kind` = `folder` | `file` | `archive` (`.jolt` and `.zip` names), and `file-kind` inside it (text: DIR for folders; the extension in capitals otherwise: MD, PNG, PDF, TXT, JPG). One tap on a folder or archive row opens it (`state.jolt.path` changes, breadcrumb shows it); one tap on a file row opens `screen-preview`. So any file is **2 taps or fewer** from the folder it is in (archive: archive, entry). Folders first, then files by name.
- **S2a `screen-preview`:** `preview-title` (the file name), `preview-back`, `preview-download`, `preview-share`, and exactly one view by type: `preview-image` (an `<img>` with a `blob:` or `data:` src), `preview-pdf` (an `iframe`/`embed`/`object` whose `src`/`data` is a `blob:` URL), or `preview-pdf-fallback` (a block with an Open link/button and the visible `preview-download`) where the browser cannot show PDFs, `preview-markdown`, `preview-text`. Files are fetched with `Authorization: Bearer`; no token in any URL. `preview-edit`: only on `.md`, visible; was disabled until H8, **H8 supersedes: enabled**, opens S2b. `preview-collide-note`: only on images, text mentions "Collide" and a PC/desktop ("Open in Collide on a PC").
- **Markdown (decided):** rendered headings, bold, lists, links, code; **raw HTML is shown as literal text** (never an element): `<img onerror>`, `<script>`, handlers and `javascript:` links must not become elements or run; `window.__pwned` stays undefined and no dialog opens. Text view uses `textContent` (a `<b>` stays text).
- **Download:** `preview-download` triggers a browser download (`download` event) with `suggestedFilename` = the file name and the exact bytes. **Share:** `preview-share` calls `navigator.share({ files: [File named like the file] , ... })` when `navigator.share` exists (the test stubs `share` and `canShare`), else behaves as Download.
- **Clipboard:** `clip-group-pinned`, `clip-group-recent` (each contains its `clip-row`s); `clip-row` with `data-id`, `data-masked="true|false"`; inside: `clip-source` (text has the source PC and app: "[pc-1] · Terminal"), `clip-text` (tap = copy), `clip-copy` (button, >= 44x44). Copy = `navigator.clipboard.writeText(clip.preview)` **(decided: the full text of a text clip is its `preview`; fixtures stay under 200 characters)**. Masked: the row shows "Masked clip" and the source, **never** `preview` (not in text, attributes, `title`, `aria-*`, console, `__hoard.state()`); `clip-copy` is `disabled` and tapping the row writes nothing.
- **S2c `screen-upload`:** `upload-back`; `upload-camera-input` (`<input type=file accept="image/*" capture>`) and `upload-library-input` (`accept="image/*"`, no `capture`, may be visually hidden; the test uses `setInputFiles`), with buttons `upload-camera-button`, `upload-library-button`; `upload-location-note` ("Location removed ..."); `upload-dest` (text "Shared/Hoard/Photos/YYYY-MM/", month of the phone's local date or UTC date) and `upload-dest-change`, which opens `folder-picker` (rows `folder-picker-row` with `data-name` and `data-path` for the folders under the current level, starting at `/Shared`; a tap enters it; `folder-picker-path` shows the current path; `folder-picker-select` confirms and closes the picker, `upload-dest` shows the choice); queue `upload-row` with `data-state` (`queued|uploading|done|failed`, same as the state) and `data-progress` (0..100), `upload-name`, `upload-retry` (only in `failed`, >= 44px).
- **Upload pipeline (decided):** each picked file is `outbox.enqueue("upload", { name, mime, data, folder })` or `uploadFile` with the client's default retries (3), then `POST /jolt/files { folder, name, uploadId }` with `<key>:place` as in H2. A failed row stays in the queue and `upload-retry` resumes with the same key (no new `POST /uploads`, no re-sent confirmed part). A same-named file never overwrites (the fake renames "name (2).ext", as already implemented).
- **Location (OPEN-9, decided):** for JPEG the app removes the Exif GPS IFD and its pointer (tag 0x8825 in IFD0) before hashing and uploading, so the SHA-256 the client sends is that of the stripped bytes, the server's checksum accepts it, and the stored file has no GPS tag and none of the GPS values. Everything else is kept: DateTimeOriginal, Make, Orientation, and every byte of picture data from the first SOS marker on; the result is a valid JPEG (SOI ... EOI). Non-JPEG (PNG; HEIC kept as uploaded (A), logged) is uploaded unchanged.

## Fake additions (`app/fake/`; all in `freshState()`, so `/__fake/reset` clears them)
- `POST /__fake/files { path, mime, text? | base64? }` -> 200 `{ id }`: creates the file at `path` (a full path), **creating missing parent folders** under `/Shared`; replaces a file of that path; emits `file.changed`. `GET /__fake/files` -> `{ files: [{ id, path, name, kind, mime, size, sha256 /* of the bytes, null for folders */ }] }` (everything, including folders); `GET /__fake/files/:id` -> `{ ...same, base64 }`.
- `POST /__fake/archive { path, mime, entries: [{ name, mime, text? | base64? }] }` -> 200 `{ id }`: a file entry at `path` (kind `file`, name ending `.jolt` or `.zip`) whose entries are listed by `GET /jolt/shared?path=<archive path>` as `kind: "file"` rows with path `<archive path>/<name>` (and `q` filters them), and are readable by `GET /jolt/files/:id` like any file. `.jolt` mime is `application/vnd.netting.jolt+zip`.
- `POST /__fake/clips { replace?: boolean, clips: [{ text, pinned?, masked?, sourcePC, sourceApp, createdAt? }] }` -> 200: builds Clips `{ id, type: "text", origin: sourceApp, sourcePC, createdAt, pinned, masked, preview: text }`. **A masked clip keeps its secret text in `preview` on purpose** (a hostile or buggy server), to prove the client never shows it; `replace` drops the seed clips. The list is newest first; the Pinned group is the `pinned` ones, Recent the rest. Seed clips keep working: `origin` now means source app.
- `POST /jolt/files` creates **missing folders** under `/Shared` (default destination `/Shared/Hoard/Photos/YYYY-MM` does not exist yet) and emits `file.changed` (already). `POST /__fake/drop` with `match: "PUT /api/v1/uploads/*/parts/2"` (and `when: "before"`) is how the tests cut an upload; part size stays 5 MB (a fixture of ~5.4 MB has two parts).
- Existing controls are used as they are: `/__fake/reset`, `/__fake/log` (the tests read the headers and URLs of requests), `/__fake/events`.

## Not tested here
Collide's Recent on a PC within 10 s (success criterion 4: needs Collide; Grant's phone check and the SPEC "Morning handoff"). Real PDF rendering (Chromium headless has no viewer: the test accepts the frame or the fallback). `navigator.share` on a real phone. HEIC from an iPhone.

---

# H6 test contract (Lydia -> Hrongar)

The H6 tests are the definition of done. Do not edit them; ask for a change in `ISSUES.md`. Choices the ticket left open are marked **(decided)**; Grant or the Planner can overrule them in `ISSUES.md`. Tests: `e2e/h6-frag.spec.ts`; helpers `e2e/helpers/frag.ts`. Every e2e test runs at 390x844 and 360x800. The tests do not depend on H5: photos are generated PNGs set on `composer-photo-input`. **H6 supersedes** H4's composer rule "sends nothing": `h4-home.spec.ts` was updated (its test "composer (H6 supersedes) ...").

## Routes and state
- Frag tab: list at `/hoard/frag`, thread at `/hoard/frag/<sessionId>` (A; a reload or deep link stays in the thread; an unknown id shows the list). Tab `frag` stays current in both.
- `window.__hoard.state().frag = { sessionId: string | null, mode: "ask" | "note", streaming: boolean }`. `sessionId` = the **last-used session** (the thread open now, or the last one opened or sent to; kept across reload in `kv`); **(decided)** with none used yet it is the session with the latest `updatedAt` once sessions have loaded (`null` before). `mode` starts `ask`. `streaming` is true from the first `frag.delta` until `frag.done` of an Ask answer.

## S3 list (`screen-frag`)
- `frag-session-list` holds one `frag-session-row` per session of `GET /frag/sessions` (a button/link >= 44px high, `data-session-id`), in the server's order (latest `updatedAt` first). Each has `frag-session-title` (the title) and `frag-session-meta` (last activity as a readable time or day, never the raw ISO string). The list is live: `frag.session.updated` (and `frag.note.added`) re-sorts it within 5 s.
- **No New session** (OPEN-18: Later): no `frag-new-session`, and no button named "New session", "New chat" or "Start a session", on the list or in a thread.

## Thread (`frag-thread`, replaces the list inside `screen-frag`)
- `frag-back` (to the list), `frag-thread-title`, `frag-summary` (the session's `summary`; absent when it has none), then one `frag-item` per FragItem in `createdAt` order, **newest at the bottom**, with `data-kind` = `message | answer | note | capture`, `data-id`, and `data-state` = `pending` (queued in the outbox) or `sent` on notes and messages this phone wrote. A thread opens scrolled to its newest item, which is above the composer.
- Each item has `frag-item-who`: note = text containing `from <fromDevice>` (e.g. `Note · from [phone-1]`), message = contains `fromDevice`, answer = contains `Frag`, capture = contains `Capture`. Body text in the item. `frag-item-attachment` (one per attachment, `data-upload-id`), thumbnails allowed.
- `frag-streaming` (one, only while an answer streams; holds `frag-streaming-text`, the text so far **without** a caret glyph) sits at the bottom of the thread. At `frag.done` it is removed and the answer shows as a normal `frag-item` `data-kind="answer"` once (no duplicate). Deltas are appended in order.
- `frag.note.added` for the open session appends a `frag-item` within 5 s; for another session it does not touch this thread.
- Cached threads draw offline (H2 cache).

## Composer (shared by Home and the thread; `composer`)
- `composer-context` ("To session · <title>" the target session), `composer-mode-ask`, `composer-mode-note` (buttons, `aria-pressed`, >= 40px), `composer-input`, `composer-add-photo` (button, opens the picker), `composer-photo-input` (`<input type="file" multiple accept="image/*">`, in the DOM, tests call `setInputFiles` on it), `composer-attachments` (only when >= 1 photo; one `composer-attachment` each, with `composer-attachment-remove`), `composer-send`.
- `composer-send` is disabled unless the draft has non-blank text **or** at least one photo. Sending clears the text, the previews and the input.
- **Note** (no AI call): photos go through H2 uploads (H5's location stripping when merged), then `POST /frag/sessions/{id}/notes` `{ body, uploadIds }` through the outbox. **Ask**: `POST /frag/sessions/{id}/messages` `{ body, uploadIds }`; the answer streams. Both show the item in the thread at once (`data-state="pending"`, then `sent`). A photo-only send uses an empty body (A).
- **AI rule (PLAN fold-in):** while `connection` is not `online`/`relayed` (no host reachable: `server-down`, `no-tailnet`), `composer-mode-ask` is **removed** (not disabled), `composer-mode-note` stays and is on (`state().frag.mode` `note`); it comes back when the host answers. Notes (and their photos) queue in the outbox, `state().outbox.pending` counts them, and on reconnect they send once, in order, with their idempotency key (the fake sees one note each).
- **Home:** the Home composer is this component. It targets `state().frag.sessionId` (its `composer-context` shows that title; "No session yet" until sessions load). Send posts to that session (Note or Ask), then opens the Frag tab on that session's thread (`tab: "frag"`). The ActionCard "Ask Frag about a session" is unchanged (opens the Frag tab).

## Fake controls (new; all JSON POST, not logged, cleared by `/__fake/reset`; the Coder builds them in `app/fake/routes/frag.mjs` and `control.mjs`)
- `POST /__fake/frag/sessions { sessions: [{ id, title, updatedAt?, summary?, items?: [{ id?, kind, body, fromDevice?, createdAt?, attachments? }] }] }` -> `{ ok: true }`. **Replaces** all sessions and items (ids invented when missing; `fromDevice` default `[pc-1]`; `createdAt` default now). Without a call the seeds stay (`sess-1` "Checkout flow" with a summary, `sess-2`).
- `POST /__fake/frag/answer { text?, chunkSize?, delayMs? }` -> `{ ok: true }`. Configures the answer the fake streams for **every** following `POST /frag/sessions/{id}/messages` until reset: `text` (default the canned `(fake Frag) Noted: ...`), `chunkSize` characters per `frag.delta` (default 12), `delayMs` between deltas (default 0). The POST answers 201 at once and the deltas follow on a timer over SSE as `frag.delta { sessionId, itemId, delta }` (same `itemId` throughout), then `frag.done` with the answer FragItem (`kind: "answer"`, the same id, full `body`), which is also stored. Timers are cleared by `/__fake/reset`.
- `POST /__fake/frag/note { sessionId, body, fromDevice?, attachments? }` -> `{ id }`. A note from a PC: stored (`kind: "note"`, `fromDevice` default `[pc-1]`), session `updatedAt` = now, broadcasts `frag.note.added` (the FragItem) then `frag.session.updated` (the FragSession).
- A phone `POST .../notes` or `.../messages` also bumps the session `updatedAt` and broadcasts `frag.session.updated` (A). Existing and used: `GET /api/v1/frag/sessions/{id}` (the tests read it with the device token), `/__fake/effects` (`note`, `message`, `upload-complete`; idempotent replays are not added again), `/__fake/uploads/{id}`, `/__fake/connection`, `/__fake/reset`. `fromDevice` of phone items stays `[phone-1]`.

## Tests (counts at hand-over)
`e2e/h6-frag.spec.ts`: 33 tests per project (list, thread, composer, Note with 2 photos, Ask streaming, live PC note, Home, offline). `e2e/h4-home.spec.ts`: the composer test updated.

# H7 test contract (Lydia -> Hrongar)

The H7 tests are the definition of done. Do not edit them; ask for a change in `ISSUES.md`. Tests: `e2e/h7-ports.spec.ts` (helper `e2e/helpers/ports.ts`); `e2e/allowlist` rule is checked inside that spec; `e2e/shell.spec.ts` no longer expects `empty-state` on Ports (Planner, ISSUES 17). Choices left open are **(decided)**. Run with `HOARD_FAKE_PORT=4338` if the default port is busy. Both phone projects (390x844, 360x800).

## S4 Ports (`screen-ports`, the tab `tab-ports`; `state().tab === "ports"`)
- `port-group` (`data-project="<project>"`, one per project, sorted by project name **(decided)**), containing `port-group-title` (project) and `port-row`s. A group with no rows is removed.
- `port-row` (`data-port-id="<id>"`, a button or link, tappable, >= 44px high, within the viewport width): text has the label; `port-computer` (the node name, e.g. `[pc-1]`, looked up from `GET /nodes` by `nodeId`); `port-health` = the dot itself, `data-state` = `up | down | unknown` and a computed `background-color`: down red (r > 150, g and b < 110), up not red (gold/green per design), unknown grey (channels within 30).
- Only ports with `showOnPhones: true` (`GET /ports?mobile=true`). Live from `port.added`, `port.status` (`{ id, status }`), `port.removed` (`{ id }`) within 5 s, also while another tab is shown. No create-port UI at all: no add/new/create/register button or link, no text field, no testids `port-create|port-add|port-new|add-port|create-port`, and the client never sends `POST /ports`.
- `__hoard.state().ports: { id: string; status: "up"|"down"|"unknown" }[]` (mobile ports only) and `portView: null | { id: string; status: "loading" | "open" | "refused" }`.
- No horizontal scroll at 360px. The list is cached (H4 cache) and stays shown offline.

## S4a Port view (`screen-port`)
- Tap a row: the client sends `POST /ports/{id}/open` exactly once, then shows `screen-port` **full screen**: no `tab-bar`, `tab` stays `ports`, `portView = { id, status: "loading" -> "open" }`. Thin bar: `port-back` (to the list, `portView` null, frame removed, `tab-bar` back), `port-title` (label), `port-reload` (reloads the frame: a new GET of `/` reaches the port origin), `port-open-browser` (`<a target="_blank" rel="noopener" href=<proxyUrl>>`). All three >= 44px high.
- `port-frame`: an `<iframe>` whose `src` attribute is exactly the `proxyUrl` returned by open, `http://<port-id>.ports.localhost:<HOARD_FAKE_PORT>/`; width >= viewport width, height >= viewport height - 90.
- **Refused (decided)**: detect by load timeout of at most 8 s (A) (a refused frame never fires a usable load or message), or a `securitypolicyviolation` message if the app can get one. Then `portView.status = "refused"`, `port-refused` is visible (the design card "This app won't open inside Hoard") with `port-refused-open` (`<a target="_blank" href=<proxyUrl>>`, >= 44px); `port-back` still works. `port-refused` is absent while a normal app is open.
- **Offline (decided)**: when `connection` is not `online | relayed` (no-tailnet, server-down, ...), tapping a row sends no `/open`, shows `port-offline-notice` (text matches `/offline|connect/i`), opens no `screen-port`, `portView` stays null, the list stays.
- The device token / `Authorization` header never goes to a port origin: the app does not add it to the frame, the iframe has no token in its URL, and `document.cookie` of Hoard has no token.

## Fake controls (JSON POST, not logged, cleared by `/__fake/reset`)
- Seed ports get `proxyUrl: http://<id>.ports.localhost:<HOARD_FAKE_PORT>/` (was `https://<id>.ports.[netting-host]/`). port-1 up, port-2 down, port-3 hidden, all app `test`.
- `POST /__fake/ports { id, label, project, nodeId?="pc-1", status?="up", app?="test"|"refuse", showOnPhones?=true }` -> the MobilePort (as Shatter's `POST /ports`); appends `port.added` with the MobilePort when `showOnPhones`. `POST /__fake/ports/status { id, status }` -> `{ ok: true }`, appends `port.status { id, status }`. `POST /__fake/ports/remove { id }` -> `{ ok: true }`, appends `port.removed { id }`.
- `POST /api/v1/ports/{id}/open`: unchanged (200 `{ proxyUrl, expiresAt }`, `Set-Cookie: netting_port=<alnum>; HttpOnly; Max-Age<=600`) and now also records a server-side grant for that port **(decided: a cookie set by `localhost:<p>` cannot be sent to `<id>.ports.localhost`, so the fake grants by port id, expiring with the cookie)**.
- **Port proxy**: any request whose Host is `<port-id>.ports.localhost[:port]` is served by the port proxy, before `/hoard/` static and the API. No grant -> 401 `{ code: "no_port_cookie" }`. Grant and port status `down` -> 502 text "port down". Unknown id -> 404.
  - app `test` (`GET /`): HTML with `<h1 id="app-title">Test app <port-id></h1>`, `#ws-status` (text `connecting` -> `open` | `closed`), `#ws-input`, `#ws-send` (button), `#ws-echo` (output); a script in a separate `GET /app.js` opens `ws://<host>/ws`, `#ws-send` sends the input text. The fake's WebSocket (`upgrade` on `/ws`, minimal RFC 6455) answers every text message `echo:<text>`.
  - app `refuse`: `GET /` answers 200 HTML with `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'`.
- `GET /__fake/port-log` -> `{ requests: [{ n, method, url, host, status, ws: boolean, headers }] }` of every request and WebSocket upgrade that reached a port origin (headers lower-case, as received).
- Chromium resolves `*.localhost` to loopback; the spec's "environment" test proves it with its own server.

## Allowlist
Hoard's requests (page, frame, service worker) go only to the fake origin and `http://<id>.ports.localhost:<HOARD_FAKE_PORT>`; checked in `h7-ports.spec.ts` "network allowlist" (rule: `isAllowedOrigin` in `e2e/helpers/ports.ts`). The H1 `allowlist.spec.ts` is unchanged.

# H8 test contract (Lydia -> Hrongar)

The H8 tests are the definition of done; do not edit them, ask in `ISSUES.md`. Test: `e2e/h8-markdown.spec.ts` (helpers `e2e/helpers/jolt.ts`, "H8 helpers"), both phone sizes. Design: `design/screens/Markdown.dc.html` (tweaks Out of date, Simulate conflict). **H8 supersedes** the H5 lines that say `preview-edit` and `jolt-new-md` are disabled: both are enabled now (the two H5 tests were changed for that, by Lydia, and say so).

## data-testid (S2b)
- `screen-md-editor` (a screen of its own, like `screen-preview`; `tab-bar` need not show); `md-title` (file name); `md-back` (from an opened file: back to its `screen-preview`; from New `.md`: back to the folder list, or to the preview; both pass). `preview-edit` opens it with `md-tab-edit` selected.
- `md-tab-preview`, `md-tab-edit` (`role=tab`, `aria-selected`; the design's two-tab control); `md-editor` (the `<textarea>`, value = the file's text; hidden in the Preview tab); `md-preview` (the rendered text of the **current, unsaved** textarea, same renderer as S2a; raw HTML stays text; only visible in the Preview tab). Toggling loses nothing.
- Toolbar (`role=toolbar`, exactly 5 buttons, nothing else, **no callouts**): `md-tool-heading`, `md-tool-bold`, `md-tool-list`, `md-tool-checkbox`, `md-tool-link`.
- `md-save` (disabled while the text equals the last saved or loaded version; enabled after any change).
- Messages, each present **only** in its state: `md-saved` (text contains "saved"; clean again after), `md-conflict` (text contains the copy's full name `<base> (phone conflict).md` and "nothing was overwritten"), `md-queued` (offline: text contains "queued", "offline" or "when"), `md-out-of-date` (text contains "out of date") with `md-reload` button.
- New `.md`: `jolt-new-md` opens a prompt with `new-md-name` (input), `new-md-create` (disabled while the name is empty), `new-md-cancel`.
- All of `md-tab-*`, `md-save`, `md-back`, `md-tool-*` are >= 44x44 (1px tolerance); `md-reload` >= 40px high (the design); no horizontal scroll; `md-editor` and `md-save` in the viewport.

## Behaviour (decided)
- **Toolbar** acts on the textarea's selection (`selectionStart`/`End`), not the end of the text: `bold` wraps a selection `**sel**`, with none inserts `**bold**` at the caret; `link` wraps a selection as `[sel](url)`, with none inserts `[text](url)`; `heading`, `list`, `checkbox` put `## `, `- `, `- [ ] ` at the start of the line the caret (or selection start) is on. Any of them marks the text changed.
- **Save**: `PUT /jolt/files/{id}` with the full text and `If-Match: <etag>` of the version edited from (the etag the app got when it loaded the file, then the one each successful save returns). 200: `md-saved`, that etag becomes the base. 412: `POST /jolt/files { folder, name: "<base> (phone conflict).md", body }` in the same folder with the phone's text; the original is untouched; `md-conflict`. The outbox item is not left `rejected` (`state().outbox.rejected` is 0 afterwards).
- **New `.md`**: the prompt appends `.md` unless the name already ends in `.md` (case-insensitive); on create `POST /jolt/files { folder: <current folder>, name, body: "" }` runs at once, the editor opens on the empty file, and Save PUTs it with the created file's etag. A taken name gets the fake's " (2)" as for uploads.
- **Out of date**: `file.changed` for the open file's id with an etag that is not the base etag (and not one this phone just saved) shows `md-out-of-date` within 5 s while editing. The typed text is kept; `md-reload` loads the PC's version into the editor (clean, banner gone). Events for other files, and the echo of the phone's own save, show nothing. Saving while out of date is the 412 path.
- **Offline**: with no connection a save is `outbox.enqueue("md-save", { fileId, body, etag: <base etag> })` (`outbox.pending` 1, `md-queued`); on reconnect it sends once (PUT with that `If-Match`); if the file changed meanwhile the 412 rule above applies (one conflict copy, no `rejected` left). Tests go offline with `POST /__fake/connection { state: "server-down" }` plus `__hoard.checkConnection()`.
- **XSS**: editor and preview never create `img`, `script`, `[on*]` attributes or `javascript:` links from the file's text; `window.__pwned` stays undefined and no dialog opens.

## Fake additions (`app/fake/`, cleared by `/__fake/reset`)
- `POST /__fake/file-edit { path | id, text }` -> 200 `{ id, etag }`: a PC changes the file: **same id and path**, new body, **new etag**, `modifiedBy` `[pc-1]`, emits `file.changed { id, path, etag }`. Unknown file: 404.
- `GET /__fake/files` and `GET /__fake/files/:id` also return `etag` and `modifiedBy` for each entry. `/:id` keeps `base64` (read bodies); conflict copies are ordinary files in the list.
- Existing and used: `PUT /jolt/files/:id` (428 without `If-Match`, 412 on mismatch, new etag on success), `POST /jolt/files`, `/__fake/log` (header `if-match`, status), `/__fake/connection`.

# H9 test contract (Lydia -> Hrongar)

The H9 tests are the definition of done. Do not edit them; ask for a change in `ISSUES.md`. Test: `e2e/h9-send-clip.spec.ts`; helpers added to `e2e/helpers/jolt.ts` (`fakeClipList`, `fakeClipPosts`, `openCompose`, `CLIP_LIMIT`). Both phone projects (390x844, 360x800); run with `HOARD_FAKE_PORT=4338` if the default port is busy. Choices left open are **(decided)**.

## UI (Clipboard segment of S2 only)
- `clip-send-open`: button "Send a clip" (text matches /send a clip/i), >= 44px high, shown on the Clipboard segment, absent on Files. It opens an inline panel or sheet with:
- `clip-input`: `<textarea>`, >= 44px high. `clip-send`: button, >= 44px high, **disabled** while the text is empty or whitespace-only. `clip-paste` (optional **(decided)**): button >= 44px, present only when `navigator.clipboard.readText` exists; a tap puts the phone's clipboard text into `clip-input`. No horizontal scroll.
- `clip-status` (after Send): `data-state` = `sent` when the server answered, `queued` when it went to the outbox (text matches /queued|offline|send when/i). The text area is cleared in both cases. `clip-error` (text matches /64 ?KB|too long|too big|too large|limit/i) shows for an over-limit clip; the text is kept, nothing is queued or sent.
- **Limit (A):** 64 KB = 65536 characters of text (the tests use ASCII). 65536 is accepted, 65537 refused. Check it before enqueueing; `clip-send` may stay enabled or be disabled.
- Whitespace-only text counts as empty.

## Wire
- Send = `outbox.enqueue("clip", { type: "text", body })` (client already maps it to `POST /jolt/clips { type: "text", body }` with the item's `Idempotency-Key`; the ticket's `text` field is the client's `body`). Online it goes out at once; offline it stays in the outbox (`state().outbox.pending` is 1) and replays on reconnect **exactly once** (every attempt reuses one key; the fake dedupes on it). The app does not retry with a new key and does not enqueue twice on a double tap.
- On the fake the clip is `type: "text"`, `origin` and `sourcePC` = the phone's device name (`/^\[phone-\d+\]$/`), `masked: false`, `preview` = the text (the fake cuts `preview` at 200 characters, so fixtures for equality stay short).

## Recent
- The new clip shows once in `clip-group-recent` (not Pinned), first row (newest), however it arrives (the response, SSE `clip.added`, a refetch): no duplicate. `clip-source` contains the origin (`[phone-N]`) and the row has `data-from-phone="true"` (only for clips whose `origin` is this phone's device name **(decided)**). Text is shown as text only (`textContent`): `<img onerror>`, `<script>`, `<b>` stay literal; `window.__pwned` stays undefined.
- `__hoard.state().jolt` and `state().outbox` carry no clip text.

## Not tested here
Real keyboard and long-press paste on a phone; masked or pinned state of a sent clip (the server decides).

# H12 test contract (Lydia -> Hrongar)

The H12 tests are the definition of done; do not edit them, ask in `ISSUES.md`. Test: `e2e/h12-talk-through.spec.ts`; helpers `e2e/helpers/talk.ts`. Both phone projects (390x844, 360x800); use `HOARD_FAKE_PORT` if the default port is busy. Choices left open are **(decided)**. Contract source: `products/netting/VOICE.md` (V8, Talk-through and Mode switch rows). No real audio: the tests never call `getUserMedia` or `RTCPeerConnection`.

## Entry points (both **removed**, not disabled, while `connection` is not `online`/`relayed`: AI rule, hidden with no host; they come back when the host answers)
- `frag-talk-through`: a button in the `frag-thread` header (Frag session thread).
- `preview-talk-through`: a button on `screen-preview` for `.md` files only (none on png, pdf, txt).
- Either opens `screen-talk` (a screen of its own; `tab-bar` need not show) and starts a session in **Push to talk** at once. Wire: `POST /voice/sessions { kind: "talkthrough", path, mode: "push_to_talk" }` -> `{ sessionId, webrtcOffer }`, then `POST /voice/sessions/{id}/answer` with the answer the transport made. `path` = the file's path for a preview (`/Shared/Hoard/Projects/notes.md`); for a Frag session **(A)** `frag:<sessionId>` (tests only require it to contain the session id).

## Injectable transport (WebRTC stub)
The app reads `window.__hoardVoiceTransport` when it starts a session (a stub set before app scripts by `page.addInitScript`); with none it uses the real WebRTC/getUserMedia one. Interface (all the app may call):
- `getMic(): Promise<void>`: called **before** any POST; rejects with a `DOMException` named `NotAllowedError` when denied.
- `connect(offer): Promise<{ answer }>`: the app posts that `answer` to `/answer`.
- `startClip(sessionId)` / `stopClip(sessionId): Promise<void>`: the held clip's start/stop marks (Push to talk). The stub's `stopClip` tells the fake (`POST /__fake/voice/clip`), which then plays the next scripted exchange.
- `setMode(mode)`: called on a mode switch (`"call"` / `"push_to_talk"`). `close()`: called on End.
- Text turns and call state do **not** come from the transport: they arrive over the existing SSE stream (below).

## SSE (new events on the existing stream; the Coder builds them in `app/fake/routes/voice.mjs`)
- `voice.turn { sessionId, id, role: "issue" | "options" | "user" | "agent", text }`: appended to the transcript in arrival order; ignore events of other sessions; no duplicate for a repeated `id`.
- `voice.state { sessionId, state: "listening" | "speaking" | "interrupted" }`: the Call state.

## Screen testids (`screen-talk`)
- `talk-mode-push`, `talk-mode-call` (buttons, `aria-pressed`, >= 44px): the mode switch. Push to talk is on at start.
- `talk-hold` (Push to talk only; **absent** in Call): hold = pointerdown, release = pointerup. `data-state` `idle` | `recording` (while held; `recording` also in `state().talk.state`). Disabled when the mic is denied. >= 44px.
- `talk-transcript` holds one `talk-turn` per turn (`data-role` `issue | options | user | agent`, `data-id` = the event's `id`, text in the element), oldest first, newest at the bottom; the list scrolls inside itself (no page scroll). The agent opens with an `issue` turn and an `options` turn. A user turn appears on release (not before), then the agent's reply.
- `talk-call-state` (Call only; **absent** in Push to talk): `data-state` = `listening | speaking | interrupted`, its text names the state.
- `talk-end` (button, >= 44px): `POST /voice/sessions/{id}/end`, calls `transport.close()`, returns to the source screen (`frag-thread` or `screen-preview`); `screen-talk` gone. Also leaves the screen when the mic was denied.
- `talk-mic-denied` (only in that state): text contains "microphone". Nothing is POSTed to the fake.
- All of `talk-hold`, `talk-mode-*`, `talk-end`, `talk-call-state` in the viewport at both sizes; no horizontal scroll, also with 12 long turns.

## Mode switch
Tapping the other mode: `POST /voice/sessions/{id}/mode { mode }` once, `transport.setMode(mode)`, the **same** `sessionId` (no new `POST /voice/sessions`), the transcript untouched (same turns, same ids, same order). Switching back works the same.

## `window.__hoard.state().talk`
`null` when no talk screen is open (also after End); else `{ sessionId: string | null, mode: "push_to_talk" | "call", state: string }`. `sessionId` is `null` until the session exists (and with the mic denied). `state`: `connecting`, `ready` (Push to talk idle), `recording` (held), `listening | speaking | interrupted` (Call, from `voice.state`), `denied`.

## Fake controls (JSON POST, not logged, cleared by `/__fake/reset`; real routes need the device token)
- Real: `POST /voice/sessions`, `/voice/sessions/{id}/answer`, `/mode`, `/end`, `GET /voice/sessions/{id}` per VOICE.md. A new session emits, in order, `voice.turn` `issue` and `options` from the script.
- `POST /__fake/voice/script { issue, options, exchanges: [{ user, agent }] }`: what a new session opens with and what each clip answers (the next exchange per clip; past the end, a canned pair).
- `POST /__fake/voice/clip { sessionId }`: a held clip ended: emits `voice.turn` `user` (the exchange's `user`), then `agent`; records `{ sessionId, userText }`.
- `POST /__fake/voice/state { sessionId?, state }` -> `voice.state`; `POST /__fake/voice/turn { sessionId?, role, text }` -> a `voice.turn` with a new id. No `sessionId` = the latest session.
- `GET /__fake/voice` -> `{ sessions: [{ id, kind, path, mode, answered, ended, modeSwitches: string[] }], clips: [{ sessionId, userText }] }` (`mode` is the current mode; `answered` and `ended` count the POSTs).

## Not tested here
Real audio, real WebRTC, the agent's behaviour (VOICE.md V6), writing answers back into the file, offline loss of the host mid-session.

---

# H11 test contract (Lydia -> Hrongar)

The H11 tests are the definition of done. Do not edit them; ask for a change in `ISSUES.md`. Test: `e2e/h11-audio.spec.ts`; helpers `e2e/helpers/audio.ts`. Both phone projects (390x844, 360x800); run with `HOARD_FAKE_PORT=4318`. Choices left open are **(decided)**. H11 is Stretch and **Draft (not yet approved by Grant)** (ISSUES 6). Builds on the H6 composer; Record is part of the same `composer`.

## Composer: Record (Note mode only)
- **(decided) tap to start, tap to stop** (not hold; holding is for Talk through, H12). `composer-record`: button >= 44x44, shown **only in Note mode** and only when `typeof MediaRecorder !== "undefined"` (absent, not disabled, when missing or in Ask mode). It also shows **offline** (recording is local). Tap = `navigator.mediaDevices.getUserMedia({ audio: true })`, then `new MediaRecorder(stream, ...)`, `start()`. Pick a supported type with `MediaRecorder.isTypeSupported` (webm/opus, else mp4/aac); the fake supports only `audio/webm`.
- While recording: `composer-recording` (the indicator, inside the viewport) holds `composer-recording-time` (elapsed `m:ss`, e.g. `0:07`, counts up each second) and `composer-record-stop` (button >= 44px). `window.__hoard.state().frag.recording: boolean`: true from start to Stop (added to `frag`; the rest of `frag` is H6's). Tracks are stopped at Stop.
- **Stop** puts the clip in the composer: `composer-audio` (one) holding an `<audio>` element (player) and `composer-audio-remove` (drops it; nothing is uploaded or sent). One clip per note (A). `composer-send` is enabled with a clip and no text (like a photo-only note; the body is then empty, A). **Nothing is uploaded until Send.**
- Permission denied (`getUserMedia` rejects) or any start failure: `composer-record-error` (text matches /microphone/i, e.g. "Microphone not allowed. Allow it in the browser settings."), `recording` stays false, no `composer-audio`; Record stays so the person can retry; typing and Send keep working.

## Send, thread, transcript
- Send = H6's Note path: the clip goes through H2 uploads (**one** `POST /uploads` per clip; name `note-<time>.webm` or `.m4a`, mime from the recorder, `audio/webm...` in tests), then `POST /frag/sessions/{id}/notes { body, uploadIds }` through the outbox, then `POST /transcribe { path }` (no `language`, or `"auto"`) with the **outbox item's idempotency key**. Order on the wire: upload complete, note, transcribe. Exactly one of each; no retry with a new key, no second enqueue.
- **(decided) `path`** is the path Netting core gives the uploaded file: **`/Frag/uploads/<uploadId>/<name>`** (A; the fake computes it, the client builds the same string from the upload id and the file name it sent, or reads it from a `path` the upload `complete` answer may carry; either way `jobs[0].path` must equal the fake upload's `path`).
- The note item (`frag-item`, `data-kind="note"`, `data-state` `pending` then `sent`, same as H6) shows `frag-item-audio` (one per audio attachment) holding an `<audio controls>`: it plays from the phone's copy while pending and from `GET` of the upload bytes with `Authorization: Bearer` (a `blob:` URL, no token in a URL) after. The note's own text, if any, stays in the item.
- Under the audio, inside the same `frag-item`, in this order of states:
  - `frag-transcribing` ("Transcribing...") from when the transcription job exists until its transcript shows.
  - `frag-transcript-offline`: text contains **"Transcription needs Netting"**, shown while the clip's note or transcription is still waiting for the host (connection not `online`/`relayed`, or queued). Gone once the job is sent. Never shown together with `frag-transcript`.
  - `frag-transcript` (one): the transcript **text**, `textContent` only (HTML stays literal, nothing runs), shown after the event `transcript.done { path, transcriptPath }` whose `path` equals this clip's path (other paths are ignored). The app reads the transcript text from the Jolt file at `transcriptPath` (`GET /jolt/shared?path=` for the id, then `GET /jolt/files/{id}`, as H5), under the bounding box of `frag-item-audio`. It is not a second note.
- Not tested here: reload persistence of the transcript, `GET /jobs/{id}` polling as a fallback when the SSE event is missed (the client may poll it; the fake keeps the job state right), `failed` jobs (UI copy is the Coder's, A), real audio, Safari `audio/mp4`.

## `netting-api` additions (the Coder adds these to zod and `openapi.yaml`, marked Draft; paths from `products/netting/VOICE.md`, Transcription row)
- `POST /transcribe` body `TranscribeRequest { path: string, language?: string /* default "auto" */ }` -> 202 or 200 `{ jobId: string }`. Honours `Idempotency-Key` (a replay returns the same `jobId`, no new job).
- `GET /jobs/{jobId}` -> `TranscribeJob { id, path, state: "queued" | "running" | "done" | "failed", transcriptPath?: string, error?: string }`; 404 `not_found` for an unknown id.
- Change-feed event `transcript.done` with data `TranscriptDone { path, transcriptPath }`, added to the event union and the table in `openapi.yaml`. `packages/netting-api/test/openapi.test.ts`'s path table gets `/transcribe` (post) and `/jobs/{}` (get) (a Planner-approved test edit, like ISSUES 18).
- `packages/netting-client`: `transcribe(path, opts?)` and `job(id)` helpers, outbox kind `transcribe` (replayed with its key).

## Fake controls (JSON POST, not logged, cleared by `/__fake/reset`; the Coder builds them in `app/fake/routes/`)
- `POST /__fake/transcribe { text?, delayMs?, hold? }` -> `{ ok: true }`: configures every following `POST /transcribe` until reset. `text` = the transcript (default `(fake) transcript`). `delayMs` (default 0): after the job is created the fake writes the transcript file and emits `transcript.done`, `delayMs` later. `hold: true`: no automatic completion (the job stays `queued`/`running`) until `/__fake/transcribe/finish`.
- `POST /__fake/transcribe/finish { text? }` -> `{ ok: true }`: completes every held job now (state `done`): creates the Jolt file at its `transcriptPath` with the text (`text/plain`; `text` overrides the configured one; same mechanism as `POST /__fake/files`), then emits `transcript.done { path, transcriptPath }`. **(decided)** `transcriptPath` = `/Shared/Hoard/Transcripts/<upload name>.txt`.
- `GET /__fake/transcribe` -> `{ jobs: [{ id, path, language: string | null, state, transcriptPath: string | null, createdAt, idempotencyKey: string | null }] }` in creation order. An idempotent replay adds no job. `/__fake/effects` gets kind `transcribe` (id = job id), once per job.
- `GET /__fake/uploads/{id}` (H6) gains `mime` and `path` (`/Frag/uploads/<id>/<name>`); `complete` stays.
- Used as they are: `/__fake/frag/sessions`, `/__fake/events` (the test sends a stray `transcript.done`), `/__fake/connection` (`server-down` = offline, as H6), `/__fake/log`, `/__fake/effects`, `/__fake/reset`.

## Fake recorder (test side, `installFakeRecorder`, an init script)
Replaces `window.MediaRecorder` with an `EventTarget` class (`state`, `mimeType`, `start`, `stop`, `pause`, `resume`, `requestData`, `ondataavailable`/`onstart`/`onstop` and `addEventListener`, static `isTypeSupported` true only for webm); `stop()` emits one `dataavailable` with a 2 KB Blob of type `audio/webm` (EBML magic, unique per recording) and then `stop`. `navigator.mediaDevices.getUserMedia` resolves a `MediaStream` (mode `ok`) or rejects `NotAllowedError` (`denied`); mode `missing` deletes `MediaRecorder`. The app must use `dataavailable` data as the clip (no timeslice needed), not read any other API, and must treat `mimeType` possibly being `audio/webm` without codecs.

## Tests (counts at hand-over)
`e2e/h11-audio.spec.ts`: 15 tests per project (record button and state 3, send 3, transcript 4, offline 3, not possible 2). Expected before H11 exists: all fail at `composer-record` (not found).

# H13 test contract (Lydia -> Hrongar)

Draft (not yet approved by Grant, ISSUES 6). The H13 tests are the definition of done. Do not edit them; ask for a change in `ISSUES.md`. Tests: `e2e/h13-distill.spec.ts` (helper `e2e/helpers/distill.ts`). The spec sets its own viewports (390x844 phone, 820x1180 iPad), so run one project: `HOARD_FAKE_PORT=4338 pnpm exec playwright test h13 --project=phone-390`. Choices left open are **(decided)** or (A).

## Home change (H13 supersedes H1 and H4)
- `action-card` count is **4**: the 4th, in order, is "Notes in Distill" (A), >= 44px high. `e2e/shell.spec.ts` was updated to 4 cards (marked "H13 supersedes"); the H4 card tests (cards 1-3 open tabs) are unchanged. Card 4 opens the Distill screen, not a tab.

## Distill screen (`screen-distill`), route `/hoard/distill` (A; reload and deep link stay on it)
- `tab` in `state()` stays `home` (A). `__hoard.state().distill`: `null` when not on the screen, else `{ status: "loading" | "open" | "not-installed" | "offline" }`.
- **Full viewport, no tab bar** (A): `tab-bar` is absent (count 0) on this screen. Thin bar on top: `distill-back` (button, 44-64px high, to Home at `/hoard/`, `distill` null, tab bar back) and `distill-title` ("Notes", A). The page does not scroll; nothing scrolls sideways.
- `distill-frame`: an `<iframe>` whose `src` attribute is exactly `/hoard/distill/` (same origin, no query, no hash, no token). It starts at the bottom of the bar (top <= 70px), is as wide as the viewport and reaches the bottom of the viewport (height >= viewport - 70). Same at 390x844 and 820x1180 (iPad: full viewport, OPEN-14 second look). `contentDocument` is reachable (same origin).
- **Not installed:** the app probes `/hoard/distill/` (A); a 404 shows `distill-not-installed` with the text "Distill isn't installed on Netting yet", **no** `distill-frame` and no child frame, `status` `not-installed`, Back works. Opening again after the build is back shows the frame.
- **Offline (decided):** when `connection` is not `online | relayed`, `distill-offline-notice` (text matches `/offline|connect/i`) shows instead of the frame, `status` `offline`. Back online and reopened, the frame loads.
- **Token:** the device token / `Authorization` header never goes to the frame or the probe: no token in any `/hoard/distill/*` URL, no `Authorization` header, no token in cookies or `document.cookie`.
- **Allowlist:** opening Distill requests only the fake origin.
- The service worker must not answer `/hoard/distill/*` with Hoard's `index.html` (the marker must show; a 404 must stay a 404).

## Fake controls (JSON POST/GET, not logged, cleared by `/__fake/reset`; the Coder builds them in `app/fake/`)
- `POST /__fake/distill { installed: boolean }` -> `{ ok: true }`. Default after reset: `installed: true`.
- Installed: `GET /hoard/distill/` (and `/hoard/distill/index.html`) answers 200 HTML; `/hoard/distill` without the slash is Hoard's own route and gets the SPA (Planner, ISSUES 41) containing `<h1 id="distill-marker">Distill fake build</h1>`; it is a plain page of its own (no Hoard shell, no SPA fallback). Not installed: every GET under `/hoard/distill/` answers **404** (never the Hoard `index.html` fallback). Both are served before the `/hoard/` static and SPA fallback.
- `GET /__fake/distill-log` -> `{ requests: [{ n, method, url, status, headers }] }` of every request under `/hoard/distill/` (headers lower-case, as received; cleared by reset).

## Tests (counts at hand-over)
`e2e/h13-distill.spec.ts`: 5 tests at each of 2 viewports plus 5 more (10 + 5 = 15 per project); `shell.spec.ts` Home test now expects 4 cards.

# H10 test contract (Lydia -> Hrongar)

H10 adds no UI. The test build is the production `pnpm build` served by the fake at `/hoard/` (`pnpm fake --serve-dist`, or the Playwright `webServer`: `pnpm build && node fake/server.mjs`). `e2e/h10-test-build.spec.ts` asserts:

- **Installable (Chromium):** `<link rel="manifest">` linked; manifest has a `name`, `display: standalone`, `start_url` inside `scope` (scope under `/hoard/`), a 192 and a 512 PNG icon (real PNGs of that size, `image/png`), and a 512 icon with `purpose` containing `maskable`. A service worker is registered under `/hoard/`, active, controlling the page, and its source has a `fetch` handler. The page is a secure context (`http://localhost`). CDP `Page.getInstallabilityErrors` returns none other than `in-incognito` (Playwright contexts are incognito).
- **Offline open:** paired and online once (Home shown, a chip drawn, worker controlling), `context.setOffline(true)`, reload: `screen-home` is visible within 2000 ms of the reload (also under 2000 ms navigation duration), `home-offline-banner` contains "as of", chips are drawn from the cache.
- **Walk:** pair -> Home -> Jolt -> Frag -> Ports -> Home "Notes in Distill" (`action-card` 4, needs `setDistill(true)`) -> `distill-back` -> `avatar-button` -> Settings. Every request (page and service worker) goes to `http://localhost:<port>` or `http://<id>.ports.localhost:<port>`. After each step `localStorage` has no token (the fake token, or `token`/`bearer`), no Cache Storage URL contains the token, and `location.href` has none.
- **Layout:** on every tab (Home, Jolt, Frag, Ports) and Settings: at 360 px with `html{font-size:200%}` there is no horizontal scroll (`scrollWidth <= clientWidth`) and the tab bar stays visible; every visible button, link and `role=button|tab|link` is at least 44 px wide and 44 px high.
- No new `data-testid`, no new fake controls. Run with `HOARD_FAKE_PORT=4338`.
