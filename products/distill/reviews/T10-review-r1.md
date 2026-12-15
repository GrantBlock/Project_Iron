<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T10 review, round 1 (Farengar, Reviewer Team A)

Scope: `git diff 3fa1a5dc HEAD` (30 files): Hrongar's 1b869364, 9327be92, 41f108ac, e3e72cd5, 5ab6a850, and Lydia's ISSUES 75 fix 7db45d13. I also read Lydia's test commits 7da9e2c8, 6f4ca9ac, 3fa1a5dc (contract, fake AI, 119 tests, SPECS-T10). Run by me in `products/distill/app`, one suite at a time: `pnpm test` 1211/1211 (66 files); `pnpm lint` clean. I did not run `pnpm e2e`, `pnpm e2e:electron` or `pnpm ref` (not asked); ISSUES 75 reports 408, 94 and green. My checks were reading plus the Vitest run. The tree is unchanged apart from this file.

## Verdict: APPROVE (no must-fix; five should-fix for Grant to take now or accept)

The security core is right: the key stays in the main process, the routing is host first with no fallback, nothing is sent without a click, and the only writes an AI action makes are `ai-notes.md` with `origin: "ai"`. The weak points are integrity details of the AI notes file and a stricter gate, not data loss in a note.

## Security

- **The Claude key.** It is read from the credential store at each call (`claudeKey`), used only as the `x-api-key` header, and never stored, cached, logged, put in an error or returned. Every error is a fixed sentence plus a status number (`CLAUDE_REFUSED`, `CORE_FAILED(status)` ...); the zod "bad arguments" text has no values. `status` returns `{ host, claude }` booleans only. The page has `status()` and `run()` and nothing else; `platform.ai.run` returns `{ service, text }` with both services checked by zod.
- **`DISTILL_CLAUDE_URL`.** `claudeFromEnv` returns null when `app.isPackaged` or `DISTILL_E2E !== "1"`, accepts only http(s) on `localhost`, `127.0.0.1` or `[::1]`, and carries no key (the endpoint only; the key comes from the store). A packaged app has no Claude route at all (stated in the contract and ISSUES 9). No `child_process`, `spawn`, `execFile`, `anthropic.com` or other real endpoint appears anywhere in `src/` or `electron/`: the only AI traffic is `fetch` to the two configured bases.
- **Channels.** `distill:ai:status` and `distill:ai:run` go through the shared `handle`, so each has the `senderFrame` check and zod (`z.tuple([])`, and `aiRunRequestStrict`: strict, `noteId` 1..200, `input` and `selection` at most 1 Mi characters). Timeouts: status probe 1.5 s; run 120 s, covering the body read, timer cleared in `finally`. Byte cap: 4 MiB per reply, counted per chunk, `ac.abort()` on passing it (nothing past it is kept, as in T9 r2), answered `invalid`. A foreign page is refused (`t10-ipc` "answer the app's own page only").
- **Routing.** `run` probes the host (`GET /files/.distill-probe`, 2xx or 404) before every call; up means the core only, with the Bearer token. A core failure (non-2xx, drop, late, too long) is `unavailable` naming the Netting core and never reaches Claude. Claude is used only when `deps.claude` (the env endpoint) is set, `settings.json` says `claudeConnection.enabled === true` (read from disk at each call, no cache) and the store holds a key; otherwise `unavailable` with no request anywhere. Status never sends to `/ai/run`.
- **Page side.** Nothing runs without a click: the controller's only timer asks `status`; opening, editing, saving and switching tabs call only `store.read` of the note's `ai-notes.md`. One request per note: `busy` is added synchronously after `reasonFor` returns null, so a second click or key press sends nothing.

## The write gate

