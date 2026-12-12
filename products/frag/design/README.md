# Frag design (Grant, 2026-12-11)

**Copied 2026-12-12 (Planner):** `prototype/index.html` is the "Frag prototype" artifact (`LQZpMb48spVS6ugqC3gFRt`, version 1797008136); `icon-canvas/` holds the boards and icon SVGs of the newest "Frag app favicon design" canvas (`QJNfGt3Jvv4xh5nuD4MmLR`). The canvas's `Frag.dc.html` board could not be read and is missing. The prototype is the reference for the run; `screens/` below is what the run should cut from it.

Grant designs the Frag prototype during the day on 2026-12-11. The 8:30 PM prep check copies it here, as Shatter's canvas was copied to `../shatter/design/screens/`. The night run tests against these files.

## Folders

| Folder | Holds |
| --- | --- |
| `screens/` | The design canvas boards (`*.dc.html` and `canvas.json`), one per screen below |
| `icons/` | Pixel-octopus app icon (D8): coloured `frag-icon-512.svg`, `favicon.svg`, `icon.png` (512), `icon.ico` (16–256); and `frag-mark.svg` with `fill="currentColor"` for in-app use |
| `characters/` | `Agent_Profile_Setup.md` and character art for Thud, Batter and Quiver |

## Screens the run needs (Draft, not yet approved by Grant)

Each is a reference spec target. Missing ones are built from `START.md` and listed for Grant.

1. **Standalone Frag:** own viewing area with a file or web page open, Ask panel docked right (D4, D13).
2. **Ask panel, answered:** question, capture thumbnail labelled with the viewing area, answer with Seen / Assumed, subject picker, new / reuse capture (D3, improvements 1, 3, 4).
3. **Character picker:** Frag (standard, app icon) first, then Thud; Batter and Quiver shown off (D10, D24, D25).
4. **Local / Shared:** two sidebar groups and badges, Share and Make local, the "include captures?" question (D17, D18), "waiting for host" (D22).
5. **Frag in Collide:** toolbar button and the docked panel.
6. **Frag in Shatter's right sidebar:** header, Clipboard, Copies, chat history, message box (D-A12, Shatter D30).
7. **Settings:** engine status, hotkey, retention, save location, host / Connected mode.
8. **States:** engine missing, signed out, over limit, timeout; capture paused; host offline (improvement 6).

Screens 1–4 gate T6 (D12). Screens 5–6 are needed for T8.
