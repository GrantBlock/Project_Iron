# H9 review r1 (Farengar, Reviewer Team A)

Branch `hoard/H9-send-clip`. Lint, unit tests (290) and build pass; `e2e/h9-send-clip.spec.ts` 22/22 (HOARD_FAKE_PORT=4338).

**Verdict: PASS.** No must-fix blockers (Stretch task). Suggestions below, none required.

1. **Once-only send (ok).** Every send goes through `outbox.enqueue` with one idempotency key. The online 5 s timeout only changes the label to "queued"; the item stays in the outbox with the same key, so the replay cannot double-send. A double tap is guarded by a ref and `busy`. The offline test checks one key and one clip on the fake.
2. **64 KB limit (suggestion).** `checkClip` counts UTF-16 characters, as the contract (A) says, not UTF-8 bytes. Multi-byte text (CJK, emoji) can reach about 192 KB (3 bytes per UTF-16 unit) before the check trips. Netting may then refuse it, and the app shows "Netting refused this clip". This is not a blocker because it matches the approved contract. Ask Grant whether to measure bytes (`new TextEncoder().encode(text).length`) in a follow-up, and add a non-ASCII test.
3. **Queued clip refused later (suggestion).** A clip shown as "queued" that is later rejected by the server leaves the outbox item in the rejected state with no message on the clip panel. Low risk.
4. **Paste (ok).** Shown only when `readText` exists. A denied read shows a message, and the text area is not changed.
5. **Text as text (ok).** Rendered via `textContent`; the test covers `<img onerror>`, `<script>` and `<b>`.
6. **Fake (ok).** `POST /jolt/clips` tags the clip with the paired device's name and falls back to `[phone-1]`. Tests are not weakened; no test files were edited beyond the new spec and helpers.
7. **Test strength (ok).** The spec covers the touch sizes, once-only delivery, Recent (no duplicate row), the 65536/65537 edge, offline replay and XSS. It has no non-ASCII size test (see 2).
