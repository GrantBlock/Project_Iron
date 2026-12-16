# Netting core — Tester notes (checks agents can't do)

Lydia (Tester). Placeholders: host `[netting-host]`, `[headscale-url]`, PCs `[pc-1]`, `[pc-2]`, `[pc-3]`. Cloud runs use fakes for Headscale, GPU, OS metrics, VNC, clipboard, credential stores and the AI service (`SPEC.md` §8).

## Host checks (Grant, the Boxx) — NT14, NT16
- [ ] `SPEC.md` §7.1 install on the Boxx; reboot; the hub's Services tab is all green (NA1)
- [ ] GPU figures from `nvidia-smi` (NT04, NT10)
- [ ] DERP from a phone on cellular; Home shows "relayed"
- [ ] fail2ban ban and unban on 443
- [ ] Disk full; one mirror drive pulled → red on Services (NA15)

## Windows checks (Grant) — NT10, NT14
- [ ] Agent installs offline (resedit route), adds the CA after consent, stores its token in Credential Manager, uninstalls cleanly (NA16)
- [ ] NT14: build the offline Agent installer on Windows by the resedit route (`install/agent/windows/installer-spec.md`), no Wine; install, CA consent, Credential Manager token, uninstall leaves nothing behind (NA16)
- [ ] Clipboard private flags respected; a fake key is blocked and never reaches the host (NA7)
- [ ] UltraVNC starts only on request, View only first, stops on disconnect (NA11)
- [ ] Electron desktop app opens with the taskbar in order Netting, Shatter, Collide, Frag, Jolt, Distill, Burst (NA13)

## Linux PC checks (Grant) — NT10, NT11
- [ ] Agent `.deb` install and uninstall; libsecret token store
- [ ] Clips on X11 and on Wayland (`wl-clipboard`)
- [ ] x11vnc or wayvnc on request

## Precondition for NA1 (read first)
The host `.deb` does not yet ship the core and speech programs (`/usr/lib/netting/{core,speech}/main.js`) or core's `--bind` / `--data-dir` flags (NT14 gap, ISSUES 16 and 29; NT14 review r1). Until a later ticket adds them, the SPEC §7.1 install leaves core stopped and the Services tab cannot go green. Do the NA1 host check only after that ticket lands. Everything else in the .deb (units, Headscale config and ACL, fail2ban, first-run page, postinst/prerm) can be checked now.

## Grant: test after the run (HANDOFF order)
Each step names its acceptance criterion. `[netting-host]`, `[headscale-url]`, `[pc-1]`, `[pc-2]`, `[pc-3]` are placeholders.
1. [ ] SPEC §7.1 on the Boxx; reboot; hub Services tab all green: core, Headscale + DERP, speech, CalDAV, fail2ban, CA (NA1; needs the precondition above).
2. [ ] Enrol two Windows PCs and one Linux PC; each online within 5 s, figures refresh every 10 s while the PC is open in the hub (NA3).
3. [ ] Pair a phone over cellular data in 6 steps or fewer; Home shows direct or relayed (NA4).
4. [ ] Shared file round trip between PCs; edit the same file on two PCs with one offline: stale write gets 412, both versions kept (NA6).
5. [ ] Copy a fake key on a PC: blocked, can't be pinned, nothing reaches the host (NA7).
6. [ ] Set your AI service in the hub and press Test (NA8).
7. [ ] Request VNC to a PC: View only first, then Control; it stops after you disconnect (NA11).
8. [ ] Revoke a PC: it loses access within 5 s and its agent link closes (NA5).
9. [ ] Run 1b: talk through an issues file from Hoard (NA10; Run 1b).

## Per task (checks the cloud could not do, on real hardware)
The cloud used fakes for Headscale, nvidia-smi, Windows Credential Manager, libsecret, clipboard private flags, X11/Wayland, UltraVNC/x11vnc/wayvnc, websockify, Radicale, systemd, dpkg and Electron. Cloud tests for each task are in its `TEST-CONTRACT.md` section and `reports/NTnn-build.md`.

