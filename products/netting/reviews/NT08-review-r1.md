# NT08 review r1 (Farengar)

Branch `netting/NT08-sessions` @ f6d6eb1. Merge of `origin/netting/run` conflicts (`server.ts`, `NT06-build.md`; NT06 r2 vs this branch), so reviewed as-is: `pnpm install && pnpm test`: 759/765, the 6 failures are all `files/r2.test.ts` (NT06 r2, not NT08); `pnpm build` green. All 44 NT08 tests pass. Reviewed `core/src/sessions/store.ts`, `packages/netting-api/src/sessions.ts`, the `run()`/`hasConfig()` additions in `ai/router.ts` and the `server.ts` wiring against the NT08 ticket, TEST-CONTRACT NT08, SPEC 2.3/3.2/4, LOCAL-SHARED 4-8 and the build report.

**Verdict: CHANGES (3 blocking).** The tests pass because they only check id presence; the hard rules below are not enforced.

## Blocking

**B1. Append-only is enforced for ids only; PUT can rewrite existing items.** `PUT /sessions/{id}` (If-Match) rejects a body that drops an id, but an existing message, note or shot with the same id and different `text`, `role`, `at` or `fileName` is accepted and stored, and items can be reordered. LOCAL-SHARED 7 says "nothing is ever removed"; only the merge path may take a later copy of a both-held item. Also, items added or changed through PUT get no `times.i[...]` entry, so a later `?merge=1` with any `changedAt` after `createdAt` overwrites them with an older copy (the fallback is `created_ms`). Fix: on PUT, every existing item must deep-equal the stored one (else 400 `append_only`); new ids are allowed and get `times.i = t`; reject duplicate ids within and across the three lists on create, PUT and merge (`append` already refuses them).

**B2. No size cap on a session or its items.** Item `text` is `z.string().min(1)` with no max; nothing caps `body` total. Each append rewrites and re-validates the whole body (O(n)), so appends grow a session without limit even though one request is limited by Fastify's default 1 MiB. `GET /sessions` returns up to 200 full bodies per page. LOCAL-SHARED 5 sets a 6 MB request cap for the host and says 400/413 are never retried. Fix (values (A) for Grant): max item text (e.g. 64 KiB), max stored body (e.g. 6 MB), 413 `body_too_large` on create, PUT, merge, append and on the stored assistant reply; set an explicit `bodyLimit` on the session routes.

**B3. Picture data is not refused outside `shots`.** `FragMessage` and `FragNote` are non-strict `z.object`, and `validate()` stores the original body, not the parsed one, so `image` or `dataUrl` on a message or note (or at the top level, `looseObject`) is accepted through create, PUT and merge. LOCAL-SHARED 4: "No picture data (`image`, `dataUrl`) ever goes to the host." Only `/items` (strict) and `shots` refuse it. Fix: make `FragMessage`/`FragNote` strict (or reject `image`/`dataUrl`/`localImagePath` keys at any depth of Frag bodies); add tests.

## Non-blocking (for Grant or the next round)

1. **Clock skew in merge.** `changedAt` is unbounded: a device with a future clock pins a field forever (nothing later can win) and, via `modified = max(...)`, pins the session to the top of the list. Suggest clamping `changedAt` to `now + small skew (A)`; Grant to decide. Ties go to the incoming change by contract, so two writers with equal `changedAt` give an arrival-order result (specified, noted).
2. **Prototype keys in merge.** `times.f[k] ?? base` for `k` = `constructor`/`toString` reads the prototype, so such a field never merges; `__proto__` as a key assigns the prototype. Use `Object.create(null)` or `Object.hasOwn`. Merge also writes an `ownerDevice` key from the body into a loose body (the record's `ownerDevice` is safe); strip it.
3. **Paging.** Offset cursor is validated (`^\d{1,9}$`, parameterised SQL, not injectable) but is not opaque and gives gaps or duplicates when a session is touched between pages (order is `modifiedAt` desc). Keyset on `(modified_ms, seq)` would fix it. Contract marks this (A).
4. **Events.** `session.updated` and `frag.note.added` carry ids and version only (good). `frag.delta` carries reply text by contract, and events are persisted in the SQLite backlog (retention 1000), so reply text outlives a deleted session. Acceptable if Grant agrees; otherwise purge `frag.delta` after `frag.done`. No bodies reach the AI request log (ids, timing, counts only); error texts are fixed strings.
5. **Hoard messages.** Slot release is correct (`run()` releases in `finally`, aborts the adapter when not finished). Gaps: no timeout, so a hung adapter holds one of the user's 2 slots forever (same as `/ai/run`); waiting callers are unbounded (a user can queue unlimited messages, each stored); deleting the session mid-stream does not abort the stream.
6. **Idempotency.** A key over 200 characters is silently ignored instead of 400; the same key with a different body returns the first session without a check.
7. **Merge with `{}`** bumps the version and emits an event with no change.
8. **If-Match** accepts only a single bare version (no `*`, no list): fine as (A).
9. `ISSUES.md` and `openapi.yaml` for the two body schemas are noted as not done in the build report; fine for now.

## Checked and fine

Body validation per kind on create, PUT and merge result (nothing stored on failure); `local` and non-`shared` scope refused on create and PUT; per-user isolation (every query keys on `user_id`, other users and admins get 404; idempotency keyed per user); strict If-Match (428, 400, 412 with `currentVersion`; handler is synchronous so one writer wins); no PUT/PATCH/DELETE on items (404); `at` is server-assigned for `/items`; `ownerDevice` and `createdAt` never change; rejected writes emit nothing; deletion removes idempotency rows; scopes `sessions` and `ai` checked per route; user message stored before the 202 and no append when AI is not configured.
