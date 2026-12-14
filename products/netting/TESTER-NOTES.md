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