- **Page.** `AiController` has exactly two store writers for AI work, both in `writeNotes`: `store.write(..., { baseRev, origin: "ai" })` and `store.create(..., { origin: "ai" })`, with the target hard-wired to `aiNotesPath(path)`. `makeNote` (Collect) creates a new note without an origin, on a user click, with no AI request. No other path in `src/ai` writes. The AI toggle goes through `setProperties`, the T2 Properties path, as the user's own edit. Insert into note goes through the editor (`insertBlock`, user event), is disabled unless the note is `ai: enabled`, and the controller checks that again.
- **Main.** `distill:store:write` takes `origin: "ai"` strictly (any other origin is `invalid`); with it, a path outside a `*.assets/` folder is refused `ai-manual` unless the note's current front matter parses and says `ai: enabled` (broken YAML counts as manual); `distill:store:create` with `origin: "ai"` outside `*.assets/` is refused. A write with no origin is never refused. The gate runs before `store.write`, so a Shared note sends no PUT (tested). `inAssets` refuses `.`, `..`, empty and backslash segments, so no path trick turns a body into "assets".
- **What it is.** The gate is opt-in: it protects a write that says it is AI's, so it is a defence against a coding mistake, not against a page that omits the origin (nothing in the main process can tell who is typing). That is how the contract defines it, and the controller's single writer keeps it true. See should-fix 3 for how loose the allowed set is.
- **No AI write to a body.** The AI writes `ai-notes.md` and nothing else. The note file stays byte-identical for manual and enabled notes (`e2e` and Electron tests); a new note is made only by Collect.

## ISSUES 75: the test change still proves the intent

I read 7db45d13 against the claims. They are true: `stampForSave` stamps `updated` always, `created` when missing, and re-ids an id that is not a valid ULID keeping the old one (`ENABLED_ID` had an `I`, absent from the ULID alphabet); `shutdown` is in use in `Tasks/Plan B.md`. Changes: the id is now a valid ULID; the four insert tests compare the saved note with the seed after taking out only the `created:` and `updated:` lines from both sides (`unstamped`), so the body, the callout and every other front matter line still match byte for byte, and they now also assert the id is kept and there is no `distill-old-id`; the selection test asserts `not.toContain("> <selection>\n")` besides the exact comparison; the Suggest expectation follows the contract's rule with `shutdown` in use. Nothing was skipped or loosened (no `.skip`, `.fixme`, `.only` in any T10 file; the diff of tests is exactly this commit). The manual-note byte-identical tests are untouched. One sentence for Grant: `unstamped` would also hide a wrong `created`/`updated` value; those are T5's, tested there.

## Earlier rules

- **T5 autosave:** Insert goes through the editor as input, so the normal autosave saves and stamps it; no AI path writes a note.
- **T6 links:** `resolve` takes `L<n>` as a line only when no heading matches (`h || n !== null`), so a heading called `L12` wins and heading links are unchanged; `lineAnchor` accepts `L` plus 1 to 9 digits, no zero. Block links and plain notes are unchanged. (Nit: `index/links.ts` now imports from `ai/collect`; a tiny shared helper would keep T6 free of the AI folder.)
- **T9:** `integrations` untouched; the probe route is T9's. **T1:** `t1-package.test.ts` passes; no "Collide" string added. **T4:** the sidebar is untouched by this diff.
- **State and hook:** `state().ai` added (`mode`, `busy`, `entries`), `HOOK.md` updated. Polling: the status timer is cleared by `stop()` in the effect cleanup; `follow` unsubscribes the workspace listener.

## Races

- **One request per note:** yes (above).
- **`ai-notes.md` read-modify-write:** `writeNotes` re-reads before every write, writes with the revision it read, and retries once on a lost write or an `exists` create; a second miss shows "changed meanwhile". Sound. A request finishing after the person switched tabs still writes to the note it began on (captured `library` and `path`).
- **Delete re-find:** `remove` compares the entry as drawn with the file as it is now (same index, else first equal entry), so a changed file never deletes the wrong one. Nit: if the entry is gone the callback returns the file unchanged and `writeNotes` still writes it (a needless revision bump).

## Should-fix

