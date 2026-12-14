# NT15 review r1 (Farengar)

**Branch:** `netting/NT15-security` @ 9b9bb09 · **Verdict: CHANGES (one blocking item)**
**Run:** `pnpm install`, `pnpm test` (692 passed, 16 todo, 1 file skipped), `pnpm build` all green.

## Blocking
- **B1. Wildcard-bind guard is a denylist and can be bypassed (NA2).** `isWildcardHost` (`core/src/security.ts`) matches only decimal all-zero forms. `0x0` is not detected, but Node binds it to `0.0.0.0` (checked: `net.listen(0, "0x0")` returns `{address:"0.0.0.0"}`). Other inet_aton forms (octal, hex, short) are in the same family. `NETTING_BIND=0x0` therefore starts core on every interface. Fix: allowlist instead. Accept only `net.isIP(h) !== 0` (after bracket strip) or a hostname matching `/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/i` that starts with a letter. Reject all-zero IPs as now. Add tests for `0x0`, `0x00.0.0.0`, `0000`, `::ffff:0.0.0.0`.

## Judgements
- **Egress default (ISSUES 12): (A) accepted for NT15, conditional.** No real outbound code exists (adapters are noops; the only `fetch` is the Agent health call to core). `main.ts` passes no `egressAllowlist`, so in production the AI endpoint is unchecked, i.e. fail-open. Not blocking now, but NT09/NT10 must make it fail-closed: with a non-local kind (a kind with an `endpoint`), no allowlist means deny. Record this in the NT09 ticket and reword the NT09 `it.todo` so the unset-allowlist case is covered. Redirects and DNS rebinding are also not handled (already a todo).

## Checked and fine
- **421 hook:** `onRequest`, registered first, so it covers 404, `/__netting/*`, public routes and SSE. No websocket route exists. Host compare is lowercase, trailing dot stripped, port stripped, IPv6 brackets handled; a missing or odd Host is 421 (Node answers 400 first for HTTP/1.1).
- **Body cap:** Fastify global `bodyLimit` applies to every parser; `FST_ERR_CTP_BODY_TOO_LARGE` maps to 413 `too_large` before auth. (Tests exercise JSON only; nit N3.)
- **Log redaction:** the `req` serializer emits method, path (query dropped), remote address; `err` serializer drops stack and message text; Authorization and cookie redacted. No body logging.
- **`safeEqualHash`:** hex-validated, equal length, `timingSafeEqual`, never throws. Used after the hash lookup.
- **`BoundedMap`:** correct oldest-first eviction; re-setting an existing key keeps its slot; keyed by socket address with `trustProxy: false`.
- **Last admin:** PATCH and DELETE handlers are synchronous (no `await` between check and write on `node:sqlite`), so concurrent demotions serialise; demote-then-delete is blocked by the second check.
- **`NETTING_TEST_HOOK`:** `loadConfig` and `createCore` both refuse a non-loopback bind. `isLoopback` is case-sensitive, which fails safe.
- **Secrets scan:** covers private keys, AWS, `sk-ant-`, `sk-`, JWT, GitHub, Slack, `.env`/key files, with a runtime self-test and an empty allowlist.
- **16 `it.todo`:** 8 never-sync, 6 egress, 2 scan follow-ups; each names its filling task and is reasonable.

## Nits (not blocking)
- N1. Brute-force eviction: an attacker with 10,000 distinct source addresses (easy over IPv6) can evict a locked-out address and reset its count. Consider evicting only entries past the window first, or keying IPv6 by /64.
- N2. `lastAdmin` ignores a user with no live device; fine for now, note for NT06.
- N3. Add a limits test for a non-JSON content type (`text/plain`, `application/octet-stream`) over 1 MB.
- N4. Secrets scan misses Google (`AIza`), Stripe (`sk_live_`), Bearer literals and high-entropy `KEY=` assignments, and reads only files under 5 MB with one regex per line. Acceptable for NA14 at this stage; widen at NT14.
- N5. `localhost` is always added to the default allowed Host set, even when the bind is a tailnet IP; harmless but state it in SPEC §6.
