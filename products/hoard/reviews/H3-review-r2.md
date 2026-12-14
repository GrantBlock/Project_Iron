# H3 review r2: Farengar (Reviewer, Team A), 2026-12-14

Checked `git diff bd85a74..HEAD` (Hrongar's ec92436) and ISSUES row 15. `pnpm lint` clean, `pnpm test` 223 passed (22 files). e2e not run by me (Lydia runs it).

**Verdict: PASS.** All four r1 must-fix items are closed in code, and each has a regression test.

1. Wipe race: `retireClient()` closes a fenced storage view, so late outbox and cache writes are dropped and a fresh tokenless client takes over. Tests: in-flight GET and a failing send after the wipe leave no keys.
2. Failing wipe: the token is deleted and read back (3 tries) first. Forget now throws and keeps the phone paired, and the dialog shows an error. A revoke still shows S0. A leftover token with no pairing is cleared at the next start. Tested.
3. Origin: `URL`-parsed, `https:` only (`http:` only for localhost and 127.0.0.1), no userinfo, path, query or fragment, and the text must equal `u.origin`. The pair call uses a throwaway client, so a failed attempt does not move the app's client. Step 3 shows the host. Hostile-payload tests added.
4. Dialog: new `ConfirmDialog` (focus on Cancel, Tab trap, Escape, focus return); e2e added.

Should-fix 5 (403 shows `forbidden-notice`, state kept, no retry, no wipe) and 6 (44px) are also done and logged as A in ISSUES row 15.

## Deferred nits (not blocking)

- The placeholder host `https://[netting-host]` is accepted by the payload parser (mapped to `.invalid` for the check). Fine for the fake; drop it when real hosts exist.
- The `justPaired` 1.2 s pause is test-only; Grant can drop it (noted in row 15).
- `__hoard.checkConnection` can be stripped from production builds.
- A 403 sets `ok: true`, so `lastOkAt` moves on a forbidden reply; harmless.

Questions for Grant: none new; row 15 (A) needs his confirmation.
