# Designer: run brief (mesh viewer with chat editor, from the P08 prototype)

2026-12-09 · Planner (Irileth) with Grant. **Draft (not yet approved by Grant).** Grant asked for a plan for the agents to build a mesh viewer with a chat editor in Java and Next.js, using the P08 3D designer page design, with Sculta AI for mesh generation, as a 1:00 AM Central run. Open questions at the bottom; nothing runs until Grant answers them.

## Goal

A working web app, the P08 3D designer: a 3D view of a mesh with a chat panel beside it. You describe a part, the mesh provider generates it, and the chat edits it ("make it 200 mm wider", "hide the legs", "make an alternative in steel"). Each change is a new version in the version strip.

## The reference

- **`prototype/exports/P08-3d-viewer/index.html` is the reference**, copied from `GrantBlock/designengineering-ai`, `Builder v0.1/design/exports/P08-3d-viewer/` with `exports/shared/` at the same relative path. Spec: `Builder v0.1/design/specs/P08-3D-Designer-Spec.md` (Draft, not approved).
- **Tested against it**, the same way as the Collide and Lite runs: Lydia writes each acceptance spec from the prototype, it must pass on the prototype first, then it runs on the app. One read-only test hook in both: `window.__designer.state()` (current version, versions, selected part, hidden parts, view, display mode, active tab, chat messages, busy state).
- Screenshots at 1440 × 860 and 400 × 800; differences above 2% of pixels (A) are listed for Grant, not failed.

## Conflicts for Grant (flagged, not chosen)

1. **Java and D1.** D1 (stated 2026-11-09) hosts on Cloudflare Workers, which cannot run Java. A Java service needs a container host (Cloudflare Containers, Fly.io or similar). See the stack options below.
2. **Build order.** Design is an extension that ships after the MVP (stated 2026-11-12) and is step 12 in the Iron process (Draft). This run builds it as a standalone product like Lite, ahead of steps 1 to 6.
3. **Sculta AI.** No mesh provider by that name was found (searched 2026-12-09). Nearest names: Sculpty (a studio over Meshy, Tripo, Rodin; no public API found), SculptChat, Sculptor. Grant to give the link or account.
4. **Meshes and millimetres.** AI mesh generators make triangle meshes for look, not exact CAD. Scaling a whole mesh to a size works; changing one dimension of one feature ("hole 2 mm larger") does not. The P08 spec's own example is "make it 200 mm wider". See option C below.

## Stack options (Draft (not yet approved by Grant))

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

**Recommendation: B for this run.** It keeps D1 and D2, one language for Grant to service, and nothing in the viewer or chat editor needs Java. If Grant keeps Java, A works the same way with a Spring Boot service; it adds a container host and a second CI. C is the path for engineering parts with exact sizes; it can come after this run.

**Mesh provider recommendation** if Sculta is not available: **Meshy** first (documented REST API, text-to-3D, refine, remesh, GLB/STL/OBJ export), **Tripo** second (cheaper per generation). The adapter keeps the choice open.

## How the chat editor works (Draft)

- Claude (Sonnet 5.5 for chat edits (A); Opus 5.5 is the choice if quality falls short) gets the design's parts, sizes and versions and answers with tool calls:
  - `generate_mesh(prompt)` and `refine_mesh(version, prompt)`: call the mesh provider, start a job, add a version when done.
  - `transform(part, scale_xyz_mm | translate | rotate)`, `set_material(part, material)`, `set_visibility(part, shown)`: applied in the viewer, saved as a new version.
  - `ask_user(question)` when the request is unclear.
- Each request that changes the model makes a new version (Original, Alternative A, B, C), as in the prototype.
- The app's Anthropic and mesh provider keys live in the deployment's secrets, never in the repository. Tests use a fake provider and recorded Claude replies, so the night run needs no paid calls (A).

## Team, models and schedule (Draft)

Same roles and task loop as the Lite run (`../lite/RUN.md`, `../collide/SPEC.md`): Planner session on Opus 5.5 runs Coder (Hrongar, Fable 5.2 high effort) → Reviewer (Farengar, Opus 5.5) → Tester (Lydia, Sonnet 5.5) per task; Haiku 5.5 for file searches. One integration branch `designer/run`, cut from `development` with this brief; one draft pull request into `development`. No agent merges.

