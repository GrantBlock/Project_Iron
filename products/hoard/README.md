# Hoard

2026-12-11 · Grant. **Stub: scope not set yet.**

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
