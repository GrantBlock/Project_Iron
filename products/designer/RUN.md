# Designer: run brief (mesh viewer with chat editor, from the P08 prototype)

2026-12-09 · Planner (Irileth) with Grant. **Approved by Grant 2026-12-09: Meshy for mesh generation, Next.js only (no Java), run at 1:00 AM Central on 2026-12-10, Opus.** Lines marked (A) are assumptions the run uses until Grant answers.

## Goal

A working web app, the P08 3D designer: a 3D view of a mesh with a chat panel beside it. You describe a part, the mesh provider generates it, and the chat edits it ("make it 200 mm wider", "hide the legs", "make an alternative in steel"). Each change is a new version in the version strip.

## The reference

- **`prototype/exports/P08-3d-viewer/index.html` is the reference**, copied from `GrantBlock/designengineering-ai`, `Builder v0.1/design/exports/P08-3d-viewer/` with `exports/shared/` at the same relative path. Spec: `Builder v0.1/design/specs/P08-3D-Designer-Spec.md` (Draft, not approved).
- **Tested against it**, the same way as the Collide and Lite runs: Lydia writes each acceptance spec from the prototype, it must pass on the prototype first, then it runs on the app. One read-only test hook in both: `window.__designer.state()` (current version, versions, selected part, hidden parts, view, display mode, active tab, chat messages, busy state).
- Screenshots at 1440 × 860 and 400 × 800; differences above 2% of pixels (A) are listed for Grant, not failed.

## Decided for this run (Grant 2026-12-09)

| Item | Decision |
| --- | --- |
| Stack | Option B below: Next.js + TypeScript only. No Java. Fits D1 (Cloudflare Workers) and D2 (Next.js). |
| Mesh generation | Meshy, behind a `MeshProvider` adapter. |
| Models | Opus 5.5 for the Planner session, the Coder (in place of Fable 5.2) and the Reviewer. Tester stays on Sonnet 5.5 (A). |
| Schedule | 1:00 AM Central, 2026-12-10. |
| Where it lives | `products/designer/`, a standalone product like Lite (A: Grant did not object to building it ahead of the MVP steps). |

Still open, the run uses the (A) default:
1. **Keys and network (A).** The night run uses a fake mesh provider and recorded Claude replies; no paid calls. The cloud environment cannot reach `docs.meshy.ai` or `api.meshy.ai`, so the real Meshy client is written from Meshy's public docs later, once Grant allows those hosts and adds a Meshy key (D06b, not tonight).
2. **Meshes and millimetres.** Meshy makes meshes for look, not exact CAD. Scaling a whole part works; one feature's size ("bore 10 mm") does not. **Sculta** (`Builder v0.1/sculta-install.md`, `designengineering-ai` branch `claude/quirky-brahmagupta-ur5vd7`) is a CAD engine for agents, not a mesh service: Claude writes a short script and Sculta builds a solid and exports GLB and STEP. Its brief says test only, nothing goes into DEAI yet, and it is GPL-3.0. Not in this run; option C below if Grant's test builds go well.

## Stack options (B chosen by Grant 2026-12-09)

| Layer | A. Grant's ask: Next.js + Java | B. Recommended: Next.js only (fits D1, D2) | C. Later, for real CAD: B plus a CAD worker |
| --- | --- | --- | --- |
| Front end | Next.js + TypeScript, Tailwind, shadcn/ui (stated stack); Three.js via React Three Fiber (D8 draft) | Same | Same |
| Back end | Java 21 + Spring Boot 3, on a container host | Next.js route handlers on Workers (OpenNext adapter) | Same, plus a Python worker (build123d on OpenCascade) |
| Chat editor | Anthropic Java SDK; Claude returns edit operations as tool calls | Anthropic TypeScript SDK; same tools | Same; Claude also writes CAD code that the worker runs |
| Mesh generation | Provider behind an adapter (`MeshProvider`: generate, refine, status, download) | Same | Mesh for concepts; CAD for parts with dimensions |
| Jobs (generation takes 30 s to a few minutes) | Spring scheduled poll or provider webhook | Trigger.dev (stated stack) or provider webhook | Same |
| Files | Cloudflare R2: GLB for the viewer, STL/OBJ/STEP for download | Same | Same, plus STEP from the CAD worker |
| Data | PostgreSQL + Prisma (stated stack): design, version, chat message, job | Same | Same |
| Languages Grant services | TypeScript and Java | TypeScript only | TypeScript and Python |

