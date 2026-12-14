# Netting core — Run 1 Plan

Planner (Irileth), 2026-12-14 (start 11:27Z, Monday 2026-12-14 5:27 AM Central). Brief: `SPEC.md` (approved, defaults §9), `HANDOFF.md` (board NT01–NT16, Run setup), `VOICE.md` (V1–V9 for Run 1b). (A) = assumption; Grant 2026-12-13: the run uses the (A) defaults for every open question and records each in `ISSUES.md` and `HANDOFF.md` "For Grant".

**Tonight only** (Grant 2026-12-13, `docs/agentic-dev-plan.md`): runs in parallel with Distill Run 1 session 2 and Hoard Run 1 session 1, in the last window before the weekly reset. No new task after **6:45 AM Central**; parked, pushed and draft PR by **7:00 AM**. A later night's queue continues from `netting/run`.

## Order
Run 1a: NT01 → NT02 → NT03 → NT05 → NT04 → NT06 → NT09 → NT07 → NT10 → NT13 → NT15 → NT14 → NT08 → NT11 → NT12 → NT16.
Must: NT01–NT07, NT09, NT10, NT13–NT16. Stretch: NT08, NT11, NT12 (they move to the start of Run 1b if they don't finish). NT05 before NT04 because NT04's status events use the feed (A).
Run 1b: V1 → V2 → V3 → V5 → V4 → V8 → V6 → V7 → V9 (V5 has no dependency, V8 is needed by V4–V7's tests (A)).

## Loop (per task)
Lydia (Tester, Sonnet) writes the tests → Hrongar (Coder, Opus 5.5) builds → Farengar (Reviewer, Sonnet) reviews, two rounds at most → Lydia retests. Blocked after two failed Coder cycles. One branch per task (`netting/NT<nn>-<slug>`, `netting/V<n>-<slug>`), squash-merged into `netting/run`; commit and push after every task. Reports in `reports/`, reviews in `reviews/`.

## Folders this run may change
`products/netting/**`, `packages/netting-api/**`, `packages/netting-client/**`. Never another product's folder (Hoard's `products/hoard/packages/netting-api` draft is read and copied from, not edited). Shared `docs/*` only append-only lines.

## Planner lines (A)
- **Layout (A):** `products/netting/` is one pnpm workspace: `core/` (Node 22 + TS server), `agent/` (Node 22 + TS), `app/` (React + Vite browser build, Electron main in `app/electron/`). The root packages `packages/netting-api` and `packages/netting-client` join it as workspace members by relative path.
- **SQLite (N3, A):** Node's built-in `node:sqlite` (`DatabaseSync`): no native build step, works on Node 22.13+ and in the `.deb`. A thin `db` module wraps it so a later swap (e.g. better-sqlite3) is one file.
- **HTTP (A):** Fastify 5 for core and the Agent; zod schemas from `packages/netting-api` validate bodies on both sides.
- **Tests (A):** Vitest for unit, contract and integration; Playwright (pre-installed Chromium) for the app. Electron is not launched in the cloud: the smoke test checks the main process module and the browser build.
- **Test hook (A):** core and the Agent expose `/__netting/*` only when `NETTING_TEST_HOOK=1` and bound to loopback; the app exposes `window.__netting` in dev and test builds only.
- **Fakes (A):** `core/src/adapters/` holds interfaces and fakes for Headscale, OS metrics (CPU/GPU/RAM/disks), VNC server, websockify, AI service, credential store, clipboard; no real network, GPU, Windows or Boxx in the cloud.
- **Licences:** SPDX headers `AGPL-3.0-only` (core, app), `Apache-2.0` (agent, packages) (C17).

## Run 1b planner lines (A) — started 2026-12-14 ~10:30 AM Central (daytime run, Grant 2026-12-14)
- **Speech service (A):** Python 3 service in `products/netting/speech/` (FastAPI + uvicorn (A)), bound to loopback only; core is its only client (SPEC "process boundaries"). Parakeet (STT), Silero (VAD), Kokoro (TTS) and Pipecat (pipeline, WebRTC) sit behind adapter interfaces with fakes; pytest in the cloud; real models are downloaded at install (V1) and checked on the host (`TESTER-NOTES.md`). No model weights in the repo.
- **Core side (A):** TypeScript in `core/src/voice/`: proxies `GET /speech/status`, `POST /transcribe`, `GET /jobs/{id}`, `/voice/sessions*` to the speech service through a `speech` adapter (fake in tests); owns issue extraction and the Answers writer (V5), the talk-through agent state (V6) and saving the session as a Frag `.jolt` record (V7), using the NT06 store, NT08 sessions and NT09 router (`voice.extract-issues`, `voice.turn`).
- **No audio leaves the host:** an egress test asserts the speech service and core voice code make no outbound calls (VOICE "Rules").
- **Order:** V1 ∥ V5 → V2 → V3 → V4 → V8 → V6 → V7 → V9. Stop starting tasks at 8:30 PM Central; finish by 9:00 PM.
- **V6/V7 split (A, Planner 2026-12-14):** V6 keeps PendingWrites in memory and flushes them on `/end`; persisting them across a core restart belongs to V7 (resume after a dropped call).
