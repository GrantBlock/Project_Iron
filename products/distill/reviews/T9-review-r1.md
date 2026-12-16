<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T9 review, round 1 (Farengar, Reviewer Team A)

Scope: `git diff 48ab16bd HEAD`: Hrongar's ed415dbb, a65ad6f9, 74f057b8, 83c319b3 (25 files) and Lydia's ef7864c8 / 6677c116 (ISSUES 71). Run by me in `products/distill/app`, one suite at a time: `pnpm test` 1132/1132 (62 files); `pnpm lint` clean. I did not run `pnpm e2e`, `pnpm e2e:electron` or `pnpm ref` (not asked); Hrongar and Lydia report them green in ISSUES 71. One throwaway Vitest probe (front matter and the link finder) ran from `test/` and is deleted; the tree is unchanged apart from this file. No new dependency, SPDX on every new file, no secrets or real addresses (only invented hosts and clips).

## Verdict: CHANGES REQUESTED

The security side is sound: I could not make a token, a disk path or a flagged clip reach the page. The contract is met item by item and the departures are logged. One real defect remains: Insert from Frag writes into front matter that does not parse, which T2 forbids and the Properties form refuses. Everything else is should-fix.

## Security: what I checked

- **Channels.** All seven `distill:integrations:*` channels are registered through `registerIntegrations` with the same `handle` as the T5 channels, so each has the `event.senderFrame` check (`isAppUrl`) and a zod argument check before the handler runs. Arguments are `.strict()` objects, `limit` an int 1..500, `id` 1..200 characters, `types` 1..50 strings, app a literal. A bad argument answers `invalid: bad arguments`. Nothing new bypasses `handle`.
- **Env.** `agentFromEnv` returns null when `app.isPackaged` or `DISTILL_E2E !== "1"`, needs both variables, accepts only http(s) with hostname `localhost`, `127.0.0.1` or `[::1]`, and keeps the token in the closure. The token is used only in the `Authorization` header. The Agent's `/agent/status` probe, the reply of every call and every error use fixed words (`AGENT_DOWN`, `AGENT_REFUSED`, `HOST_REFUSED` ...): no token, no URL, no response body, no exception text. `IntegrationError` is the only new error type and `errorText` prints only its code and fixed message.
- **Disk paths.** The page sends `{ library, path }`; `agentPath` resolves the Agent path from `libraries.json` in the main process, after refusing a backslash, a leading `/`, NUL, `.` or `..` segments (`bad-path`) and an unknown library (`not-found`), both before any Agent call. The Agent's pick reply is checked with `joltPick` (no `..`, no backslash, no NUL), and `Library.root` never appears in a reply.
- **Secret clips.** Dropped in main (`isFlagged`: anything but undefined or false), the `secret` key stripped from the clips that remain, dropped again in `desktop.ts` (`toClips`, before the zod parse, so the text is never parsed or held) and a third time in `listableClips`. The Clipboard section reads only `ig.clips.list`, which holds what `listClips` returned.
- **Timeouts.** Every Agent and core call goes through one `request()` with an `AbortController` that covers the body read (timer cleared in `finally`): status probes 1.5 s, the rest 10 s. A refused connection, a timeout and a non-JSON body all end in a fixed-words `unavailable` or `invalid`. See should-fix 1 for the picker.
- **Frag names.** `assetFileName` strips folder parts, illegal characters and device names, so a hostile shot name cannot leave `<note>.assets/`.
- **Leaks and races.** `Integrations.stop()` clears both intervals; `App` calls it from the effect cleanup; `start()` is guarded and works after a StrictMode stop/start. Frag loads are guarded by `live` and by `frag.seq`; clip fetches by `fetchSeq`; thumbnails' object URLs are revoked when the list changes. See should-fix 3 for one gap.

## Contract fit