| Task | Cloud tested with | Grant runs on real hardware | NA |
|---|---|---|---|
| NT01 scaffold | Node 22, in-process Fastify | On the Boxx and a Windows PC: `node --version` is 22; core `GET /api/v1/health` answers; the `__netting` test hook is absent in the installed build (404) | NA2 |
| NT02 netting-api/client | Recorded calls, fake core | From a PC, point `netting-client` at the real core: pair, list nodes, open the event feed, unplug the network for 10 s and plug it back; the feed resumes with no gap; a 401 is not retried | NA9, NA5 |
| NT03 identity | Fake Headscale (node expiry) | Create a member user; pair `[pc-1]` with a code; reuse the same code (rejected); revoke `[pc-1]` in the hub; confirm Headscale marks the node expired (`headscale nodes list` on the Boxx) and the PC gets 401 within 5 s | NA4, NA5 |
| NT04 devices | Fake Headscale adapter, fake agent link, fake OS figures | Real tailnet: a new PC shows online within 5 s; unplug its network, it goes offline; with the PC's page open the figures change every 10 s; on the Boxx, CPU, RAM and storage match `htop` and `df`; GPU figures match `nvidia-smi` (name, memory, utilisation); authorise one folder as a root on a Windows PC (`C:\Users\...`, shown to core as `/c/Users/...`) and browse it from another PC | NA3 |
| NT05 events | In-process SSE | From a PC and a phone through Headscale and DERP: publish a Shared write; the other device sees it in 1 s; lock the phone 2 minutes, unlock; it back-fills; a long idle stream stays alive through the 15 s heartbeat | NA6 |
| NT06 Shared store | `tmp` dirs, fake `statfs` | On the Boxx with the real mirror: write on `[pc-1]`, it shows on `[pc-2]` and `[pc-3]` within 5 s; stale write 412; Trash restore; fill `/srv/netting` toward the quota: the hub reports used, free and per-user; pull one mirror drive: Services tab turns red (`mdadm --detail /dev/md0` agrees); a power cut during a write leaves no zero-length file (fsync) | NA6, NA15 |
| NT07 clips | Fake agent, fake clipboard | Copy text on `[pc-1]`, pin it: it shows on `[pc-2]` within 2 s; Pull it; copy a fake key (e.g. a made-up `AKIA...` string, or from KeePassXC): it can't be pinned or pulled, and `grep` of the core data dir (`/srv/netting`, `/var/lib/netting`) finds neither the key nor any unpinned clip | NA7 |
| NT08 sessions | In-process | With Shatter and Frag fixtures (or the real apps): save, reload on another PC; a PUT that drops an item is rejected 409 (append-only); `voice` kind is 400 until Run 1b | (stretch) |
| NT09 AI router | Fake AI service | Hub AI tab: enter your real Claude key (never in chat or the repo), press Test; run one request; check `journalctl -u netting-core` holds no prompt or reply text, only ids; stop core: apps hide AI actions unless the Claude Code CLI is signed in. **Real Claude/OpenAI/local clients are not built yet** (ISSUES 11); until they are, only the fake path exists | NA8 |
| NT10 Agent | Fake credential store, fake clipboard, fake `nvidia-smi`, fake VNC | **Windows:** install the Agent, enrol with a code, accept the CA prompt (declining must leave the CA untrusted), confirm the token is in Credential Manager (`cmdkey /list` or Control Panel > Credential Manager) and not in `%APPDATA%\...\agent-state.json`; copy from a password manager or a KeePass entry: private-flag clips are blocked (Windows `ExcludeClipboardContentFromMonitorProcessing` and `CanIncludeInClipboardHistory` formats); the Agent listens only on `127.0.0.1:3800` (`netstat -ano`). **Linux:** token in libsecret (`secret-tool search ...`, needs a desktop keyring); clips on X11 (`xclip`) and on Wayland (`wl-clipboard`, `wl-paste --watch`); password-manager window titles/process names blocked | NA3, NA7 |
| NT11 Remote | Fake VNC servers, fake websockify peer, fake probes | Agent `allowVnc` is off by default: turn it on per PC. **Windows:** UltraVNC starts only on request, View only first, stops on disconnect; check its password-stdin flag (`winvnc -password-stdin`) really works and that no password is on the command line (Process Explorer). **X11 Linux:** `x11vnc -passwdfile /dev/stdin` works; **Wayland:** `wayvnc --config=/dev/stdin` works; confirm each binds only the tailnet address (`ss -ltnp`), and nothing is left running afterward (`ps`). From `[pc-2]` or a phone open noVNC through core; the one-time password shows once in the POST response only; a ticket works once and expires in 60 s; Control is refused for a member who is not owner or admin; 30 min idle stop; revoke the target PC and the session ends. **Ports:** register a dev port on `[pc-1]`, open `<id>.ports.[netting-host]` from a phone (`?mobile=1`), HTTP and WebSocket work, the cookie is host-only, a port outside the tailnet range is refused | NA11 |
| NT12 schedules | Fake Radicale, fake clock | On the Boxx: `/dav/` reaches the real Radicale (`curl` with a token, then add the CalDAV account on a phone calendar app and see an event); `..` paths are 400; run Burst's A14 contract suite against the real core (it passes); run the Netting hook script from a real Claude Code session and see the run in Burst; systemd timers listed as runs; check the DST occurrences 2027-03-13/14/15 (06:30Z, 06:30Z, 05:30Z for the midnight-thirty RRULE) | Burst A14 |
| NT13 desktop app | jsdom (Vitest) | Windows: launch the Electron build (`pnpm --filter app electron` or the installer when it exists); the taskbar order is Netting, Shatter, Collide, Frag, Jolt, Distill, Burst; the upper tab bar shows the active app's tabs; stop core: a clear unreachable state shows; compare with the reference screenshots (Playwright run, not yet in the suite) | NA13 |
| NT14 install | `dpkg-deb` layout, shell lint, fake `systemd`, no real Headscale | Ubuntu 24.04 (VM first, then the Boxx): `sudo apt install ./netting-host_*.deb`; `systemctl status netting-core headscale radicale fail2ban`; `core.env` holds only the tailnet IP; secrets under `/etc/netting/secrets` are 0600; `systemctl` restart after reboot; `fail2ban-client status` shows both jails; fail2ban ban and unban on 443 (`fail2ban-client set <jail> unbanip`); `/setup` answers only on loopback and only until setup is done; `apt purge` keeps data (see GUIDE); DERP from a phone on cellular, Home shows "relayed"; Headscale accepts the ACL and `tag:host` / `tag:pc` tags work on the installed version; Let's Encrypt certificate for `[headscale-url]` issues. **Windows:** build the offline Agent installer by the resedit route (`install/agent/windows/installer-spec.md`), no Wine; install per-user, CA consent, Credential Manager token, uninstall leaves nothing (check `%LOCALAPPDATA%`, the registry Run keys, Credential Manager, the CA store). **Linux:** Agent `.deb` install and `apt remove`; postinst never trusts the CA by itself | NA1, NA16 |
| NT15 security | In-process, fake egress | On the Boxx: `ss -ltnp` shows core only on the tailnet IP and loopback; from the LAN, `curl -k https://<lan-ip>:<core-port>` gets no answer; `curl -H 'Host: evil'` over the tailnet is 421; 10 bad pairing attempts slow down; a 2 MB body is 413; `tcpdump`/firewall log of core and Agent for an hour shows only the AI host, tailnet peers/DERP, Let's Encrypt and package sources; run the secrets scan over the installed tree and the logs | NA2, NA12, NA14 |

