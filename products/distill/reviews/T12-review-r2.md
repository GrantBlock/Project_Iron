<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T12 review, round 2 (Farengar, Reviewer Team A)

Scope: `git diff 47d57438 HEAD`: Lydia's 1a559b24 (tests) and Hrongar's 2c723058, e6b3fdd6 and the report 9b63ec32. Run by me in `products/distill/app`: `pnpm test` 1270/1270 (69 files); `pnpm lint` clean; `pnpm build` ok and `esm.sh` is absent from `dist/`. I did not run the browser, Electron or reference suites; I rely on the reported 436, 98 and 79 + 79. Three throwaway Vitest probes ran from `test/` and are deleted; the tree is unchanged apart from this file.

## Verdict: CHANGES REQUESTED (two must-fix, both small)

The size caps and the bounded decompressor do what they should, and should-fix 1 to 4 are resolved. Two things remain: the copied decompressor carries the wrong licence notice, and `serializeInk` with `base` still falls back to the bare template, silently dropping the plugin's extra data, when the file's layout is unusual.

## Must-fix

1. **`lzBounded.ts` names the wrong licence and keeps no notice.** The header says "lz-string 1.5.0's `_decompress` (pieroxy, WTFPL)". The installed `lz-string@1.5.0` is MIT (`node_modules/lz-string/package.json` `"license": "MIT"`, `LICENSE`: "Copyright (c) 2013 pieroxy"). MIT requires the copyright notice and the permission text to stay with a copy or a substantial portion, and the file is a line-for-line port of the decompressor. Fix: state the real licence, keep "Copyright (c) 2013 pieroxy" and the MIT permission notice in the file (or in a `THIRD-PARTY` notice the installer carries), and put the SPDX line as `AGPL-3.0-only AND MIT` for this file. No code change.
2. **A file whose layout is unusual still loses its extra data on save.** `intoBase` returns `null`, and `serializeInk` then writes the fixed template (fixed front matter, no Embedded Files), whenever the base has no `## Text Elements` heading before the Drawing block, or has it after, or has no fence right after `## Drawing`. `parseInk` accepts such files (it needs only the plugin key and a Drawing fence), so they open and edit. I ran two: (a) `excalidraw-plugin: parsed` plus `excalidraw-open-md: true`, an `## Embedded Files` section and a Drawing block, with no Text Elements heading; (b) the Text Elements section placed after the Drawing block. In both, `serializeInk(scene, { base })` returned a template that keeps none of `excalidraw-open-md`, `Embedded Files` or the trailing text list. That is the loss must-fix 2 of round 1 was about, only for these shapes. Fix: when `base` is given and a managed part is missing, do not fall back to the template. Either insert the missing part into the base (add the `## Text Elements` list before `%%\n## Drawing`, or replace the list where it is after the drawing) and keep everything else, or refuse to open or save such a drawing with a reason. Add a Vitest case for each of the three unusual shapes (missing, after, duplicated), asserting the extra front matter key and an Embedded Files section survive.

## Caps: do they bound the work?

- **The decompressor.** Compared line by line with lz-string 1.5.0's `_decompress`: same dictionary handling, same `enlargeIn` and `numBits` steps, same code 0, 1, 2 cases, same `w + w.charAt(0)` entry rule; the three differences are all safe (code 2 at the start and a `null`/unknown code return `ok: false` instead of `""` or `null`; empty input is refused). It counts `total += entry.length` before it pushes an entry and returns `tooLarge` as soon as the count passes `maxChars`, so no output past the cap is joined (the dictionary holds V8 ropes until `join`). The count is by characters; the cap is on the JSON text.
- **It cannot loop forever.** Every pass reads at least 3 bits, and `data.index` rises by one for each 6 bits read; the loop returns when `index > length`, so the work is bounded by the input length (at most the 20 MiB file cap). Out-of-range characters read as 0 and run into that same exit. I ran 19 million random base64 characters through `parseInk`: refused as broken data in 66 ms. An adversarial stream that stays valid for 20 MiB is the worst case; it is still linear in the input (seconds at most, once), so it cannot hang the window for good.
- **Order of the checks.** In `parseInk`: size (characters, then UTF-8 bytes when it could matter) before anything is decoded; then front matter, the last `## Drawing` and its fence (linear regexes); then, for a compressed block, the bounded decompression with the output cap; then `JSON.parse` (at most the cap for compressed, at most the file cap for plain); then the element count and the files count; only then the per-element checks. A refused drawing never reaches Excalidraw or `exportScene`, so it cannot freeze the window; the preview shows `ink-error` with the reason, and Lydia's tests cover each refusal, the bomb included, and a quick refusal.
- **What the caps do not bound:** an accepted drawing of up to 50,000 elements can still be slow to draw in Excalidraw; that is the product's own limit, not a hostile-file hole.

