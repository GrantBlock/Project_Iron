# Scramble prototype brief

2026-12-13 · Grant. Read by the prototype chat from `kit/new-app`, with this folder's `SPEC.md` and `HANDOFF.md` (answered) and the icon set in `design/app-icons/`.md`, `HANDOFF.md` (with O1–O14 answered) and the icon zip. The prototype is a **design reference** for the coders' reference specs and screenshot diff (A12, 2 %), not production code.

## Look (fixed for every Netting desktop app)

| Part | Rule | Source |
| --- | --- | --- |
| Shell | Collide shell: full-height left sidebar with Scramble + icon at its top; tab bar above the address/path bar; canvas; right sidebar; status bar | `products/collide/app/src/shell/` |
| Netting OS frame | Window above the Netting OS lower taskbar | `products/netting/desktop/` |
| Left sidebar, tab bar | Match Jolt and Distill v2 | `products/netting/desktop/apps/distill/LeftNav.dc.html`, `TabBar.dc.html` |
| Looks | Appearance pop-up: Paper (default), Lichen, Ash, Slate, Dark; Settings as cards | Collide |
| Tokens | Collide `design-system/tokens/*.css` only, plus the Scramble accent | `products/collide/design-system/` |
| Accent | Per O12 (Draft moss `#748464`) for brand mark, selection, running state | `ICON-BRIEF.md` |
| Icon | Colored outside (taskbar tile); `currentColor` inside | `design/app-icons/STATUS.md` |
| Icons in UI, fonts | lucide (vendored), Collide fonts, no CDN | Collide |

## Screens (one board each, labelled "SPEC § …")

Modelled on a friends list, messenger and LinkedIn profile (Slack, Teams, LinkedIn) *(Grant 2026-12-13)*.

| # | Board | SPEC section | States to show |
| --- | --- | --- | --- |
| 1 | Main: Hrongar's profile, people list left, his thread right | UI → Profile | Working on T7 |
| 2 | Team A page | UI → Team | Members, account, reviews Team B |
| 3 | Role: Coder | UI → Role | Held by Hrongar and Ysolda |
| 4 | Messages: Team A thread | UI → Messages | Sprint report, review comment |
| 5 | Edit profile (Lydia) | UI → Edit profile | Form + memory file open in Distill |
| 6 | Drafts with diff | UI → Drafts | Two drafts, one open |
| 7 | Directory (Cards) | UI → Directory | Belethor parked at cap |
| 8 | Settings | UI → Settings | Appearance pop-up open |

## Fixture data

- Invented only. Agents and teams as in `agents/teams.md`; devices `[pc-1]`–`[pc-3]`; host `[netting-host]`; port `[scramble-port]`.
- Task names and branches in the style of the real queue (T7 on `jolt/run`, B04 on `burst/run`); usage and times made up.

## Format

- Design-canvas artboards (`*.dc.html` + `canvas.json`): one main artboard plus boards that mount it in set states (Burst pattern).
- Expose `window.__scramble.state()` for tests.
- Ready to copy to `products/netting/desktop/apps/scramble/` with a `support.js` beside it, plus an `os/apps.js` entry (group "more", after Burst).

## Process

1. First pass of every board, then stop.
2. Grant redlines in small steps.
3. On approval: package for Netting OS, give the `os/apps.js` entry, and rewrite SPEC.md as draft v2 with (P) changes and P-questions.