## Known follow-ups (not blocking; from reports, reviews, ISSUES)
**Install and host (NT14, NT15)**
- Host `.deb` lacks core/speech bundles and `--bind`/`--data-dir` flags (ISSUES 16, 29): NA1 precondition. `NETTING_TAILNET_IP` must exist before `--bind` is valid.
- systemd hardening missing on core, speech and Radicale: `RestrictAddressFamilies`, `PrivateDevices`, `ProtectKernel*`, `SystemCallFilter`.
- NR2 r2 (A): first-run ends through `POST /setup/complete` (loopback peers only, only with `--first-run`, needs an admin user, JSON body `{}`, idempotent; 409 without an admin). It calls `completeSetup()`: speech token, then `/var/lib/netting/setup-done`. Stopgap until the setup wizard exists; there is still no production route that creates the first admin user. Host check: `curl -sk -X POST -H 'content-type: application/json' -d '{}' https://127.0.0.1/setup/complete` then `ls -l /var/lib/netting/speech-ai.token` is `-rw------- netting` and `netting-speech` becomes active.
- `tagOwners` uses an empty `group:admin` (ISSUES 16): confirm tags via preauth keys on the installed Headscale. Headscale key format (`privkey:<64 hex>`) is checked only against the doc, not the installed version (ISSUES 30).
- GUIDE step 6 (key rotation) is wrong after setup: the unit is skipped by `ConditionPathExists=!/var/lib/netting/setup-done`; run `/usr/lib/netting/netting-headscale-key` as root instead.
- fail2ban TLS-flood filter is untested and Draft; add the LAN subnet to `ignoreip` per the guide.
- Egress: redirects and DNS rebinding are open (hostname allowlist is by name, not resolved IP); a `limits` test for a non-JSON body over 1 MB; secrets scan misses `AIza`, `sk_live_`, Bearer literals and high-entropy `KEY=`; brute-force table keyed per address (IPv6 /64 not grouped).
- The wizard (D5) must call `completeSetup`; `createCore` without `egressAllowlist` leaves the AI endpoint unchecked (direct callers only).

