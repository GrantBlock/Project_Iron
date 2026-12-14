# H4 build (Hrongar)

Branch `hoard/H4-home`. Home S1 and computer detail S1a per `tickets/H4.md` and the H4 test contract.

## What changed
- `src/home/store.ts`: Home data. Computers from the client cache first ("as of"), then `GET /nodes`; live through SSE `node.status` (an event wins over an older in-flight GET; every stream open re-reads `/nodes`). Recent in Shared from `GET /jolt/shared?recent=5`, cached, re-read whenever Home opens.
- `HomeScreen`: offline banner `Offline · as of <time>`, Computers strip (gold / amber / grey dots; cached chips grey with `data-cached`), Netting health line (version, disk free in binary units, direct/relayed; from the connection probe's `GET /health`), Recent list. Composer: `composer-input`, `composer-send`; Send opens Frag, posts nothing.
- `ComputerScreen` at `/hoard/computers/<id>` with Back: status, last seen (or "never"), path, apps with versions and `data-running`, mobile ports placeholder until H7.
- `__hoard.state().nodes`. Fake: `POST /__fake/node`, `POST /__fake/recent`, `GET /jolt/shared?recent=N`. Contract: `SharedQuery` (zod) and the `recent` parameter (openapi), (A).

## Results
`pnpm build`, `pnpm lint`, `pnpm test` (223) pass. `pnpm e2e`: everything passes except 14 H4 tests (7 per project) that cannot pass as written: ISSUES 16. With `openPaired` not resetting (scratch copy), all 60 H4 tests pass.
