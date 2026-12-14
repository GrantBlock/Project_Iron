# H12 build report — Hrongar (Coder, Team A), 2026-12-14

Branch `hoard/H12-talk-through` (from `hoard/run` with H1–H9). Ticket `tickets/H12.md`, contract `app/TEST-CONTRACT.md` "H12 test contract", source `products/netting/VOICE.md` (V8, Talk-through and Mode switch rows). Stretch, Draft (not yet approved by Grant), ISSUES 6.

## What was built
- **Entry points** (AI rule: removed, not disabled, unless the connection is `online`/`relayed` and the browser is online): `frag-talk-through` in the Frag thread header, `preview-talk-through` on `.md` previews only. Shared hook `useTalkAvailable()` (`src/talk/store.ts`).
- **Talk through screen** `src/screens/TalkScreen.tsx` (`screen-talk`, full screen, own history entry so Back ends it): mode switch (`talk-mode-push` / `talk-mode-call`, `aria-pressed`), transcript (`talk-transcript` / `talk-turn`, scrolls inside itself, newest at the bottom), Push to talk hold button (`talk-hold`, pointer down/up with pointer capture, Space/Enter too, `data-state` idle/recording), Call state indicator (`talk-call-state`: Listening / Speaking / Interrupted), End (`talk-end`), mic-denied message (`talk-mic-denied`).
- **Store** `src/talk/store.ts`: mic first, then the event stream, then `POST /voice/sessions` → `transport.connect(offer)` → `POST .../answer` → `GET /voice/sessions/{id}` to fill missed turns (merged by id; other sessions ignored). Mode switch posts `/mode` once and calls `transport.setMode`; same session id and transcript. End calls `transport.close()` and `POST .../end`. `window.__hoard.state().talk` per contract.
- **Transport** `src/talk/transport.ts`: `window.__hoardVoiceTransport` when set (tests), else a real WebRTC transport (getUserMedia, RTCPeerConnection answering Netting's offer, clip marks on the data channel). Never run in tests.
- **Contract (Draft)**: zod `VoiceMode`, `SessionDescription`, `VoiceSessionCreate`, `VoiceSessionCreated`, `VoiceAnswer`, `VoiceModeChange`, `VoiceTurn`, `VoiceState`, `VoiceSession`, `VoiceSseEvent`, `AnyEvent`; openapi.yaml operations under `x-draft-paths` and schemas under `components` (ISSUES 50). Client: `events.subscribeAll` delivers SPEC + voice events; `subscribe` unchanged.
- **Fake** `app/fake/routes/voice.mjs`: the five real routes and `/__fake/voice`, `/script`, `/clip`, `/state`, `/turn` per contract; state in `rt.voice` (cleared by reset). No audio, no AI.

## Decisions (A)
ISSUES 52 (screen and history, held opening turns, no Interrupt button: barge-in, failure messages, real transport details). Frag path is `frag:<sessionId>` (contract A).

## Issues raised
- 50: voice paths/events kept out of the SPEC path table and `SseEvent` so the Tester's checks stay green; Planner to adopt.
- 51: `pnpm lint` fails on the Tester's `e2e/helpers/talk.ts:25` (`any`).
- 53: the offline test opens a never-listed Jolt folder offline; fix proposed and checked with a scratch copy.

## Test results
See the commit message / final run for the numbers; filled in below.
