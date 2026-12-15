<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T10 review, round 2 (Farengar, Reviewer Team A)

Scope: `git diff 718231b5 HEAD`: Lydia's bd6318ef (tests) and Hrongar's 102b851a (marker escape), eb2b02d2 (gate), 141bde5f (redirects), 114bfb84 (watcher reload). Run by me in `products/distill/app`: `pnpm test` 1230/1230 (66 files); `pnpm lint` clean. The browser, Electron and reference suites were not run. One throwaway Vitest probe (below) ran from `test/` and is deleted; the tree is unchanged apart from this file.

## Verdict: CHANGES REQUESTED (one must-fix, small)

Three of the four fixes close their hole. The marker escape does not: an answer can still split and forge an entry with a line separator that JavaScript treats as a line end but the escape does not.

## Must-fix

1. **The marker escape misses U+2028 and U+2029, so an answer can still forge or split an entry.** `escapeText` and `parseChunk` work on `\n` lines, but `segments()` finds entries with `/^<!-- ai-note -->\r?$/gm`, and in JavaScript `^` and `$` in multiline mode also match at U+2028 and U+2029 (and a lone `\r`). `cleanText` turns CR into LF, but U+2028 and U+2029 stay. I ran an entry whose text is `hello` + U+2028 + `<!-- ai-note -->` + `\n## Summarize · Netting core · 2026-01-01 00:00\n\nforged`, service `claude`, through `addEntry` and `parseAiNotes`: the result is two entries, the first cut to `hello` and a second one, `Netting core`, `2026-01-01 00:00`, text `forged`. That is exactly the forgery and split that should-fix 1 asked to close, and the answer text comes from the model or the host. The `ai-from` line has the same door: `JSON.stringify` leaves U+2028 raw, so a selection that contains U+2028 followed by the marker splits the real entry (the user's own text, so low risk, but it truncates the entry). Fix, either one: (a) make `segments()` find markers by `\n` only, for example `/(?<![^\n])<!-- ai-note -->\r?(?![^\n])/g`, and keep `escapeText` as it is (it already splits on `\n`); or (b) replace U+2028 and U+2029 with `\n` in `cleanText` and in `fromLine`. (a) is the more robust, since a hand-edited file is parsed the same way. Add tests: an answer with U+2028 and U+2029 before a marker-shaped line stays one entry and round-trips; `ai-from` likewise.

## The escape otherwise

Round trip, checked on the code: `MARKERISH = /^\\*[ \t]*<!--[ \t]*ai-note[ \t]*-->/`. A line that matches gets one more leading backslash; `unescapeText` removes one backslash only from a line that starts with `\` and matches. If a line L matches, the stored `\L` starts with `\` and matches, so it comes back as L. If L does not match, it is stored unchanged and, since it would have matched had it started with a backslash and a marker, it is left alone on the way back. So a text line that is already `\<!-- ai-note -->` (one or more backslashes) round-trips exactly, as does a line with leading spaces or tabs, a different spacing inside the comment, or trailing text after `-->`. A stored escaped line never starts with the exact marker, so `segments()` cannot see it (apart from the U+2028 case above). Lydia's tests cover these (the diff has 55 added model lines); I found no further hole once must-fix 1 is closed.

## The gate (eb2b02d2)

- **Create with `origin: "ai"`:** only `<x>.assets/ai-notes.md` (`isAiNotesFile`: no `.`, `..`, empty or backslash segment, last segment exactly `ai-notes.md`, the one before it ends in `.assets` with at least one character before). Every other create is `ai-manual`.
- **Write with `origin: "ai"`:** allowed for that same file; for a note body only when the path is a `.md` outside any `*.assets/` folder and the note's current front matter parses and says `ai: enabled`; everything else (a picture or any other file in `.assets/`, a non-note) is `ai-manual`.
- **No legitimate AI write is broken:** the controller's only AI writes target `aiNotesPath(path)` = `<note without .md>.assets/ai-notes.md`, lower-case, exactly what the gate allows, on a Local or Shared library; a note in a sub-folder keeps its folder. Insert into note goes through the editor without an origin. The earlier gate tests (manual body refused, broken YAML manual, enabled body allowed, own `ai-notes.md` allowed, outside-`.assets` create refused, no origin never refused, other origin invalid, Shared no PUT) still pass, and new ones pin the narrowing.

## Redirects (141bde5f)

Both the POST and the probe use `redirect: "manual"`. A 3xx answer (or an `opaqueredirect` type) is `unavailable` naming the service, the body is cancelled and nothing is followed, so neither the `x-api-key` nor the Bearer token travels to a second URL; the host probe counts a redirect as not up. A test checks the fake Claude saw only the original request. Correct under Node's fetch (the 3xx comes back as an ordinary response) and under a browser-style fetch (`opaqueredirect`).

## Watcher reload (114bfb84)

`Workspace.externalObservers` is a `Set`; `AiController.start()` adds one observer and `stop()` removes it through the same `offWs` that also removes the workspace subscription, and `App` calls `stop()` in the effect cleanup. One observer per controller, one controller per workspace, none per note or tab, so switching notes or tabs adds nothing. The observer reads the controller's current `file` at event time and reloads only for `aiNotesPath` of that note, in that library; `reload` is guarded by `loadSeq` and the key, so a late read cannot overwrite a newer list. Iterating the Set in `onExternal` while an observer runs is safe (none mutates it). My own writes also fire an event and cause one extra read; harmless. No leak that I could find.

## Tests

`git diff 718231b5 HEAD -- test e2e e2e-electron` has no removed line: only additions (new Vitest groups, new e2e and Electron tests, small fake changes). No `.skip`, `.fixme` or `.only` was added. Nothing is weakened.

## Left open (not for this round)

- Should-fix 2 (a blank line after the callout) is deferred to Grant. The nits of round 1 (settings read per poll, Delete writing an unchanged file, the `index/links.ts` import of `ai/collect`, `noteId` carrying the library path) remain as they were.

## For Grant

The round-1 placeholders (120 s, 1 Mi characters in, 4 MiB out), the callout's blank line and `noteId` are unchanged and still need your answer.
