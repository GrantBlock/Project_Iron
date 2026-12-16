# Netting core Run 2: installable on the Boxx

2026-12-14 · Irileth (Planner). **Approved by Grant 2026-12-14** ("I want Shatter Run 2 and Netting on tonight's schedule"). The scope is the "Next run" list Grant approved on 2026-12-14 (`HANDOFF.md`, "Grant's answers"): ship core and speech in the host `.deb`, then the review follow-ups, plus NT17. Items marked `Draft (not yet approved by Grant):` are built as written, and Grant reviews them in the PR.

## Goal

After this run Grant can install Netting OS on the Boxx from one guide and one `.deb`, and every service comes up green (NA1). Grant waits for this before setting up the Boxx (Grant 2026-12-14).

## Starting state

- `netting/run` holds Run 1a (NT01–NT16) and Run 1b (V1–V9): 1806 Vitest + 16 todo, 283 pytest, build green. Draft PR #22. Nothing tested on real hardware.
- Blockers to installing (`HANDOFF.md` "Run 1b result", `TESTER-NOTES.md` "Known follow-ups"): the `.deb` lacks the core and speech programs and core's `--bind`/`--data-dir` flags; model checksums are placeholders (ISSUES 43); the speech service's `ai`-scope token is not issued at setup; GUIDE step 6 (key rotation) is wrong after setup.

## Host facts the guide must use (Grant 2026-12-12 and 2026-12-14)

- Boxx: Ubuntu Server 24.04 LTS, Linux only. RTX A4000 now, RTX 3090 later. 500 GB system disk (EFI, `/boot`, LUKS `/`); two 1 TB NVMe as md RAID 1 + LUKS + ext4 at `/srv/netting` (about 0.9 TB), with a key file on the system disk; TPM2 unlock with clevis, passphrase kept offline (`SPEC.md` §7.1).
- `[headscale-url]` is a name under Grant's product domain **netting.dev**, which replaces the earlier subdomain of his business domain (Grant 2026-12-15). DNS on Cloudflare as before (A, until Grant confirms the netting.dev zone is there). The exact host name stays a placeholder in the repo.
- `[tailnet-domain]` uses the `.internal` suffix (Grant 2026-12-14); the guide shows it only as the placeholder and says to pick a `<name>.internal`.
- Router today: Google Nest Wifi Pro (option A is fine for the first host check); OPNsense later (§7.0).
- Backups stay deferred.

## Board

