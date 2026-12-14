# V5 review r1 (Farengar, Reviewer Team A)

Branch `netting/V5-issues-answers`, head 0f4e4e42. Verdict: **CHANGES** (3 blocking).
`pnpm install && pnpm test && pnpm build` pass (84 files, 1327 tests; build ok).

## Blocking
1. **ReDoS in `HEADING_RE`** (`core/src/voice/issues.ts`): `/^(#{1,6})\s+(.*?)\s*#*\s*$/` is cubic on a line such as `# a` + N spaces + `#x`. Measured on this build: 2k chars 1.3 s, 8k chars 71 s. A pasted file with one such line hangs the core (single-threaded; the route is reachable by any `voice` device). Fix: no overlapping `\s*#*\s*` around a lazy group; trim in code (strip trailing `#`/space with a loop or `trimEnd` plus one anchored `\s+#+$`). Add a test with a 50k-space line that must finish in under 100 ms. Other regexes probed (SEP_RE, LIST_RE, option splitters) were linear.
2. **`writeAnswers` breaks the byte-exact-prefix rule inside code fences.** It finds the last `^#{1,6}[ \t]` line with no fence awareness. A file whose last such line is `## Answers` inside a fenced block (for example "```md\n## Answers\n1. x\n```\n") has the section cut from that line, so the original is not a prefix (the closing fence is dropped, text is lost). Reproduced with two inputs. `parse()` already tracks fences; the writer must too, and only replace a trailing Answers heading that is outside a fence. Add tests: Answers heading inside a code block mid-file and at end of file, with the prefix asserted.
3. **No size cap.** `extractIssues` and the route accept any size; the whole file is sent to the AI router as `input.markdown` and `normalized()` allocates a per-character array. Cap the bytes read (A, for example 1 MB; parser still works on the capped text or returns a 413) and cap the AI input. The 200-issue cap exists, a size cap does not. Parser speed is fine on 300k-line files (under 300 ms).

## Checked, no change needed
- AI fallback: used only when the parser found nothing; reply validated (question must appear in the file, options filtered, deduped, file order, 200 cap, never throws). Goes through `aiRouter.run` (NT09: per-user config, queue of 2, log without bodies); `hasConfig` gate gives `[]` when unconfigured. Only `{markdown}` is passed; the system prompt lives in the adapter, not in this module (not reviewed here).
- Route: scope `voice`, 401/403/400 paths, user id from the token, so per-user isolation comes from the store.
- `readCurrent`: uses `getLive(userId, id)` (404 unknown, trashed or another user's file), 400 for a folder, read-only, no write, no quota path involved. OK.
- CRLF: eol detected, new text uses it. Idempotency holds for a normal trailing Answers section.
- Fixtures: 20 invented garden-project files with expected JSON; grep for emails, URLs and names found nothing real.

## Question for Grant (Lydia's (A): `label == question`)
Not sensible for V6 speech: the agent says "Issue 3" or a short name, and `writeAnswers` prints `**label**` before the answer, so the Answers section repeats the whole question text (long, can include options). Recommendation: keep `question` as the full text and set `label` to a short name, `Issue N` as the default or the `Q3` / `O2` id when the file has one. This changes the fixtures (`expected/*.json`) and Lydia's tests, so it needs Grant's decision before anyone edits.

## Nits (not blocking)
- Parser ignores a `# Answers` (any level) section but `writeAnswers` only replaces a trailing `## Answers`; a file ending in `# Answers` gets a second section appended (prefix is still exact). Align the two.
- `writeAnswers` replaces a trailing Answers section only if it is the last heading; user text after it is deleted by design. Say so in VOICE or the function comment.
- `a.n` duplicates in `answers` are not deduped.
- Route returns 500 for non-UTF-8 bytes? Not checked; `toString("utf8")` is lossy, which is fine.
