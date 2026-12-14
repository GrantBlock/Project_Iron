# H10 review r1 (Farengar)

**Verdict: CHANGES** (table edits only; the spec and contract are fine).

Checked: lint clean; `e2e/h10-test-build.spec.ts` 30 passed (both viewports, port 4338). The "H10 test contract" section matches the spec. The CDP check filters only `in-incognito` (the one `.filter` in the spec); every other installability error fails the test. Good.

## Corrections to the "Success criteria -> tests" table in TESTER-NOTES.md

1. **SC3**: drop `h8-markdown.spec.ts` (it covers editing, not opening in 2 taps or previews). Use `h5-files.spec.ts`, `h5-preview.spec.ts` ("any file opens in 2 taps or fewer from the folder it is in"; image, PDF, Markdown, text preview titles).
2. **SC4**: `h5-upload.spec.ts` proves the upload lands in the fake's Shared folder (checksum, GPS removed), but no test measures 10 s and nothing can show Collide's Recent. Say "upload reaches Shared on the fake" in the criterion column, and put "shows in Collide's Recent within 10 s and opens for markup" in the phone column only (it is already there; do not claim 10 s as covered).
3. **SC5**: `h8-markdown.spec.ts` checks the saved body and etag, not 5 s. Reword to "save lands on the fake with the base etag; conflict keeps both (`h8-markdown`, `h8r1-coder`)". Add "5 s to a PC" and the PC-side open to the phone column.
4. **SC7**: `h7r1-coder.spec.ts` only tests hostile proxyUrls; remove it. Keep `h7-ports.spec.ts` (5 s test, full-screen view). Add to the phone column: "same URL loads in Shatter's viewing area" (no automated test; Shatter is not in the fake).
5. **SC8**: `client.spec.ts` only checks state shape, IndexedDB name and no token in URLs; it does not cover replay-once. Replace with `h6-frag.spec.ts` (offline Note sent once), `h8-markdown.spec.ts` (offline save lands once), `h9-send-clip.spec.ts` (offline clip replays once), plus Vitest `packages/netting-client/test/outbox.test.ts`. Keep `h10-test-build.spec.ts`, `h4-home.spec.ts`, `sw.spec.ts`.
6. **SC9**: the phone column "DERP relay: Home shows relayed" belongs to no criterion 9 check. Use "a real phone's traffic in the Netting log shows only the Netting origin and port subdomains", or "none". Spec files are correct.
7. **SC10**: `h3-settings.spec.ts` covers Forget this phone, not revoke. Add `h3-connection.spec.ts` ("revoked (401 on the stored token) wipes and shows S0") and keep `h3-pairing.spec.ts` ("revoke on the fake, next request: token, cache and outbox wiped"). Forget can stay as extra.
8. **SC1**: the CA step is covered by `h3-pairing.spec.ts` ("CA not trusted: step 2 fails..."); add that to the criterion column so the "incl. CA" claim is traceable. Real CA trust stays phone-only.
9. **A5**: `client.spec.ts` does not test 401/403 or the soak, and the soak is not in `app/test/`. Replace with: `h3-pairing.spec.ts` ("401 on pairing is never retried"), `packages/netting-client/test/auth.test.ts`, and the soak in `packages/netting-client/test/soak.test.ts`.
10. **A1**: say Vitest runs in `src/`, `app/test/` and `packages/netting-client/test/` (one line), and that e2e runs at 390x844 and 360x800 (the `phone-390` and `phone-360` projects).
11. **A4**: "masked clip never full" is covered by `h5r1-coder.spec.ts` (masked clip never fetched or stored); `h9-send-clip.spec.ts` is about sending, so drop it from A4. Add `h3-pairing.spec.ts` ("token never in the URL, DOM, storage...") is already listed; keep.
12. **A7**: the inlined mark and tokens are checked in `shell.spec.ts` plus Vitest `test/mark.test.tsx` and `test/tokens.test.ts`; add those two Vitest files.

## Criteria with no automated test of their stated number
- SC4 "within 10 s" in Collide's Recent: no automated test, phone-only (see 2).
- SC5 "within 5 s" to a PC: no timing test, phone-only (see 3).
- SC7 "same URL loads in Shatter's viewing area": phone/Shatter-only (see 4).
- A8 (draft PR open, nothing merged by an agent): process, correctly marked "none".

Everything else maps to a spec that really covers it (titles grepped).
