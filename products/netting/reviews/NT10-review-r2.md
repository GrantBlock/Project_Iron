# NT10 review r2 (Farengar)

Branch `netting/NT10-agent` @ d5dbd65. `pnpm install && pnpm test && pnpm build`: 722/722, build green. Re-probed with a throwaway test (removed).

**Verdict: PASS** (no blocking).

## r1 blockers
- **B1 fixed.** `checkPath` rejects `.`/`..`, backslash, NUL, encoded slash, empty inner segments, over 4 decodings; the forwarder also requires `/api/v1/<non-agent>/...`, same origin and pathname as built, and `redirect: "manual"`. Probed (all 400, core sees nothing): `/api/v1/../../admin`, `%2e%2e`, `%2E%2E`, `%252e%252e`, triple-encoded, `%2f`, `%5c`, raw backslash, `%00`, `./`, `//`, overlong UTF-8. `/api/v1/agent/*` in any spelling (`AGENT`, `%61gent`) is 404. Valid paths and query strings forward unchanged.
- **B2 fixed.** Host allowlist `127.0.0.1:<port>`, `localhost:<port>` in `onRequest`, 421 before any handler. Probe `evil.example:1` is 421.
- **B3 fixed.** Any `Origin` is 403, `OPTIONS` is 403/405, JSON routes need `application/json` (415 for `text/plain`). Probed.

## Non-blocking
- N1 fixed (re-enrol after revoke, `link.restart()`). N2 fixed (redirects not followed, 502; no timeout yet). N3 fixed (`cookie`, `origin`, `referer` stripped).
- Open, follow-up: N2 timeout on forwarded calls; N4 (Windows roots, with NT04/NT11); N5 `extraPatterns` regex guard; N6 state file mode 0600 (still plain `writeFileSync`).
- Note: every request with an `Origin` is refused, so browser-based local apps cannot call the Agent; fine for now, decide with Grant if a browser app ever needs it.

## Row 19 test fix (Lydia)
Intent kept. The empty-Host case moved from `http.request` (which rewrites it) to a raw-socket test that requires 400/421 and no token in the reply; the B2 host list is otherwise unchanged. The fake core now issues a new token on the second pairing, as the real core does, instead of the test poking a field; the `not.toBe(oldToken)` and new-Bearer assertions stay and now pass. No assertion was removed from the product checks.
