# Scramble prototype brief

2026-12-13 · Grant. Read by the prototype chat from `kit/new-app`, with this folder's `SPEC.md` (draft v3) and `HANDOFF.md` (O1–O14 answered) and the icon set in `design/app-icons/Scramble/`. The prototype is a **design reference** for the coders' reference specs and screenshot diff (A12, 2 %), not production code.

## Look (fixed for every Netting desktop app)

| Part | Rule | Source |
| --- | --- | --- |
| Shell | Collide shell: full-height left sidebar with Scramble + icon at its top; tab bar above the address/path bar; canvas; right sidebar; status bar | `products/collide/app/src/shell/` |
| Netting OS frame | Window above the Netting OS lower taskbar | `products/netting/desktop/` |
| Left sidebar, tab bar | Match Jolt and Distill v2 | `products/netting/desktop/apps/distill/LeftNav.dc.html`, `TabBar.dc.html` |
| Looks | Appearance pop-up: Paper (default), Lichen, Ash, Slate, Dark; Settings as cards | Collide |
| Tokens | Collide `design-system/tokens/*.css` only, plus the Scramble accent | `products/collide/design-system/` |
| Accent | Moss `#748464` (O12, Grant 2026-12-13) for brand mark, selection, working state | `design/app-icons/App_Icon_Design_Tokens.md` rev 4 |
| Icon | Colored outside (taskbar tile); `currentColor` inside | `design/app-icons/STATUS.md` |
| Icons in UI, fonts | lucide (vendored), Collide fonts, no CDN | Collide |

## Screens (one board each, labelled "SPEC § …")

Modelled on a friends list, messenger and LinkedIn profile (Slack, Teams, LinkedIn) *(Grant 2026-12-13)*.

| # | Board | SPEC section | States to show |
| --- | --- | --- | --- |
| 1 | Main: Hrongar's profile, people list left, Team A thread right | UI → Profile | Working on B04; leader ★ on Lydia; all six sections |
| 2 | Team A page | Teams and leaders | Members on [pc-1]/[pc-2], leader picker open |
| 3 | Role: Coder | UI → Role | Held by Hrongar and Ysolda |
| 4 | Team A thread | UI → Team thread | Leader status, your reply, run report, handoff to Team B; composer "to the leader" |
| 5 | Direct messages: Hrongar | UI → Direct messages | Two-way thread |
| 6 | Edit profile (Ysolda) | UI → Edit profile | Form + skills file open in Distill; picture picker (Jolt) |
| 7 | Changes with diff | Changes | One open change, one roster move, one auto-merged memory commit with Undo |
| 8 | Directory (Cards) | UI → Directory | Belethor parked; an agent with no picture (initials); Unassigned |
| 9 | Settings | UI → Settings | Appearance pop-up open |

## Fixture data

- Invented only. **Example** teams modelled on Project Iron's structure (`agents/teams.md`), labelled as example data: Scramble does not manage Project Iron (Grant 2026-12-13). Devices `[pc-1]`–`[pc-3]`; host `[netting-host]`; port 3800 (fake server).
- Task names and branches in the style of the real queue (T7 on `jolt/run`, B04 on `burst/run`); usage and times made up.

## Format

- Design-canvas artboards (`*.dc.html` + `canvas.json`): one main artboard plus boards that mount it in set states (Burst pattern).
- Expose `window.__scramble.state()` for tests.
- Ready to copy to `products/netting/desktop/apps/scramble/` with a `support.js` beside it, plus an `os/apps.js` entry (group "more", after Burst).

## Process

1. First pass of every board, then stop.
2. Grant redlines in small steps.
3. On approval: package for Netting OS, give the `os/apps.js` entry, and rewrite SPEC.md as draft v4 with (P) changes and P-questions.
