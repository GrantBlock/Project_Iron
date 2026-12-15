# NR1 review r1 (Farengar)

**Verdict: PASS** (no must-fix; 7 nits, 2 questions for Grant)

Branch `netting/NR1-deb-core-speech` at 4934969d against `netting/run`. Clean worktree: `pnpm install --frozen-lockfile` ok; `pnpm vitest run` 104 files passed, 1 skipped, 1857 tests passed, 16 todo; `pnpm -r run build` green. Lydia's tests are byte-identical to 02c14c15 (the Coder added no test edits).

## Must-fix
None.

## Checks
- **postinst quoting and `set -e`:** every `$R`, `$S`, `$V`, `$SP`, `$E` expansion is quoted. Secrets are created under `umask 077` through `.tmp` then `mv`, as before. `is_tailnet_ip` accepts only digits and dots before it word-splits (no glob risk). It rejects leading zeros, empty and extra octets and anything outside 100.64.0.0/10. Positional parameters are function-local in POSIX sh, so `set --` does not disturb `$1`.
- **core.env:** written only for a 100.64/10 address, `umask 077` then `.tmp`, root:root 0600, `mv` (atomic). Rewritten only when the IP changed, so reconfigure is idempotent. With tailscale down or a non-tailnet address nothing is written, the existing file is kept (A4, acceptable), core is not restarted and the message names tailscale.
- **Start order:** `daemon-reload`, then enable of 5 units, then restart core (only with an IP), speech, radicale. Core `Wants` the key unit, which `Wants` headscale, so a core restart pulls the chain in order.
- **Units:** speech `ExecStart=/opt/netting/speech/bin/python -m netting_speech --host 127.0.0.1 --port 8765`. The speech process refuses non-loopback itself. Core unit is unchanged (`--data-dir /srv/netting --bind 127.0.0.1:443 --bind ${NETTING_TAILNET_IP}:443`, `ExecStartPre` refuses an empty IP). Radicale is loopback. No `0.0.0.0`, `[::]` or `--bind ::` anywhere.
- **parseArgs:** ran 27 bind strings and 8 argv shapes. Refused: `0.0.0.0:443`, `::`, `[::]:443`, `[::]:0`, `0:443`, `0000:80`, `:443`, `0.0.0.0.:80`, `00.0.0.0:80`, `0x7f.1:80`, `[0:0:0:0:0:0:0:0]`, `[::0]`, `[0::0]`, `[::ffff:0.0.0.0]`, `[::ffff:0:0]`, ports 0, 99999, `443x` and empty, a missing value (including `--bind --data-dir x`), `--first-run=1`, positional args, a bare `--`, and unknown flags. Accepted: `127.0.0.1:N`, `[::1]:N`, `100.64.1.2:N`, hostnames starting with a letter, and `--bind=` form. `HOSTNAME` requires a leading letter, so `0` and `0000` cannot reach `listen()` as a DNS name.
- **Real bind:** I ran the built bundle (`node usr/lib/netting/core/main.js --bind 127.0.0.1:38211 --bind 127.0.0.2:38211`). Both addresses listened and answered (404 on `/`), and a foreign Host header got 421 on the second bind. Allowed Hosts default to the bind hosts plus localhost. Extra binds go through `assertNotWildcard` again.
- **Bundle:** esbuild offline, one 2.6 MB ESM `dist/main.js`, no source maps, no `.ts`, no tests, no `node_modules`, no absolute build paths (grep clean), imports only `node:` builtins. The deb is reproducible: two builds gave the same sha256 (2b32eee5...). `dpkg-deb --contents` lists core (3 files) and every speech `.py` plus `pyproject.toml`. Nothing under `opt/` or `srv/`, no venv, `__pycache__`, tests or weights. `dist/main.js` does not self-start because `isMain` is false for it; `main.js` calls `start()` once.
- **Depends:** `python3 (>= 3.11), python3-venv` added, `nodejs (>= 22)` kept, as the ticket says.
- **Hygiene:** placeholders only (100.64.0.7, 100.64.0.9, 127.0.0.1, `fake-api-key-0000` in a fake). No keys, contacts or financials. Maintainer address is the existing `example.com` placeholder.

## (A) judgements
1. esbuild devDependency at 0.25.12: **acceptable** (already in the lockfile; frozen install passes).
2. pip failure warns and exits 0: **acceptable**, with nit 2.
3. postinst removes `build/` and `*.egg-info` from `/usr/lib/netting/speech`: **acceptable** (stops dpkg-owned dir drifting; also runs when pip fails).
4. Keep an existing `core.env` when tailscale is down: **acceptable** (no fallback bind; an old tailnet IP is still a tailnet IP).
5. `core.env` root:root 0600: **acceptable** (systemd reads EnvironmentFile as root).
6. Extra binds share core's single HTTP server: **acceptable**; verified working. Nit 6.
7. (NR1-build lists 6; the "assumptions 1-7" in the brief map to these plus the `NETTING_ROOT` contract, judged in nit 1: acceptable.)

## Nits (not blocking)
1. `NETTING_ROOT` is honoured from the caller's environment on a real host. It needs root's environment to be set already, so no new privilege, but a one-line guard would remove the question (for example, honour it only when `DPKG_ROOT` is unset and the path is under `/tmp`, or only when a marker like `NETTING_TEST=1` is also set). The test contract requires `NETTING_ROOT` as a string in the script, so any guard must keep that.
2. `python3 -m venv` is under `set -e`, so a venv failure (for example, `python3-venv` removed) aborts postinst before `core.env` and the units, leaving the package half-configured. Warn and continue as for pip, so core still comes up.
3. `pip install` takes unpinned `fastapi` and `uvicorn` (and setuptools through build isolation) from PyPI as root at install time. Consider pins in `speech/pyproject.toml` (speech lane, a later ticket).
4. `node:sqlite` needs Node 22.5 or later, and without a flag only from 22.13. `nodejs (>= 22)` admits 22.0 to 22.12, which would crash at start. Suggest `>= 22.13` (the ticket froze `>= 22`, so Grant decides).
5. An unchanged `core.env` is not re-chmodded, so a 0644 file from the old NT14 postinst stays 0644 on upgrade. It holds only the IP, but a `chmod 0600` and `chown` after the compare would make the 0600 claim true on upgrade.
6. A failed extra bind leaves the first listener open for a moment before `start()` exits 1; harmless under systemd. SIGTERM `stop` does not track sockets taken through `emit("connection")`, so `core.close()` may wait on keep-alives.
7. Test-mandated `Wants=netting-core.service` on speech means `systemctl restart netting-speech` with tailscale down tries to start core, which fails at `EnvironmentFile`/`ExecStartPre` and retries every 5 s. No bind happens, but it is noisy and conflicts with "netting-core not started". Fix needs the Planner to relax the test (`After=` only for speech), so left as is.

## For Grant
- Q1: Raise `nodejs` to `>= 22.13` (nit 4)?
- Q2: Relax the "each unit Wants its predecessor" test for speech and radicale so a tailscale-down host does not retry-loop core (nit 7)?

## Host checks still open (TESTER-NOTES)
Real `dpkg -i` and `dpkg-reconfigure netting-host` (confirm the reconfigure path calls postinst `configure`), real pip with network, `ss -ltnp` shows nothing on `0.0.0.0` or `::`, NA1 on hardware.

Farengar
