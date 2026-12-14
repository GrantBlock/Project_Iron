# T15 — Default agent "Frag"; no characters in default builds (Grant 2026-12-14)

**Level:** Must (next run) · **Branch:** `frag/T15-default-agent` · **Depends on:** T5, T10. **Replaces:** T14 (one mark follows from this).

## Decision (Grant 2026-12-14)
Frag will use agents from Scramble (the Netting app that manages agent identities). Until Scramble exists, the default build ships one agent, **Frag**, with the Frag logo. **All characters (Thud, Batter, Quiver) are excluded from default builds.**

## Build
1. Default builds bundle only the Frag pack; the Thud, Batter and Quiver packs stay in `packs/` but are not bundled or shown.
2. With one agent, the character picker is not shown; the chat header shows the Frag mark and name once. Messages are tagged Frag.
3. The engine gets the Frag pack only; no character voice.
4. Leave a seam for agents from Scramble later (the agent list comes from one function), without building any Scramble call. Scramble's contract is not written yet: [scramble-contract].

## Acceptance (Lydia writes these first)
- The default build's bundled packs are exactly `frag`; no Thud, Batter or Quiver name or icon appears anywhere in the UI or the prompt.
- No character picker; one mark in the header.
- T10 picker tests change to the one-agent behaviour (Grant-approved change, not a weakening).
