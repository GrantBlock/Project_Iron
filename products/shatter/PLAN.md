# Shatter — Run 1 Plan (Planner)

2026-12-11 04:05Z · Irileth (Planner). From `START.md` v9 and `RUN.md`.

## Order

T1 → T2 → T3 → T4 → T5 → T6 → T11 (core line, **must**), then T7 → T8 → T9 → T10 if usage remains. A must task that blocks does not stop the next independent one. If the run is short, stop after T6 and do T11.

| ID | Depends on | Level | Note |
| --- | --- | --- | --- |
| T1 | — | Must | Scaffold, icons, reference harness |
| T2 | T1 | Must | Sessions and Shatter files; host server skeleton (port 3600) |
| T3 | T1 | Must | Tailscale adapter |
| T4 | T2 | Must | Collide transfer over the host |
| T5 | T2 | Must | Right sidebar, Clipboard + Copies |
| T6 | T2, T5 | Must | Inbox, `shatter` command, summaries |
| T11 | T1–T6 | Must | Offline installer; Wine fix from Collide Run 4b |
| T7–T10 | T2 (T8 also T7; T9 T3; T10 T8, T9) | If usage remains | |

## Branches

`shatter/run` (integration, cut from `claude/wizardly-mccarthy-8aivw6`); one task branch per task, `shatter/T<n>-<slug>` (A), squash-merged into `shatter/run` by the Planner after Lydia passes. One draft pull request `shatter/run` → `development` at the end. No agent merges into `development` or `main`.

## Models

Planner, Tester (Lydia), Coder (Hrongar), Reviewer (Farengar): Opus 5.5 (RUN.md). Read-only searches: inside each agent.

## Dependencies approved

Collide's dependency list (`products/collide/app/package.json`) is approved for Shatter as is (RUN.md: same stack). Any other dependency needs a line here before it is added.

- `resedit` 2.0.3 (dev only, MIT, pure JavaScript; pulls `pe-library`) — T11 sets Shatter.exe's icon, name and version in an electron-builder `afterPack` step (`app/scripts/after-pack.cjs`) with `win.signAndEditExecutable: false`, so the Windows build needs no Wine. Approved by Grant 2026-12-11 (RUN.md Night 2). Draft (not yet approved by Grant): a `pnpm patch` of `app-builder-lib@25.1.8` (`app/patches/`) so the NSIS uninstaller is read out in JavaScript on Linux (no Wine), as Collide T51.

## Scope changes

- (none)
