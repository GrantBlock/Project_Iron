# NT01 build report (Hrongar)

Branch `netting/NT01-scaffold`. Lydia's tests unchanged.

## Built
- pnpm workspace (`core`, `agent`, `app`), root `test` (`vitest run` with one project per package plus root `test/`) and `build` (`tsc --noEmit` per package, `vite build` for app). Node 22, TS, ESM. `pnpm-lock.yaml` committed. `.gitignore` for node_modules, dist, *.db.
- **core:** `createCore()` on Fastify 5, default host 127.0.0.1; `GET /api/v1/health`; `db.ts` on `node:sqlite` (`DatabaseSync`), `meta(key, value)` with `schema_version = 1` created at `<dataDir>/netting.db` on listen; `GET /__netting/state` only when `testHook: true`.
- **agent:** `createAgent()` bound to 127.0.0.1 only; `GET /api/v1/agent/status` checks `${coreUrl}/api/v1/health` with a 500 ms timeout.
- **app:** React 18 + Vite; `App.tsx` shell (`data-testid="netting-shell"`, top bar "Netting", empty taskbar); `electron/main.ts` with pure `createMainWindowOptions()` and Electron loaded only inside `startElectron()`.
- SPDX first line on every .ts/.tsx (config files included).

## Results
- `pnpm test`: 6 files, 12 tests passed.
- `pnpm build`: green.

## (A) items
- (A) Electron is not a dependency yet; `startElectron()` imports it dynamically. Added with NT13.
- (A) Core version string and Agent version `0.1.0`; Agent core-check timeout 500 ms; window 1280x800 (min 960x600).
- (A) zod is installed but not used yet (schemas arrive with `packages/netting-api`, NT02).
- (A) The `NETTING_TEST_HOOK=1` env switch from PLAN.md is not wired yet; the hook is the `testHook` option only (no CLI entry point in NT01).
- (A) `node:sqlite` prints an ExperimentalWarning on Node 22; harmless.
- (A) esbuild's postinstall script is skipped by pnpm 10 (binary comes from the optional platform package; build works).
