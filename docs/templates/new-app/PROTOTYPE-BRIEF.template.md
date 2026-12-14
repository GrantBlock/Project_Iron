# {{App}} prototype brief

{{date}} · Grant. Read by the prototype chat from `kit/new-app`, with this folder's `SPEC.md` and `HANDOFF.md` (answered) and the icon set in `design/app-icons/`.md`, `HANDOFF.md` and the icon zip. The prototype is a **design reference** for the coders' reference specs and screenshot diff (2 % tolerance, A13-style row), not production code.

## Look (fixed for every Netting desktop app)

| Part | Rule | Source |
| --- | --- | --- |
| Shell | Collide shell: full-height left sidebar with the app name + icon at its top; tab bar above the file path / address bar; canvas; right sidebar; status bar | `products/collide/app/src/shell/` (`shell.css`, `aura.css`, `Sidebar.tsx`) |
| Netting OS frame | App window sits above the Netting OS lower taskbar; app's own tabs stay in its top tab bar | `products/netting/desktop/` |
| Looks | Appearance pop-up with Paper (default), Lichen, Ash, Slate, Dark; Settings as cards | Collide |
| Tokens | Collide `design-system/tokens/*.css` only: no new colors except the app accent | `products/collide/design-system/` |
| Accent | {{hex}} for the brand mark, selection and the app's primary action; signal red only for failure/error | tokens file |
| Icon | Colored icon outside the app (taskbar tile, title); inside, the mark in `currentColor` | `design/app-icons/STATUS.md` |
| Icons in UI | lucide (vendored), as Collide | Collide |
| Fonts | Collide's fonts, loaded locally, no CDN | Collide |

## Screens (one board each, labelled "SPEC § …")

| # | Board | SPEC section | States to show |
| --- | --- | --- | --- |
| 1 | {{Main}} | UI | {{default, empty, loading}} |
| 2 | {{…}} | {{…}} | {{…}} |
| n | Settings | UI → Settings | Appearance pop-up open |

## Fixture data

- Invented only. Devices `[pc-1]`, `[pc-2]`, `[pc-3]`, host `[netting-host]`, port `[{{app}}-port]`.
- {{what realistic data the screens need}}

## Format

- Design-canvas artboards (`*.dc.html` + `canvas.json`), one main artboard plus boards that mount it in set states (Burst pattern).
- Expose `window.__{{app}}.state()` so tests can read the state.
- Ready to copy to `products/netting/desktop/apps/{{app}}/` with a `support.js` beside it.

## Process

1. First pass of every board, then stop.
2. Grant redlines in small steps; keep earlier versions as backups.
3. On approval: package for Netting OS, give the `os/apps.js` entry, and rewrite SPEC.md with (P) changes and P-questions.