**Grant chose B (2026-12-09).** A is kept for the record. C is the path for engineering parts with exact sizes (Sculta or build123d as the CAD worker), after this run.

## How the chat editor works (Draft)

- Claude (Sonnet 5.5 for chat edits (A); Opus 5.5 is the choice if quality falls short) gets the design's parts, sizes and versions and answers with tool calls:
  - `generate_mesh(prompt)` and `refine_mesh(version, prompt)`: call the mesh provider, start a job, add a version when done.
  - `transform(part, scale_xyz_mm | translate | rotate)`, `set_material(part, material)`, `set_visibility(part, shown)`: applied in the viewer, saved as a new version.
  - `ask_user(question)` when the request is unclear.
- Each request that changes the model makes a new version (Original, Alternative A, B, C), as in the prototype.
- The app's Anthropic and mesh provider keys live in the deployment's secrets, never in the repository. Tests use a fake provider and recorded Claude replies, so the night run needs no paid calls (A).

## Team, models and schedule

Same roles and task loop as the Lite run (`../lite/RUN.md`, `../collide/SPEC.md`): Planner session on Opus 5.5 runs Coder (Hrongar, Opus 5.5 high effort, Grant 2026-12-09) → Reviewer (Farengar, Opus 5.5) → Tester (Lydia, Sonnet 5.5 (A)) per task; Haiku 5.5 for file searches. At most 2 review rounds; 2 failed Coder cycles → Blocked with a row in `ISSUES.md`. Write the start time in `HANDOFF.md`; commit and push after every task. From 4 h 15 min after the start, or at the first usage warning, start no new task: finish or park, update `HANDOFF.md`, push. One integration branch `designer/run`, cut from `development` with this brief; one draft pull request into `development`. No agent merges.

