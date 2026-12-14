# Voice client contract

The contract Hoard's Talk-through screen (H12) builds on. Source: `VOICE.md` (APIs, Data model, Talk modes), `SPEC.md` §2.7 and §3.2 Voice, `TEST-CONTRACT.md` V8. Shapes marked (A) are assumptions where `VOICE.md` is silent.

- Every call is relative to `/api/v1` on the Netting host, with `Authorization: Bearer <device token>`; the device needs scope `voice`.
- Every POST carries an `Idempotency-Key` (`@netting/client` adds one and reuses it on retries).
- Schemas: zod in `@netting/api` (`packages/netting-api/src/schemas.ts`), the same in `openapi.yaml` `components.schemas`.
- Audio goes only on the session's WebRTC audio track to the Netting host. It is never sent in an HTTP body and never to any other service.

| Call | Request | Response |
| --- | --- | --- |
| `POST /voice/sessions` | `VoiceSessionCreate` `{ kind: "talkthrough", path, mode }` | 201 `VoiceSessionCreated` `{ sessionId, webrtcOffer: { type: "offer", sdp } }` (A) |
| `POST /voice/sessions/{id}/answer` | `WebrtcAnswer` `{ type: "answer", sdp }` (A) | 200 `VoiceSession` |
| `POST /voice/sessions/{id}/mode` | `VoiceModeSwitch` `{ mode }` | 200 `VoiceSession` |
| `POST /voice/sessions/{id}/end` | none | 200 `VoiceSession` (`state: "ended"`, `endedAt`) |
| `GET /voice/sessions/{id}` | | 200 `VoiceSession` |
| `GET /speech/status`, `POST /transcribe`, `GET /jobs/{id}` | | Speech status; `TranscribeJob` (recordings, not Talk-through) |

`VoiceSession`: `id, kind: "talkthrough", mode: push_to_talk | call, issuesPath, startedAt, endedAt?, state: live | paused | ended, currentIssueId, answered[], deferred[], fragSessionId?` (`fragSessionId` exists once the record is written, V7) (A).

## Start a session

1. The user opens a file from Jolt and taps **Talk through**, then picks **Push to talk** or **Call**.
2. `POST /voice/sessions { kind: "talkthrough", path, mode }` returns `{ sessionId, webrtcOffer }`.
3. Hoard sets the offer on its peer connection, creates the answer, and sends it with `POST /voice/sessions/{id}/answer`. The audio track and the data channel open to the Netting host.
4. Netting core extracts the issue list and confirms it with the user (the agent's first turn arrives as a caption).

## Push to talk

- Hold the button: Hoard sends `{ type: "ptt.start", clipId, atMs }` on the data channel, then the held clip on the audio track. Release: `{ type: "ptt.stop", clipId, atMs }` with the same `clipId` (`PttMark`, A). `atMs` is a non-negative integer, and the stop is not before the start.
- Replies come back as text only (captions on the data channel); no text-to-speech in this mode.
- Hoard shows the issue, its options, the transcribed answer and the agent's reply, like a chat.

## Call mode

- Hands-free: the mic stays open on the audio track for the whole session; no marks are sent. The host detects end of speech and the user can interrupt (barge-in, V4).
- The agent's replies are spoken on the return audio track, with live captions on the data channel.

## Captions

Data-channel messages `Caption` `{ speaker: agent | user, text, final }`. A turn arrives as partial captions (`final: false`, text may be empty) then one `final: true`. Hoard replaces the partial line until the final one arrives. Messages that do not parse as `Caption` are ignored.

## Switch mode

`POST /voice/sessions/{id}/mode { mode }` mid-session. The session id, issue list and answers carry over (A). Hoard sends nothing when the mode is already active. On an error the mode stays as it was. After switching to Push to talk, Hoard starts sending marks; after switching to Call, it keeps the mic open.

## End and status

- `POST /voice/sessions/{id}/end` returns the ended `VoiceSession` (`state: "ended"`, `endedAt`). Hoard then closes the peer connection. Ending twice is a no-op on the client.
- `GET /voice/sessions/{id}` returns the state: current issue, answered, deferred. Hoard uses it to redraw after a reconnect (resume is V7).

## Errors

Every error body is `ApiError` `{ code, message }`; `@netting/client` throws `NettingError` with `status` and `code`.

Retries (`@netting/client`):

- 401 and 403 are never retried: the client throws at once (after a 401 it also stops calling until the device pairs again).
- 503 `speech_unavailable` is retried with backoff, 3 times by default (the client's `retries`), then thrown; Talk through then shows unavailable. 502, 504 and network errors are retried the same way.
- Other 4xx are never retried.

| Status | Code | Hoard shows |
| --- | --- | --- |
| 401 | (any) | Token refused: pair again (the client stops calling). |
| 403 | `forbidden` | This device has no `voice` scope. |
| 404 | `not_found` | The session is gone; start again. |
| 409 | `conflict` | The session is busy (e.g. a mode switch during a turn); try again. |
| 503 | `speech_unavailable` | Mainly on start (`POST /voice/sessions`): the host speech service is down; thrown after the retries; Talk through is unavailable. |
| 2xx with a body that does not match the schema | `bad_response` | Netting's answer did not match the contract. |
| no answer | `network_error` | Netting did not answer (after the retries). |

## Test client

`packages/netting-client/src/voiceTestClient.ts` (A) is the scripted client the V4–V7 tests drive, and a model for Hoard:

```ts
const vc = createVoiceTestClient({ client, transport, now });
await vc.start({ path: "/Shared/issues.md", mode: "push_to_talk" }); // create + WebRTC answer
await vc.pushToTalk(clipBytes, 2000);   // ptt.start, audio, ptt.stop (Push to talk only)
vc.onCaption((c) => ...); vc.captions;  // valid Caption messages, in order
await vc.switchMode("call");
await vc.status();                      // VoiceSession
await vc.end();                         // ended VoiceSession, closes the transport
```

- `client` is a `@netting/client` client (fetch injected). `transport` is a `VoiceTransport` stand-in for the WebRTC connection: `createAnswer(offer)`, `sendMark(PttMark)`, `sendAudio(clipId, bytes)`, `onCaption(fn)`, `close()`.
- It imports no network or vendor library. Audio goes only to the transport; the tests check that no HTTP body carries clip bytes.
- Tests: `packages/netting-client/test/voice-client.test.ts`; the recorded-call contract suite `packages/netting-api/test/contracts/hoard-voice.test.ts`.

## What Hoard's own run builds

The real H12 Talk-through screen: mic permission, the RTCPeerConnection behind a `VoiceTransport`, the hold-to-talk button, the Call/Push to talk picker and switch, the caption view, the error states above, and reconnect. Netting core does not build any Hoard UI.
