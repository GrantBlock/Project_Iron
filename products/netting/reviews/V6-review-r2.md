# V6 review r2 (Farengar, Reviewer Team A)

Branch `netting/V6-talkthrough-agent`, head fe2d9ed2. Scope: the r2 diff over 704dbb79 (`sessions.ts` `/end` and GET, `core/test/voice/agent/r2.test.ts`, TEST-CONTRACT, V6-build).

Fresh worktree: `pnpm install && pnpm test` 1767 passed (16 todo, 1 skipped file); `pnpm build` ok.

## Verdict: PASS

## B1 (closed)
- `/end` runs `agent.flush()` serialised behind the session's busy turn, best effort (errors swallowed, still 204, speech session still ended).
- A failing write leaves the PendingWrite `written: false` (only set after a successful write, in `attemptWrite`); it is never dropped. GET returns `pending` (unwritten only, `text` stripped) and the issue stays in `answered`.
- Retry: flush runs on every end, also after the session has ended, so a later end writes it once; `pending` is cleared on success, `writeAnswers` dedupes by `n`, so no duplicate line and one `## Answers` section (tests: second end writes once, third adds nothing, no-pending end is byte-identical).
- Turns after end: 409 `session_ended` for every text, nothing written.

## B1b (accepted as (A))
Recorded in TEST-CONTRACT "V6 r2 B1b (A)": PendingWrites live only while core runs; persistence across restart (snapshot in the Frag session) belongs to V7. PLAN.md's V6/V7 split line (line 29) does not mention it yet, and `docs/agentic-dev-plan.md` is not touched by this branch. Planner Irileth decided; Grant should add the dated Decided line when merging.

## Nits (not blocking, carried)
- N1 left as is (non-412 failure returns "down" after one attempt); justified in the build report by the `failNext = 1` test, but the contract wording says 2 attempts, so align one of them in V7/V9.
- N2 to N5 stay notes.
- The retry after a failed end is triggered by a later `/end` call only; nothing retries on a timer. Acceptable for V6, V7 resume should flush on load.
