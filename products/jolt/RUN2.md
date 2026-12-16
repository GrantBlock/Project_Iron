# Jolt — Run 2 (`jolt/run2`)

Planner (Irileth), Wed 2026-12-16, start 07:47Z (1:47 AM Central). Approved by Grant 2026-12-15 ("Approve Jolt Run 2", `docs/run-queue.md`). (A) = assumption the run uses until Grant answers (listed under For Grant in `HANDOFF.md`).

## Scope (Grant 2026-12-15)

1. Rework T8's separate Picker and Save picker windows into the full-app flow of prototype v2 (`README.md` "Open from another app", prototype screen 3).
2. The Save variant ("Save to Jolt", used by Collide save snip and Shatter pin) opens the full app with a **Save here** bar.
3. Keep `@netting/jolt-client` and the reference test host working against the new flow.
4. Bring the build in line with the other prototype v2 screens listed in `README.md` where they differ: Clipboard sections, conflict window, offline switch.
5. Jolt's open follow-ups in `ISSUES.md` / tickets (T12 demo folder).

## Rules

- Task loop per task: Lydia (Tester, Sonnet) writes tests first → Hrongar (Coder, Opus 5.5) builds → Farengar (Reviewer, Sonnet) reviews (at most 2 rounds) → Lydia retests.
- One task branch each, `jolt/R2-<n>-<slug>`, from `jolt/run2`; squash-merged into `jolt/run2` by the Planner. Commit and push after every task.
- No real Claude Code CLI calls, no Windows builds; Electron tests run under `xvfb-run -a`. Playwright with `--trace off`.
- Stay in `products/jolt/`; `docs/*` append-only. Prototype and design files are read only. Public repository: synthetic names only (`pc-1`…, `[netting-host]`), no IPs, domains or keys.
- Never merge into `development` or `main`, never force-push. Agents run 9:00 PM – 9:00 AM Central: no new task after 8:30 AM; at a usage limit, park and push.

## Board (Musts first)

| # | Task | Level | Branch | Result |
| --- | --- | --- | --- | --- |
| R2-1 | Reference harness on prototype v2 | Must | `jolt/R2-1-ref-v2` || Done: app 50/50, prototype only ISSUES 5/13 after R2-2; review 1 round |
| R2-2 | Open from another app: request tab, orange bar, dimmed files, Open in <host>, Cancel; picker window retired | Must | `jolt/R2-2-open-in` || Done: client 34, Vitest 770, t8 21/21, Electron 50; review 1 round (sources for files, failed cancel); ISSUES 30 |
| R2-3 | Save to Jolt: full app with a Save here bar; Save picker window retired | Must | `jolt/R2-3-save-here` || Done: Vitest 815, t8 34/34, Electron 57; picker window removed; review PASS + hardening; ISSUES 32 |
| R2-4 | T12: demo installer gets its own "Jolt Demo" user-data folder | Must | `jolt/R2-4-demo-folder` || Done: Vitest 756, Electron 48, Linux demo writes `Jolt Demo`; review 1 round; ISSUES 28 |
| R2-5 | Clipboard sections per prototype v2 | Should | `jolt/R2-5-clip-sections` || Done: Vitest 818, Electron 58; review 1 round; ISSUES 33 |
| R2-6 | Conflict window per prototype v2 | Should | `jolt/R2-6-conflict-v2` || Done: e2e/ref pass on both projects; review PASS; ISSUES 29 |
| R2-7 | Netting offline switch (demo builds) | Should | `jolt/R2-7-offline-switch` || Done: Vitest 783, Electron 51, R2-7 e2e 8/8; review PASS |
| R2-8 | Handoff: HANDOFF, PROGRESS, ISSUES, TESTER-NOTES, draft PR, sprint summaries | Must | (on `jolt/run2`) || Done: final suites below; draft PR; sprint summary |

Order: R2-1 → R2-2 → R2-3 → R2-4 → R2-5 → R2-6 → R2-7 → R2-8. Not reached tonight rolls to the next night in this order.

## Acceptance checks

### R2-1 Reference harness on prototype v2 (Must)
- `pnpm ref` runs every existing spec on prototype v2 (`design/prototype/index.html`, 2026-12-15) and on the app; the shim (`reference/proto-shim*.js`) is updated where v2 changed its DOM, never the specs' intent.
- The known prototype failures are re-checked on v2 (ISSUES 5 theme, ISSUES 13 History marker): each is either still failing for the same reason (noted) or passing now (ISSUES row updated).
- T8's picker-window reference spec is replaced in R2-2, not here; until then it may be marked as the one expected prototype difference (v2 has no picker window).