| ID | Task | Acceptance check | Must/Stretch |
| --- | --- | --- | --- |
| NR1 | **Ship core and speech in the host `.deb`.** Bundle the built core (Node 22) and the speech service (Python, venv built at install under `/opt/netting/speech`, never in the repo); core `--bind <tailnet-ip>` and `--data-dir /srv/netting`; `dpkg-reconfigure` writes `core.env` only once the tailnet IP exists; units start in order (headscale → netting-headscale-key → netting-core → netting-speech → radicale) | `dpkg-deb --contents` lists core and speech; an install test in a container with fake `tailscale`/`headscale`/`nvidia-smi` brings every unit to active; NA1 passes against fakes; nothing binds `0.0.0.0` | Must |
| NR2 | **Speech token and wiring.** Setup issues the speech service its `ai`-scope token (secret store, 0600); `main.ts` wiring and config key for the speech URL (ISSUES 43 part 2) | Setup test: token file exists 0600, speech calls core with it, a revoked token gets 401 | Must |
| NR3 | **Real model checksums** for Parakeet TDT 0.6B v3, Kokoro-82M and Silero VAD from the published model files; refuse a placeholder hash before downloading (V1 follow-up) | No `000…0` hashes left; a wrong hash fails before the body is fetched (fake server). (A) If a hash can't be confirmed from the publisher, leave it `[placeholder]` and list it for Grant | Must |
| NR4 | **One install guide** `install/GUIDE.md`, numbered steps with a **Check** after each, for the facts above: firmware (update first; TPM/PTT, Secure Boot, power on after AC loss), Ubuntu install with the §7.1 layout, NVIDIA driver **before** the clevis bind (Secure Boot MOK enrolment), clevis, RAID key file, router (reservation, 443/TCP + 3478/UDP, UPnP off, CGNAT check), **Cloudflare DNS** (A record, DNS only / grey cloud, no AAAA, CAA allows Let's Encrypt) with `ddclient` updating it through a Cloudflare API token limited to that zone (token only on the host), Headscale, joining the host, the `.deb`, first-run, reboot test. Fix step 6 (key rotation runs `/usr/lib/netting/netting-headscale-key` as root after setup). Placeholders only: `[headscale-url]`, `[tailnet-domain]`, `[lan-ip]`, `[public-ip]` | Hygiene test: no real names, IPs or keys; every step has a Check; the commands match the units and paths the `.deb` installs (test parses the guide's unit names and paths against the package). `docs/setup/netting-host-install.md` (the Dec 12 Draft) gets a one-line pointer to this guide; nothing else in `docs/` changes | Must |
| NT17 | Hoard contract review (Grant 2026-12-14, already ticketed) | As its ticket | Must |
| NR5 | **Install and host follow-ups:** systemd hardening on core, speech and Radicale (`RestrictAddressFamilies`, `PrivateDevices`, `ProtectKernel*`, `SystemCallFilter`); `tagOwners` uses a real admin user, tags given through pre-auth keys; fail2ban `ignoreip` gets `[lan-subnet]` from setup | `systemd-analyze security` exposure lower than today on each unit (recorded); ACL test with tags; jail test | Must |
| NR6 | **Core and speech follow-ups** from `TESTER-NOTES.md` "Known follow-ups" and 1b nits: nosniff + attachment on `fs/file` and `/pins/{id}/blob`; Headscale call 2 s timeout; heartbeat rate limit; speech `127.0.0.1` not `localhost`; `httpSpeech` abort + response cap; `POST /tts` body cap before reading; core voice `sessions` pruned and timed out; V6 retry count aligned with the contract | One test per item; suites stay green | Stretch |
| NR7 | Handoff | `HANDOFF.md` "Run 2 result" and "For Grant: install day" (what to have ready: USB stick, Cloudflare token, router access); draft PR `netting/run` → `development` updated | Must |

Order: NR1, NR2, NR3, NR4, NT17, NR5, NR6, NR7.

## Run rules

- Branch `netting/run` (continue; Run 1 is not merged yet). Task branches `netting/NR<n>-<slug>`. Merge Grant's newest session branch first (this file is on `claude/irileth-netting-host-install`).
- Same task loop and queue rules as Run 1 (`docs/run-queue.md`). One lane: this run goes first tonight, then Shatter Run 2 (Grant 2026-12-14).
- No real hostnames, IPs, tailnet names, tokens or model weights in the repo. Real-hardware checks go in `TESTER-NOTES.md`.
- The run edits only `products/netting/` and the one pointer line in `docs/setup/netting-host-install.md`.

## Added 2026-12-15 (Grant: "Build admin and TLS")

Before the Boxx install, after the Run 2 board. Same task loop and rules.

| ID | Task | Acceptance check | Must/Stretch |
| --- | --- | --- | --- |
| NR8 | **First admin user at first-run** (`tickets/NR8.md`) | Loopback, first-run only `POST /setup/admin` creates one admin; then `/setup/complete` writes the speech token; guide Step 12 updated | Must |
| NR9 | **Core TLS from the Netting CA** (`tickets/NR9.md`) | 443 binds serve HTTPS from the core CA (90-day host cert, auto renewal, `/ca.crt`); 127.0.0.1:3800 stays plain loopback; guide back to `https://` | Must |
| NR10 | Handoff for NR8–NR9 | `HANDOFF.md` "Run 2b result"; PR #22 updated | Must |

Order: NR8, NR9, NR10. Then Shatter Run 2 as queued.
