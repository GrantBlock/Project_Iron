# NT13 review r1 (Farengar)

Branch `netting/NT13-desktop-app` @ 81ce335, diff vs `origin/netting/run`. `pnpm install && pnpm test && pnpm build`: 27 files, 583 tests pass; vite build green.

## Verdict: PASS (no CHANGES)

NA13 asks for the taskbar in the agreed order, the active app's tabs, and a clear unreachable state. All three are built and tested. No Must-level part of the acceptance is missing.

## Blocking
None.

## D1-D8 coverage for Run 1a (as built)
| # | Status | Note |
| --- | --- | --- |
| D1 Desktop | Present, partial | Taskbar order Netting..Burst, one `aria-current`, tray with host state (text + `data-conn`) and clock. Missing: this PC's name in the tray, tile icons and open/active bars. Accepted (ISSUES row 10, text names). |
| D2 Launcher | Skipped | Accepted: the test contract fixes the toolbar at exactly seven buttons. Follow-up. |
| D3 Hub | Present | Devices, Services, Storage, AI, Users built; Remote is a placeholder. Not all figures (path, authorised folders, trash, mirror health) were checked. |
| D4 Add device | Partial | "Add device" button posts `/pairing-codes` and shows the code. Phone Headscale QR, CA profile, wait and name steps absent. |
| D5 First-run | Absent | Host-only, installer ticket (NT14). Follow-up. |
| D6 Unreachable | Present | Banner, Retry, AI Test and Add device hidden. |
| D7 Conflict window | Absent | Jolt's window; follow-up with Jolt change run. |
| D8 This PC | Placeholder | Agent status text only. Clip capture, denylist, folders, VNC allow, appearance await the agent-link ticket. |

None of the gaps is Must-level in NT13's acceptance and none is cheap to add without new endpoints or a decision, so all are follow-ups.

## Checks
- **Accessibility:** toolbar and tablist roles, `aria-selected`, `aria-current`, roving tabindex with arrows, Home, End, Enter, Space, `:focus-visible` outline, banner `role="alert"`, tray `role="status"`. State is text (Online/Offline, ok/degraded/down), colour only secondary. Pass.
- **`window.__netting`:** `grep -c __netting dist/assets/*.js` returns 0. Pass.
- **Token:** the client uses `createMemoryStorage()`. No `localStorage`/`sessionStorage`, no token in URLs. Pass.
- **AI hidden when unreachable:** `ai-test-button` and Add device are not rendered. Pass.
- **SPDX AGPL:** present in `app/src/*`. Missing in `app/test/desktop-app.test.tsx` (Lydia's file; see nits).
- **Secrets and real names:** placeholders only (`[netting-host]`, `[pc-1]`); the fallback core URL is `127.0.0.1`. Pass.
- **ISSUES row 10:** matches the build report.

## Follow-ups (non-blocking)
1. D2 launcher button, and tile icons and open/active bars.
2. Add this PC's name to the tray (from the agent status once available).
3. D4 full flow (QR, CA profile, name step); D5 with NT14; D7 with Jolt; D8 and Remote with the agent-link and VNC tickets.
4. `amber` severity is unused until a relayed/warn state exists (row 10).
5. Playwright and reference screenshots for NA13 (HANDOFF) are not part of this ticket's Vitest suite; tracked in TESTER-NOTES.

## Nits
- `app/test/desktop-app.test.tsx` has no SPDX header (Lydia's file; add in a test-only change).
- The pairing body hard-codes `name: "[pc-1]"`, `os: "windows"` (documented as (A)).
