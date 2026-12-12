# Hoard

2026-12-11 · Grant. **Brief in (2026-12-12): `SPEC.md` (spec + Run 1 Planner brief, 2026-12-11) and `HANDOFF.md` (board H1–H10). Not ready to run:** OPEN-12 (test phones), OPEN-15 (photos sent with Ask to a cloud AI), OPEN-16 (run date) and OPEN-18 (new Frag session from the phone) must be answered first; the brief allows no defaults for them.

**Planner note (2026-12-12): the spec predates these 2026-12-12 decisions, recorded below and in `docs/agentic-dev-plan.md`, which the run must fold in:** Distill runs inside Hoard (full app on phone and iPad, so OPEN-14 "tablets: same layout, scaled" needs a second look); audio notes sent to Netting core for transcription; the Talk through screen (Push to talk, Call; `products/netting/VOICE.md` V8); the AI rule (all AI through Netting core); Jolt's J1–J12 answers (Jolt now has a spec, so the "Jolt brief doesn't exist yet" dependency is gone); `.jolt` items. The spec's server name "Netting" matches the current model.

Hoard is the mobile app for working with **Shatter** (formerly Netting) from phones and tablets (Grant 2026-12-11).

- **Platforms (Grant 2026-12-11):** Android, iOS and iPadOS. The brief is being written in another chat.
- **Logo:** `design/app-icons/Hoard/`: white on antique gold `#9A7420` outside the app; inside the app the mark matches the text colour (same rule as the other apps).
- **Distill inside Hoard (Grant 2026-12-12):** Distill runs inside Hoard on phone and iPad (the full app on both), mounted as a Hoard screen from Distill's web build.
- **Audio notes (Grant 2026-12-12):** Hoard records audio into notes and sends it to Netting core for transcription (NVIDIA Parakeet; `POST /transcribe`, `products/netting/VOICE.md`).
- **Talk through screen (Grant 2026-12-12):** Hoard gets a Talk through screen for Netting core's voice agent, with **Push to talk** (hold to speak, text replies) and **Call** (hands-free, spoken, interruptible) modes, switchable mid-session. Contract: `products/netting/VOICE.md` task V8; Hoard builds the real screen in its own run.
- **AI (Grant 2026-12-12):** all AI goes through Netting core. With no Netting host reachable, AI actions show only if the device is connected to Claude directly; otherwise they are hidden. Voice and transcription need the host (unavailable offline).
- **Related:** Shatter brief `products/shatter/START.md`, D15 "Phone / browser access" (a view-only page at `http://shatter-host:3600`). Hoard may take over D15 (A).

## Open questions for Grant

1. First version: view only (sessions, Clipboard, summaries), or also pin and copy clips, open ports and VNC?
2. How it reaches the Shatter host: over the Tailscale client on the phone, signed in to the self-hosted Headscale tailnet (Grant 2026-12-12), like the PCs?
3. Is the logo final, or a draft like Shatter, Frag and Jolt?
4. When should a Hoard run be planned: after Shatter Run 1 and Frag?
