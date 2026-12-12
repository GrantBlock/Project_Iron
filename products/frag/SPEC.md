# Frag — Run 1 Spec

Planner (Irileth), 2026-12-12, from `START.md` (v8 + "Changes after v8" + "Changes on 2026-12-12") and `RUN.md`. Lines marked (A) are assumptions the run uses until Grant answers. **Draft (not yet approved by Grant):** everything not marked "Grant".

## Sources of truth (in order)
1. Grant's decisions: `START.md` changes blocks, `RUN.md` "Decided by Grant", `docs/agentic-dev-plan.md` Decided so far.
2. The prototype `design/prototype/index.html` (layout, wording, flows).
3. `START.md` sections A and B (defaults D1–D25 approved 2026-12-11; D1 replaced 2026-12-12).
4. The Collide design system (tokens read only from `../collide/design-system/styles.css`).

## What T1–T3 already give (Grant, 2026-12-11)
Collide shell renamed Frag; no left panel; Appearance and Settings in the top bar; chat in the right panel (collapses to the Frag mark in a circle); Take shot and the always-on-top Frag circle (screen snapshot to `<user data>/Local/captures/`); sessions are header tabs, each with its own shots, photos and chat; the chat sees the shown item. These replace START.md's original T1–T3 order; the parts of START.md T1–T3 not yet built (Local/Shared stores and host sync, Host API, retention) move into T6, T7, T8 and T9 (A).

## Engine (D1, Grant 2026-12-12)
- All AI goes through **Netting core**. With no Netting host reachable, Frag calls **Claude directly** only if this device is connected to Claude; otherwise **AI actions are hidden** (no Send, no Ask; the message box says why).
- Route order (A): 1) Netting core at Settings `nettingHost` `[netting-host]` (empty by default, so unreachable): `GET /v1/health`, then Draft (not yet approved by Grant) `POST /v1/ai/run { action: "frag.ask", input: { prompt, images[] }, stream: true }` → streamed text. Run 1 builds it as a stub with a fake server in tests. 2) Direct Claude through the Claude Code CLI: found on PATH or at Settings `claudePath`, and signed in (`claude auth status` reports a login (A)). Call: `claude -p --output-format json` with the prompt on stdin, the image as a file path inside Frag's capture folder, read-only tools only, working directory the capture folder, 60 s timeout.
- States shown in the status bar and the chat: `Engine: Netting core`, `Engine: Claude (this PC)`, `AI off: no Netting host, and this PC is not connected to Claude`, plus answer errors: CLI missing, signed out, over limit, timeout, host error (improvement 6).
- Tests never run a real `claude`: a fake `claude` script (env `FRAG_CLAUDE_BIN`, ignored by a packaged app) returns recorded JSON per character, subject and error state.

## Answer shape (improvement 4, R9)
The engine is asked for JSON `{ "answer": string, "seen": string[], "assumed": string[] }`; the panel shows the answer (Markdown, ≤ 3 sentences by default) and a Seen / Assumed list. Non-JSON text is shown as the answer with empty lists (A).

## Packs (D-A6, D-A11, D10, D11, D24, D25)
`products/frag/packs/<id>/pack.json` `{ id, name, animal?, motto?, personality?, subjects[], tools[], enabled, scope }` plus `icon.svg`. `frag` (standard, no character layer, default icon, first), `thud` (enabled, `[placeholder]` personality until Grant adds `Agent_Profile_Setup.md`), `batter` and `quiver` (`enabled: false`). Subjects: General, CAD, PLC/automation, Windows/software, Documents. Prompt order: shared rules → character (skipped for Frag) → subject → context → question.

## Local and Shared (D15–D22, D-A10)
- `packages/scope/`: a store with `scope: "local" | "shared"` on every item, Local folder `<save location>/Frag/Local/`, Shared on the host `<save location>/Frag/Shared/`; host server on port 3700 (Frag host mode), Connected PCs sync, keep a read cache, queue changes while the host is away ("waiting for host").
- Threads and shots Local by default; packs Shared; Settings always Local. Share asks once per thread whether to include shots (default text only, D18).
- Docs: `docs/LOCAL-SHARED.md` (improvement 8).

## Hosts (D2, D14, D-A12, T8)
`packages/frag/` holds the panel, prompt builder, engine adapter client and packs; the Frag app, Collide and Shatter mount it through the Host API (`apiVersion "1.0"`). Shatter mounts the panel as parts (header; chat history newest at the bottom; message box fixed at the bottom) under its Clipboard and Copies. Hosts capture with `webContents.capturePage` (their own viewing area only); the standalone Frag's Take shot keeps the screen snapshot (Grant 2026-12-11).

## Task loop
For each ticket: Lydia (Tester, Sonnet) writes the acceptance tests first on the task branch (`e2e/`, `e2e-electron/`, and unit tests of the contract); Hrongar (Coder, Opus 5.5) builds until they pass with lint and build clean, never editing Lydia's tests (a test conflict goes to `ISSUES.md` for Lydia); Farengar (Reviewer, Sonnet) reviews against the ticket, this spec, the design system and the rules; one fix round (two at most); Lydia retests. The Planner squash-merges the task branch into `frag/run`, updates `PROGRESS.md` and `HANDOFF.md`, and pushes. Two failed Coder cycles → Blocked, with a row in `ISSUES.md`.

## Never
Real Claude Code CLI calls, Windows builds, new services, keys or paid plans, new dependencies without a line in `PLAN.md`, edits to `../collide/` or `../shatter/` outside T8's Frag adapter files, edits to `design/`.
