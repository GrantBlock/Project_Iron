# Hoard — Tester notes (checks agents can't do)

Lydia (Tester). Phones: `[grant-iphone]`, `[grant-android]` until Grant fills them in (OPEN-12). Cloud runs cover 390×844 and 360×800 in Playwright against the fake Netting server.

## Phone checks for Grant (SPEC "Morning handoff")
- [ ] Tailscale app on the phone connects to Grant's Headscale with the dashboard QR code
- [ ] The Netting CA installs and is trusted; Hoard shows Online
- [ ] Pair, then Revoke from the dashboard → Hoard returns to Pair
- [ ] A Frag note with an iPhone (HEIC) and an Android (JPEG) photo shows in Frag on a PC; location removed; Ask gets an answer
- [ ] A photo uploaded to Jolt opens in Collide's Recent on a PC
- [ ] Edit a `.md` on the phone, save, open it on a PC; edit both at once and check the conflict copy
- [ ] A dev server on a PC, marked "Show on phones" in Shatter, opens full screen in Hoard and in Shatter; live reload works on the phone
- [ ] Jolt Shared: open a PDF and a photo; copy a clip and paste it in a phone app
- [ ] Airplane mode: app opens on cache; a queued note sends once when back online
- [ ] Mobile data through the DERP relay: Home shows "relayed"
- [ ] fail2ban log on the host shows no ban for the phone after these checks

