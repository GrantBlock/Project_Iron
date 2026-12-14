# Hoard — Run 1 Plan

Planner (Irileth), 2026-12-14 (start 03:56Z, Sunday 2026-12-13 9:56 PM Central). Order of work and approvals inside the run. (A) = assumption. Brief: `SPEC.md` (spec + Run 1 Planner brief), `HANDOFF.md` (board H1–H10, answers OPEN-1…20), `README.md` (2026-12-12 decisions), design `design/screens/` (8 boards; renderable copy with `support.js` and fonts in `products/netting/desktop/apps/hoard/`, read only).

Runs **in parallel** with Distill Run 1 session 2 (Grant 2026-12-13). This run changes only `products/hoard/**` and `hoard/*` branches; shared `docs/*` files are append-only.

## Order
H1 → H2 → H3 → H4 → H5 → H7 → H6 → H8 → H9 → H11 → H12 → H13 → H10.
Must: H1–H8, H10. Stretch: H9, then the folded-in 2026-12-12 tasks H11–H13 (below), only when every Must task before them is Done. H10 starts no later than 7:00 AM Central so the run can finish by 9:00 AM (A); stretch tasks not started by then roll to the next run.

## Folding in the 2026-12-12 decisions (`README.md`) (A, Draft (not yet approved by Grant))
- **AI rule** (all AI through Netting core): folded into H6. Ask goes only to the fake Netting core. With no host reachable, Ask is **hidden** (README: "otherwise they are hidden"), not just disabled; Run 1 has no direct-Claude connection, so Ask never shows offline. Note stays.
- **Audio notes** → **H11** (Stretch): record audio into a Frag note (MediaRecorder), upload it through `/uploads`, `POST /transcribe` on the fake core, transcript shown on the note when `transcript.done` arrives. Offline: recording queues, transcription waits for the host.
- **Talk through** → **H12** (Stretch): Talk through screen for Netting core's voice agent, Push to talk and Call, switchable mid-session, against a fake V8 client (`products/netting/VOICE.md`: `/voice/sessions`, `/mode`). No real audio leaves the browser in tests; WebRTC is stubbed.
- **Distill inside Hoard** → **H13** (Stretch): a Hoard screen that mounts Distill's web build (Distill T13, not built yet) at `/hoard/distill/` from the Netting origin; Run 1 builds the mount, entry point and a fake Distill build for tests. OPEN-14 "tablets: same layout, scaled" needs a second look because Distill is the full app on iPad: Run 1 keeps phone layout scaled for Hoard's own screens and gives the Distill screen the full viewport (A, ISSUES 6).
- **Jolt J1–J12 and `.jolt` items:** folded into H5. `.jolt` (`application/vnd.netting.jolt+zip`) and `.zip` show in Files as openable folders when the fake lists their entries (A); preview of entries uses the normal previews. The "Jolt brief doesn't exist" dependency is gone; the contract follows Jolt `SPEC.md` names where they overlap.

## Stop time (Grant 2026-12-13 10:10 PM, `docs/agentic-dev-plan.md` 5b28856)
Parallel runs are for tonight only. Hoard stops starting tasks at **6:45 AM Central** (12:45Z) and by **7:00 AM** parks, pushes, updates `HANDOFF.md`, opens/updates the draft pull request `hoard/run` → `development` and adds its part to the window's sprint summary on issue #2. Nothing after 7:00 AM. This replaces the 8:30/9:00 AM times above; H10 starts by 5:45 AM Central (A).

## Lanes (Team A only)
`products/hoard/**`: `app/` (the PWA), `packages/netting-api`, `packages/netting-client` (see ISSUES 2), run files, `tickets/`, `reports/`, `reviews/`. Read only: `products/netting/`, `products/jolt/`, `products/frag/`, `products/shatter/`, `products/collide/`, `products/distill/`, `design/app-icons/Hoard/`.

## Reference first
UI tasks check the app against the design board for the screen (`design/screens/*.dc.html`), rendered at 402×874 from the read-only copy in `products/netting/desktop/apps/hoard/` (it has `support.js`). The design files are never edited. Where design and spec differ, the spec wins and the difference goes in `ISSUES.md`.

## Dependencies approved by the Planner
SPEC: React, Vite, zod, Vitest, Playwright and a PWA plugin. Pre-approved (A; MIT, no native code, Grant to confirm, ISSUES 5):
- H1: `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`, `@playwright/test`, `eslint` + `typescript-eslint`, `@types/*`. PWA: a hand-written service worker and manifest (no plugin) unless the Coder records a reason to use `vite-plugin-pwa`.
- H2: `zod`. The OpenAPI 3.1 document is hand-written YAML/JSON next to the zod schemas; no generator dependency.
- H3: QR decoding in tests uses the QR payload string directly; camera QR scanning uses the browser `BarcodeDetector` where present, with paste/typing of the code as the fallback (no QR library) (A).
- H5: PDF preview uses the browser's own viewer in a frame or Open/Download (no pdf.js) (A).
- H8: Markdown preview renderer: `marked` (MIT) with HTML escaped, or an in-house renderer; Coder picks and records it here.
  - 2026-12-14 (Coder, H5): **in-house** (`app/src/jolt/markdown.tsx`): it builds React elements, never an HTML string, so raw HTML is always text; no dependency added. H8 reuses it for the editor's Preview.
- 2026-12-14 (Planner, H1): `@eslint/js`, `@types/node` (lint config and Node types for the fake server).
Any other dependency: a row in `ISSUES.md` first.

## Later (not Run 1)
- 2026-12-14 (Coder, H5 review r1, Draft (not yet approved by Grant)): previews (PDF frame, "Open PDF", images) run as `blob:` URLs in the app's own origin. Real isolation is a separate preview origin (e.g. `preview.[netting-host]`) serving files with `Content-Security-Policy: sandbox`; until then the app only frames bytes that start `%PDF-` and only shows sniffed PNG/JPEG/GIF/WebP.

## Branches
Task branches `hoard/H<n>-<slug>` from `hoard/run`, squash-merged back by the Planner; commit messages start with the task ID. One draft pull request `hoard/run` → `development` at the end. No agent merges into `development` or `main`; no force-push; no branch deleted.

## Models
Planner and Coder (Hrongar) Opus 5.5; Tester (Lydia) and Reviewer (Farengar) Sonnet (`docs/run-queue.md`).

## Never in this run
Real Claude Code CLI or AI API calls (fakes only); requests to any host but the fake Netting origins in tests; Google, Apple or Microsoft SDKs; real device, tailnet or host names, IP addresses, keys or tokens (fixtures invented, placeholders `[netting-host]`, `[pc-1]`, `[phone-1]`); copying files from the proprietary designengineering.ai repo; Windows builds; edits outside `products/hoard/`.
