# H12 review r1 — Farengar (Reviewer, Team A), 2026-12-14

Branch `hoard/H12-talk-through` vs `hoard/run` (H13 ignored). Checked: lint 0 problems, `pnpm test` pass, `pnpm build` pass, `e2e/h12-talk-through.spec.ts` 22/22 (`HOARD_FAKE_PORT=4328`).

**Verdict: CHANGES** (item 1 only is a blocker; items 2-3 are should-fix, may follow in the same pass).

## Must fix
1. **Hot mic if End/Back lands while `getUserMedia` is pending.** `store.ts` `startTalk` awaits `transport.getMic()`. `endTalk()` calls `transport.close()` at once, but the real transport assigns `stream` only when `getUserMedia` resolves (user grants the prompt after tapping End/Back). After that, `if (!mine()) return;` never closes it, so the mic stays captured (browser mic indicator on) until the page is reloaded. Fix: in `startTalk` call `transport.close()` when `getMic` resolves and `!mine()`, and/or give the real transport a `closed` flag so `getMic` stops tracks it receives after `close()`.

## Should fix
2. **Mic stays captured after a failed start.** If `connect` or the `/answer` POST throws, the state becomes `failed` but the stream and peer connection stay open until End (track only disabled). Call `transport.close()` in that catch.
3. **No release when the host is lost mid-session.** The screen has no reaction to the connection going offline (VOICE.md: the voice agent has no offline mode). In Call the mic track stays enabled while the link is dead. Suggest ending (or at least muting and showing a notice) when `useTalkAvailable()` turns false. Also consider `pagehide`/`visibilitychange` muting; not required.

## Checked, no change needed
- Release on End, Back (popstate), unpair and a new `startTalk` (`endTalk` stops tracks, closes channel and peer connection, clears the audio element, unsubscribes the stream, posts `/end`; also ends a session made after End was pressed). Aside from items 1-2.
- Hidden, not disabled, with no host on both entry points (`frag-talk-through`, `preview-talk-through`, `.md` only); test passes.
- Mode switch posts `/mode` once, keeps the session id and transcript, rolls back with a notice on failure, releases a held clip first.
- `window.__hoardVoiceTransport`: read only from `window` at session start; no URL, storage or server input feeds it. Setting it needs script already running in the app's origin, which could equally replace `fetch`; but it is present in production builds, as `window.__hoard` is (hook.ts). Optional hardening (not required): ignore it unless built for e2e.
- Agent text: turns render as React text nodes (no `dangerouslySetInnerHTML`).
- Draft contract: `POST /voice/sessions { kind: "talkthrough", path, mode }`, `/answer`, `/mode`, `/end`, `GET` match VOICE.md; everything marked Draft (not yet approved by Grant); extras (`voice.turn`/`voice.state` events instead of the data-channel captions, `turns` on the session, `frag:<id>` path) are logged as (A) in ISSUES 50/52. Starting always in Push to talk and switching is consistent with the ticket; VOICE.md's "pick mode" at start is not offered (note for Grant).
- Planner-approved test edits are as proposed: ISSUES 51 (typed cast in `helpers/talk.ts`, marked) and 53 (open `notes.md` preview online, then `goto("/hoard/")`, marked). No other test changes; lane is `products/hoard` only; no secrets.

Farengar
