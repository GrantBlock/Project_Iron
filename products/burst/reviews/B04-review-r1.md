# B04 review r1 (Farengar)

**Verdict: CHANGES REQUESTED** (one rule break; everything else passes)

Checks run in `products/burst/app` (BURST_FAKE_PORT=4327 BURST_APP_PORT=1427): `pnpm test` 106 passed, `pnpm lint` clean, `pnpm build` ok, `pnpm e2e` 19 passed. Lydia's `e2e/b04-week.spec.ts` is unchanged since 0b4a006. SPDX headers present on all new source files. Lane: only `products/burst` changed.

## Must-fix
1. **The dev token ships in the packaged build.** The literal `test-token` is in the renderer bundle: `src/data/config.ts:8` (`DEV_TOKEN`) is not removed from `dist/assets/index-*.js`. `electron/main.cjs:115` also hard-codes `token: "test-token"` in the file that is packaged. At runtime a packaged app gets `netting: null` (`nettingOrigin(..., true)` returns null) and `import.meta.env.DEV` is false, so it is unreachable. The rule says the token is never in a packaged build, though, and the string is there. Fix:
   - In `config.ts`, inline the token inside the `src.env.dev` branch so Vite drops it from production builds, or take it from a `VITE_` env var that only the Playwright config sets.
   - In `main.cjs`, read the token from the dev-only env (for example `BURST_NETTING_TOKEN`) inside the `!app.isPackaged` path. Do not leave a literal in the file.
   - Add a build check (grep `dist` and `dist-electron` for `test-token`) to `pnpm build` or the tests.

## Nits
- `src/shell/shell.css:104` and `:105` have stray `#FFFFFF` (the failed rule falls back to `var(--text-on-signal, #FFFFFF)`). Use `var(--on-accent)` or a token.
- `src/shell/shell.css:72` has fallback hexes `#4C87C4` and `#FF3D1F` on `--st-steel` and `--st-signal`. `--steel-500` and `--signal-500` are not defined anywhere in the app, so the fallbacks are the values in use. These are the documented status colours (SPEC "Status colours" (A)), but they should be defined as named tokens in the `:root` blocks so the hex lives in one place.
- `src/data/blocks.ts` clips a block at local midnight, so a run that crosses midnight shows no continuation on the next day. Acceptable for B04, but note it for B05.
- On DST-change days, `minutes` is elapsed time while the grid has 24 equal rows. That is fine for the 4:44 row check, but blocks after the change are off by one hour of height.
- `main.cjs:115` passes the same token for any `BURST_NETTING_URL`. Fine for dev, and it goes away with must-fix 1.

## Checked and fine
- CSP (`src/native/ipc.ts`): `connect-src` is `'self'` plus one loopback http origin (localhost, 127.0.0.1, [::1]) in dev. It is `'self'` only when packaged. Non-loopback and https values are rejected, and tests cover this.
- IPC: the new `burst:config` handler checks `senderFrame` against `isAppUrl`. The preload adds only `config()`, nothing else is exposed, and `closeAll` removes the handler.
- zod: every client response goes through the model schemas.
- Central time and DST: `data/time.ts` uses Intl-based `localParts` and `zonedToUtc`. The DST e2e passes.
- Network: no calls beyond the configured origin.
- Tokens: the view and CSS use design tokens apart from the nits above. The accent hex is only in the token definitions and `store.ts` `ACCENT`, which B01 already had.
- Status looks match SPEC "Blocks": planned outline, running filled with a live edge, succeeded steel, failed signal, missed dashed, parked striped. The agent colour is on the left edge, there is a minimum block height, and overlapping blocks sit side by side.
