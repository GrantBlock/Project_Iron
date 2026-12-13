# Distill — Run 1 Plan

Planner (Irileth), 2026-12-13 (start 13:34Z, Sunday 7:34 AM Central). Order of work and approvals inside the run. (A) = assumption. Brief: `SPEC.md` (draft v5, board T1–T16 approved by Grant 2026-12-12), `README.md`, design `products/netting/desktop/apps/distill/` ("Distill prototype v2").

## Order
T1 → T2 → T3 → T5 → T4 → T6 → T8 → T7 → T14 → T9 → T10 → T12 → T13 → T16 → T15.
Must: T1–T8, T14 (SPEC "Priority": all of them before any stretch task). Stretch: T9, T10, T12, T13, T16. T15 last. T11 is a later run (O14). Anything not reached rolls to the next session in this order (A: T5 before T4 because the editor is the core of the app and T4's e2e needs a note open; T8 before T7 because sync carries the data-safety rules; T14 after T8 because the sync pill shows T8's states).

## Lanes (Team A only)
`products/distill/**` (`app/`, run files, `tickets/`, `reports/`, `reviews/`). Read only: `products/collide/`, `products/hoard/`, `products/jolt/`, `products/frag/`, `products/shatter/`, `products/netting/` (including the design in `products/netting/desktop/apps/distill/`), `design/app-icons/Distill/`. The run never edits those (SPEC "Rules for every task").

## Design vs spec
The spec is the source of truth for scope; the design canvas is the source for layout and look. Design v2 shows more than Run 1 builds (notebooks with coloured sections, a slash menu, folder-as-database table/board views, canvas pages with free containers, templates, graph). Run 1 builds what the board says and takes the layout of screens 1, 2, 5, 6 and 7 and the shared chrome (left sidebar, tab bar, status bar, right panel); screen 4 only for the pen/ink block (T12); screens 3 and 8 are not built (ISSUES 4) (A).

## Reference first
Every UI task's specs run against the design screens first where the screen shows the feature, then against the app (`pnpm ref`, as Collide/Jolt). The design files have no state hook, so the harness reads their DOM through a shim in `app/reference/` (A); the design files are never edited. Where design and spec differ, the spec wins and the difference goes in `ISSUES.md`; the spec is not skipped.

## Dependencies approved by the Planner
Collide's list (`products/collide/app/package.json`) is allowed. New ones need a line here with a reason **before** they are installed. Pre-approved for the task named (A; MIT/ISC/Apache, no native code, Grant to confirm, ISSUES 6):
- T2: `yaml` (front-matter, keeps unknown keys and comments), `ulid` (ids).
- T5: CodeMirror 6 (`@codemirror/state`, `view`, `commands`, `language`, `lang-markdown`, `autocomplete`, `search`) and `@lezer/markdown` for the live-preview layer.
- T7: `minisearch` (in-memory full-text index, rebuilt from files).
- T8: `diff-match-patch` or `node-diff3` (three-way merge for the merge pre-fill), one of them, the Coder picks and records it.
- T12: `@excalidraw/excalidraw` (MIT; React 18) and `lz-string` (the Obsidian Excalidraw plugin's compressed JSON).
- 2026-12-13 (Planner, T2): `zod` `^4.6.7` is on Collide's list (`products/collide/app/package.json`), so no new approval; Lydia's extra T2 exports `updateFrontMatter`, `stampForSave`, `setBody` accepted (A).
Any other dependency: ask the Planner (a row in `ISSUES.md`), never install first.

## Branches
Task branches `distill/T<n>-<slug>` from `distill/run`, squash-merged back by the Planner; commit messages start with the task ID. One draft pull request `distill/run` → `development` at the end of each session's work. No agent merges into `development` or `main`; no force-push; no branch deleted.

## Models
Planner and Coder (Hrongar) Opus 5.5; Tester (Lydia) and Reviewer (Farengar) Sonnet (`docs/run-queue.md`).

## Never in this run
Real Claude Code CLI calls, Claude/OpenAI/any AI API calls (fakes only), Windows builds (T15 builds Linux only; the Windows installer is Grant's check), calls to Google, Apple or Microsoft services, real device names, tailnet names, IP addresses or secrets (fixtures invented), writing into `.obsidian/`, edits to `products/collide/` or `products/hoard/`.
