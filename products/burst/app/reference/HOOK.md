<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# `window.__burst` (test hook, version 1)

Installed by `src/main.tsx` (`src/shell/store.ts`) in every build, browser and Electron. Read only: `window.__burst` is a frozen object with one member.

`state()` returns a fresh plain object on every call (including `columns`); changing it changes nothing in the app.

| Field | Values | Default |
| --- | --- | --- |
| `version` | `1` | `1` |
| `app` | `"Burst"` | `"Burst"` |
| `accent` | the accent colour | `"#8F8793"` |
| `theme` | `"light"` \| `"dark"` (the computer's setting) | from the system |
| `view` | `"day"` \| `"week"` \| `"month"` | `"week"` (O6, A) |
| `lanes` | `"off"` \| `"agent"` \| `"device"` | `"off"` (A) |
| `scope` | `"local"` \| `"shared"` | `"shared"` (O9) |
| `columns` | `{ left, right }`, each `"expanded"` \| `"collapsed"` | both `"expanded"` |

Env vars: `BURST_E2E=1` (test mode; no main-process hook in B01), `BURST_DEV_URL` (loopback http dev server only; ignored when packaged).
