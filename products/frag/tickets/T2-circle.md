# T2 — The Frag circle: snapshot the screen

**Level:** Must · **Branch:** `frag/run` · **Covers:** Grant 2026-12-11 (START.md "Changes after v8").

## Build (done 2026-12-11)
1. A second window: the Frag mark in a light circle, frameless, transparent, always on top, not in the taskbar, bottom right of the primary screen's work area (`src/native/snap.ts` `overlayOptions`). Created after Frag's window; closing Frag's window closes it.
2. Pressing it (`window.frag.snap.take()`): minimize Frag if it is open, hide the circle, wait 350 ms, capture the screen the circle is on at full pixel size (desktopCapturer), save `snap-YYYYMMDD-HHMMSS.png` to `<user data>/Local/captures/`, show the circle again (also on failure).
3. Bring Frag back and send `frag:snap-taken`; the chat opens with the snapshot attached in the message box (remove with ✕). Nothing is sent until Grant asks; the snapshot goes with the next question and shows as a thumbnail on it.
4. In the desktop app the in-page circle is gone (the circle window replaces it); a browser still shows it.

## Not yet (A)
The circle cannot be dragged; one circle on the primary screen; no hotkey; the engine is still the stand-in (D1).

## Acceptance
Unit: `snap.test.ts`, `Overlay.test.tsx`, preload and IPC tables, Shell snapshot flow. Electron e2e `circle.spec.ts`: the circle window (72 × 72, always on top, `#overlay`, the mark); a real snapshot under xvfb is saved in Local/captures, Frag is not minimized afterwards, the chat shows the attachment.