**Core (NT03-NT09, NT12)**
- NT03: `fails` map sweep; PATCH can demote the last admin; wrong `kind` with a valid code is not counted; `trustProxy` when a reverse proxy lands; `DELETE /users/{id}` other than last-admin guard is 405.
- NT04: `fs/file` needs nosniff + attachment; heartbeats not rate-limited and prune scans each time; frames on a replaced/revoked socket still processed until close; Headscale call has no 2 s timeout; Agent `fs.list` data not validated; `PUT roots` needs only `status` scope; event ids are per core, not per user (ISSUES 15).
- NT05: `close()` takes about 3.8 s after an aborted SSE fetch (test-only).
- NT06: multi-step writes not in a DB transaction and orphan blobs never swept (N3); old versions are outside quota (N5); `GET /versions` and `/trash` scope text differs from the contract (N6); `uploadId` ignored; `Idempotency-Key` ignores a changed path; 20 MiB body limit applies to `PUT /files/:id`; a part PUT racing maintenance can leave an orphan dir; 24 h TTL, 20-upload cap and inline allowlist are (A) awaiting Grant.
- NT07: `/pins/{id}/blob` lacks nosniff and attachment; core trusts the Agent's filter status for image/file pins; no explicit size cap on device pin and pull (1 MiB frame); deleted pin bodies linger in SQLite free pages/WAL (secure_delete or VACUUM); no `LICENSE` file for the vendored Apache-2.0 code.
- NT09: client abort before the first chunk holds a queue slot, aborted waiters still run upstream, no abort-mid-stream test; `ai_requests` unindexed and unbounded; AI tables outside `migrate`; real Claude/OpenAI/local clients and the host secret store are later tickets.
- NT12: per-run event count and payload size uncapped and `build()` refolds the ledger each post (O(n^2)); the `/log` tail-cap test takes about 27 s (seed rows directly); `/dav/` needs only a valid token, not the `schedules` scope; shared schedules and runs across users are (A).

**Remote (NT11)**
- VNC password-on-stdin flags for x11vnc, wayvnc and winvnc are unverified on real binaries (ISSUES 40); default process adapter untested.
- Target check accepts only 100.64.0.0/10 and fd7a:115c:a1e0::/48; there is no per-device address book, so the default adapter resolves no host and ports read down until one exists (ISSUES 38, 40). Remote sessions live in memory: a core restart drops every bridge.
- Review r1 left: how noVNC receives the password client-side (N2, Planner to confirm); ticket in the query string (N3); no concurrent-session cap (N4); hop-by-hop headers (N5); no role re-check on an existing port cookie (N6); `servername` with an IP literal (N7); stale sessions never pruned (N9). Remote and This PC tabs in the app are still placeholders.

**Agent (NT10)**
- Revoked is a dead end (cannot re-enrol without restart); `fetch` follows redirects with the device token and forwarded calls have no timeout; forwarded request headers pass `cookie`, `origin`, `referer`; `extraPatterns` regexes unchecked for catastrophic backtracking; `agent-state.json` should be mode 0600; clips live in memory only (lost on restart); Windows roots `C:\...` rely on Agent normalisation to `/c/...`; Electron and the Linux process-name denylist are untested on real systems.

**Desktop app (NT13)**
- D2 launcher button, icons and active bars skipped; D4 Add device is a code only (no QR or CA profile); D5 first-run and D7 conflict window absent; D8 This PC and Remote are placeholders; tray lacks this PC's name; `amber` unused; pairing body hard-codes `[pc-1]` and `windows`; Playwright and reference screenshots for NA13 not in the suite; `app/test/desktop-app.test.tsx` lacks the SPDX header.

**Not tested at all in the cloud:** the real UltraVNC, x11vnc and wayvnc binaries; NA9 per-app suites exist but real-core runs by each app wait for their change runs; NA10 is Run 1b.

## Run 1b (voice): real-hardware checks (Grant; NA10, VOICE.md success criteria 1-8)
Lydia (V9). The cloud used fakes for models, GPU, ffmpeg media, Pipecat/WebRTC, Kokoro, the tailnet and the speech `ai` token. Placeholders: `[netting-host]`, `[phone]`, `[pc-1]`, `[hoard-url]`, `[placeholder]` hashes. Boxx = RTX A4000. Target figures marked (A) are VOICE.md assumptions. Never paste keys or real transcripts into the repo or chat.

**Setup first (V1, V4; ISSUES 43)**
- [ ] Models: run the speech installer on the Boxx; Parakeet, Kokoro and the VAD model download. The three sha256 in `MODELS` are `[placeholder]` `000...0`: it must refuse them. Pin the real hashes (ISSUES 43), re-run: checksums match; flip one byte of a model file, re-run: `ChecksumError`, nothing replaced. Tell Lydia/Hrongar the real hashes and the config key for `httpSpeech` in `main.ts` (still unwired). Models live outside `speech/.venv` (ISSUES 44).
- [ ] Align `install/host/systemd/netting-speech.service` (runs `node .../speech/main.js --bind 127.0.0.1:3810`) with the real `python -m netting_speech` on 8765 (V1 review nit 4); `systemctl status netting-speech` is green on the hub Services tab.
- [ ] `ai`-scope token: at host setup issue a device/app token with scope `ai` for the speech service (V4 review). Without it `CoreLlm` fails: a reply turn gives 503. With it, one turn works and `journalctl -u netting-core` holds ids only, no prompt or reply text. Revoke it: the next turn fails cleanly.