### R2-2 Open from another app (Must)
- A `pick` request (`@netting/jolt-client` `pick`, unchanged API) opens or focuses the main Jolt window and opens a **new folder tab** at the request's start folder: `PickRequest.start` (optional, new, a Shared path or `<pc>:/…`) (A), else Shared root.
- An **orange request bar** (`req-bar`) above the columns names the host ("Opened from <Host>"), what it accepts ("Accepts: …") and "select one, then Open in <Host>"; it shows the selection's name, or "<Host> can't open this type".
- In that tab, files the host does not accept are **dimmed** (list rows and grid tiles, `data-accepted="false"`), still selectable; folders are never dimmed and still open.
- **Open in <Host>** sits in the bar and at the foot of Open (replacing "Open in Collide to edit" while the request tab is active); both are enabled only for one selected accepted file. It returns the same `PickResult` as T8 (item + `localPath` temp copy) and closes the tab.
- **Cancel** in the bar closes the tab and returns `cancelled`; closing the tab with ✕ does the same; a request closed by the host (`jolt.pick.closed`) closes its tab.
- Clips (A): while a request tab is active and the request lists the `clipboard` source, a selected clean clip in the Clipboard column gets Open in <Host> when its type is accepted; a stub never does.
- Several requests (A): one tab per request, each with its own bar; switching tabs switches the bar. No Open in <Host> anywhere without an open request (A).
- No picker `BrowserWindow` is opened any more (`?picker=` page removed or unreachable); the registration approval prompt and grants are unchanged.
- `@netting/jolt-client` tests and `test/reference-host/` pass against the new flow; T8 e2e and Electron picker specs change to the full-app flow (Grant-approved change, `tickets/T13.md`), and the reference spec checks screen 3 on prototype v2 and the app.

### R2-3 Save to Jolt with a Save here bar (Must)
- A `save` request opens a new tab (Shared `/Inbox` by default, or `start`) with the orange bar: "Save from <Host>", a name field prefilled with the request's name, **Save here** and Cancel.
- Save here writes into the tab's current folder (Shared or a This PC folder; not Other devices, not inside a .jolt/.zip, not while that side is offline: disabled with a reason); returns the new Item like T8; a taken name gets ` (2)`; unsafe names disable Save here (T8 `safeFileName`).
- Cancel / ✕ returns `cancelled`. The Save picker window is not opened any more.
- Grants and the J8 rule unchanged (host content is not a J8 path, ISSUES 21).

### R2-4 Demo user-data folder (Must, `tickets/T12.md`)
- The demo flavour's appId and user-data folder are "Jolt Demo"; the real build's are unchanged ("Jolt").
- Unit tests prove the demo config and the main-process path choice; the Linux unpacked demo build starts and writes its settings under a `Jolt Demo` folder (checked once, output deleted).

### R2-5 Clipboard sections (Should)
- Sections as prototype v2: **Pinned · on Netting · N**, **This PC · N** (Clear moves to this section's header and clears this PC's history only), **Other PCs · N** with Pull; ` · offline` on Pinned and Other PCs while Netting is unreachable; empty texts "No pinned clips.", "Nothing copied on this PC.", "Nothing from other PCs."
- Filters All/Text/Images/Code and the **All PCs** select as in v2; blocked stubs keep their striped stub and Delete only; the footer note states the limits from Settings ("Each PC keeps its last N clips …").
- Existing T6/T7 behaviour (Copy, Pin with label, Save to Shared, Pull) unchanged; tests renamed where a section name changes.

### R2-6 Conflict window (Should)
- Title "<name> changed on two PCs", line "Both versions were saved since this PC last synced. Choose how to keep them."; two version columns each headed by PC and time (This PC first).
- Plain file: Save as a copy / Merge / Overwrite (primary), note "Overwrite sends the other version to Trash." `.jolt`: Cancel / Merge / Update (primary), note as v2. Behaviour unchanged from T3/T9b.

### R2-7 Netting offline switch (Should)
- (A) The prototype's "Netting offline" switch is a demo control: the app shows it only in demo builds (`?demo=1`) and in the browser build with fakes; turning it on stops the fake core (Agent stays), so the app shows the real J2 offline state; off brings it back. The normal app never shows it.
- Status text while offline: "Netting unreachable · This PC and its clips still work".

### R2-8 Handoff (Must)
- `HANDOFF.md` stop note and For Grant list (local Windows tests of Jolt), `PROGRESS.md`, `ISSUES.md`, `TESTER-NOTES.md`; one draft PR `jolt/run2` → `development`; one sprint summary per 5-hour window on issue #2 (`docs/morning-report.md` format).

## Run log

- 07:45Z: `jolt/run2` cut from `origin/development` (88f3ae9 at merge time) + `origin/claude/epic-ride-cccqra` + `origin/claude/wizardly-mccarthy-8aivw6` (fast-forward); push check passed.
- 08:47Z–10:20Z: R2-1, R2-4, R2-6, R2-2 squash-merged (tests first, build, review, retest each). R2-2 and R2-7 conflicted in `Shell.tsx`; the Planner kept both sides (tsc, lint, Vitest 797 clean).
- 10:20Z–10:50Z: R2-7, R2-3, R2-5 squash-merged.
- Final suites (Lydia, alone on the ports): format 123 + tsc, clip-filter 385, client 35 + tsc, app Vitest 818, lint/build clean, e2e 284/284 (second run; first run stopped at one t4 drag-move flake, ISSUES 34), ref 120 + the 2 known prototype failures (ISSUES 5, 13), Electron 58.
