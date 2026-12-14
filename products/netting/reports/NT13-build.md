# NT13 build report (Hrongar)

Branch `netting/NT13-desktop-app`, on Lydia's tests at `9559dd6`, merged with `netting/run`. Lydia's tests unchanged.

## Built
- `app/src/App.tsx`: one-window shell (C15). Upper `tab-bar` (`role="tablist"`) holds the active app's tabs; lower `netting-taskbar` (`role="toolbar"`) in C16 order Netting, Shatter, Collide, Frag, Jolt, Distill, Burst (no Hoard), one `aria-current` app, roving focus with ArrowLeft/Right (wrapping), Home, End, Enter/Space.
- Netting hub tabs Devices, Services, Storage, AI, Remote, Users, This PC; other apps show "Not built here yet". Data from the injected client (`<App client>`, `@netting/client` shape): `/nodes`, `/admin/services`, `/users`, `/quota`, `/me`. Status is text (Online/Offline, ok/degraded/down) plus `data-severity`; sizes in decimal units.
- Unreachable (status 0): `role="alert"` banner "Netting core is unreachable" with Retry; AI Test and Add device hidden. 401 or `client.revoked`: pairing screen (`POST /devices/pair`, then `setToken`).
- `window.__netting` set at mount only when `MODE !== "production"` (absent from the production bundle).
- `main.tsx` builds the real client with `createClient`; `app.css` copies Shatter's shell tokens.

## Results
- `pnpm test`: 27 files, 583 tests passed (app 26). `pnpm build` incl. `vite build`: green.

## (A) items
- See `ISSUES.md` row 10 (no separate launcher button, icons skipped, Remote/This PC placeholders, degraded → red, pairing body, core URL).
