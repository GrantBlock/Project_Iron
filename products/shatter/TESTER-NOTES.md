# Shatter: notes for Lydia (Tester) and Grant's Windows checks

2026-12-11 · Run 1. What is automated is listed per task; the **Windows** lines need a real check on Grant's PCs (no Windows, Tailscale or real VNC in the cloud).

Run (from `products/shatter/app`): `pnpm install && pnpm test && pnpm lint && pnpm e2e --trace off && xvfb-run -a pnpm e2e:electron --trace off && pnpm ref`.

## Run 1

(Filled in per task as tasks finish.)

### T1 Scaffold
- Automated: `src/t1-package.test.ts`, `e2e/t1-shell.spec.ts`, `e2e-electron/t1-electron.spec.ts`, `reference/specs/`.
- Windows: `pnpm install && pnpm electron:dev`: the window, taskbar and tray show the coloured Shatter icon; the tray tooltip says Shatter; the header mark is black-ish on light themes and white on dark; default ground is Lichen.

### T2 Sessions and host server
- Automated: `src/native/host/*.test.ts`, `src/native/client/client.test.ts`, `e2e/t2-sessions.spec.ts`, `e2e-electron/t2-save-location.spec.ts` (Electron e2e needs `xvfb-run -a` on Linux).
- Windows: on `[host-pc]` set an access password in Settings, create a session, check `%USERPROFILE%\Shatter\sessions\<slug>\session.json`; on `[pc-2]` connect as Connected PC (host address `[host-pc]:3600`) and see the same list; Export zip opens in Explorer. Windows Firewall will need port 3600 allowed on the host (as Collide's 3500).
