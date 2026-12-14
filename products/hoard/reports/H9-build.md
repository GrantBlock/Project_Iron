# H9 build report — Hrongar (Coder, Team A), 2026-12-14

Branch `hoard/H9-send-clip` (from `hoard/run`, H1–H5 and H7). Ticket `tickets/H9.md`, contract `app/TEST-CONTRACT.md` (H9), tests `e2e/h9-send-clip.spec.ts` (not edited).

## What was built
- **Send a clip** (`src/screens/jolt/JoltScreen.tsx`, `ClipCompose`): a "Send a clip" button on the Clipboard segment only, opening an inline panel: text area, Paste (only when `navigator.clipboard.readText` exists), Close, Send. Send is disabled while the text is empty or whitespace-only and while a send runs (a double tap sends once). Over 64 KB: `clip-error` "Too long: a clip can be up to 64 KB…", the text is kept, nothing is queued. After Send the text area clears and `clip-status` says `sent` or `queued` ("Offline · queued. It will send when Netting is back.").
- **Wire** (`src/jolt/sendClip.ts`): always `outbox.enqueue("clip", { type: "text", body })`, so one idempotency key per clip, an offline clip waits in the outbox and replays once. `sent` = the item left the outbox (the server answered 2xx); `queued` = offline, the pass was blocked, or not sent within 5 s; a server refusal shows an error. The contract's field is `body`, as the client already sends it.
- **Recent**: the list refetches on `clip.*` events, after a send and on every outbox change (replay), so a sent clip shows once, newest first. A row whose `sourcePC` is this phone's device name gets `data-from-phone="true"` and the source "[phone-N] · this phone". Text stays `textContent` only.
- **Fake** (`fake/routes/jolt.mjs`): `POST /jolt/clips` tags the clip with the calling device's name (the name chosen at pairing) instead of the fixed `[phone-1]`, so origin matches the paired phone, as Netting would.
- Styles in `src/screens/jolt/jolt.css` (Hoard tokens, 48 px controls). Unit tests `src/jolt/sendClip.test.ts` (empty, 64 KB edge, Paste detection).

## Assumptions (A)
- 64 KB = 65536 UTF-16 characters (contract). Checked before enqueueing.
- 5 s wait before an online send is reported as queued (it still sends from the outbox).

## Test results (HOARD_FAKE_PORT=4338)
- `pnpm lint` pass; `pnpm test` 290/290; `pnpm build` pass (via e2e webServer).
- `e2e/h9-send-clip.spec.ts` 22/22 and `e2e/h5-clipboard.spec.ts` 16/16 (both projects).
- Full e2e: 337 passed, 1 skipped, 0 failed (14.0 min).

## Issues
No H9 test issue: no ISSUES row added.