## `serializeInk` with `base` (other than must-fix 2)

Where the layout is found, the output is the base byte for byte except the Text Elements list and the Drawing block: front matter, the warning line, any other `## ` section, the closing `%%`, CRLF or LF (taken from the base) all survive, and a duplicated Drawing section is handled by using the last one, as `parseInk` does. The controller keeps the last written text as the next `base` (`d.base = text`), so a second save also keeps everything. Two small points: a text element whose own text begins with `## ` or `%%` ends the list search early and leaves stale list lines (cosmetic; the plugin rebuilds the list on open), and the compressed block is written on one line (the plugin reads either).

## Should-fix from round 1

1. **CDN guard (resolved).** The vite plugin now throws at transform time if `esm.sh`, `unpkg.com`, `cdn.jsdelivr.net` or `cdnjs.cloudflare.com` is left in any `@excalidraw` module after the rewrite, naming the host; `t12-build.test.ts` covers it. The build passes today.
2. **Parse and preview (resolved, logged).** The parse is cached per library, path and revision (`state().ink.parses` counts them) and dropped when the drawing is saved. A missing SVG is still rendered and created once when a note is first viewed; ISSUES 82 states this plainly, which is what I asked for.
3. **Blob URLs (resolved).** They are keyed by tab and revoked when the tab closes (`dropClosedTabs` on every workspace change), and a late preview for a closed tab is revoked at once. Nit: the controller has no `stop()`, so its workspace subscription lasts as long as the workspace (one per window); harmless.
4. **No orphan drawing (resolved).** If the embed cannot be inserted, or the tab closed, the new drawing is deleted. Nit: through `store.delete`, a Local library keeps it in its trash; fine.

## Tests

The test side of the diff is Lydia's 1a559b24 only (Hrongar's commits change no test file; the only other file is the documentation `HOOK.md`). The removed lines are edits to imports, a helper signature and the fake bridge's comments inside Lydia's own new files; no assertion, fixture or fake was removed, and no `.skip`, `.fixme` or `.only` was added. Nothing is weakened.

## Judgement: is a 2 MiB JSON cap a reasonable product limit?

No; it is too low for the Obsidian plugin's own files. A dense handwriting page (pen strokes are thousands of points, each a few dozen bytes when the plugin writes the JSON) is easily several megabytes before compression, and the plugin compresses by default, so a file that looks small on disk (a few hundred kilobytes) decompresses past 2 MiB and Distill would refuse it as "too large". That would make the pen's main use case (opening an iPad drawing synced from Obsidian) fail in practice. The test's own bounds allow up to 64 MiB; I would set the cap at 32 MiB (or 64 MiB) and keep it a placeholder for Grant. Hrongar is right that the number is forced by the test, not the product: the Vitest bomb test builds cap + 1 characters with lz-string's own compressor, which grows faster than linearly (about 3 s at 2 million characters). I would give the test to Lydia to rework so the cap can follow the product:
- test `decompressBase64Bounded(bomb, smallCap)` directly with a small cap (for example 100,000 characters), which proves the early stop without a slow build;
- for the `parseInk` integration test, commit one pre-generated bomb as a fixture (a few kilobytes of base64 that expand past the real cap, produced once offline) instead of compressing at test time, or make the cap injectable;
- add one positive test: a legitimately compressed drawing of 3 to 4 MiB of JSON opens (this also guards against the cap being lowered again).
This is a test change, not a must-fix on the app: the app's decompressor is correct for any cap.

## Questions for Grant

1. The cap values: file 20 MiB, decompressed JSON (I suggest 32 or 64 MiB, not 2 MiB), elements 50,000, files 5,000.
2. Must-fix 2: insert the missing parts into an unusual file, or refuse to edit it?
3. Still open from round 1: drop the 12.8 MB Xiaolai font; accept the prerelease Excalidraw build for Run 1.
