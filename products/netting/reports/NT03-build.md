# NT03 build report (Hrongar)

Branch `netting/NT03-identity`, on Lydia's tests at `b0ce295`. Lydia's tests unchanged.

## Built
- `core/src/identity.ts`: users and roles, pairing codes (8 chars, 10 min, single use), device tokens (`nt_` + 32 random bytes, base64url), scopes per kind, `GET /me`, `GET/PATCH/DELETE /devices`, `POST/GET/PATCH /users`, `POST /pairing-codes`, `POST /devices/pair`. Codes and tokens stored as SHA-256 hex only.
- Auth in an `onRequest` hook (before routing and body parsing): every `/api/v1` path except `GET /health` and `POST /devices/pair` needs a Bearer token; 401 before 404; 403 for a missing scope or role. Errors are exactly `{ code, message }`, never echoing the token.
- Brute force: after 5 wrong codes from one address, 429 for that address.
- Revoke: device and its tokens get `revokedAt`, then `headscale.expireNode(nodeId)`; a Headscale error does not undo the revoke.
- `core/src/adapters/headscale.ts`: `HeadscaleAdapter` + no-op default. `clock` option drives every timestamp and the code expiry.
- `db.ts`: schema v2 with `users`, `devices`, `device_tokens`, `pairing_codes`.
- NT01 nits: `/__netting/state` no longer returns `dataDir`; `createCore` throws if `testHook` is set on a non-loopback host. `/__netting/bootstrap` only with `testHook` + `bootstrapAdmin`.

## Results
- `pnpm test`: 10 files, 51 tests passed (core 45, of which NT03 39). `pnpm build`: green.

## (A) items
- (A) zod bodies are local in `identity.ts` until NT02's `@netting/api` lands; swap at merge.
- (A) Brute force answers 429 (not a 1 s wait); counter is per remote address, real time, 15 min window, cleared on a successful pair.
- (A) A device paired without `headscaleNodeId` gets `pending-<uuid>`; revoke still calls `expireNode` with it.
- (A) Pairing codes are hashed with plain SHA-256 (short-lived; no pepper yet).
- (A) Revoke answers 204; PATCH/DELETE on a revoked device is 404.
- (A) `User` has `id, name, role, createdAt` only (quota and AI service later); `Device.online` is `false` and `capabilities` `[]` until the agent link.
- (A) Bootstrap creates user `[admin]` and a new `host` device `[bootstrap]` with every scope on each start with the hook.
- (A) `GET /devices` and `GET /users` return all rows with `nextCursor: null` (no paging yet).
