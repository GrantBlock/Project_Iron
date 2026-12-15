# NR1 build — core and speech in the host .deb (Hrongar)

**Result:** NR1 tests 36/36 now pass (`install/test/nr1.test.ts`, `install/test/nr1-args.test.ts`). Install project 142/142. Full suite 1857 passed, 16 todo, 1 file skipped. `pnpm -r run build` is green. Lydia's tests were not edited.

## What changed
- `core/src/main.ts`: exports `parseArgs(argv)`, `parseBind`, `run(argv, env)` and `start()`. `--bind host:port` can be repeated; it accepts `--flag=value` and `[v6]:port`. `--data-dir` and `--first-run` are read too. A wildcard host, an empty host, a bad port, a missing value or an unknown flag throws. The flags override the env and then go through `loadConfig`. The first bind is Fastify's listener. Each further bind is a `net` server that passes its connections to the same HTTP server. Allowed Host headers default to the bind hosts plus `localhost`.
- `install/src/build-deb.ts`: `buildDeb` bundles the core with esbuild (offline, ESM, node22, no source maps) into `usr/lib/netting/core/{main.js,package.json,dist/main.js}`. The bundle is about 2.6 MB. It also copies every `speech/netting_speech/**.py` and `pyproject.toml` byte for byte to `usr/lib/netting/speech/`.
- `install/package.json` and the lockfile: `esbuild` 0.25.12 is now a devDependency. The same version was already in the lockfile through vite, so `--frozen-lockfile` still passes.
- `netting-speech.service`: runs `/opt/netting/speech/bin/python -m netting_speech --host 127.0.0.1 --port 8765` with `NETTING_SPEECH_MODELS_DIR=/srv/netting/speech`. It has `Wants=`/`After=netting-core.service`. `radicale.service` has `Wants=`/`After=netting-speech.service`.
- `control`: Depends adds `python3 (>= 3.11), python3-venv`.
- `postinst`: every path has the `$NETTING_ROOT` prefix. It reuses the venv if one exists and otherwise creates it, then runs `pip install --upgrade` on the shipped speech dir. It reports the GPU through `nvidia-smi`, which is never fatal. `core.env` is written at 0600 only for a 100.64.0.0/10 address and is rewritten when the IP changes. Otherwise postinst prints a tailscale message and exits 0. Then it runs daemon-reload, enables 5 units and restarts core (only when there is an IP), speech and radicale, in that order.

## (A) Assumptions
1. esbuild is added as a devDependency of `@netting/install`, at a version already in the lockfile.
2. If pip fails (for example, no network at install time), postinst warns and still exits 0. netting-speech then fails until a reconfigure succeeds.
3. postinst removes the `build/` and `*.egg-info` that pip's in-tree build leaves in `/usr/lib/netting/speech`.
4. If tailscale is down on a reconfigure, an existing `core.env` is kept, not deleted.
5. `core.env` is root:root 0600, because systemd reads EnvironmentFile as root.
6. Extra binds share core's single HTTP server rather than each getting a Fastify instance.

## Host checks (TESTER-NOTES)
- Real `dpkg -i` on Debian 12 or Ubuntu 24.04.
- On a host with network access, `pip install` pulls fastapi and uvicorn into `/opt/netting/speech`.
- `systemctl status` shows all 5 units active once the tailnet is up.
- `ss -ltnp` shows nothing on 0.0.0.0 or `::`.
- `dpkg -r` leaves no files in `/usr/lib/netting/speech`. The venv in `/opt` is not owned by dpkg; postrm cleanup belongs to a later ticket.
- NA1 against the real hardware.

## Retest (Lydia, Run 2)
Branch `nr1-rt` from `netting/NR1-deb-core-speech` (4934969d), clean worktree, `pnpm install --frozen-lockfile` ok.
- `pnpm vitest run` x3: 104 files passed, 1 skipped; 1857 tests passed, 16 todo each time. No flake. About 55 s per run.
- `pnpm -r run build`: green.
- `.deb` built with `buildDeb` (version 0.0.1-rt, 505 KB). `dpkg-deb --info`: Depends has `nodejs (>= 22), python3 (>= 3.11), python3-venv`. `dpkg-deb --contents` lists `usr/lib/netting/core/{main.js,package.json,dist/main.js}` (bundle 2.6 MB) and every `usr/lib/netting/speech/netting_speech/**.py` plus `pyproject.toml`. Zero entries under `opt/` or `srv/`.
- `0.0.0.0` grep of the extracted package: 4 hits, none a bind: the headscale STUN template (excluded by the contract) and 3 address checks or private-range strings inside the core bundle. None in units, scripts, postinst or core.env.
- Result: **PASS**. Real `dpkg -i`, dependency order, `ss -ltnp`, reconfigure after an IP change and NA1 are host checks, listed in TESTER-NOTES "Run 2 NR1 host check".
