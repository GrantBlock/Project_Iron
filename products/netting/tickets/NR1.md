# NR1 — Ship core and speech in the host .deb

**Level:** Must · **Branch:** `netting/NR1-deb-core-speech` · **Order:** first in Run 2 (NR1, NR2, NR3, NR4, NT17, NR5, NR6, NR7).

## Task (RUN2 row NR1)
**Ship core and speech in the host `.deb`.** Bundle the built core (Node 22) and the speech service (Python, venv built at install under `/opt/netting/speech`, never in the repo); core `--bind <tailnet-ip>` and `--data-dir /srv/netting`; `dpkg-reconfigure` writes `core.env` only once the tailnet IP exists; units start in order (headscale → netting-headscale-key → netting-core → netting-speech → radicale).

## Acceptance (RUN2)
`dpkg-deb --contents` lists core and speech; an install test in a container with fake `tailscale`/`headscale`/`nvidia-smi` brings every unit to active; NA1 passes against fakes; nothing binds `0.0.0.0`. The speech unit runs `python -m netting_speech` from the `/opt/netting/speech` venv on 127.0.0.1:8765, not the old node placeholder.

## (A) Assumptions
- No real systemd in the cloud. The "install test" is a simulated install: extract the built `.deb` into a temp root, run `postinst` with PATH stubs for `tailscale`, `headscale`, `nvidia-smi`, `systemctl`, `python3` (records `-m venv`), plus `adduser`/`getent`/`chown`/`install`/`fail2ban-client`; a unit-graph check parses `After=/Before=/Wants=/Requires=` of the shipped units and checks every ExecStart path is in the package, a documented system binary (`/usr/bin/node`, `/usr/bin/radicale`, `/bin/sh`) or the postinst-built venv. Real systemd, real `dpkg -i` and NA1 on the Boxx are host checks for TESTER-NOTES.
- (A) `postinst` honours `NETTING_ROOT` (prefix for every absolute path it touches; empty on a real host) so it can run in a temp root. The test harness refuses to run a postinst without it.
- (A) With no tailnet IP, `netting-core` is not started (no fallback bind); speech and radicale still are.
- (A) `core.env` is rewritten when `tailscale ip -4` returns a different valid IP on reconfigure; only addresses in 100.64.0.0/10 are accepted.
- (A) `buildDeb({version,outDir})` produces the core bundle itself, offline, without a pre-step.

## Contract the Coder must meet
**Deb paths** (data.tar): `usr/lib/netting/core/main.js` (entry), `usr/lib/netting/core/package.json`, at least one `usr/lib/netting/core/dist/**.js` (no `.ts`, tests, `.map`); self-contained, so no `node_modules`. `usr/lib/netting/speech/netting_speech/**.py` (every repo `.py`, byte-identical) and `usr/lib/netting/speech/pyproject.toml`. Nothing under `opt/` or `srv/`; no venv, `site-packages`, `__pycache__`, tests, model weights; each file < 5 MiB, total < 25 MiB. `netting-core-start` runs `/usr/lib/netting/core/main.js`. Control `Depends` adds `python3 (>= 3.11)`, `python3-venv`, keeps `nodejs (>= 22)`.
**Core flags** (`core/src/main.ts` exports `parseArgs(argv): {binds:{host,port}[], dataDir?, firstRun}`): repeatable `--bind host:port` (also `--bind=`, `[v6]:port`), `--data-dir`, `--first-run`; wildcard/empty host, bad port, missing value, unknown flag throw. Unit keeps `--data-dir /srv/netting --bind 127.0.0.1:443 --bind ${NETTING_TAILNET_IP}:443`.
**Speech unit:** `ExecStart=/opt/netting/speech/bin/python -m netting_speech --host 127.0.0.1` (optionally `--port 8765`).
**postinst (configure only):** `python3 -m venv $ROOT/opt/netting/speech` then `.../bin/pip install $ROOT/usr/lib/netting/speech` (no `--user`/`--break-system-packages`; tolerate an existing venv; nvidia-smi failure is not fatal); `core.env` = `NETTING_TAILNET_IP=<ip>`, mode 0640 or 0600, written only when `tailscale ip -4` yields a 100.64.0.0/10 address, otherwise not written, exit 0, message naming tailscale; `systemctl daemon-reload`, then `enable` for netting-headscale-key, netting-core, netting-speech, radicale, fail2ban; start/restart order core → speech → radicale.
**Unit graph:** consecutive `After=`/`Before=` edges headscale.service → netting-headscale-key → netting-core → netting-speech → radicale (radicale needs `After=netting-speech.service`), and each later unit `Wants=`/`Requires=` its predecessor; no cycle.
**No wildcard:** no `0.0.0.0`, `[::]`, `--bind ::` in units, scripts, postinst or core.env (headscale STUN template and bundles excluded).

## Tests (Lydia, written first, all in `install/test/`)
- `nr1-args.test.ts`: `parseArgs` contract above.
- `nr1.test.ts`: deb contents (core, speech, hygiene, Depends, `dpkg-deb --contents` when dpkg exists); core and speech ExecStart; unit graph and ExecStart path check; simulated install (core.env present, absent, invalid IP, reconfigure, modes, venv, systemctl order, nvidia-smi failure).
Only placeholder IPs from 100.64.0.0/10 (100.64.0.7, 100.64.0.9) and 127.0.0.1.
