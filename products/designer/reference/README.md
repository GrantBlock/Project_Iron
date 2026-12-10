# Designer reference specs

Acceptance specs for the Designer, written from the P08 prototype only (`../prototype/exports/P08-3d-viewer/index.html`). Target-agnostic: they test whatever `DESIGNER_TARGET_URL` points at, using visible UI (roles, text, aria labels) and `window.__designer.state()` (see `HOOK.md`). Test names read as a work list for the app run.

## Run against the prototype

```
cd products/designer/reference
pnpm install --ignore-workspace --frozen-lockfile
pnpm exec playwright test --trace off
```

Or from `products/designer`: `pnpm ref --only=prototype`.

The reference specs use their own Playwright: `@playwright/test` 1.63.0 from `reference/node_modules` (installed with `pnpm install --ignore-workspace --frozen-lockfile` in `reference/`, not from the workspace). The config runs it against the pre-installed Chromium at `/opt/pw-browsers/chromium` (reports version 158) when present; 74/74 pass on it. Do not run `playwright install` on the cloud box. Elsewhere, `pnpm exec playwright install chromium` once.

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `DESIGNER_TARGET_URL` | `file://…/prototype/exports/P08-3d-viewer/index.html?project=frame` | Page under test |
| `DESIGNER_TARGET_NAME` | `prototype` | Names the screenshot folder |
| `DESIGNER_SHOTS_DIR` | `products/designer/reference/shots/<target>/` (gitignored) | Where the 1440x860 and 400x800 screenshots go |

Example: `DESIGNER_TARGET_URL=http://localhost:3000 DESIGNER_TARGET_NAME=app pnpm exec playwright test --trace off`

Each spec file ends with a `screenshots` test. It opens the target twice, once at 1440 × 860 and once as a phone (400 × 800, touch, coarse pointer), sets up the same state in both and saves `<name>-1440x860.png` and `<name>-400x800.png`.

**Rule: a spec that fails on the prototype is a bad spec.** Fix the spec, never the prototype. The only change to the prototype copy is the read-only test hook.

## Which prototype model

With no `?project=`, the prototype opens the palletizer cell render (`shared/renders/BC-Q-26041.html`), which loads Three.js from `unpkg.com`. That host is blocked in the cloud environment, so the render never loads and the Parts list stays empty. The specs therefore use `?project=frame` (an id with no render): the prototype then draws its own **palletizer frame** model, which has every feature on the board (Shaded / Wire, three versions, six parts with body counts, sizes and materials). (A) This is the reference until Grant says otherwise.

## Sample design the app must show (demo mode)

The specs assert the prototype's sample content, so the app's demo design (fake mesh provider, recorded replies) must match it:

| Item | Value |
| --- | --- |
| Design name | Palletizer frame (heading level 1; breadcrumb "Design / 3D designer / Palletizer frame") |
| Versions | Original ("Vault v1"), Alternative A ("1,000 mm wide"), Alternative B ("3,000 mm long"); Original current |
| Parts, in order | Frame 10 bodies, Roller bed 14, Guard rails 8, Gearbox 1, Drive motor 1, Control box 1 (Alternative B: Roller bed 18) |
| Overall size L × W × H | Original 2,925 × 985 × 885 mm; Alternative A 2,925 × 1,185 × 885 mm; Alternative B 3,525 × 985 × 885 mm |
| Part sizes and materials | see `PART_DETAILS` in `specs/parts.spec.ts` |
| Chat thread at start | 4 messages: user, assistant (names Alternative A), user, assistant (names Alternative B); first message carries the reference "palletizer-frame.step · Vault" |
| Each sent message | the reply names a new version, added at the end of the strip as the next letter (Alternative C, D, ...) |

## Selector contract

Prefer these; an app built from scratch keeps them. Helpers are in `specs/fixture.ts`.

| What | Selector |
| --- | --- |
| Sidebar | `complementary` named "Sidebar", with `navigation` "Main" listing New, Search, Dashboard, Design, Vault, Uploads |
| Top bar | text "Design / 3D designer / Palletizer frame"; button "Share" |
| 3D view | `img` whose name starts with "3D model" (the canvas: `role="img"`, `aria-label="3D model of …"`), focusable for arrow keys |
| View tools | `group` "Standard views" with buttons Iso, Front, Top, Right; `group` "Display" with Shaded, Wire; button "Fit to view". State in `aria-pressed` |
| Hint | text "Drag to rotate · Scroll to zoom · Shift-drag to pan" |
| Version strip | `group` "Versions": label "Versions", one button per version, name starts with the version name, contains its note; current one `aria-pressed="true"` |
| Designer panel | `complementary` named "Designer", 380 px wide at 1440 px |
| Header card | heading level 1 with the design name; texts "3D design", "Extension", "In Vault" and the current version name |
| Tabs | `group` "Panel" with buttons Chat, Parts, Details; current one `aria-pressed="true"` |
| Chat thread | `log` named "Design chat"; user messages labelled "You" |
| Desktop composer | `textbox` "Describe a change" in the panel, placeholder "Describe a change or an alternative", or "Describe a change to the <part, lower case>" when a part is selected; button "Send", disabled while empty; Enter sends, Shift+Enter is a new line. Shown only on the Chat tab |
| Part rows | a `button` (pressable row) whose name starts with the part name, containing "N bodies" / "1 body", selected one `aria-pressed="true"`; Enter selects it. Parts header shows "6 parts" |
| Eye | button "Hide <part>" / "Show <part>" inside the row |
| Details | a description list: `term` / `definition` pairs (`dt` / `dd`) with the labels in `HOOK.md` |
| Phone dock | `textbox` "Ask about this model" (placeholder "Change the <part>" when one is selected) and its "Send" button; the only visible Send on a phone |
| Phone header | text "3D designer" and a visible "Back" button |

No class or id is part of the contract.

## Behaviour the specs check (prototype)

- Phone layout: the prototype picks it once at load, from a coarse pointer on a screen of 760 px or less; the specs use a 400 × 800 touch context. Under 760 px: no sidebar or top bar, 3D view on top, version strip, then the panel, composer in a bottom dock, no horizontal scroll.
- Sending switches to the Chat tab (phone dock on the Parts tab), clears the composer, sets `busy`, and ignores a second send until the reply arrives.
- Clicking the model selects the part under the pointer; clicking it again or clicking empty space clears it. The "empty space" spec clicks the centre of the 3D view 15% down from its top edge, so the app's default Iso framing must leave that point empty (no part drawn there). Hiding the selected part clears the selection. Hidden parts and the selection survive a version switch.
- Fit re-frames (zoom and pan) and keeps the angle. Dragging or arrow keys orbit and un-press the view button.
- Your message text is shown as text, never as HTML.
