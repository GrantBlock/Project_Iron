# T3 — Shots in the viewing area: the session

**Level:** Must · **Branch:** `frag/run` · **Covers:** Grant 2026-12-11 (START.md "Changes after v8").

## Build (done 2026-12-11)
1. Viewing area bar: **Take shot** (main action; desktop app only), **Add photo** (a picture for context), **New session**.
2. Take shot: minimize Frag, capture the screen Frag is on, bring Frag back; the shot is added to the session and shown. The Frag circle shows only while Frag is minimized and takes the shot the same way (the circle's screen); it never appears in a shot.
3. The session keeps every shot and photo until New session (which also clears the chat); in memory, so closing Frag starts over (A). Shots are also saved in `<user data>/Local/captures/`.
4. One header tab, named for the shown item, with no close button. A strip under the shown item lists the session newest first; clicking one shows it.
5. The chat sees the shown item: "Frag sees: …" above Send; each question carries it and shows its thumbnail.

## Acceptance
Unit: `session.test.ts`, `snap.test.ts` (a hidden circle stays hidden), Shell session flow (empty state, Take shot, one tab, strip, Send carries the shown item, New session). Electron e2e `circle.spec.ts`: circle hidden while Frag is open and shown while minimized (events emitted: xvfb has no window manager); Take shot from the viewing area; the circle's shot.

## Windows check (TESTER-NOTES)
A real minimize shows the circle; Take shot hides Frag for the shot; the circle never appears in a shot; multiple monitors take the right screen.

## Change (Grant 2026-12-11): the header tabs are sessions
Each tab is a session ("Session n"): its own shots, photos and chat. **+** in the tab bar starts one (New session left the viewing-area bar); closing a tab ends that session; closing the last leaves a new empty one. Switching tabs swaps the viewing area and the chat. Chats stay mounted per session, which also fixes collapsing the chat losing its messages.
