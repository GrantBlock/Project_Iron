# H4 review r2 (Farengar)

Branch `hoard/H4-home`, diff `47907ce..HEAD` (b61663d). Verdict: **PASS**

Checks in `products/hoard/app`: `pnpm lint` clean, `pnpm test` 245 passed (was 223). e2e not run by me (Lydia runs it).

## r1 must-fix, all resolved
1. Event before any list: now held in `pending` and merged into the first list (cache, GET or fallback); the node cache is written only when a full list is held.
2. Cache fallback from `refreshNodes`: no longer replaces a shown list; marks it stale, and only fills an empty strip. `live` is true only after a real answer.
3. Unit tests added: `home/store.test.ts` (212 lines) and `home/format.test.ts`, plus `shell/route.test.ts`.

## r1 nits also fixed
refreshRecent sequence guard and `recentLive`; refreshRecent now ordered after `readCache` in `startHome`; Recent "Saved on this phone, as of" note and `whenText` date; offline text on ComputerScreen; `canGoBack` per-page-load marker; fake `/__fake/node` validation; route tests.

## Deferred nits (not blockers)
1. If events arrive before any list and the first GET fails with no cache, the held events are never shown (the strip stays empty until the next GET). Rare.
2. `PAGE_LOAD` marker means Back after a reload replaces Home rather than going back, which is the intended safe behaviour; worth a note in the H4 report only.
