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
All with `HOARD_FAKE_PORT=4328`.
- `pnpm build` (tsc + vite): pass. `pnpm test`: 315/315 passed (38 files).
- `pnpm lint`: 1 error, in the Tester's `e2e/helpers/talk.ts:25` (ISSUES 51); 0 in the app, fake or packages.
- H12 spec: 20/22 passed; the 2 failures are the offline test (ISSUES 53). With the proposed two-line fix in a scratch copy (deleted after): 2/2 pass.
- H6 specs (`h6-frag`, `h6r1-coder`): all pass (in the full run).
- Full e2e: 481 passed, 2 failed (ISSUES 53, both projects), 1 skipped (ref, 360 by design), 23.4 min.

## Left for the Planner
ISSUES 50 (adopt the voice paths/events into the SPEC tables and Tester checks), 51 (lint line in the helper), 53 (offline test setup).

## Planner-approved test changes (ISSUES 51, 53), 2026-12-14
- `e2e/helpers/talk.ts`: the stub's `window` cast typed instead of `any` (marked "Planner, ISSUES 51").
- `e2e/h12-talk-through.spec.ts` offline test: the preview is opened once online first (marked "Planner, ISSUES 53").
- After: `pnpm lint` 0 problems; `pnpm test` 315/315; `pnpm build` pass; H12 spec 22/22; full e2e 483 passed, 0 failed, 1 skipped (ref, 360 by design), 21.9 min.

## Review r1 fixes (2026-12-14, `reviews/H12-review-r1.md`)
- Must-fix 1: the real transport has a `closed` flag; a `getUserMedia` that resolves after `close()` stops its tracks and rejects (AbortError); the store calls `close()` again when `getMic` resolves after End/Back/unmount.
- Should-fix 2: a failed `connect` or `/answer` releases the run: tracks stopped, transport closed, `/end` posted once.
- Should-fix 3: while a talk is open, the connection leaving `online`/`relayed`, the browser going offline, or the peer connection failing (`transport.onError`, optional in the interface) ends the session, releases the mic and shows "Lost the connection to Netting ..." (state `lost`); End leaves.
- Regression tests: `app/src/talk/store-r1.test.ts` (7, fake getUserMedia that resolves late, stub client and session).
- `window.__hoardVoiceTransport` stays honoured in production builds, because the e2e runs against `pnpm build`; recorded (A) in ISSUES 52 (7).
- Merged `origin/hoard/run` (H13), keeping both sides; a brace lost from `app.css` in the merge was restored.
- After r1 + merge: `pnpm lint` 0 problems; `pnpm test` 325/325 (40 files); `pnpm build` pass; full e2e 513 passed, 0 failed, 1 skipped (ref, 360), 23.1 min.
