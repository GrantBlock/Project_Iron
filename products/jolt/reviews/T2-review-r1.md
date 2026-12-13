# T2 review, round 1

Reviewer: Farengar (Reviewer, Team A). Branch `jolt/T2-fakes` at c84bbb0 (tests 1474c48), diffed against `origin/jolt/run`.

## Results (run by me in `products/jolt/app`)

| Command | Result |
| --- | --- |
| `pnpm test` | 10 files, 116 tests passed |
| `pnpm lint` | clean |
| `pnpm build` | passed (tsc, Vite, `dist-electron/native.cjs`, `fakes.cjs`, shared `contract.cjs`) |
| `pnpm e2e --trace off` | 17 passed |
| `xvfb-run -a pnpm e2e:electron` | 9 passed |
| `pnpm ref --trace off` | 13 passed, 1 failed: the known prototype failure "the default theme is Aura with the flame accent" (ISSUES 5) |

## Checked and fine

- Ticket Build 1-5 and Acceptance: every endpoint of both tables answers and passes its schema (Lydia's contract tests); 400, 401, 409 and masked/blocked blob refusal covered; pill connected, unreachable within 5 s of the fake core stopping, back to connected; `netting` in `__jolt.state()` follows the pill.
- Lydia's files from 1474c48 (`test/contract/*`, `src/contract/schemas.test.ts`, `e2e/t2-status.spec.ts`, `e2e/global-setup.ts`, `e2e/fakes-control.ts`, `e2e-electron/t2-status.spec.ts`, `test/CONTRACT-TESTS.md`, `tsconfig.json`, `vitest.config.ts`, `playwright.config.ts`) are unchanged at HEAD. Hrongar edited only his own T1 unit tests (`Shell.test.tsx`, `native.test.ts`, `refState.test.ts`) to follow the new status bar text, bridge key and state field; no skips added.
- Lane: only `products/jolt/` changed. SPDX `AGPL-3.0-only` on every new source file. No secrets, tailnet names or IPs other than 127.0.0.1. Dependency: only `zod ^4.6.7`, already in Collide's and Shatter's package.json.
- Fakes never shipped: `build.files` has `!dist-electron/fakes.cjs`; `contract.cjs` (shared chunk) holds only zod and the schemas (no seed data or fake code); `main.cjs` loads the fakes only when `native.fakesEnabled(app.isPackaged, env)` (unit-tested, including a check of `package.json` and `main.cjs`). `__joltMain` still needs `!isPackaged && JOLT_E2E=1`; the fake controllers are added only with `JOLT_FAKES=1` too.
- IPC: `jolt:netting-status` goes through the same `trusted(event)` sender check as settings (tested with an untrusted sender); `forwardNetting` sends only to a window showing Jolt's own page and only `{ state, coreReachable }`; the preload exposes exactly those two methods and its `onStatus` returns an unsubscribe.
- SSE cleanup: the hub drops a client on `close`, `stop()` ends every stream and destroys open connections, the fake Agent destroys its core subscription and retry timer on stop; the client aborts its stream and clears both timers on `stop()`, and a `generation` counter ignores late answers.
- Agent client: poll every 2 s, 1.5 s per-call timeout (covers a body that never arrives), `fetch` and timers passed in, no Node or Electron import. Unreachable is reached in at most about 3.5 s, and at once when the event stream drops. Browser address accepts loopback http only.
- J2: while unreachable, Shared and Other devices are `data-offline`, `aria-disabled`, greyed with "offline", the location suffix reads "offline", This PC is untouched, the pill never reads connected. No lists exist yet (T3), so "last-known kept, never shown as current" cannot be exercised; T3 must carry it.
- Design tokens only in `shell.css`/`Shell.tsx` for the new UI.
- zod schemas match SPEC "Data model": Device, SourceApp, Item (`format`, `ownerApp`, `version` optional), Clip, PinnedClip, PickRequest, PickResult; `ClipSchema` has a refine so a masked or blocked clip never has `content`; the fake Agent refuses its blob (403 `clip_refused`) before any lookup.

## Required changes

1. **[Coder] Local file endpoints follow symlinks out of the root and into protected folders.** `localPath()` in `test/fakes/fakeAgent.ts` checks only the lexical path. I ran the built fake with `<root>/linkout` -> a folder outside the root and `<root>/linkssh` -> `<root>/.ssh`: `GET /v1/local/file` returned the outside file (200) and the `.ssh` file (200); `GET /v1/local/list` listed the outside folder; `POST /v1/local/write` through `linkout` created a file outside the root. SPEC "Files" says protected folders are never reachable, and the fake is the model for the real Agent. Resolve the real path (`realpath` of the path, or of its deepest existing ancestor for a write) and require it inside `realpath(localRoot)` and outside the real protected folders; also refuse a symlink as a rename or trash target outside the root.
2. **[Tester] Add contract tests for it.** In `test/contract/agent.contract.test.ts` (and the CONTRACT-TESTS.md row): a symlink inside the root that points outside it, and one that points at a protected folder, must give 403 on `local/file`, `local/list`, `local/write`, `local/rename` and `local/trash`, and must not appear in a listing as readable. (The current tests cover `..` and absolute out-of-root paths only.) Lydia's tests precede the fix, so these will fail until change 1.
3. **[Coder] ISSUES 8: replace the template literal with the plain id.** See the ruling below. After change 4 lands, write `EDITOR_APP = "collide"` in `src/contract/models.ts`, drop the explanatory comment there and the matching line in `app/CLAUDE.md`, and mark ISSUES 8 Resolved (never delete the row).
4. **[Tester] ISSUES 8: narrow the T1 check to user-visible strings.** In `src/t1-package.test.ts` ("T1 no Collide in the UI strings"), skip `src/contract/` (ids in the contract are not shown to the user), or better match only string literals and JSX text that are shown to the user. Keep the check on `src/shell/`, `src/ds/`, `src/main.tsx` and the rest. Update the header comment (line 19 already says "user-visible strings"). This edits an acceptance test, so it needs Grant's approval before Hrongar relies on it: the review cannot pass with the test and the contract disagreeing, so please get that approval from Irileth/Grant first (I recommend yes).

### Ruling on ISSUES 8

`` `col${"lide"}` `` evades the test's check rather than meeting its intent. The intent (header comment of the test, ticket T1, e2e "no visible Collide") is user-visible strings; an enum id the SPEC fixes (`SourceApp "collide"`, `ownerApp "collide"`) is not user-visible, and Lydia's own schema test already writes `"collide"`. Writing the id in disguise makes the code harder to read and search, and teaches the pattern of beating a check by construction. So yes: replace it with the plain literal `"collide"`, with Lydia narrowing her T1 check (changes 3 and 4). The same applies if the preload test `not.toMatch(/collide/i)` ever meets a bridge key; it does not today.

## Nits (not blocking)

1. `inside()` in `fakeAgent.ts` uses `r.startsWith("..")`, so a file or folder named `..a.txt` directly in the root is refused with 403 (I confirmed). Test `r === ".." || r.startsWith(".." + sep)`.
2. Protected-folder comparison is case-sensitive; Windows paths are not. Compare lower-cased on win32 when the real Agent is built (J9).
3. Agent client reconnect is a fixed 1 s with no growth. Against a dead Agent that is a stream attempt plus an extra status call every second, beside the 2 s poll. A capped exponential backoff (1, 2, 4, 8 s) for the stream, with the 2 s poll left as is, would keep the 5 s promise and cost less.
4. `refresh()` calls can overlap (poll plus stream-triggered) and a slow older answer can overwrite a newer one. Ignore an answer older than the latest started call.
5. The fake Agent answers CORS `*` and needs no token on `/v1/local/*` and `/v1/clips*`. Harmless for a loopback test fake, but SPEC says app to Agent is "with an app token" and any web page could read local files from a real Agent built this way. Raise for J9 (token or Origin check); not a T2 change.
6. `ClipSchema` forbids `content` on a masked or blocked clip but not `blobRef`; SPEC says the content is dropped before storage, so a masked image clip should not carry a blob either. Consider the same refine for `blobRef`, with a test.
7. `SourceApp` for `other-app` has no `processName` (SPEC: "plus processName for other-app", A). Say in ISSUES if it is deferred.
8. The placeholder lines "T3 lists the Shared folders here." show a ticket name to the user. Use plain text ("No folders yet.") until T3.
9. `color-mix(in srgb, var(--t4) 60%, transparent)` in `shell.css` has a literal 60%; use a token or opacity token if one exists.

## Verdict

`changes-requested`. Items 1-4 are required; the rest of T2 meets the ticket and passes all suites.

Farengar (Reviewer, Team A)
