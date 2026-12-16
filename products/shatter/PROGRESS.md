# Shatter — Progress Tracker

Live board for `shatter/run`, kept current by the Planner. `HANDOFF.md` and `reports/` are the record.

**Status:** Run 1 board complete (T1–T11 Done); Run 2 board complete except S10 (Windows build, not allowed tonight) · **Current task:** none · **Last updated:** 2026-12-16 by Planner

| ID | Task | Level | Status |
| --- | --- | --- | --- |
| T1 | Scaffold from the Collide shell, icons, reference harness | Must | Done (Vitest 65, e2e 8, Electron 4, ref 4/4 both) |
| T2 | Sessions + Shatter files + save location + Sessions list | Must | Done (Vitest 98, e2e 17, Electron 6, ref 8/8) |
| T3 | Mesh VPN control, status light, Nodes list | Must | Done (Vitest 148, e2e 25, Electron 8, ref 8/8) |
| T4 | Collide transfer | Must | Done 2026-12-12 (night 2), squash-merged from `shatter/T4-collide-transfer` (183a33a) |
| T5 | Clipboard: right sidebar (Clipboard + Copies) | Must | Done 2026-12-12 (night 2), squash-merged from `shatter/T5-clipboard` (805be81) |
| T6 | Claude Code hand-off | Must | Done 2026-12-12 (night 2), squash-merged from `shatter/T6-claude-code` (3de20af) |
| T7 | Source shortcuts + Resume + web view | If usage remains | Done 2026-12-12 (night 2), squash-merged from `shatter/T7-shortcuts` (dd041fd) |
| T8 | Embedded VNC | If usage remains | Done 2026-12-12 (night 2), squash-merged from `shatter/T8-vnc` (5bb71f2); UltraVNC setup waits on Grant |
| T9 | Open port + New VNC session | If usage remains | Done 2026-12-12 (night 2), squash-merged from `shatter/T9-open-port` (0af5073) |
| T10 | Saved chat list | If usage remains | Done 2026-12-12 (night 2), squash-merged from `shatter/T10-saved-chats` (6352e8b) |
| T11 | Test build (offline installer) | Must | Done 2026-12-12 (night 2), squash-merged from `shatter/T11-test-build`; build artifacts only (no upload target) |

## Run 2 (`shatter/run2`, 2026-12-16)

| ID | Task | Level | Status |
| --- | --- | --- | --- |
| S12 | Demo launcher + `tools/iron-demo/apps.json` | Must | Done 2026-12-16 (03:22Z), squash-merged from `shatter/S12-iron-demo`; tests 36/36 with the real Hoard check; review 1 round (2 must-fix + 6 nits fixed); report `reports/S12.md` |
| S13 | Builds panel | Must | Done 2026-12-16 (03:59Z), squash-merged from `shatter/S13-builds-panel`; Vitest 676, e2e 121, Electron 30, ref 8; review 1 round (2 must-fix + 3 nits); report `reports/S13.md` |
| S14 | Device frame | Must | Done 2026-12-16 (04:31Z), squash-merged from `shatter/S14-device-frame`; Vitest 697, e2e 141, Electron 32, ref 8; review approved first round; report `reports/S14.md` |
| S16 | Frag on demo tabs | Must | Done 2026-12-16 (04:51Z), squash-merged from `shatter/S16-frag-demo-threads`; Vitest 718, e2e 141, Electron 36, ref 8; review approved first round; report `reports/S16.md` |
| S10a | Early build check | Must | Done 2026-12-16 as a Linux check only: `pnpm build` (typecheck, Vite, main bundle) passes inside the S16 Electron run. No Windows installer tonight (run rule: no Windows builds); the 0.2.0 installer is for Grant's next build session |
| S6 | AI rule for Frag in Shatter | Must | Done 2026-12-16 (05:23Z), squash-merged from `shatter/S6-ai-rule`; Vitest 799, e2e 141, Electron 45, ref 8; review approved first round; report `reports/S6.md` |

| S9 | Grant's Shatter feedback | Must | No approved rows yet: nothing to build tonight (RUN2.md: each row needs Grant's approval) |
| S2 | Collide as a tab type | Must | Done 2026-12-16 (06:15Z), squash-merged from `shatter/S2-collide-tab`; Vitest 849, e2e 154, Electron 48, ref 8; review approved + hardening round; report `reports/S2.md` |
| S1 | Headscale server address in Settings | Must | Done 2026-12-16 (06:43Z), squash-merged from `shatter/S1-headscale-url`; Vitest 896, e2e 154, Electron 51, ref 8; review approved, 2 nits fixed by Planner; report `reports/S1.md` |
| S8 | UltraVNC settings file (Stretch) | Stretch | Done in Run 1 (T8 review): Settings → Remote viewing → UltraVNC settings file, `winvnc.exe -settings <file> -run`, refused without a file (`src/native/helper/adapter.ts`, `adapter-review.test.ts`); Windows check in TESTER-NOTES "T8 Embedded VNC". Nothing new built |
| S10 | Windows test build 0.2.0 | Must | Not built: tonight's run rules allow no Windows builds. Linux build passes (`pnpm build`). Next: a session allowed to build runs `pnpm dist:offline` (T11 recipe, resedit, no Wine) |
| S11 | Handoff | Must | Done 2026-12-16: HANDOFF.md, draft PR `shatter/run2` → `development`, sprint summary on issue #2 |

