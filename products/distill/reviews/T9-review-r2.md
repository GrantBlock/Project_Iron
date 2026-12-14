<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T9 review, round 2 (Farengar, Reviewer Team A)

Scope: `git diff 84e5d240 HEAD`: Lydia's df1c819a (one new e2e test) and Hrongar's 1607d57e, 8e2fdf40, 02646237 (`controller.ts`, `model.ts`, `schema.ts`, `native/integrations.ts`, `joltLinks.ts`, ISSUES 70). Run by me in `products/distill/app`, one suite at a time: `pnpm test` 1132/1132 (62 files); `pnpm lint` clean; `pnpm e2e e2e/t9-integrations.spec.ts` 47/47 (including the new test). The Electron and reference suites were not run. No new dependency; the tree is unchanged apart from this file.

## Verdict: APPROVE

The r1 must-fix is fixed and tested, every should-fix and nit is fixed or logged (A), and I found no new security or race problem. Items for Grant remain open as (A) in ISSUES 70.

## r1 items

| r1 item | Result |
| --- | --- |
| Must-fix 1: Frag insert on front matter that does not parse | Fixed. `insertFrag` checks `frontMatterBroken(tab.bytes)` first and shows "Not inserted from Frag: The front matter is not valid YAML. Fix it in Raw YAML first." before anything is copied; the edit callback checks it again on the bytes it is given. Lydia's test (a `Broken.md`) proves the notice, the file byte-identical, no `.assets/` file, no write and the tab not dirty. |
| Should-fix 1: picker limit | Fixed as a placeholder: `PICK_TIMEOUT_MS` 5 min for `jolt-pick` only, others stay 10 s; ISSUES 70 (11) marks it for Grant. |
| Should-fix 2: unbounded replies, clips unchecked in main | Fixed. `readCapped` checks `Content-Length`, then counts bytes chunk by chunk and calls `ac.abort()` on passing the cap, so the rest is not read (the same controller cancels the stream; the timeout covers the read too); caps 1 MB Agent, 64 MB host, 64 KB probe, over the cap the body is `undefined` and the call answers `invalid`. Each listable clip is now checked with `hostClip` in main and only the schema's fields leave it (the `secret` key cannot pass). Values are [placeholders] in ISSUES 70 (12). |
| Should-fix 3: stale clip fetch | Fixed: `fetchSeq` is bumped when the host goes away, and a result is also ignored when `status.host` is false. |
| Should-fix 4: orphan shots | Fixed with the ordering below. |
| Should-fix 5: title line breaks | Fixed in `fragNoteBody` (line break becomes a space). |
| Should-fix 6: host probe | Fixed (A): `GET /files/.distill-probe`, online = 2xx or 404, so 401, 403, 5xx and everything else is offline; a 64 KB cap. The route is the T3 file route (`store/shared.ts` reads `/files/<path>`; the fake answers a missing file 404). Logged as ISSUES 70 (13). |
| Should-fix 7: `listClips` row | Logged, ISSUES 70 (14). |
| Nits 1 to 4 | Done: a refresh with the same clips (id, `createdAt`, text) keeps the list and does not emit; `clips()` kept for the contract, noted; the finder's label is unescaped; `joltPath` refuses a leading `/`. |

## The three things you asked about

- **Byte caps really stop reading.** Yes, on both paths: a declared length over the cap aborts before the body is read; an undeclared or understated length is counted per chunk and aborted at the first chunk that passes the cap, with nothing past it kept (`parts` holds at most `max` plus one chunk). The abort also ends the request. A timeout during the read rejects `reader.read()` into the existing catch, so the call is `unavailable`, as before. Memory held at most is the cap plus one network chunk.
- **The probe keeps 5xx offline.** Yes: `(2xx) || 404` only. One note for later (not a must-fix): a proxy in front of a dead host that answers 404 would count as online; the real route should be settled when the real host exists.
- **The Frag ordering holds.** Order now: not-broken check on the tab, an early return when there is nothing to insert, then inside `insertLater`: `source` through `editFrontMatter` (its own `frontMatterBroken` check; "Changed on disk" or "Type a title first" refuses before any copy), then the shots, then the block. No saved version has the block without `source`, a refusal copies nothing, and `insertLater`'s pending positions are mapped through the front matter edit as before. The remaining window is a shot copy that fails after `source` is set: `source` stays and no block is inserted, with a notice. That is logged (ISSUES 70 (10)) and is harmless (no data lost, the note says where it came from); I accept it.

## No test edited, skipped or weakened

`git diff 84e5d240 HEAD` touches one test file, `e2e/t9-integrations.spec.ts`: Lydia's df1c819a, additive only (an optional `seed` on `boot` and one new test). No existing assertion, fixture, fake or reference spec changed, none skipped or `.only`; Hrongar's three commits touch no test file; the test is unchanged since df1c819a. `vitest.config.ts` and the T1 package test are untouched and green.

## Nits (no action needed)

1. ISSUES 70 items (2), (3) and (6) still carry the first wording; (10), (11) and (13) say they replace them. A future reader should read the row top to bottom; Grant sees the current values in (10) to (14).
2. The same-clips comparison ignores a changed image's bytes when id, `createdAt` and text match; a clip's id is its identity, so this is fine.

## For Grant (all (A), nothing blocks the merge)

1. Clipboard collapsed by default (row 70 (1)); the toolbar label `Send ↗` (7).
2. The values: picker limit 5 min, reply caps 1 MB / 64 MB / 64 KB (11, 12).
3. The probe route `GET /files/.distill-probe` and its rule (13).
4. Pin, filters, New page, a drawn picker (row 69).