Each T9 contract item is built: availability mapping (Agent: Insert file, Send to Collide, Reveal in Jolt; host: Insert clip, clips, Frag), the four toolbar buttons disabled and not hidden with a reason title (`/agent/i`, `/host/i`, `/save|no file|empty/i`), focus kept in the editor (`onMouseDown` prevented; `insertLater` refocuses), clip text as is, image saved through `saveAssets` and embedded, `clips-unavailable`, `clips-empty`, `clips-hidden-note` only for what the page dropped, Reveal in Jolt on notes always and on folders only with an Agent, Send to Collide saves first (`autosave.flush`), sends `{ app, path }` only and discards the answer, the Frag dialog ids, `source` through T2 `updateFrontMatter`, New note from Frag session (`fileNameFor`, ` 2`, ` 3`, `create`, opened not dirty). `state().integrations` is added with `version` 1 and `reference/HOOK.md` updated. The T5 disabled-button test, the T4 menu lists without an Agent and the four T1 section headers are untouched by construction (the clips section is its own element below them).

Departures: ISSUES 69 (design vs spec, four items, (A)) and 70 (nine items, (A)) cover the ones I found. Not logged: (a) `platform.integrations.listClips`, an addition to the contract's `Platform` interface (it carries the `hidden` count; harmless, but a row should say so); (b) `insertFrag` and the broken front matter (must-fix 1, a defect, not a choice).

### Judgement on the (A) choices in row 70 (Grant decides)

1. **Clipboard section collapsed by default.** Acceptable. It is a change from the contract's (A) (expanded when a note is open and the host is there), and the stated reason is a test ordering (`e2e` "a host that fails" arms the failure after opening a note and before opening the section). Collapsed also means no clip text is fetched or drawn until the person opens the section, which suits a clipboard that can hold private text, and `Insert clip` opens it. I would keep it; the contract and `app/CLAUDE.md` now agree ("default collapsed, A"). Grant: confirm.
2. **Timeouts (1.5 s status, 10 s everything else).** The 1.5 s probe is fine with a 4 s poll. The 10 s limit is wrong for `jolt.pick` once the real Agent comes, since its picker waits for a person (should-fix 1). Row 70 already says so; I would fix it now (a longer, named picker limit) rather than leave a latent failure.
3. **"Send ↗" label.** Acceptable. The accessible name and tooltip are "Send to Collide" and the visible word is short enough for the toolbar; the arrow follows the "open elsewhere" idiom. No "Collide" string in the UI except the allowed one. Grant may prefer a spelled-out label if the toolbar has room.
4. **Escaped-bracket link finder in T4's `joltLinks.ts`.** Acceptable and needed: without it a file name with `[` or `]` writes a link T4's warning and marker cannot see, which would silently skip the Local-file warning. The regex alternatives (`\\.` versus `[^\]\\\n]`) are disjoint, so no catastrophic backtracking. Nit: the finder's `label` keeps the backslashes (`b \[x\]`); nothing displays it today.

## No test weakened

`git diff 48ab16bd HEAD` touches exactly one test file, `e2e-electron/t9-integrations.spec.ts`, one assertion (3 added lines, 1 removed). The old line required every `.assets/` path in the Shared root to be absent; it now ignores exactly the paths that `sharedFiles()` seeds (`Specs/Drive spec.assets/curve.png`) and still fails on any other new `.assets/` file. That is the Planner-approved ISSUES 71 change, and it is the only one. No test, fixture, fake, reference spec or `vitest.config.ts` was edited, skipped (`.skip`, `.only`, `fixme`) or loosened in Hrongar's commits.

## Earlier rules

- **T4 rule 6 (sidebar persistence):** the sidebar diff adds a menu item and an optional `integrations` hook; the per-device memory (`mem`, pinned, expanded) is not touched.
- **T1 package rules:** `pnpm test` includes `t1-package.test.ts`; green. The Agent's app id lives in `src/model/apps.ts`, the one allowed place, and the UI says only "Send to Collide".
- **T2 front matter:** broken by Frag insert, see must-fix 1. Otherwise `source` and `updated` are the only fields changed.

## Must-fix

