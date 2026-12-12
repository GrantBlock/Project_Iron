# Netting OS desktop (prototype base)

A desktop emulation of Netting OS. Every prototype in the Netting Ecosystem project runs here as an app in its own window.

**To run it:** on Windows double-click `Start Netting OS.cmd` (a small PowerShell web server, nothing to install); on macOS or Linux run `./start.sh`. Either opens http://localhost:8765/. Opening `index.html` straight from disk does not work, because the apps load their screens over HTTP.

## What is in it

| App | Source | How it runs |
|---|---|---|
| Netting | Built for this desktop + the "Netting OS: app taskbar" board (Shatter canvas) and the taskbar part (Distill canvas) | Hub page + design-canvas boards |
| Shatter | Artifact "Shatter app design", 8 screens | Design-canvas boards, live |
| Collide | `collide-source-2026-12-12.zip` | The real app (0.1.2) built with Vite for the browser (memory store, `?sample` Recents), plus `layout-prototype.html` and `concept-mockup.html` |
| Frag | Artifact "Frag prototype" | HTML page, unchanged |
| Jolt | Artifact "Jolt concept prototype" | HTML page, unchanged |
| Distill | Artifact "Distill prototype v2", 8 screens | Design-canvas boards, live |
| Burst | Artifact "Burst prototype", 6 boards | Design-canvas boards, live |
| Hoard | Artifact "Hoard mobile concept", 8 phone screens | Design-canvas boards in a phone frame |

## Layout

```
index.html            the desktop
os/shell.js|css       windows, taskbar, launcher (state kept in localStorage "netting-os-v1")
os/apps.js            the app registry: edit this to add or change apps
os/dc-runtime.js      runs design-canvas .dc.html files outside the canvas (React 18, vendored in os/vendor/)
icons/<id>.svg        32 x 32 speckle icons
apps/<id>/            each app's files
```

## Adding an app

1. Put the files in `apps/<id>/`.
   - A plain HTML page or a built web app: nothing else needed.
   - Design-canvas `.dc.html` files: copy them in with a `support.js` beside them (copy one from `apps/burst/support.js`). If a page uses uploaded assets (`/_blob/<id>`), save the files into the folder and map each id in that `support.js` (`window.DC_BLOBS`).
2. Add `icons/<id>.svg`, on the 32 grid from "App Icon Design Tokens".
3. Add an entry to `os/apps.js` (fields are listed at the top of that file). Give a design-canvas screen its design size (`w`, `h`) so the Fit button can scale it.

## Window controls

Screen picker (apps with several screens), Fit (scale a fixed-size design to the window), Reload, Minimize, Maximize (or double-click the title bar), Close. Drag the title bar to move and any edge to resize. The taskbar tile opens, focuses or minimizes its app. NETTING opens the launcher: search apps and screens, tile or close all windows, or reset the desktop. `#<app id>` in the URL opens that app.

## Updating Collide

The Collide window runs a browser build of the app in the zip. To refresh it from newer source: in `collide/app` run `pnpm install`, then `npx vite build --base ./`, and replace `apps/collide/` with the new `dist/`.

## Known gaps

- Hoard has no real icon yet; the one here is a stand-in drawn with the speckle rules (on the gold #9A7420 from its own icon). Burst's icon is Grant's (white on mauve-gray #8F8793, `design/app-icons/Burst/`, 2026-12-12). Distill's icon is also redrawn from its slate ground; its uploaded icon could not be copied out of the canvas.
- Collide's desktop-only features (global hotkey snip, saving to Documents, clipboard files, auto-update) need Electron; in the browser they fall back to what the app's own browser mode does.
- The design-canvas runtime here is a stand-in for the canvas's own: canvas tweak panels, comments and editing are not part of it.