## Per-task notes
(added by each task's report)

### H1 (retest, Lydia)
Cloud: lint, build, 22 Vitest, 29 e2e pass (390x844, 360x800, fake server). Phone checks for Grant:
- [ ] Install to home screen (iOS Share, Android Install): the icon on the home screen is the gold Hoard icon, and it opens full screen at `/hoard/`
- [ ] Theme follows the system: switch the phone between Dark and Light; Hoard follows (dark is the default)
- [ ] Text size 200% (iOS Larger Text / Android font size at maximum): no sideways scrolling, nothing cut off, tab bar still tappable

### H2 (retest, Lydia)
Cloud: lint, build, 202 Vitest (incl. soak and review-r1), 35 e2e (1 skipped by design) pass against the fake server. Phone checks for Grant:
- [ ] Airplane mode: add a note in Hoard (it shows as pending), then reconnect; the note is sent once and appears once on a PC (no duplicate)
- [ ] After a session on a flaky network (walk between Wi-Fi and mobile data for a few minutes), the fail2ban log on the host shows no ban for the phone

### H3 (retest, Lydia)
Cloud: lint, build, 223 Vitest, 109 e2e (1 skipped by design) pass against the fake server. Phone checks for Grant:
- [ ] Install and trust the Netting CA on iOS (Settings > General > About > Certificate Trust Settings) and on Android (install as CA certificate); Hoard step 2 turns green
- [ ] Scan the dashboard QR with the phone camera (step 3); where the browser has no BarcodeDetector, typing the code works
- [ ] Pair in 6 steps or fewer from first opening Hoard to Home showing Online
- [ ] Revoke the phone in the dashboard; the next action in Hoard returns to Pair
- [ ] Settings > Forget this phone asks first, then returns to Pair

### H4 (retest, Lydia)
Cloud: lint, build, 245 Vitest, 169 e2e (1 skipped by design) pass against the fake server. Phone checks for Grant:
- [ ] Turn a PC off: Home shows it offline (grey) within 5 s while the app is open; turn it on and it goes gold again
- [ ] On mobile data (DERP relay): the computer shows amber "relayed"
- [ ] Airplane mode, then open Hoard: Home shows the cached computers with "Offline · as of [time]"
- [ ] Tap a computer: detail shows status, last seen, direct or relayed, and its apps with versions

### H5 (retest, Lydia)
Cloud: lint, build, 251 Vitest, 209 e2e (1 skipped by design) pass against the fake server. Phone checks for Grant:
- [ ] Upload an iPhone (HEIC) photo in Jolt: the row shows "Location not removed (HEIC)" (the location is kept, ISSUES 19)
- [ ] Upload an Android (JPEG) photo: open it on the PC and check it has no location (date, camera and orientation remain)
- [ ] The uploaded photo shows in Collide's Recent on a PC within 10 s and opens there
- [ ] Jolt Files: open a PDF and a photo in 2 taps or fewer; the PDF opens in the viewer or by Open/Download
- [ ] Clipboard: copy a clip from a PC and paste it in a phone app; a masked clip shows only "Masked clip"
- [ ] Share out a file and a photo from the preview to another phone app

### H6 (retest, Lydia)
Cloud: lint, build, 296 Vitest, 160 e2e (H6, H4, shell, allowlist; none skipped) pass against the fake server. Phone checks for Grant:
- [ ] A Frag note with an iPhone (HEIC) photo and an Android (JPEG) photo shows in that session on a PC, labelled "from [phone name]", within 5 s
- [ ] Ask in a session gets an answer that streams in on the phone
- [ ] Airplane mode: Ask is hidden and Note stays; write a note (it shows pending), reconnect; it is sent once and appears once on a PC

### H7 (retest, Lydia)
Cloud: lint, build, 236 Vitest, 153 e2e (1 skipped by design) pass against the fake server; 2 failures are the known `h3r1-coder` hardcoded port 4318 (fixed on H5). Phone checks for Grant:
- [ ] A dev server on a PC marked "Show on phones" in Shatter shows in Hoard Ports within 5 s and opens full screen in Hoard, and the same URL loads in Shatter
- [ ] Live reload works on the phone (edit a file on the PC; the page in Hoard reloads, including over its WebSocket)
- [ ] A frame-refusing app (X-Frame-Options DENY) shows the refused card and Open in browser opens it in the phone browser
- [ ] Stop the dev server: the port's dot turns red in Hoard

### H8 (retest, Lydia)
Cloud: lint, build, 288 Vitest, 106 e2e on the H8/H5/shell files (Hrongar's full run: 311 passed, 1 skipped) pass against the fake server. Phone checks for Grant:
- [ ] Edit a `.md` on the phone and save; open it on a PC within 5 s: it shows the new text
- [ ] Edit the same `.md` on the phone and a PC at once, save both: a `name (phone conflict).md` copy exists next to it and both texts are kept
- [ ] Airplane mode: edit a `.md` and save (it shows "Waiting to send"), reconnect: one save lands, no duplicate
- [ ] Close the app in the middle of an edit and reopen it: the text is back with "Restored unsaved changes" (Discard works)

### H9 (retest, Lydia)
Cloud: lint, build, 290 Vitest, 56 targeted e2e pass (full e2e 337 passed, 1 skipped) against the fake server. Phone checks for Grant:
- [ ] Send a clip from the phone (Jolt, Clipboard, Send a clip), then paste it on a PC: the text arrives once and Recent on the phone shows it tagged "this phone"
- [ ] Airplane mode: send a clip (it shows queued), reconnect; it arrives once on the PC, no duplicate
- [ ] Decide: 64 KB limit counts characters, not bytes (CJK/emoji can reach about 192 KB); measure bytes instead?

### H11 (retest, Lydia)
Cloud: lint, build, 333 Vitest, full e2e (521 passed, 1 skipped) pass against the fake server with a fake MediaRecorder. Stretch and Draft (not yet approved by Grant). Phone checks for Grant:
- [ ] iPhone and Android: Frag, Note mode, record an audio note (allow the microphone); it sends, and the transcript appears under the audio once Netting core's Parakeet runs
- [ ] Airplane mode: record an audio note; it shows pending with "Transcription needs Netting"; reconnect and it uploads once and is transcribed
- [ ] Decide a maximum clip length or size (none exists yet), and note that the Recording indicator keeps counting if you revoke microphone permission mid-recording

### H12 (retest, Lydia)
Cloud: lint, build, 325 Vitest, 134 e2e (H12, H6, H8, shell, allowlist) pass against the fake server with a stubbed transport. Phone checks for Grant, once Netting core's voice agent runs:
- [ ] Talk through a Frag session in Push to talk (hold, speak, release; the answer appears as text and is spoken), switch to Call mid-session (same session, transcript kept), then End
- [ ] The phone's mic indicator turns off after End, and also after Back (leaving the screen without End)

### H13 (retest, Lydia)
Cloud: lint, build, 293 Vitest, 15 H13 e2e plus 78 shell/home/allowlist e2e pass (full e2e 367 passed, 1 skipped) against the fake server with a fake Distill build. Phone and iPad checks for Grant, once Distill's web build is on Netting:
- [ ] Phone: Home, "Notes in Distill" opens Distill full screen (no tab bar); Back returns to Home
- [ ] iPad: the same, using the full screen; Back returns to Home
- [ ] Before the build is on Netting: the card shows "Distill isn't installed on Netting yet"
- [ ] Decide (ISSUES 40): accept same-origin Distill, or give it its own origin. Note: `allow=""` will block the microphone for Distill audio until revisited

### H10 (final run, Lydia)
Cloud: lint, build, 340 Vitest (42 files), full e2e 573 passed, 1 skipped (ref board at 360, by design) against the fake. Phone checks for Grant, from the test URL (`pnpm build && node fake/server.mjs`, `http://localhost:<port>/hoard/`, reachable from the phone over Tailscale or the same network; install needs a secure context, so HTTPS or localhost):
- [ ] iPhone Safari: open the test URL, Share, "Add to Home Screen"; the Hoard icon appears and opens full screen (no Safari bars)
- [ ] Android Chrome: open the test URL, menu, "Install app"; the icon appears and opens standalone
- [ ] On both: pair, visit Home, close the app, turn on airplane mode, open from the home screen icon; Home shows cached data with "as of" in about 2 s or less

## Success criteria -> tests (H10, Lydia)
Cloud specs are in `products/hoard/app/e2e/`; Vitest in `src/` and `packages/`. "Only Grant's phones" lists what a fake and Chromium cannot show.

| # | Criterion | Spec files | Only Grant's phones |
| --- | --- | --- | --- |
| SC1 | Pair in 6 steps or fewer, incl. CA (`h3-pairing`: "CA not trusted: step 2 fails...") | `h3-pairing.spec.ts`, `h3-connection.spec.ts` | Real QR scan, Tailscale app, installing and trusting the Netting CA on iPhone and Android |
| SC2 | Home online/offline within 5 s | `h4-home.spec.ts` | Real machines going on and off |
| SC3 | Jolt Shared file opens in 2 taps; previews | `h5-files.spec.ts`, `h5-preview.spec.ts` | PDF and photo on real iOS and Android viewers |
| SC4 | Upload reaches Shared on the fake (checksum, GPS removed) | `h5-upload.spec.ts` | Shows in Collide's Recent within 10 s and opens for markup (no automated test) |
| SC5 | Save lands on the fake with the base etag; conflict keeps both | `h8-markdown.spec.ts`, `h8r1-coder.spec.ts` | 5 s to a PC and the PC-side open (no automated test); edit on phone and PC at once, check the conflict copy |
| SC6 | Frag note/photo "from [phone-1]"; Ask streams (H11 audio note and H12 Talk through are Stretch, extra) | `h6-frag.spec.ts`, `h6r1-coder.spec.ts`, `h11-audio.spec.ts`, `h12-talk-through.spec.ts` | HEIC (iPhone) and JPEG (Android) photos, location removed, real Frag answer |
| SC7 | "Show on phones" port in Hoard within 5 s, full screen | `h7-ports.spec.ts` | Real dev server with live reload on the phone; same URL loads in Shatter's viewing area (no automated test, Shatter is not in the fake) |
| SC8 | Offline open under 2 s, outbox once | `h10-test-build.spec.ts`, `h4-home.spec.ts`, `sw.spec.ts`, `h6-frag.spec.ts` (offline Note once), `h8-markdown.spec.ts` (offline save once), `h9-send-clip.spec.ts` (offline clip once), Vitest `packages/netting-client/test/outbox.test.ts` | Airplane mode on both phones, queued note sends once |
| SC9 | Traffic only to Netting origin and port subdomains | `allowlist.spec.ts`, `h10-test-build.spec.ts`, `h7-ports.spec.ts` | A real phone's traffic in the Netting log shows only the Netting origin and port subdomains |
| SC10 | Revoke wipes cache, back to pairing | `h3-pairing.spec.ts` ("revoke on the fake, next request: token, cache and outbox wiped"), `h3-connection.spec.ts` ("revoked" wipes and shows S0); `h3-settings.spec.ts` (Forget, extra) | Revoke from the real dashboard |

| # | Acceptance (Run 1) | Spec files | Only Grant's phones |
| --- | --- | --- | --- |
| A1 | Must tasks Done; Vitest (in `src/`, `app/test/`, `packages/netting-client/test/`) and Playwright (`phone-390` 390x844, `phone-360` 360x800) | all `e2e/*.spec.ts`, `pnpm test` | none |
| A2 | SC1-10 pass against the fake and are listed here | this table | the right-hand column above |
| A3 | Network test: Netting origin and port subdomains only | `allowlist.spec.ts`, `h10-test-build.spec.ts` | none |
| A4 | No token or secret in repo, logs, caches, URLs; masked clip never full | `h3-pairing.spec.ts` ("token never in the URL, DOM, storage..."), `h10-test-build.spec.ts`, `h5r1-coder.spec.ts` (masked clip never fetched or stored) | fail2ban log shows no ban for the phone |
| A5 | Never retries 401/403; soak under 1 failed auth/min | `h3-pairing.spec.ts` ("401 on pairing is never retried"), Vitest `packages/netting-client/test/auth.test.ts`, soak `packages/netting-client/test/soak.test.ts` | none |
| A6 | Offline open under 2 s; outbox replays without duplicates | `h10-test-build.spec.ts`, `h4-home.spec.ts`, `client.spec.ts` | Airplane mode on a real phone |
| A7 | Shell matches mobile pattern, tokens, mark, 44 px, 200% text | `shell.spec.ts`, `pwa.spec.ts`, `h10-test-build.spec.ts`, Vitest `test/mark.test.tsx`, `test/tokens.test.ts` | Look and feel on both phones, install to home screen |
| A8 | Draft PR into `development` open; nothing merged by an agent | none (process, checked on GitHub) | Grant merges |
