# V8 review r1 (Farengar)

Branch `netting/V8-hoard-contract` at `7d094021`. Scope: voice schemas, endpoints, openapi, `voiceTestClient.ts`, `docs/VOICE-CLIENT.md`.

**Verdict: CHANGES** (one doc item).

## Checks
- `git diff origin/netting/run -- products/hoard`: empty.
- `pnpm install && pnpm build`: pass. `pnpm test`: 1432 pass, 1 fail: `core/test/events/feed.test.ts` "retention default (A) is 1000 events" times out (5 s). No core file is in the V8 diff and the build report says it fails alone too; not a V8 failure (not re-run on `netting/run`).
- Schemas match VOICE.md "Data model" names and fields (`VoiceSession`, `IssueEntry`, `Turn`, `PendingWrite`, `TranscribeJob`) plus `Caption`, `VoiceSessionCreate`; `fragSessionId` optional is the marked (A). Extra (A) shapes are marked.
- All eight voice rows in `endpoints.ts` have scope `voice`, with named responses; `openapi.yaml` has all eight operations with `x-netting-scope: voice` and `$ref`s.
- Scripted client: HTTP only through the injected `client` (token in the Authorization header, never in a URL); audio, marks and captions only through the injected transport; no network or vendor import; invalid captions dropped; responses parsed with the api schemas.
- Lydia's fixes keep intent: `ISO` defined in the test; base `https://netting-host.example` in tests only, placeholder `[netting-host]` stays in docs.
- VOICE-CLIENT.md: placeholders only, headings as the ticket lists, H12 build list present, data-channel and error table present.

## Blocking
1. **VOICE-CLIENT.md Errors: retry behaviour is incomplete and misleading.** The client (`client.ts`) never retries 401 or 403, but the doc says so only for 401 ("the client stops calling"); 403 is silent. It also says 502/503/504 are retried with backoff, while listing 503 `speech_unavailable` as a Hoard error state, without saying that the client retries it (default 3) and only then throws. Fix: state "401 and 403 are never retried"; state "503 `speech_unavailable` is retried with backoff, then thrown; Talk through shows unavailable".

## Nits (not blocking)
- Only `POST /voice/sessions` lists 503 in openapi; the doc table reads as if every voice call can return it. Say "mainly on start".
- Doc says the `ptt.stop` is not before the start; the client does not clamp `atMs` if an injected clock goes backwards.
- `start()` calls `transport.createAnswer` before the session is stored; if it throws, the created server session is never ended (orphan). Test client only; Hoard H12 should end it.
- `V8-build.md` cites ISSUES 45/46; the rows are now 47/48.
- `PendingWrite.issueId` is `Id` while `currentIssueId` is any string (A); keep consistent when V6 fixes issue id format.
