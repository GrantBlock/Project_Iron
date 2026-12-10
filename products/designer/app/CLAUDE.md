# CLAUDE.md — Designer app (standalone shell)

Thin Next.js 16 (App Router, Turbopack) + TypeScript shell for the `@iron/designer` package, with Tailwind 4 and Playwright. Package manager: pnpm workspace rooted at `products/designer/`. The brief, board and rules are in `../RUN.md`; the reference is `../prototype/exports/P08-3d-viewer/index.html`. Next 16 APIs differ from older versions: check `node_modules/next/dist/docs/` before using one you are unsure of.

## Layout
- `../packages/designer/` — `@iron/designer`: the feature (React components and logic only). `src/index.ts` (`Designer`, `DesignerHost` and its types), `src/server.ts` (`@iron/designer/server`: server-side helpers such as `isPlaceholderKey`, and the mesh providers), `src/mesh/` (D06: `FakeMeshProvider` with sample GLBs built from boxes in `samples.ts` / `glb.ts`; `MeshyProvider`, unverified until the first real call; `selectMeshProvider(env)`; `useMeshJob` and `MeshJobStatus`, not mounted until D07), `src/styles/tokens.css` (P08 tokens as `--bc-*`), `designer.css` and `mesh.css` (tokens only). Its own `eslint/no-app-imports.js` rule and tests; `test/no-network.ts` makes every real fetch fail in tests.
- `app/` — `layout.tsx` (Tailwind, then the package's tokens and styles), `page.tsx` (server: reads the keys into demo flags), `designer-page.tsx` (client: builds the local host, renders `<Designer host={...} />`), `api/models/[modelId]/versions/...` (route handlers for the local file store: POST only with `Content-Type: model/gltf-binary`, else 415; over 50 MB 413; `nosniff` on every response).
- `lib/` — `server-config.ts` (server only: `MESHY_API_KEY` / `ANTHROPIC_API_KEY` → `meshDemo` / `chatDemo`), `local-store.ts` (server only: GLB versions on disk under `.data/` or `DESIGNER_DATA_DIR`; ids checked, `glTF` magic checked, saves to one model serialized, GLBs written with `wx`), `read-body.ts` (request body as a stream, stopped past the 50 MB cap), `local-host.ts` (the browser `DesignerHost`: storage and mesh jobs through the route handlers, user "Local user", placeholder chat client until D07), `mesh.ts` (server only: one mesh provider per process from `selectMeshProvider(process.env)`, fake delay from `DESIGNER_FAKE_MESH_DELAY_MS`; finished GLBs kept under `<data dir>/mesh/`), `mesh-routes.ts` (JSON bodies: `application/json` only, else 415; over 16 KB 413; mesh errors to HTTP statuses), `committed-keys.test.ts` (no real-looking `msy_…` / `sk-ant-…` key in any tracked file).
- `app/api/mesh/` — `POST generate` `{prompt}` and `POST refine` `{taskId, prompt?}` → 202 `{taskId}`; `GET tasks/[taskId]` → status; `GET tasks/[taskId]/glb` → the GLB (409 while running). Ids checked (400), `nosniff` on every response.
- `e2e/` — Playwright specs against `next start` on :4340. `.env.example` — the two key placeholders.

## Commands (from `products/designer/`, or the same names here for the app alone)
- `pnpm install` — the whole workspace
- `pnpm dev` — `next dev` on http://127.0.0.1:4300 (loopback only: the save endpoint is not reachable from the LAN)
- `pnpm test` — Vitest: the package (jsdom; includes the lint-rule test) and the app (`lib/**/*.test.ts`, Node)
- `pnpm lint` — ESLint flat config in each member (typescript-eslint, react-hooks; Next's plugin in the app)
- `pnpm build` — the package's `tsc --noEmit`, then `next build`
- `pnpm e2e` — `next build`, then Playwright (`--trace off`), server (`next start` on 127.0.0.1:4340) started by `webServer` with placeholder keys and a temporary data folder that `e2e/global-teardown.ts` removes. Uses `/opt/pw-browsers/chromium` when present; do not run `playwright install` in the cloud box

## Rules (from `../RUN.md`)
- The package never imports from `app/`: its lint rule `iron-designer/no-app-imports` fails on relative paths into `products/designer/app`, on `@iron/designer-app` and on `@/...`. Anything the package needs from the shell comes in through `DesignerHost`.
- The package never signs in, stores files or charges a wallet; the shell passes these in. The website will pass Vault, Clerk and the wallet.
- Keys only on the server: read `process.env` in server code (`lib/server-config.ts`, route handlers; server modules start with `import "server-only"`, stubbed in Vitest by `test/server-only.ts`), never in a client component; only the demo flags go to the browser. Real keys go in `.env.local` (gitignored), never in a committed file.
- No paid calls in tests or the night run. With a missing or placeholder key the app is in Demo mode (fake mesh provider, recorded Claude replies) and shows the "Demo mode" note; e2e forces the placeholders.
- No Cloudflare deploy yet. Styles use the tokens (`var(--bc-...)`), never hardcoded colors, fonts, spacing or radii. Pin exact dependency versions; commit `pnpm-lock.yaml`. Every task ships with tests; commit messages start with the task ID (`D01: ...`).
