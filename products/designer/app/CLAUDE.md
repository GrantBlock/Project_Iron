# CLAUDE.md — Designer app (standalone shell)

Thin Next.js 16 (App Router, Turbopack) + TypeScript shell for the `@iron/designer` package, with Tailwind 4 and Playwright. Package manager: pnpm workspace rooted at `products/designer/`. The brief, board and rules are in `../RUN.md`; the reference is `../prototype/exports/P08-3d-viewer/index.html`. Next 16 APIs differ from older versions: check `node_modules/next/dist/docs/` before using one you are unsure of.

## Layout
- `../packages/designer/` — `@iron/designer`: the feature (React components and logic only). `src/index.ts` (`Designer`, `DesignerHost` and its types), `src/server.ts` (`@iron/designer/server`: server-side helpers such as `isPlaceholderKey`), `src/styles/tokens.css` (P08 tokens as `--bc-*`) and `designer.css` (tokens only). Its own `eslint/no-app-imports.js` rule and tests.
- `app/` — `layout.tsx` (Tailwind, then the package's tokens and styles), `page.tsx` (server: reads the keys into demo flags), `designer-page.tsx` (client: builds the local host, renders `<Designer host={...} />`), `api/models/[modelId]/versions/...` (route handlers for the local file store: POST only with `Content-Type: model/gltf-binary`, else 415; over 50 MB 413; `nosniff` on every response).
- `lib/` — `server-config.ts` (server only: `MESHY_API_KEY` / `ANTHROPIC_API_KEY` → `meshDemo` / `chatDemo`), `local-store.ts` (server only: GLB versions on disk under `.data/` or `DESIGNER_DATA_DIR`; ids checked, `glTF` magic checked, saves to one model serialized, GLBs written with `wx`), `read-body.ts` (request body as a stream, stopped past the 50 MB cap), `local-host.ts` (the browser `DesignerHost`: storage through the route handlers, user "Local user", placeholder providers until D06 / D07).
- `e2e/` — Playwright specs against `next start` on :4340. `.env.example` — the two key placeholders.
- `scripts/` — `ref.mjs` (`pnpm ref`), `ref-results.ts` (Playwright JSON → `../reports/ref-results.md`), `screenshot-diff.ts` (dependency-free PNG decoder and pixel diff → `../reports/screenshot-diff.md`, ported from Lite). Node tooling, not part of the app; the `.ts` files use erasable TypeScript only, because `ref.mjs` imports them directly.
- The test hook `window.__designer.state()` (`../reference/HOOK.md`) lives in the package (`src/test-hook.ts`): read-only, never throws, installed in the browser by `<Designer>` (layout effects, so `state()` is never a render behind) and removed on unmount. Each task fills its fields from the component's state (D02: honest empty values).

## Commands (from `products/designer/`, or the same names here for the app alone)
- `pnpm install` — the whole workspace
- `pnpm dev` — `next dev` on http://127.0.0.1:4300 (loopback only: the save endpoint is not reachable from the LAN)
- `pnpm test` — Vitest: the package (jsdom; includes the lint-rule test) and the app (`lib/`, `app/` and `scripts/` `*.test.ts`, Node)
- `pnpm lint` — ESLint flat config in each member (typescript-eslint, react-hooks; Next's plugin in the app)
- `pnpm build` — the package's `tsc --noEmit`, then `next build`
- `pnpm ref` — the reference specs (`../reference/specs`, unchanged) on the prototype, then on the app (`next build`, `next start` on 127.0.0.1 at a free port in Demo mode, `DESIGNER_TARGET_NAME=app`); writes `../reports/ref-results.md` (pass/total per file, the app's failing tests = the work list) and `../reports/screenshot-diff.md` (pairs above 2% listed, not failed). Never stops early; exit 1 unless every spec passes on the prototype (failed, skipped or no results). Options: `--no-build`, `--only=prototype|app` (writes `../reports/ref-results-<target>.md`, gitignored, instead of the committed report); other arguments go to `playwright test` (e.g. `--workers=4`, a spec file)
- `pnpm e2e` — `next build`, then Playwright (`--trace off`), server (`next start` on 127.0.0.1:4340) started by `webServer` with placeholder keys and a temporary data folder that `e2e/global-teardown.ts` removes. Uses `/opt/pw-browsers/chromium` when present; do not run `playwright install` in the cloud box

## Rules (from `../RUN.md`)
- The package never imports from `app/`: its lint rule `iron-designer/no-app-imports` fails on relative paths into `products/designer/app`, on `@iron/designer-app` and on `@/...`. Anything the package needs from the shell comes in through `DesignerHost`.
- The package never signs in, stores files or charges a wallet; the shell passes these in. The website will pass Vault, Clerk and the wallet.
- Keys only on the server: read `process.env` in server code (`lib/server-config.ts`, route handlers; server modules start with `import "server-only"`, stubbed in Vitest by `test/server-only.ts`), never in a client component; only the demo flags go to the browser. Real keys go in `.env.local` (gitignored), never in a committed file.
- No paid calls in tests or the night run. With a missing or placeholder key the app is in Demo mode (fake mesh provider, recorded Claude replies) and shows the "Demo mode" note; e2e forces the placeholders.
- No Cloudflare deploy yet. Styles use the tokens (`var(--bc-...)`), never hardcoded colors, fonts, spacing or radii. Pin exact dependency versions; commit `pnpm-lock.yaml`. Every task ships with tests; commit messages start with the task ID (`D01: ...`).
