# Designer run handoff (`designer/run`)

## Run session 1

- Start (UTC): 2026-12-10T07:02Z (1:02 AM Central) · Planner (Irileth), Opus 5.5. Started by the 1:00 AM scheduled wake.
- Push check: passed (merged `origin/ccr-3c35b6cb-5s8464` into `designer/run`: Opus 5.5 standard, placeholder keys, package plus thin shell layout).
- No new task after 11:17Z (4 h 15 min) or the first usage warning.
- Open questions use the (A) defaults in `RUN.md`.

### Board

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| D01 | Scaffold workspace, package + shell, lint rule, `DesignerHost` | Done | Vitest 81, e2e 4, lint and build clean; 2 review rounds (stream size cap, serialized saves, 127.0.0.1 + 415, GLB check, nosniff, server-only); new dep `server-only` 0.0.1 (needs Grant) |
| D02 | Reference harness | Done | Prototype hook (read-only) + 74 specs; `pnpm ref` prototype 74/74 (no flakes in 3 repeats), app 0/74 (work list: every spec waits for parts, D03–D05); screenshot diff; reference default `?project=frame` (A); 1 review round |
| D03 | Layout shell | Done | shell 12/12, phone 9/9 on both; app total 67/74 (7 need the D04 viewer); also part select, eye toggle, version switch, recorded Demo reply; sample frame design as demo data (A); phone layout by width only (A); Vitest 242, e2e 7; approved round 1 |
| D04 | Viewer | Done | Three.js 0.187.0 (approved by Planner (A), same as Lite); sample frame built from the prototype's geometry, GLB loading (no outside URLs); `pnpm ref` 74/74 both; Vitest 292, e2e 13; 2 review rounds (GLB uri fetch, browser shortcuts, load-error clear); follow-up: reject GLB chunks after BIN |
| D05 | Parts and Details tabs | Done | Built inside D03/D04 (part list, body counts, eye, sizes, material); parts 18/18 both; tester report `reports/D05.md` |
| D06 | Mesh provider adapter | Done | Fake (sample GLBs built in code) + MeshyProvider (unverified, GLB host allowlist `assets.meshy.ai` (A)); Vitest 174, e2e 5; 2 review rounds (SSRF guard, full GLB check, key redaction, download dedupe); no new deps |
| D07 | Chat editor | Done | `ChatClient`; recorded replies in Demo mode; Claude Opus 5.5 via `@anthropic-ai/sdk` 1.19.0 (server only; no fallback to another model); 6 tools validated; one new version per edit, drawn in the viewer; `pnpm ref` 74/74 both; Vitest 394, e2e 16; 2 review rounds + merge review |
| D08 | Versions | Done | Save through the host (local store), saved versions back on reload, Download GLB / STL (valid, loads in GLTFLoader); one part-name rule for GLB and viewer; untrusted GLB limits (A: 100,000 mm, 100,000 bodies, 100,000 objects); Vitest 429, e2e 20, `pnpm ref` 74/74 both; 2 review rounds (re-cut as `task/D08-versions-2`, no force-push) |
| D09 | Handoff | Not started | |
