# Test contract

## NT01 (Lydia, tests first; Hrongar implements, never edits these tests)

- **Workspace:** `products/netting/pnpm-workspace.yaml` lists `core`, `agent`, `app`. Root `package.json` has script `test` (`vitest run` across all packages); `build`, `lint` optional. Node 22, TypeScript, ESM. Test deps: vitest, jsdom, @testing-library/react.
- **core:** `core/src/server.ts` exports `createCore(opts: { dataDir: string; host?: string; port?: number; testHook?: boolean })` returning `{ app, listen(): Promise<{ url: string }>, close(): Promise<void> }` (Fastify 5).
  - `GET /api/v1/health` -> 200 JSON `{ ok: true, version: string, uptimeS: number }`.
  - `core/src/db.ts` exports `openDb(file)` (`node:sqlite`, returns a `DatabaseSync`). Starting core creates `<dataDir>/netting.db` with table `meta` (`key`, `value`) holding `schema_version`.
  - `GET /__netting/state` -> 200 only when `testHook: true`, else 404.
- **agent:** `agent/src/server.ts` exports `createAgent(opts: { port?: number; coreUrl: string })` returning `{ app, listen(): Promise<{ url: string }>, close() }`. `GET /api/v1/agent/status` -> `{ ok: true, version, core: "unknown" | "reachable" | "unreachable" }`. Binds 127.0.0.1 only; `listen().url` starts with `http://127.0.0.1:`.
- **app:** React + Vite. `app/src/App.tsx` default-exports a component rendering `data-testid="netting-shell"`. `app/electron/main.ts` exports pure `createMainWindowOptions()` returning an object with `title: "Netting"` (no top-level Electron import needed by the test).
- **SPDX:** first line of every `.ts`/`.tsx` under `core/` and `app/` is `// SPDX-License-Identifier: AGPL-3.0-only`; under `agent/` `// SPDX-License-Identifier: Apache-2.0` (node_modules, dist skipped; tests included).