**Speech on the GPU (V1-V3; criteria 2, 7)**
- [ ] `nvidia-smi` shows Parakeet and Kokoro resident on the A4000, idle VRAM sane.
- [ ] Parakeet: a 60 s clip transcribes with timed segments; note real-time factor. `POST /tts` first audio chunk under 300 ms (A) over 20 runs (record median and worst). Transcription running in the background does not stall TTS beyond that (TTS has priority over BATCH; no aging, V3 review).
- [ ] ffmpeg: real `.m4a` (phone voice memo) and `.webm` (browser recording) transcribe; `.wav`, `.mp3`, `.ogg`, `.flac` too. A file renamed to the wrong extension is refused (forced demuxer, V2 r2 B1). A 500 MB+ upload gets 413 before the body is read.
- [ ] Kokoro offline (criterion 8; V3 r1 blocker): unplug or firewall the Boxx WAN, restart speech, synthesize: it works. Meanwhile run `sudo tcpdump -ni any 'not (host [netting-host] or net 100.64.0.0/10 or net 127.0.0.0/8)'` and `ss -tnp | grep -v 127.0.0.1` during a full talk-through: no outbound packet from the speech process (no HF or misaki fetch).

**Hoard to Boxx over the tailnet (V4, V8; criteria 1-3, 5)**
- [ ] Real Pipecat SmallWebRTC from Hoard on `[phone]` (tailnet, private CA trusted, no browser certificate warning) and from `[pc-1]`: Talk through on an issues file; the first open issue is spoken within 3 s (A).
- [ ] Push to talk: hold, speak, release; confirm aloud ("O6: Merge. Correct?"); "no" writes nothing. Call mode: the reply starts under 1.5 s (A) after you finish a sentence (stopwatch or recording, 10 turns, note median); interrupt mid-sentence: audio stops under 300 ms (A). Switch modes mid-call both ways.
- [ ] Answers: an `## Answers` section appears at the end of the same file; the pasted text above is byte-identical (diff against a copy); Distill and `[pc-1]` show it within 5 s (criterion 4).
- [ ] Dropped call: on cellular, start a call, answer two issues, switch the phone to airplane mode for 30 s, then back on. The confirmed answers are in the file; `resumeFrom` resumes at the next open issue, not the start (criterion 5). Close Hoard mid-call: same.
- [ ] Wrong cases: a second user cannot reach your session (404); a scope-less device gets 403; end a session twice (204 both).

**Record and Frag (V7; criterion 6)**
- [ ] After End, a `.jolt` Frag session appears in Shared: audio, timed transcript, summary, decided/deferred/flagged. Open it in Frag on a PC (`[pc-1]`); audio plays, transcript timing lines up. A resumed call updates the same record (one `.jolt`, not two). A failed record never blocks End.

**Distill T16 (V2; criterion 7)**
- [ ] In Distill, send a recording for transcription: timed transcript file returns. Turn the sender's network off mid-job; the job finishes and the transcript lands anyway. Restart core during a job: it becomes failed and can be re-sent (jobs are in memory, A).

**Leak check (criterion 8)**
- [ ] `ss`/`tcpdump` on the Boxx during a full session shows traffic only to the configured AI service (text for the LLM step, O10) and the tailnet. No audio or transcript leaves.

