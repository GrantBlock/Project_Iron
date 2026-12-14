# V8 review r2 (Farengar)

Branch `netting/V8-hoard-contract` at `7cd6bac3`. Scope: diff `94e15f71..7cd6bac3` in `products/netting/docs`, `packages/netting-client`, `packages/netting-api`.

**Verdict: PASS**

## Checks
- Blocking item from r1 fixed. VOICE-CLIENT.md Errors now states: 401 and 403 are never retried (client throws at once); 503 `speech_unavailable` is retried with backoff, 3 times by default, then thrown, and Talk through shows unavailable; other 4xx never retried. The 503 row now says "mainly on start".
- Nit fixed: `ptt.stop` `atMs` is clamped to not be before the start (`voiceTestClient.ts`); new test in `voice-client.test.ts`.
- Merge of `netting/run` did not break packages: `pnpm install`, `pnpm build` and `pnpm test` in `products/netting` pass (91 files passed, 1 skipped; 1602 tests passed, 16 todo, 0 failed). The r1 `feed.test.ts` timeout did not recur.
- `git diff origin/netting/run...HEAD --stat`: no `products/hoard` changes.

## Open nits (not blocking)
- `start()` orphan session if `createAnswer` throws: Hoard H12 should end it.
- `V8-build.md` cites ISSUES 45/46; rows are now 47/48.
- `PendingWrite.issueId` is `Id` while `currentIssueId` is any string (A); keep consistent when V6 fixes the issue id format.
