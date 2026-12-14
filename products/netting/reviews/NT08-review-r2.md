# NT08 review r2 (Farengar)

Branch `netting/NT08-sessions` @ 96549c14 (r2 build 7ee367a2 + Lydia's test alignment). `pnpm install && pnpm test && pnpm build` in `products/netting`: 1085 passed, 16 todo, 65 files passed (1 skipped), build green. The earlier NT06 r2 failures are gone (branch now carries the merged base).

**Verdict: PASS.** All three blockers fixed in code and covered by `core/test/sessions/r2.test.ts` (new, 263 lines).

## Blockers

- **B1 fixed.** PUT on a frag session now requires `messages`, `notes` and `shots` to deep-equal the stored lists (`isDeepStrictEqual`), else 409 `append_only`; this covers edits, removal, rename, reorder and, as a stricter (A), adding items by PUT. Items come only from `POST /items`, which sets `times.i`, so the merge-overwrite path via a missing `times.i` entry is closed. Stale version gives 412 first. Duplicate ids: `append` refuses (409 `duplicate_id`), and `mergeInto` keys on id, so no duplicates arise.
- **B2 fixed.** Item text max 64 KiB, stored body max 5 MB (A), 413 `body_too_large` in `validate()`, which create, PUT, merge result and `append` (including the stored assistant reply) all pass through. An append is refused when the session has less than 64 KiB of room left. Session routes set `bodyLimit` 6 MB.
- **B3 fixed.** `FragMessage` and `FragNote` are strict; `hasPictureData` refuses `image`, `dataUrl`, `localImagePath` at any depth (depth guard 64) on Frag and Shatter bodies; tests cover create, PUT, merge, and Shatter nodes.

## Non-blocking fixes

- Future `changedAt` beyond now + 5 min is clamped to now; within 5 min honoured.
- Prototype keys: `Object.hasOwn` lookup, `__proto__` and `ownerDevice` skipped in merge.
- `frag.delta` published `live: true`, so it is not replayed from the backlog; `frag.done` carries ids and version only.
- Lydia's alignment (400 to 409 `append_only`, Planner-approved) matches the code.

## Remaining (unchanged, for Grant, no action here)

Offset paging gaps, no hoard timeout or queue bound, idempotency key over 200 chars ignored, empty merge bumps version, `ISSUES.md`/`openapi.yaml` pending. Caps (64 KiB, 5 MB, 5 min skew, PUT cannot add items) are (A) for Grant.