## Known follow-ups (1b): nits left open (not blocking)
**Speech (V1-V3)**
- `download` fetches the whole file before it fails on a placeholder hash; refuse earlier and stream (V1). `localhost` bind trusts the resolver; use 127.0.0.1. TOCTOU between `_target` and `os.replace` (root-owned dir only).
- Core `httpSpeech` has no AbortSignal or response cap (V1). `main.ts` wiring and config key wait on ISSUES 43.
- Idempotency-Key map and core jobs are unbounded and in memory (V2). `_media_file` symlink resolve (V2 N2).
- `POST /tts`: unbounded `request.body()` before the 2000-char check, no cancel on client drop, `torch.inference_mode()` missing, WAV built in memory, `FakeTts.stream` signature drift (V3 r1/r2). BATCH has no aging; a long transcription is one queue item that blocks TTS. A running render cannot be cancelled (barge-in relies on V4's own stop).
**Session and pipeline (V4)**
- Core `sessions` map never pruned and sessions never answered never time out; both services leak a never-ended session (V4 nits 1, 2). `end()` swallows transport close errors; push to talk `stop` during a reply can run two turns; pcm format assumed 16 kHz mono; e2e CoreLlm assertion is weak (`or "doors" in`).
**Issues and agent (V5, V6)**
- A trailing `# Answers` (non-`##`) gets a second section appended (V5). User text after a trailing `## Answers` is replaced by design. Duplicate `n`: last wins. Size check after full read. A bare `Q7: Why?` line is not an issue.
- Non-412 store failure returns "down" after one attempt although the contract says 2 (V6 N1: align one). First `/turn` text is ignored. Call-mode notes are uncapped. Hand-edited answers are overwritten by a rewrite. Call mode has no route feeding speech into `turn()` (host wiring). No timer retry of a failed end (only a later `/end`; V7 flushes on resume).
**Client (V8)**
- `start()` leaves an orphan server session if `createAnswer` throws (Hoard H12 must end it). `V8-build.md` cites ISSUES 45/46; rows are 47/48. `PendingWrite.issueId` type vs `currentIssueId` string. openapi 503 only on start; doc wording. 
**Tests to fix (Lydia/ISSUES 41, 42, 45, 47, 48, 49, 50)** are tracked in `ISSUES.md`; check they are closed before the host run.

**Cloud suite runs (V9)**: Lydia ran `pnpm test` x3 on V6 + V7 r1 (1800 passed, 16 todo) and `pnpm test:speech` x3 (278 passed), no flake. After V7 r2 the merged `netting/run` has 1806 Vitest + 16 todo and 283 pytest, all green (Planner, V9 review r1 correction).

## Run 2 NR1 host check (Boxx, real services)
- [ ] `dpkg -i netting-host_*.deb` on the Boxx with real `tailscale` (logged in) and real `headscale`; install exits 0 and prints no tailscale warning. Venv exists at `/opt/netting/speech`, pip pulled fastapi and uvicorn.
- [ ] `systemctl list-dependencies netting-core netting-speech radicale` shows the order headscale, netting-headscale-key, netting-core, netting-speech, radicale; `systemctl status` shows all units active.
- [ ] `ss -ltnp` shows nothing on `0.0.0.0` or `::` for the netting units: core on 127.0.0.1:443 and the tailnet IP:443, speech on 127.0.0.1:8765, radicale on loopback.
- [ ] Change the tailnet IP (re-register the node), run `dpkg-reconfigure netting-host`: `/etc/netting/core.env` is rewritten with the new `NETTING_TAILNET_IP`, mode 0600, and core restarts bound to it. With tailscale down, the old file is kept and the message names tailscale.
- [ ] NA1 hub Services page: every row (core, speech, radicale, headscale) green.
- [ ] `dpkg -r` leaves no files in `/usr/lib/netting/speech` (the `/opt` venv stays; cleanup is a later ticket).

## Run 2 NR3 host check (on the Boxx, with network; cloud sessions cannot reach HF or GitHub raw)
Five files still ship as `[placeholder]` (ISSUES 43); the installer refuses them before any request until pinned.
- [ ] `sha256sum` each file from the publisher: Parakeet TDT 0.6B v3 (`parakeet-tdt-0.6b-v3.nemo`), Kokoro-82M model, config and voices (the `MODELS` urls), and silero at commit 446da2ad: `curl -L https://github.com/snakers4/silero-vad/raw/446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4/src/silero_vad/data/silero_vad.onnx | sha256sum`. Cross-check the HF ones against the LFS `oid sha256` on the file's page.
- [ ] Pin the five hashes in `speech/netting_speech/install.py` (lowercase 64 hex), then re-run the installer: all five download, verify and land as 0644 files under the models dir; a second run opens nothing (idempotent).
- [ ] Flip one byte of one downloaded file (or pin one wrong hash) and re-run: `ChecksumError` naming that model, the old file untouched, no `.partial-*` left.
## Run 2 NR2 host check (Lydia, retest on `netting/NR2-speech-token` r2)
Cloud retest (no systemd host here): `pnpm vitest run` x3 = 1928 passed, 16 todo, 0 failed each; `pnpm -r run build` OK; speech pytest x3 = 298 passed each. No flake. Host checks below are still open (Grant, on the Boxx):
- [ ] After first run, `ls -l /var/lib/netting/speech-ai.token` is `-rw------- netting`.
- [ ] Before setup `netting-speech` shows "start condition unmet"; `netting-speech.path` is active (waiting) and starts `netting-speech` once the token file exists (no manual start).
- [ ] One voice turn works end to end.
- [ ] `journalctl -u netting-core -u netting-speech` holds no token value (grep for the file's content).
- [ ] Revoke the `speech` device in the hub Devices tab: the next voice turn returns 401 from core and ends cleanly (session stays, `/end` works).
- [ ] `ss -ltnp` shows core's `127.0.0.1:3800` on loopback only (not `0.0.0.0` or the tailnet IP).

**Known follow-ups (NR2):**
- (a) `/setup/complete` sets `done` before the marker write; a retry after a failed write returns 200 with no marker (review r2 nit 1). Fix in NR6.
- (b) Nothing in production creates the first admin, so `/setup/complete` is 409 on a fresh install. Install-day blocker; Planner is raising it with Grant.
- (c) An existing token file is not checked against the DB (a stale or foreign file is kept as is).
- (d) The path unit can hit the systemd start rate limit on repeated speech crashes.

## Run 2 NR4 host check (Boxx, follow `install/GUIDE.md` start to finish)
Lydia, 2026-12-15, branch `netting/NR4-install-guide` at 92c351da. Cloud suite: `pnpm vitest run` x3 identical (105 files passed, 1 skipped; 1891 passed, 16 todo), `pnpm -r run build` green, no flake. This session is a cloud container (no NVMe disks, TPM, GPU, router, Cloudflare or Headscale), so no Check below was run on the Boxx. All stay unticked for Grant's install day. "Read" means checked by reading the guide against the code and the tests.
- [ ] Step 1 Firmware: new version, TPM (PTT) on, Secure Boot on; cord pulled 10 s, host starts by itself. (Read: concrete.)
- [ ] Step 2 Ubuntu: `lsb_release -d` is 24.04; `lsblk` shows 1G vfat `/boot/efi`, 2G ext4 `/boot`, crypt + `ubuntu-lv` holding `/`; the two NVMe have no mounts. (Read: concrete.)
- [ ] Step 3 NVIDIA: `nvidia-smi` shows the A4000; `mokutil --sb-state` is `SecureBoot enabled`.
- [ ] Step 4 clevis: `clevis luks list` shows `tpm2`; reboot reaches login without passphrase.
- [ ] Step 5 RAID: `/proc/mdstat` `[2/2] [UU]`; `df -h /srv/netting` about 0.9 TB; after reboot `findmnt /srv/netting` shows `/dev/mapper/netting-data` with no prompt; the key-file Check now prints `FOUND` or `absent` (NR4b; no exit 1 on success).
- [ ] Step 6 Router: `ip -4 addr` shows `[lan-ip]`; two forwards only; UPnP off; WAN equals `[public-ip]`, not CGNAT.
- [ ] Step 7 Cloudflare: `stat` is `600 root`; `ddclient -daemon=0` ends SUCCESS; `dig` A matches, AAAA empty, CAA has `letsencrypt.org`.
- [ ] Step 8 Headscale: `node --version` v22+; `dpkg -l netting-host` `ii` at the built version; `headscale` active; `users list` shows admin; `https://[headscale-url]/health` shows `pass` with a valid certificate. (Order note: the Netting package is installed here, before the tailnet address exists; Step 10 re-runs it.)
- [ ] Step 9 Join: `tailscale ip -4` in 100.64.0.0/10; `nodes list` shows `tag:host`.
- [ ] Step 10 Package (NR4b text): `core.env`, five key files at 0600, `headscale-api.key` non-empty, `is-active netting-core radicale fail2ban netting-speech.path` four times `active`, `netting-speech` `inactive` (start condition unmet, expected until Step 12), both jails listed, `ss -ltnp | grep -E ':(443|3800) '` shows `127.0.0.1:443`, tailnet `:443`, `127.0.0.1:3800` only (no `*:3800`).
- [ ] Step 11 Hashes: skipped or 5 `sha256sum` lines match the publishers.
- [ ] Step 12 First-run (NR4b text): SSH tunnel, `http://localhost:8443/setup`; no admin creation in production, so if the page offers none, stop and tell the Planner; then on the host `curl -s -w ' %{http_code}\n' -X POST -H 'content-type: application/json' -d '{}' http://127.0.0.1:443/setup/complete` prints `{"ok":true} 200` (`409 no_admin` without an admin); `setup-done` prints `done`; `sudo ls -l /var/lib/netting` shows `speech-ai.token` `-rw-------` `netting netting`; within seconds `netting-speech` is `active` without a manual start; `curl ... :443/setup` prints `404`.
- [ ] Step 13 Rotation: new key non-empty; old key expired; Services tab Headscale green.
- [ ] Step 14 Reboot (NR4b text): no passphrase; `[UU]`; `nvidia-smi`; seven units `active` (`netting-speech` active only after Step 12 wrote the token); jails listed; tailnet IP equals `core.env`; Services tab all green.
NR4b retest (Lydia, 2026-12-15, `netting/NR4b-guide-nr2`): the guide now carries the NR2 changes; Check texts for Steps 5, 10, 12 and 14 updated above. Still unticked: no Boxx in this container.
## Run 2 NR5 host check (Lydia, retest on `netting/NR5-host-hardening` r2)
Cloud retest: `pnpm vitest run` x2 = 2004 passed, 16 todo, 0 failed each; `pnpm -r run build` OK. `systemd-analyze security --offline=yes` (systemd 255): core 1.6, speech 1.6, radicale 1.4 (matches the build note). Host checks open (Grant, on the Boxx):
- [ ] `systemd-analyze security` on the Boxx for netting-core, netting-speech, radicale: compare with the recorded scores 1.6, 1.6, 1.4.
- [ ] After reboot `ls /dev/nvidia-uvm` exists (loaded by `modules-load.d`); `netting-speech` runs a CUDA call with no "no CUDA device".
- [ ] `journalctl -u netting-core -u netting-speech` shows no EPERM and no SECCOMP kills (`journalctl -k | grep -i seccomp`, `ausearch -m SECCOMP`).
- [ ] `headscale policy check --file /etc/netting/headscale-acl.json` accepts the ACL with the `name@` owner.
- [ ] A node joins with a tagged pre-auth key.
- [ ] `fail2ban-client status` lists the netting jails active with `backend = systemd`.
- [ ] Test ban from a non-LAN tailnet-test address: `fail2ban-regex systemd-journal /etc/fail2ban/filter.d/netting-headscale.conf` (and tls-flood) matches real journal lines; the address is banned, then unbanned.
- [ ] `ignoreip` includes `[lan-subnet]` (`fail2ban-client get <jail> ignoreip`); a LAN address is never banned.
- [ ] Step 14 Reboot: no passphrase; `[UU]`; `nvidia-smi`; seven units `active`; jails listed; tailnet IP equals `core.env`; Services tab all green.
Steps that will differ on the Boxx once NR2 is merged: Step 10 (netting-speech), Step 12 (core bind, `/setup/complete`, speech start), Step 14 only if speech was never started. Details in `reports/NR4-build.md` Retest.

## Known follow-ups (Run 2)
From Farengar's NR6 review r1 (PASS, nits only, not blocking):
- (NR6-a) `httpHeadscale` fetch has no `redirect: "error"`; fetch drops Authorization cross-origin, but adding it would match `httpSpeech`.
- (NR6-b) Heartbeat: `lastBeat` entries are never removed when a device is revoked; a core clock that steps backwards rate-limits that device until it catches up.
- (NR6-c) Voice sessions: answered sessions the client never ends with `/end` stay in memory forever; a session with unwritten PendingWrites after `/end` stays too while the store is down (per V6 r2 B1). Worth an ISSUES row.
- (NR6-d) `/setup/complete`: two concurrent first calls can both run `onComplete` (token issued twice). The marker `wx` flag keeps the marker safe.

## Run 2b NR8 host check (Lydia, retest on `netting/NR8-first-admin` r1b)
Cloud retest: `pnpm vitest run` x2 = 2108 passed, 16 todo, 0 failed each; `pnpm -r run build` OK (all packages Done). Host checks open (Grant, on the Boxx, no Boxx in this container):
- [ ] After install, open `/setup` through the SSH tunnel (`http://localhost:8443/setup`); the page shows the name input.
- [ ] Create the admin; the pairing code is shown once.
- [ ] Pair the PC with that code (the admin device appears).
- [ ] "New code" gives a fresh code; the old code no longer pairs, the new one does.
- [ ] Finish writes `setup-done` (prints `done`) and the speech token (`sudo ls -l /var/lib/netting/speech-ai.token` `-rw-------` `netting netting`).
- [ ] `netting-speech` becomes `active` within seconds without a manual start.
- [ ] `/setup`, `/setup/setup.js`, `/setup/admin`, `/setup/admin/code` then answer 404 (`curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:443/setup`).
- [ ] `journalctl -u netting-core` holds no pairing code (grep for the code you were shown).

### Known follow-ups (Run 2b)
- (NR8-a) Until Finish, any local process on the host can reissue an admin code (Farengar note). `POST /setup/admin/code` is Draft (not yet approved by Grant); approve or drop in the PR.
## Run 2b NR9 host check (Lydia, retest on `netting/NR9-core-tls` r1b, 2026-12-16)
Cloud retest: `pnpm vitest run` x2 = 2135 passed, 16 todo, 0 failed each; `pnpm -r run build` OK; speech pytest 359 passed. Host checks open (Grant, on the Boxx):
- [ ] After install `core.env` has `NETTING_TLS_HOSTNAME` (the tailnet DNS name, lower-case, no trailing dot).
- [ ] `curl -sk https://127.0.0.1/api/v1/health` works; plain `http://127.0.0.1:443/` fails.
- [ ] From a PC on the tailnet, `https://[netting-host]/` warns once until the root from `/ca.crt` is trusted, then not.
- [ ] `openssl s_client -connect [netting-host]:443 -servername [netting-host]` shows a 90-day leaf with SANs: tailnet name, tailnet IP, 127.0.0.1, localhost.
- [ ] `ss -ltnp` shows 3800 only on 127.0.0.1, plain.
- [ ] A speech voice turn still works (speech reaches core on `http://127.0.0.1:3800`).

Known follow-ups (NR9 review r1, not blocking; Planner to decide):
- (NR9-a) No mode check on `ca.key` (warn if group/other-readable).
- (NR9-b) Leaf CN is the full host name and may exceed 64 characters (SAN carries the name).
- (NR9-c) No connection (headers/idle) timeouts on the TLS bind listeners.
- (NR9-d) Core does not start without the tailnet name (same rule as the tailnet IP), so 3800 and speech are down too.