1. **Insert from Frag writes into front matter that does not parse.** `insertFrag` calls `ws.editFrontMatter(..., updateFrontMatter(note, { source }))` without the `frontMatterBroken` check that `applyFrontMatterChanges` (Properties) uses to refuse. I ran it on a note whose block is `---` / `title: [unclosed` / `tags: : :` / `---`: the result is a new `---\nsource:\n  app: frag\n  ref: s1\n---` block prepended in front of the broken one (the file now starts with two front matter blocks), and the shots were already copied into `.assets/`. The Properties form refuses such a note ("Fix it in Raw YAML first") and T2 says the app never edits front matter it cannot read (YAML repair is Draft). Fix: in `insertFrag`, check `frontMatterBroken(t.bytes)` first and refuse with `FRONT_MATTER_REFUSAL` before copying any shot or touching the note (the other order would leave orphan shots), and also return the refusal from the edit callback as `applyFrontMatterChanges` does. Add a test (Lydia's `e2e` or a Vitest over `Integrations`): a note with broken front matter, Insert from Frag, the file is byte-identical, no `.assets/` file, a notice is shown.

## Should-fix

1. **`jolt.pick` shares the 10 s limit.** The real Agent's picker waits for a person, so a user who takes 12 s to choose a file gets "the Netting Agent did not answer" and the Agent's window stays open. Give `jolt-pick` its own limit (for example 5 minutes; still a limit, as the contract asks for a timeout on every call) and say which in row 70.
2. **Unbounded replies.** `request()` reads the whole body with `res.text()` and `JSON.parse`; the main process checks `clips` only as `z.array(z.unknown())`, so a host or Agent can make it allocate without limit and send arbitrary objects over IPC (the page's zod then rejects them, after the copy). Cap the body (for example 64 MB for clips and Frag sessions, 1 MB for the Agent) by reading with a byte count, and validate each listable clip with `hostClip` in main, as the file's own header comment says the schema is used for.
3. **A clip fetch in flight when the host goes away repopulates the list.** `askStatus` clears `clips.list` when `host` turns false but does not bump `fetchSeq`; an answer that arrives afterwards sets `list` again. `state().clips` and the section are gated on `status.host`, so nothing shows now, but the page then holds clip text while offline and shows it the moment the host returns, before the refresh. Bump `fetchSeq` in the same place.
4. **Frag insert with orphans.** If `editFrontMatter` refuses after the shots are copied (conflict, "Changed on disk"), the shots stay in `.assets/` with no embed. Order the work as: check, set `source`, then copy shots and insert the block, or delete the copied shots on refusal. (Must-fix 1 covers the broken-YAML case; this covers the rest.)
5. **`fragNoteBody` and a title with a line break.** `# <title>` is written from the host's `title`, which `fragSessionInfo` bounds only by length; a title with `\n` starts Markdown (or a front matter fence) on the next line. Replace line breaks by a space as `joltLink` does for names.
6. **Host status asks a full listing.** `hostUp` is `GET /files?scope=shared&path=` every 4 s, besides the libraries poll's own probe, and counts any answer but 401/403 as online (a 500 or a captive portal is "online"). Acceptable for Run 1; later, a cheap route and "2xx or 404" as online. Note it in row 70 (3).
7. **Row for `listClips`.** Add the Platform addition to ISSUES 70.

## Nits

1. The clip list re-decodes every image and recreates its thumbnail URL on each 10 s refresh while open, so thumbnails can flicker; compare ids and `createdAt` and keep the old list when equal.
2. `Platform.integrations.clips` is now unused by the app (only `listClips`); keep it for the contract's tests but it is the one dead path.
3. The Jolt link finder's label is not unescaped (see above).
4. `joltTarget` does not refuse a pick path that starts with `/`; `jolt://local//x` results. The Agent decides what it sends; a check in `joltPath` is cheap.

## Questions for Grant

1. Keep the Clipboard section collapsed by default (row 70 (1)), or expanded when a note is open as the contract's (A) said?
2. What limit should Jolt's picker have once the real Agent is there (should-fix 1)?
3. Keep the `Send ↗` label, or spell it out?
4. Confirm Pin, filters, New page and a drawn picker stay out of Run 1 (row 69).
