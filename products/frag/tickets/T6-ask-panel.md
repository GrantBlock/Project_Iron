# T6 — Ask panel: subject, structured answer, reuse shot, Local/Shared threads

**Level:** Must · **Branch:** `frag/T6-ask-panel` · **Covers:** D3, D4, D12 (the prototype is the approved layout (A)), D16, D17, D18, improvements 1, 3, 4, 5.

## Build
1. Chat answers show the answer (Markdown), a **Seen** / **Assumed** list, the shot thumbnail labelled with what it was ("Shot 2 · 10:23 AM"), and the character that wrote it (improvement 5).
2. Subject picker above the message box (General default). Ctrl+Shift+F focuses the message box (in the app window) (A).
3. Each session is a thread; it saves to Local `<save location>/Frag/Local/threads/<id>/thread.json` (+ `captures/`). Default save location `<user data>` (A).
4. `packages/scope/` (Local part): `scope` on every item, `share(id, { includeShots })`, `makeLocal(id)`. A thread badge **Local** / **Shared** on the tab; **Share** asks once "Include shots?" (default No, text only); **Make local** moves it back. Shared items without a host go to the queue (T7 sends them).
5. "Reuse last shot" is the default: each question sees the item shown in the viewing area (T3); Take shot makes a new one.

## Acceptance
Unit: thread save/load, scope moves, the include-shots question, answer rendering with Seen/Assumed. e2e: ask with the fake engine (browser test hook) shows answer, lists, thumbnail; Share → badge Shared; Make local → Local.
