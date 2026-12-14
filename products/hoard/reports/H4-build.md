# H4 build (Hrongar)

Branch `hoard/H4-home`. Home S1 and computer detail S1a per `tickets/H4.md` and the H4 test contract.

## What changed
- `src/home/store.ts`: Home data. Computers from the client cache first ("as of"), then `GET /nodes`; live through SSE `node.status` (an event wins over an older in-flight GET; every stream open re-reads `/nodes`). Recent in Shared from `GET /jolt/shared?recent=5`, cached, re-read whenever Home opens.
- `HomeScreen`: offline banner `Offline · as of <time>`, Computers strip (gold / amber / grey dots; cached chips grey with `data-cached`), Netting health line (version, disk free in binary units, direct/relayed; from the connection probe's `GET /health`), Recent list. Composer: `composer-input`, `composer-send`; Send opens Frag, posts nothing.
- `ComputerScreen` at `/hoard/computers/<id>` with Back: status, last seen (or "never"), path, apps with versions and `data-running`, mobile ports placeholder until H7.
- `__hoard.state().nodes`. Fake: `POST /__fake/node`, `POST /__fake/recent`, `GET /jolt/shared?recent=N`. Contract: `SharedQuery` (zod) and the `recent` parameter (openapi), (A).

## Results
`pnpm build`, `pnpm lint`, `pnpm test` (223) pass. `pnpm e2e`: everything passes except 14 H4 tests (7 per project) that cannot pass as written: ISSUES 16. With `openPaired` not resetting (scratch copy), all 60 H4 tests pass.

## Review r1 fixes
- Must-fix 1: an event before any list waits (`pending`) and is merged into the first list (cache or GET); the node cache is written from an event only when a full list is held.
- Must-fix 2: a GET that falls back to the cache never replaces a shown list; it marks it stale (grey, "as of"); it only fills an empty strip.
- Must-fix 3: `src/home/store.test.ts`, `src/home/format.test.ts`, `src/shell/route.test.ts` (22 tests).
- Nits: Recent has a sequence guard and is read by `startHome` after the cache; Recent shows "Saved on this phone · as of" when cached or offline, and a date for files from other days; an unknown computer while offline says nothing is saved; Back (detail and Settings) uses `history.back()` only for entries this page load pushed, otherwise goes Home; `/__fake/node` validates `lastSeen` (ISO or null), `name`, `os`, `online`, `apps`.
- Results: lint, test (245), build pass; `pnpm e2e` 169 passed, 1 skipped.
