# NT09 review r1 (Farengar, Reviewer, Team A)

Branch `netting/NT09-ai-router` at 122a24c, diff vs `origin/netting/run`. `pnpm install`, `pnpm test` (28 files, 582 tests) and `pnpm build` are green.

**Verdict: APPROVE. No blocking items.**

## Checked
- **8 actions only:** `AI_ACTIONS` equals the SPEC 2.6 list; `/ai/run` rejects anything else with 400 before the adapter or queue. OK.
- **Own service only (NA8):** config, test and run all read `ai_configs` by `auth.user.id`; no user id comes from the body. There is a two-user test. OK.
- **Key handling:** the key goes to `secrets.put(ref)` only. SQLite keeps `credential_ref`. `GET`/`PUT /ai/config` return `credentialRef` and never `apiKey`. The default secrets store is in memory (A, keys lost on restart). Errors are fixed strings: adapter and test exceptions are swallowed, and the error handler returns generic text. The key is not logged. OK.
- **No bodies:** `AiLogEntry` and `ai_requests` have no body columns; mid-stream failure text is dropped. OK.
- **Queue:** FIFO, 2 per user, slot handed straight to the next waiter, release is idempotent. After the response starts, a client abort closes the Readable, which runs `finish`, aborts the signal and releases the slot. OK.
- **502:** a failure before the first chunk gives 502 `ai_service_error` with a request id and no upstream text. A mid-stream failure ends the body early (200 truncated), logged `error`; documented (A).
- **Scope `ai`:** `need()` gives 401 without a token and 403 without the scope. OK.
- **Test route:** `/__netting/ai-requests` is registered only with `testHook`. OK.

## AI tables outside `migrate`: acceptable
`ensureAiTables` uses `CREATE TABLE IF NOT EXISTS`, is idempotent, runs after `migrate` (so `users` exists for the FK), and is logged in ISSUES 11 to keep the NT05 merge small. Fold it into a real migration when the schema next bumps (NT05 or later); do not leave it permanent.

## Real adapters: do not exist (acceptable for this ticket)
Only the `AiAdapter` and `SecretsAdapter` interfaces, `noopAi()` (refuses) and `memorySecrets()` exist. There is no network client for claude, openai or local, and nothing imports an HTTP client, so tests cannot reach a real service. NT09 acceptance is NA8 (a contract test with a fake service), which is met. Ticket NT09 and the build report say real clients are a later ticket. Make sure a ticket exists for them (see N1).

## Nits (non-blocking)
1. **Abort before the first chunk (slot hold):** the handler awaits `it.next()` for the first chunk with no `req.raw` close listener, so a client abort in that window does not abort `ctrl` and holds the slot until the adapter returns. A hung adapter holds it forever, with no timeout. Wire `req.raw.on("close")` to `ctrl.abort()` and add a first-chunk and idle timeout. Needed before real adapters ship.
2. **Abort while queued:** `limiter.acquire` cannot be cancelled. An aborted waiter still gets a slot later and runs the upstream call for nobody. Check the signal after acquire or support cancel.
3. **Endpoint not validated (NA12 groundwork):** `PUT /ai/config` accepts any string as `endpoint`, with no URL, scheme or host check. With a real client this is an SSRF and egress hole (it could hit the host's internal services). For the real-adapter ticket: require `https` (or `http` only for `local`), reject the metadata IP, and for `claude`/`openai` pin the vendor host. The NT15 egress test should cover it.
4. **No test for client abort mid-stream** (slot released, log `error`). Add one with the fake service (Lydia).
5. **`stream: true` is ignored** (the body always streams). Fine; note it in SPEC or the endpoint table.
6. **`app`:** any string up to 64 characters is accepted and stored in `ai_requests`. Safe (no secrets), but it is unrestricted caller text in the log.
7. **`apiKey` is validated with `AiServiceConfig.shape.model`** (a non-empty string). It works, but is a borrowed schema; give it its own `z.string().min(1)`.
8. **`ai_requests` has no retention or index** on `user_id`. Add a limit when the hub AI tab reads it.
