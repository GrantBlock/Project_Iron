# Hoard — Progress

| Task | State | Notes |
|---|---|---|
| H1 Scaffold (PWA), shell, icons, fake Netting server, network-allowlist test | Done 2026-12-14 | Done (04:16Z): Vitest 22, e2e 29 + 1 skipped by design (ref on 360), lint/build clean; PWA shell (header, 4-tab bar, composer, ActionCards), Hoard tokens, bundled Overpass, byte-copied icons, inlined mark, hand-written SW (no /api/ caching, offline shell), fake Netting server, network-allowlist + SW tests; review 2 rounds (r1: no SW test, hero label contrast; r2 PASS); Planner-approved test-config change ISSUES 8; ISSUES 9, 10 (A). **For Grant:** Home board vs spec (9); white on `#9A7420` is 4.29:1 (10) |
| H2 `netting-api` + `netting-client` (contract, SSE, backoff, cache, outbox, uploads) | Done 2026-12-14 | Done (04:53Z): Vitest 202, e2e 35 + 1 skipped by design, lint/build clean; zod contract + OpenAPI 3.1 in `products/hoard/packages/netting-api`, DOM-free client in `packages/netting-client` (fetch SSE with Last-Event-ID, equal-jitter backoff 1→60 s, 401/403 never retried + revoked signal, as-of cache + 100 MB LRU, durable ordered outbox with idempotency keys, resumable 5 MB-part uploads with SHA-256), IndexedDB adapter, fake server split by area; review 2 rounds (r1: shared SSE lastId, poison-pill 4xx, lost upload, unvalidated outbox replies; r2 PASS); Planner-approved type-only test fix ISSUES 11; ISSUES 12 (A). **For Grant:** rejected outbox items stay visible until discarded; first SSE connect has no backlog (12) |
| H3 Pairing and connection states | Done 2026-12-14 | Done (05:57Z): Vitest 223, e2e 109 + 1 skipped by design, lint/build clean; S0 Pair in 4 steps (typed/pasted `hoard-pair:v1:` payload, camera only with `BarcodeDetector`, CA help for iOS/Android), connection states with dot and banners, revoke/Forget wipes token, cache and outbox (fresh client after a wipe), minimal Settings S5, `PATCH /me` (Draft) for the phone name; review 2 rounds (r1: wipe race, failed wipe showed S0, any origin accepted, dialog focus; r2 PASS); ISSUES 13 (A), 14 (Resolved), 15 (A). **For Grant:** CA-untrusted detection and full wipe (13); `PATCH /me` added to the contract (14); 403 keeps the state and shows a notice (15) |
| H4 Home and computer detail | Done 2026-12-14 | Done (07:08Z): Vitest 245, e2e 169 + 1 skipped by design, lint/build clean; Home (ActionCards, Computers strip live via SSE `node.status`, health line, Recent in Shared 5 with "as of", offline banner, composer opens Frag until H6), computer detail `/hoard/computers/<id>`, `recent` query in the contract (A); review 2 rounds (r1: early SSE event replaced the list, cache fallback shown as live, missing unit tests; r2 PASS); Planner-approved test change ISSUES 16 |
| H5 Jolt: Files, Clipboard, photo upload | Not started | Must |
| H7 Mobile ports | Not started | Must |
| H6 Frag sessions: thread, Note, Ask, photos | Not started | Must |
| H8 Markdown view and edit | Not started | Must |
| H9 Send a text clip | Not started | Stretch |
| H11 Audio notes + transcription (fake) | Not started | Stretch (folded in, README 2026-12-12) |
| H12 Talk through screen (fake V8) | Not started | Stretch (folded in) |
| H13 Distill inside Hoard (mount, fake build) | Not started | Stretch (folded in) |
| H10 Test build and handoff | Not started | Must, last |