| Session | Time (Central) | Does |
| --- | --- | --- |
| 1 | 1:00 AM | Push check, then D01 onward |
| 2 | 6:00 AM (5 hours later, when the limit resets) (A) | Continues from `HANDOFF.md` until the board is done or usage reaches 75% |

How it starts: scheduled tasks cannot push to this repository (current-issues row 8), so the run starts as Run 4b did: a scheduled wake into this planning session at 1:00 AM, which starts the run session in the Project_Iron environment with the repository attached, then checks that it started.

## Task board (Draft)

| ID | Task | Acceptance check | Depends on |
| --- | --- | --- | --- |
| D01 | Scaffold `products/designer/app/`: Next.js + TypeScript, pnpm, Tailwind, ESLint, Vitest, Playwright, app `CLAUDE.md`. (Option A: plus `server/` with Spring Boot, Gradle, JUnit.) | `pnpm dev` shows an empty page; test, lint and e2e pass | — |
| D02 | Reference harness: prototype copy + `window.__designer.state()`; `pnpm ref` runs specs on prototype and app | Every spec passes on the prototype | D01 |
| D03 | Layout shell from P08: sidebar, 3D view with version strip, 380 px designer panel with header card and Chat / Parts / Details tabs; phone layout under 760 px; design tokens | Shell specs pass on both, desktop and phone | D02 |
| D04 | Viewer: Three.js GLB viewer, orbit, zoom, pan, arrow keys, Iso / Front / Top / Right with camera animation, Shaded / Wire, Fit, click to select a part | Viewer specs; app e2e renders a non-blank canvas | D03 |
| D05 | Parts and Details tabs: part list with body counts, eye to hide or show, size L × W × H in mm, material | Specs pass on both | D04 |
| D06 | Mesh provider adapter: interface, fake provider for tests, real provider (Grant's choice) behind a key; job status and polling; GLB stored | Unit tests on the fake; no real calls in CI | D01 |
| D07 | Chat editor: composer, thread, context label for the selected part, Claude tool calls from the list above, busy and error states | Chat specs with recorded replies; each edit adds a version | D05, D06 |
| D08 | Versions: version strip chips, switching versions, Save and Download (GLB, STL) | Specs pass; download is a valid GLB / STL | D07 |
| D09 | Handoff: `HANDOFF.md`, screenshot diff report, `TESTER-NOTES.md`, pull request description | Matches the final board | All attempted |

D01 to D05 and D09 are **must**; D06 to D08 run if usage remains. Out of scope: Vault, sign-in, wallet charges per change, project-chat embedding, manual modeling tools (stated 2026-11-11).

## Prices (checked 2026-12-09; confirm before buying)

| Item | Price | Note |
| --- | --- | --- |
| The night run | Counts against the Claude plan's usage, no extra charge on a subscription (A) | Stops at 75% (stated 2026-11-13) |
| Claude API for the app's chat editor | Sonnet 5.5 $2 / $10 per million input / output tokens; Opus 5.5 $4 / $20; Haiku 5.5 $0.10 / $0.50 | About $0.03 per chat edit on Sonnet 5.5 (A: 6,000 tokens in, 1,500 out) |
| Meshy | Pro plan $20 a month ($16 yearly), 1,000 credits; API needs Pro or higher; a mesh is 20 credits, texture 10 | About $0.40 per mesh on plan credits (A) |
| Tripo | $0.10 to $0.30 per generation through resellers; official price not found | |
| Rodin (Hyper3D) | $0.40 per generation on fal.ai | |
| Sculta AI | Not found | Grant to confirm |
| Hosting (B) | Cloudflare Workers paid $5 a month; R2 storage $0.015 per GB-month, no egress fee (A) | |
| Java host (A only) | About $5 to $20 a month for one small container (A) | Cloudflare Containers or Fly.io |
| PostgreSQL | Free tier to about $20 a month (A) | Host still open |

## Open questions for Grant

1. Sculta AI: link or account? If not found, Meshy (recommended) or Tripo?
2. Stack: A (Java back end), B (Next.js only, recommended) or C later?
3. Run it as a standalone product in `products/designer/` ahead of the MVP steps?
4. Tonight at 1:00 AM Central (2026-12-10), with session 2 at 6:00 AM?
5. Keys: the night run uses the fake provider and recorded replies only (A). Add a real mesh provider key and an Anthropic API key later, after the run?
