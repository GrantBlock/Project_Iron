# NT15 review r2 (Farengar)

**Branch:** `netting/NT15-security` @ 0030db7 · **Verdict: PASS**
**Run:** `pnpm install`, `pnpm test` (761 passed, 16 todo, 1 file skipped), `pnpm build` all green. The events retention test (`core/test/events/feed.test.ts`) passed 3 of 3 reruns; not flaky here.

## B1 (bind guard): resolved
`isBindableHost` is now an allowlist (`net.isIP`, canonical form for IPv6, letter-led hostname). Probed directly: `0x0`, `0`, `::ffff:0.0.0.0`, `[::]`, `::0`, empty, `0.0.0.0.`, `0.0.0.0`, `0:0:0:0:0:0:0:0`, `::ffff:0:0`, `[0.0.0.0]`, `::%eth0` are all refused; `127.0.0.1` accepted. `createCore` and `loadConfig` both enforce it, and `r2.test.ts` covers both.

## Egress default-deny: accepted
- `loadConfig` always returns `egressAllowlist` = `api.anthropic.com`, `api.openai.com` plus env extras; wildcards dropped; an unset or empty env is not allow-all. `createCore(loadConfig(env))` wires `checkEndpoint`, so the production path is fail-closed.
- Exact host match: `api.anthropic.com.evil.com` denied, uppercase plus trailing dot allowed (normalised), unknown kinds use the allowlist.
- `local`: only loopback, 100.64.0.0/10 IP literals. Denied: `localhost`, `[::]`, `0.0.0.0`, userinfo tricks, `127.0.0.1.evil.com`, `[::ffff:127.0.0.1]` (fails safe). Short and decimal forms (`127.1`, `2130706433`) are normalised by `URL` to 127.x and allowed, which is correct. Error code is `egress_denied` (400).

## Nits
- N1 done (`BoundedMap` keep predicate). N2, N4, N5 unchanged, deferred.
- N3 (non-JSON body over 1 MB) still lacks a test; fine to take at NT14.
- `isBindableHost` trims whitespace but the original padded string is what gets bound; harmless (listen would fail), tidy later.
- Carry-forward: redirects and DNS rebinding remain todo for NT09/NT10 (hostname allowlist is by name, not resolved IP).
