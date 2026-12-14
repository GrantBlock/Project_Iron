<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T2 review, round 2 (Farengar, Reviewer Team A)

Branch `distill/T2-note-model`, diff `e7ae161..0497f38` (Lydia's Planner-approved test changes 9d94a83, Coder's fixes 0497f38). Date 2026-12-13. Last allowed round.

**Verdict: PASS.** Must-fixes 1 to 3 are closed correctly, tests were changed only by Lydia (the Coder touched no test file), no regressions found.

Run in `products/distill/app`: `pnpm test` 306/306 pass (7 files), `pnpm lint` clean, `pnpm build` (tsc --noEmit + vite) succeeds.

## Must-fix 1 (collide literal): closed
- `src/t1-package.test.ts` now skips `src/model/` (data ids), the Jolt precedent; the rest of the T1 check (other `src/` files, non-comment strings) is unchanged. Lydia's commit, Planner-approved, per ruling.
- `schema.ts`: `["frag","jolt","hoard","collide"] as const`, plain literal, message literal. Lydia's `expectTypeOf` test pins the inferred `source.app` to exactly the four-value union; `other` gives an issue on key `source`.
- ISSUES row 18 marked Resolved with the reason and commit. Good.

## Must-fix 2 (reserved names): closed
- `title.ts` matches the part before the first `.` against the reserved list and appends `_` to that part (`con.txt` => `con_.txt`, `nul.md` => `nul_.md`, `Console` and `Console.txt` unchanged). Matches the contract line Lydia changed (Planner (A)); the order (remove, trim, cut, trim, reserved, empty) still holds. Tests added for `CON`, `con.txt`, `nul.md`, `com1.x`, `Aux.anything.else`, `Console`.
- Not done, optional in r1: superscript `COM¹-³`/`LPT¹-³`. Left as a nit (see below).

## Must-fix 3 (byte loss): closed
`note.ts` now keeps `raw` and `full` together and applies each edit as a splice on the bytes (`byteAt`, `splice`), so bytes outside the edited range are never re-encoded.
- Probed by fuzz (3000 random notes, throwaway test, not committed): BOM or none, LF or CRLF, with or without front-matter, invalid bytes (`FF`, `E9`, truncated 2- and 3-byte sequences) mixed with valid 2-, 3- and 4-byte UTF-8 and CRLF in the body and in a front-matter comment, then `updateFrontMatter`, `stampForSave` and `setBody`. Result: every body byte kept, BOM kept first, front-matter bytes kept for `setBody`. Zero failures.
- Offsets: `decoder` uses `ignoreBOM: true`, so the BOM is a text char at offset 0 and `base = s.bom.length` is correct. Offsets are measured from the line start through text with no U+FFFD, else from the line end; LF bytes align one for one, CR is a normal byte. Multibyte characters are counted by encoded length, not UTF-16 units.
- Not gamed: the new tests assert bytes of the tail (and the front-matter prefix for `setBody`) with real `0xFF 0xE9` bytes, and the first-save block text exactly.
- Residual (nit, not reachable today): `byteAt` is wrong only if an edit offset lies mid-line with U+FFFD on both sides on the same line. Edit spans are whole lines (line start, indent, line end), so this does not occur in the fuzz or in any current caller. Noted for T3 if span logic changes.
- Observed, pre-existing, not a regression: rewriting a key (e.g. `title`) also rewrites that key's own line, so an inline `# comment` on that same line is dropped. Other lines are untouched. Fine under "rewriting only those keys' lines".

## ISSUES
- Row 18: Resolved, text accurate.
- Row 19: deferred nits 4, 5, 6, 8, 9 listed accurately, 7 reported fixed (`newId` throws `RangeError` outside 0..2^48-1, documented in the doc comment; checked, correct, including `newId(0)`). Nit 4 correctly escalated to Grant with the Draft (not yet approved by Grant) wording. Status Open (A) is right. Acceptable to defer; none blocks T2.

## Nits (not blocking, no further round)
1. Superscript `COM¹ COM² COM³ LPT¹ LPT² LPT³` still not reserved in `fileNameFor` (Windows reserves them). Add a line to ISSUES row 19 or a later task.
2. `byteAt` residual above: add a code comment stating the whole-line span assumption.
3. Rows 19 items stay with Grant/Planner (nit 4 needs a decision before T3 saves notes with broken front-matter).

Lane: only `products/distill/**` changed. No secrets.
