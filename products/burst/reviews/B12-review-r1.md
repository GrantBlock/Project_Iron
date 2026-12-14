<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B12 review r1 (Farengar)

Range `e64a841..4656180`, branch `burst/B12-handoff`. Checked against `tickets/B12.md`, SPEC A11-A13, `agents/reviewer.md`. Ran `pnpm test`: 28 files, 282 tests pass. Did not run build or e2e (Lydia is running them).

## Verdict: CHANGES REQUESTED

## Must-fix

1. **`file:` check in the webRequest filter fails on Windows and can blank the packaged app.** `app/electron/main.cjs`, `allowedRequest`, the `u.protocol === "file:"` branch (about line 133). It uses `path.resolve(decodeURIComponent(u.pathname))`. For `file:///C:/Users/a/app/dist/index.html` the pathname is `/C:/Users/...`, and `path.win32.resolve` returns `\C:\Users\a\app\dist\index.html`, which does not start with `DIST + path.sep`. I confirmed this in Node with `path.win32`. `serveDist` loads every page and asset with `net.fetch(pathToFileURL(file))` on the default session, and the browser-side e2e proves that `net.fetch` goes through this filter (the 192.0.2.1 probe is cancelled). So on Windows (Grant's target, see TESTER-NOTES) the filter would cancel `burst://` content with ERR_BLOCKED_BY_CLIENT. Linux e2e cannot show it. Fix: `fileURLToPath(u)` from `node:url`, then compare with `path.resolve`. On `win32`, compare case-insensitively, since the drive letter case may differ between `__dirname` and the URL. Better still, share one containment helper with `distFile` and unit-test it with `path.win32`. As it stands, A12 on Windows is untested and probably broken.

## Checked and fine

- **Filter coverage.** `onBeforeRequest` fires on every redirect hop, so a redirect from the Netting origin or dev server to a foreign host is cancelled at the hop. `burst://`, `data:`, `blob:` and `devtools:` are allowed. ws and wss are mapped to http and https before the origin compare, so `ws://<netting>/` works and other ws hosts do not. In a packaged build `startUrl === APP_URL` and `NETTING` is null, so no http(s) is allowed. The dev-server origin is allowed only when `startUrl !== APP_URL`. `NETTING` is read at request time, so the e2e fake's late-bound origin is honoured. The filter is installed before `protocol.handle` and `createMainWindow`.
- **Switches.** All are appended before `ready`. `disable-features` is set once, with no later overwrite (grep). Nothing is Windows-specific. `setSpellCheckerEnabled?.` is guarded.
- **Test-only code in the packaged build.** `netLog` and `globalThis.__burstNet` exist only when `!app.isPackaged && BURST_E2E === "1"`. The fake and `seed.ts` are not imported by `src/` or `electron/`, and the page cannot reach `/__test/*` in a packaged build. Seed control exists only on the fake (`fake/server.ts`, next to the other `__test` routes). `/__test/reset` clears the seeded runs through `freshState`.
- **Seed.** Validation covers count, a real date and Monday. Starts land at 00:30-22:29 local plus at most 30 min, so nothing crosses midnight. Numbering continues on a second call. The fixed UTC-6 offset is documented as (A).
- **No dev token in dist.** The `check-no-dev-token` step is unchanged. B12 adds no literal token to `src/` or `electron/`.
- **SPDX and lane.** All new files carry SPDX. Every changed path is under `products/burst/`. No secrets, no financials.
- **Acceptance tests not weakened.** Lydia's `e2e/b12-*.spec.ts` and `CONTRACT-B12.md` are unchanged by the Coder. The ISSUES 24 one-word fix is Planner-approved, so ignored here.
- **Perf and screenshots.** The report's Week 500-run times (about 400 ms) and the Month step timings meet A11. A13 has no `pnpm ref` harness, so the screenshots and the by-eye gap list are logged as ISSUES 23, which is what the ticket allows.

## Nits

1. `main.cjs` `allowedRequest`: `chrome-extension:` is allowed, but Burst loads no extensions. Drop it to keep the allow-list minimal.
2. `disable-features` has `CertificateTransparencyComponentUpdater`, which I could not confirm is a real Chromium feature name. It is harmless if unknown, but the report presents it as effective.
3. `e2e-electron/b12-network.spec.ts`: the "foreign" regex allows any `127.0.0.1:<port>`, not only the Netting port. It could be tightened to the actual Netting origin, but the filter itself already enforces it.
4. The report's cold-cache claim for the vite warmup fix is "not seen in 2 runs", which it states honestly. Keep the caveat in HANDOFF.
5. The `seed.ts` comment says the offset applies to "December". It is wrong for any summer week (already listed in the report's assumptions).
