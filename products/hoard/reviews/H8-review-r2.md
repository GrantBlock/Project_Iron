# H8 review r2 (Farengar, Reviewer Team A)

Diff checked: `69143e1` (r1) to HEAD for `products/hoard` (f9ac408, f427f29): `mdEdit.ts`, `MdEditorScreen.tsx`, `outbox.ts`, `h8r1-coder.spec.ts`, `h8-outbox.test.ts`, ISSUES 30 and 31. Run here: `pnpm lint` pass, `pnpm test` 288/288. E2E not run (per instruction); Hrongar reports 42/42 H8 and 311 full.

**Verdict: PASS.** No lost edits, self-conflicts or double saves remain.

## r1 must-fix, status
1. **Coalescing: fixed.** `saveText` checks `queuedMdSave(fileId)` first; a queued item gets the new body via `updateMdSave` (same item id, key, original base etag), so no second item and no direct PUT while one is queued. If the item is already sending, the app waits (`settled`) and saves again from the new etag or the copy (`retry`). `flush` re-reads the row after marking it sending, so an update cannot slip in mid-send. Reopen shows the queued body with "Waiting to send". ISSUES 30 (2) now says coalesce.
2. **Draft: fixed.** `MdDraft` in client storage, written 500 ms after the last change and at once on Back, restored on reopen and reload (with Discard), cleared after 2xx, conflict copy, queued save or Discard. Stale base etag shows the out-of-date banner. Reload keeps the phone's text behind Undo (old base kept, so a Save after Undo is the conflict copy, not an overwrite).
3. **Tests: fixed.** `h8r1-coder.spec.ts` covers the collision, two offline saves to one PUT, queued text on reopen, draft across reload, Back, Reload/Undo and names; outbox unit test has coalescing and collision cases.

## ISSUES 31 (A)
Accepted by the Planner: Back keeps the autosaved draft, no dialog; the preview says so. Nothing is lost, so not a blocker.

## Deferred nits
1. A crash or tab kill within 500 ms of the last keystroke (outside Back) loses that last stretch; acceptable.
2. The "retry" path in `save()` recurses with no cap; fine in practice, as each pass needs a settled queue item.
3. A draft written for a file whose queued save then lands is cleared only by the text-equals-saved effect; harmless.
4. Lydia's `h8-markdown.spec.ts` untouched, as required.