| Session | Time (Central) | Does |
| --- | --- | --- |
| 1 | 1:00 AM, 2026-12-10 | Push check, then D01 onward |
| 2 | 6:00 AM, 2026-12-10 (5 hours later, when the limit resets) (A) | Continues from `HANDOFF.md` until the board is done or usage reaches 75%, and stops by 7:00 AM (Grant's hours) (A) |

How it starts: scheduled tasks cannot push to this repository (current-issues row 8), so the run starts as Run 4b did: a scheduled wake into the planning session (`session_01EJCU4GMtboyVkH3GbC3kBU`) at 1:00 AM, which starts the run session in the Project_Iron environment on Opus 5.5 with the repository attached, then checks that it started. The integration branch `designer/run` is cut from the planning session branch `ccr-3c35b6cb-5s8464` (it holds `development`, this brief and the prototype copy).

## Task board (the run uses this board; Grant approved the run 2026-12-09)

| ID | Task | Acceptance check | Depends on |
| --- | --- | --- | --- |
| D01 | Scaffold `products/designer/app/`: Next.js + TypeScript, pnpm, Tailwind, ESLint, Vitest, Playwright, app `CLAUDE.md`. No Cloudflare deploy tonight. | `pnpm dev` shows an empty page; test, lint and e2e pass | — |
| D02 | Reference harness: prototype copy + `window.__designer.state()`; `pnpm ref` runs specs on prototype and app | Every spec passes on the prototype | D01 |
| D03 | Layout shell from P08: sidebar, 3D view with version strip, 380 px designer panel with header card and Chat / Parts / Details tabs; phone layout under 760 px; design tokens | Shell specs pass on both, desktop and phone | D02 |
| D04 | Viewer: Three.js GLB viewer, orbit, zoom, pan, arrow keys, Iso / Front / Top / Right with camera animation, Shaded / Wire, Fit, click to select a part | Viewer specs; app e2e renders a non-blank canvas | D03 |
| D05 | Parts and Details tabs: part list with body counts, eye to hide or show, size L × W × H in mm, material | Specs pass on both | D04 |
| D06 | Mesh provider adapter: `MeshProvider` interface (generate from text, refine, task status, download GLB), fake provider for tests that returns generated sample GLBs after a short delay, job status and polling in the UI; files kept on local disk (A; R2 later). A `MeshyProvider` file is a stub that throws "not configured" until D06b | Unit tests on the fake; no real calls in CI | D01 |
| D07 | Chat editor: composer, thread, context label for the selected part, Claude tool calls from the list above, busy and error states | Chat specs with recorded replies; each edit adds a version | D05, D06 |
| D08 | Versions: version strip chips, switching versions, Save and Download (GLB, STL) | Specs pass; download is a valid GLB / STL | D07 |
| D09 | Handoff: `HANDOFF.md`, screenshot diff report, `TESTER-NOTES.md`, pull request description | Matches the final board | All attempted |

D01 to D05 and D09 are **must**; D06 to D08 run if usage remains. **D06b (not tonight):** the real Meshy client from Meshy's API docs, once Grant allows `api.meshy.ai` and `docs.meshy.ai` in the environment and adds the key as a network secret. Out of scope: Vault, sign-in, wallet charges per change, project-chat embedding, manual modeling tools (stated 2026-11-11).

## Prices (checked 2026-12-09; confirm before buying)

| Item | Price | Note |
| --- | --- | --- |
| The night run | Counts against the Claude plan's usage, no extra charge on a subscription (A) | Stops at 75% (stated 2026-11-13) |
| Claude API for the app's chat editor | Sonnet 5.5 $2 / $10 per million input / output tokens; Opus 5.5 $4 / $20; Haiku 5.5 $0.10 / $0.50 | About $0.03 per chat edit on Sonnet 5.5 (A: 6,000 tokens in, 1,500 out) |
| Meshy | Pro plan $20 a month ($16 yearly), 1,000 credits; API needs Pro or higher; a mesh is 20 credits, texture 10 | About $0.40 per mesh on plan credits (A) |
| Tripo | $0.10 to $0.30 per generation through resellers; official price not found | |
| Rodin (Hyper3D) | $0.40 per generation on fal.ai | |
| Sculta | Free, open source (GPL-3.0); npm `sculta-3d` | Test only, not in this run |
| Hosting (B) | Cloudflare Workers paid $5 a month; R2 storage $0.015 per GB-month, no egress fee (A) | |
| Java host (A only) | About $5 to $20 a month for one small container (A) | Cloudflare Containers or Fly.io |
| PostgreSQL | Free tier to about $20 a month (A) | Host still open |

## Run session prompt

The 1:00 AM wake starts the run session with this prompt:

```
You are Irileth (Planner) running the Designer run. Read CLAUDE.md, agents/teams.md, products/designer/RUN.md, products/lite/RUN.md and products/collide/SPEC.md. First check you can push: create designer/run from origin/ccr-3c35b6cb-5s8464, push it, and stop at once if the push fails. Write the start time in products/designer/HANDOFF.md, then work the task board from D01 with the task loop, using subagents for Coder (Opus 5.5), Reviewer (Opus 5.5) and Tester (Sonnet 5.5). Commit and push after every task. Never merge into development or main. At the end, open one draft pull request from designer/run into development and post the night's report on issue #2 in the format in docs/morning-report.md.
```

## Open questions for Grant

1. Allow `api.meshy.ai` and `docs.meshy.ai` in the Project_Iron environment, and buy Meshy Pro ($20 a month) for the key, for D06b?
2. Tester on Sonnet 5.5, or Opus 5.5 too?
3. Anthropic API key for the app's chat editor: when, and which account?
