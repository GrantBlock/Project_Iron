# Designer run handoff (`designer/run`)

## Run session 1

- Start (UTC): 2026-12-10T07:02Z (1:02 AM Central) · Planner (Irileth), Opus 5.5. Started by the 1:00 AM scheduled wake.
- Push check: passed (merged `origin/ccr-3c35b6cb-5s8464` into `designer/run`: Opus 5.5 standard, placeholder keys, package plus thin shell layout).
- No new task after 11:17Z (4 h 15 min) or the first usage warning.
- Open questions use the (A) defaults in `RUN.md`.
- Finished 09:10Z (2026-12-10). Every board task Done; nothing Blocked; no usage warning, no limit stop.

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
| D09 | Handoff | Done | This file, `reports/ref-results.md`, `reports/screenshot-diff.md` (with notes for Grant), `TESTER-NOTES.md`, draft pull request |

### Final checks (on `designer/run`, 42d66ee)

- `pnpm ref`: prototype 74/74 · app 74/74 (chat 10, parts 18, phone 9, shell 12, versions 9, viewer 16).
- Vitest 429 (package 321, app 108) · Playwright e2e 20 · lint and build clean (one Turbopack tracing warning from the local file store).
- Screenshots: 14 pairs at 1440 × 860 and 400 × 800; 11 above 2%, listed with causes in `reports/screenshot-diff.md` (WebGL edge and grid anti-aliasing, Demo mode tag, Save / Download buttons, a chat scroll offset, the phone view-tools row). None functional.
- Tester reports per task: `reports/D01.md` to `reports/D08.md`. Manual checks for Grant: `TESTER-NOTES.md`.

### How the run went

- Every task went Coder (Hrongar) → Reviewer (Farengar) → Tester (Lydia), each a subagent on Opus 5.5; task branches `task/Dxx-*` squash-merged into `designer/run`. D06 and D07 ran in parallel with D02 and D04 in separate worktrees.
- D05 needed no separate build: D03 and D04 delivered it; Lydia tested it against its own specs.
- D08 was re-cut as `task/D08-versions-2` (cherry-picks onto the squashed D07) instead of a force-push.
- Reviewer fixes, by task: D01 upload size cap, serialized saves, loopback only + content-type check; D02 `pnpm ref` exit code; D04 GLB files could make the browser fetch outside URLs, browser shortcuts, load-error clear; D06 GLB download host allowlist (SSRF), key redaction; D07 removed a server-side fallback to another model (RUN.md sets Opus 5.5), 1 mm size floor; D08 exponential GLB node tree, checks on saved extras.

### New dependencies

| Package | Version | Approved by |
| --- | --- | --- |
| next, react, react-dom, tailwindcss, vitest, @playwright/test, eslint and tooling | pinned in `pnpm-lock.yaml` | Stack in RUN.md |
| `three`, `@types/three` | 0.187.0 | Planner for D04 (A), same version as Lite |
| `@anthropic-ai/sdk` | 1.19.0 | RUN.md (Anthropic TypeScript SDK) |
| `server-only` | 0.0.1 | Asked by the Reviewer in D01; **needs Grant** |

### Assumptions (A) for Grant

1. Reference target is the prototype's own frame model (`?project=frame`): the default palletizer render loads Three.js from unpkg.com, which the cloud blocks.
2. The sample frame design is the demo data while the host has no saved model.
3. Phone layout follows window width (≤ 760 px) only; the prototype also needs a coarse pointer.
4. Meshy: unverified client; GLB downloads only from `https://assets.meshy.ai` (and subdomains), no redirects; prompt cap 600 characters; refine sends `texture_prompt`.
5. Chat: Opus 5.5 at medium effort, 60 s timeout, 1 retry; no server-side fallback to another model (left as a Draft comment); design context capped at 8 KB.
6. A chat-made version does not become the current one (as in the prototype); hidden parts carry over between versions; the view shows no material colours.
7. Limits on files read: 100,000 mm per axis, 100,000 bodies per part, 100,000 nodes plus primitives per GLB.
8. Save is desktop only; Download leaves out hidden parts; STL is in mm and Y-up; GLB in metres.

### Next (for Grant)

1. Try it: `TESTER-NOTES.md` (`pnpm install`, `pnpm dev`, http://127.0.0.1:4300, Demo mode).
2. Real calls: allow `api.meshy.ai`, `assets.meshy.ai` and `docs.meshy.ai` in the Project_Iron environment, add real keys as secrets, then one Meshy call and one Claude call to verify `MeshyProvider` and the chat editor.
3. Follow-ups: reject GLB chunks after BIN (D04 review note); STL Z-up if wanted; chat context and rate limit before `/api/chat` goes into the website; move to the website's `/design` page.

### Pull request

`designer/run` → `development`, draft, for Grant.
