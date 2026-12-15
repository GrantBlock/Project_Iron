# T13 — History labels "User:" / "Assistant:" (Grant 2026-12-14, ISSUES 7)

**Level:** Must (next run, small) · **Branch:** `frag/T13-labels` · **Depends on:** T5.

## Build
The chat history sent to the engine is labelled `User:` and `Assistant:` instead of `Grant:` and `Frag:`, so no person's name is sent. Lydia changes `app/src/frag/prompt.test.ts` ("labelled Grant and Frag") to the new labels first (Grant-approved change, not a weakening); then the Coder switches them. The history stays fenced and quoted.

## Acceptance
- The built prompt contains no `Grant:` or `Frag:` label; each turn is `User:` or `Assistant:`.
