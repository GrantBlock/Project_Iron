# Designer: tester notes

2026-12-10 · Lydia (Tester), end of the Designer night run (D01–D09, branch `designer/run`). Lines marked (A) are assumptions from `RUN.md` until Grant answers.

## Run it locally (Grant)

1. In `products/designer`: `pnpm install` (Node and pnpm 10; the lockfile is committed).
2. `pnpm dev`. Open http://127.0.0.1:4300 (the dev server listens on 127.0.0.1 only).
3. With no keys the app runs in **Demo mode**: a small "Demo mode" tag in the top bar, fake meshes built in code and recorded chat replies. No paid calls, nothing leaves your computer.
4. Real keys later: copy `app/.env.example` to `app/.env.local` and replace `[Meshy API key]` and `[Anthropic API key]` with real keys. `.env.local` is gitignored; never commit it. Restart `pnpm dev`. The Demo mode tag goes away for each provider that has a real key.
5. Saved versions go to `app/.data/` (gitignored), or to the folder in `DESIGNER_DATA_DIR`. Delete the folder to start fresh.
6. The checks the agents ran: `pnpm test`, `pnpm lint`, `pnpm build`, `pnpm e2e`, `pnpm ref` (the reference specs on the prototype and the app, with the screenshot comparison). For `pnpm ref`, install `reference/` once with `pnpm install --ignore-workspace`.

## Manual checklist (Grant)

Note pass or fail and a screenshot for each.

1. **Layout, desktop** (a wide window, about 1440 × 860): sidebar, breadcrumb "Design / 3D designer / Palletizer frame", the 3D view with view tools, the right panel with Chat, Parts and Details, the version strip under the view.
2. **Layout, phone** (the browser's device view at 400 × 800; a real phone cannot reach the dev server, which listens on 127.0.0.1 only): one column, view tools above the model, versions, the chat box and the bottom tab bar.
3. **Viewer**: drag to orbit, Shift-drag to pan, scroll to zoom. ISO, Front, Top and Right snap the camera; Fit brings the framing back; Shaded and Wire switch the display; click a part to select it (it turns steel blue); the yaw/pitch readout follows.
4. **Parts**: the eye button hides and shows each part in the view; clicking a row selects the part. **Details**: sizes, material and body counts for the selected part.
5. **Chat in Demo mode**: "make it 200 mm wider", "hide the guard rails", "make an alternative in stainless steel". Each change that edits the model adds a new version chip (Alternative C, D, …) with its note and draws it in the view (an unclear request gets a question back, no version); open older versions and back.
6. **Save → reload**: open a new version, click Save (status "Saved"), reload the page; the saved version is still in the strip with the same size and parts.
7. **Download GLB and STL**: open the GLB in a viewer (Windows 3D Viewer, https://gltf-viewer.donmccurdy.com or Blender) and the STL in your slicer or CAD tool. Hidden parts are left out. Sizes are in mm. **The STL is Y-up (A)**: it keeps the viewer's axes (X length, Y height, Z width), so in Z-up tools it may lie on its side. Decide whether STL should be Z-up.

## What the agents could not check

- **Real Meshy and Claude calls.** No real keys and no paid calls in the night run (RUN.md). `MeshyProvider` is written from Meshy's public v2 Text to 3D docs and is **unverified** until the first real call; the cloud environment could not reach `api.meshy.ai` or `docs.meshy.ai`. The GLB download is only allowed from `assets.meshy.ai` (A): if Meshy serves GLBs from another host, the download is refused and the host list in `packages/designer/src/mesh/meshy.ts` needs Grant's approval to change. The Claude client (Opus 5.5, six tools) is tested only with recorded replies and mocks.
- **Windows.** All runs were on Linux (headless Chromium). Check the browser on Windows, and Download/open on Windows.
- **Real phone touch.** Phone layout was checked at 400 × 800 in Playwright with mouse events only; touch orbit, pinch zoom and the on-screen keyboard over the chat box are not tested.
- Look-only differences from the prototype: see `reports/screenshot-diff.md`, Notes for Grant (11 pairs above 2%, none functional).

## Known gaps / watch for

- Meshes are for look, not exact CAD: scaling a whole part works; one feature's size ("bore 10 mm") does not (RUN.md).
- `GLTFLoader` shows part names with underscores ("Roller_bed"); the GLB itself keeps the spaces.
- The STL header is empty (allowed by the format). No favicon (one console 404 for `/favicon.ico`).
- `next build` prints one Turbopack warning ("Dynamic filesystem access causes tracing of the whole project", from the local file store); the build passes.
- New dependency `server-only` 0.0.1 still needs Grant's approval (HANDOFF D01).

## Final counts (D09, 2026-12-10, head `5ebae85` + this report)

| Check | Result |
| --- | --- |
| `pnpm test` (Vitest) | 429 passed (package 321, app 108), 34 files |
| `pnpm lint` | clean (package and app) |
| `pnpm build` | passes (1 Turbopack warning, above) |
| `pnpm e2e` (Playwright) | 20/20 |
| `pnpm ref --workers=4` | prototype 74/74, app 74/74 |
| Screenshots | 14 pairs, 11 above 2% (listed for Grant, not failed) |

No code or tests were changed in D09.

Lydia (Tester)
