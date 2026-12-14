# V8 build (Hrongar)

Branch `netting/V8-hoard-contract`, on Lydia's tests `e3b6c525`.

## Built
- `@netting/api`: zod `VoiceMode`, `VoiceSession`, `IssueEntry`, `Turn` (endMs >= startMs), `PendingWrite`, `TranscribeJob`, `Caption`, `VoiceSessionCreate`, (A) `WebrtcOffer`, `VoiceSessionCreated`, `WebrtcAnswer`, `VoiceModeSwitch`, `PttMark`. `endpoints` voice responses named (`VoiceSessionCreated`, `VoiceSession`, `TranscribeJob`). `openapi.yaml`: the schemas, `$ref`s on the voice operations, 503 on `POST /voice/sessions`.
- `@netting/client`: `src/voiceTestClient.ts` (`createVoiceTestClient`, `VoiceTransport`), exported from the index. Audio and marks go only to the injected transport.
- `products/netting/docs/VOICE-CLIENT.md`: the Hoard contract.

## Results
- netting-api: 586/587; the one failure is ISSUES 45 (`ISO` undefined in the test; also breaks api `tsc`, so `pnpm build` is red).
- netting-client: voice-client 1/21 as written (ISSUES 46: invalid URL in the test's fake server; the test also fails client `tsc`); 21/21 on a temporary corrected copy (not committed).
- Everything else unchanged.

## Assumptions (A)
- `currentIssueId` any string; `fragSessionId` optional; clip ids `clip-<n>`; `pushToTalk` takes the stop mark from the clock after the hold; `end()` sends `{}`; a second `start` while live is refused locally.
- Not V8: `core/test/events/feed.test.ts` "retention default is 1000 events" times out (5 s) here, alone too; no core files changed.