1. **An AI answer can forge or split entries in `ai-notes.md`.** Entries start at any line that is exactly `<!-- ai-note -->`, and the text of an answer is written raw. A model or host answer that contains that line, followed by `## Summarize · Netting core · <time>`, becomes a second, forged entry with a service label and time the user will trust, and the real entry is cut at that line. (The `ai-from` line escapes `-->`; the entry text does not.) Neutralise a marker line in `formatEntry` (for example indent it or escape its `<`) and parse it back, with a test.
2. **Insert into note at the start of a non-empty line swallows that line into the callout.** The callout is written with no blank line after it (ISSUES 76 (10), the contract's rule), so Markdown reads the following line as lazy continuation of the last `> ` line and renders it inside the callout. Add a blank line when the next line is not empty. This needs a change to Lydia's contract and the three insert tests (a Planner call); Grant: decide.
3. **The gate allows any file inside any `*.assets/` folder.** The contract says "inside `<note>.assets/`", but the app writes only `ai-notes.md`. A user note kept in a folder named `X.assets/` would be writable with `origin: "ai"` on a manual note's behalf. Tighten `inAssets` to a file named `ai-notes.md` directly in a `*.assets/` folder (the tests use only that name); defence in depth, small.
4. **No redirect guard on the AI calls.** Node's fetch strips `Authorization` on a cross-origin redirect but not a custom header, so a redirecting Claude endpoint would receive `x-api-key`. Today it is a loopback test endpoint, but the real one comes later: pass `redirect: "error"` for both services.
5. **The AI notes list is not refreshed on a watcher event.** The contract's (A) says "re-read before each write and on the watcher event"; the controller reloads only when the active note changes. A sync that brings another PC's entries leaves the list stale until the next write or tab switch (Delete and Add are safe, they re-read). Reload on the library's change events for `<note>.assets/ai-notes.md`.

## Nits

1. `claudeSwitchedOn` reads and parses `settings.json`, and `claudeReady` asks the credential store, on every 4 s status poll once a Claude endpoint exists; fine for the test endpoint, but with a real OS store consider caching for a few seconds (the contract wants Settings read at each run, not each poll).
2. Delete writes the file even when the entry is gone (above).
3. `index/links.ts` imports `ai/collect` (above).
4. `noteId` falls back to `<library>:<path>`, so a note without an id sends its library id and file path to the service, Claude included. It is the contract's (A) (row 74 (2)); Grant may prefer a hash.

## Judgement on the (A) choices (Grant decides)

- **ISSUES 72 (a bridge with no `ai` member is the old shell, `legacy`).** Acceptable and needed: it keeps T1, T5 and T6 green without editing them, and the real Electron app always has the member. Cost with 76 (1): before the first status answer the real app also shows the AI notes header, then removes it within one poll if no service is set up; a brief flicker, not harmful. Keep.
- **73 (design differences: service label only, no prototype furniture, a small collect dialog, `AI ●/○` instead of "AI: Manual", the answer shown whole not streamed, full date in the meta).** All reasonable. The non-streamed answer matches the ticket only in the weak sense (the stream is read to its end); Grant may want partial text later.
- **74 (`[[Name#L12]]`, `noteId`, file format, Claude "set" = switch + key + endpoint, no fallback after a host failure, 120 s, `ai-manual`, five tags, section collapsed until a run).** Sound. The no-fallback rule is the right one. 120 s is a placeholder for Grant. Confirm `noteId` (nit 4).
- **76.** (2) link by the unique file-name form: correct, a title link would not resolve. (5) AI disabled on a never-saved note: fine. (6) one retry and the Delete re-find: good. (7) `-->` escaped in `ai-from`: good, but the entry text needs the same care (should-fix 1). (8) limits 1 Mi characters and 4 MiB are placeholders; reasonable. (9) a host probe before each run: right (a dropped host goes to Claude at once). (10) callout above a non-empty line, no blank line: see should-fix 2, I would change it. (11) notice wording and (12) Aura colours: acceptable.

## Questions for Grant

1. Should the callout be followed by a blank line when text follows (should-fix 2)? It needs a test change.
2. Take should-fix 1, 3, 4 and 5 now (small) or accept them for later?
3. Confirm the placeholders: 120 s AI limit, 1 Mi characters in, 4 MiB out.
4. `noteId` as `<library>:<path>` for a note with no id, sent to the service?
