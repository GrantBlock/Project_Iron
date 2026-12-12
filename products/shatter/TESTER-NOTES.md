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

### T3 Mesh VPN
- Automated: `src/native/adapters/*.test.ts`, `src/native/vpnWatcher.test.ts`, `e2e/t3-vpn.spec.ts`, `e2e-electron/t3-vpn.spec.ts` (fake CLI, Linux only).
- Windows: with Tailscale installed and signed in on `[host-pc]`, Connect / Disconnect from Shatter (may need admin rights, R4); the light reads Connected / Dropped (pull the network cable: Dropped within 5 s); the Nodes list shows `[pc-1]`–`[pc-3]` online; Settings shows the host now listening on its 100.x address.

### T5 Clipboard: right sidebar with Clipboard and Copies
- Automated: `src/native/clipboard/*.test.ts` (capture with a fake clipboard, foreground app, privacy flag and timer; HTML → Markdown; limits; Pin; three PCs over real HTTP for pin and pull), `src/native/host/clips-t5.test.ts`, `src/native/safety-t5.test.ts`, `src/native/adapters/clipboard.test.ts`, `src/shell/clipboard-t5.test.tsx`, `e2e/t5-clipboard.spec.ts` (`?fake`).
- Windows-only adapters (fakes in the tests; `src/native/adapters/clipboard.ts`), each needs a check on Grant's PCs:
  - **Foreground app** (origin tag): a hidden PowerShell loop (`powershell.exe -EncodedCommand`, user32 `GetForegroundWindow`) prints the foreground process and title every 250 ms. Copy a reply in the Claude app → Copies shows **Claude**; in the ChatGPT app → **ChatGPT**; in Windows Terminal running Claude Code (title holds "claude") → **Claude Code**; Notepad → **Other app**. Check no PowerShell window flashes and Task Manager shows one hidden `powershell.exe`.
  - **Private clips**: copy a password from a password manager (1Password, Bitwarden, KeePassXC); nothing appears in Copies (format `ExcludeClipboardContentFromMonitorProcessing`; Electron may not report it: if the copy shows up, tell Hrongar).
  - **Copied files**: copy one file in Explorer → a file row in Copies with its name; Pin it (≤ 100 MB) → it opens on `[pc-3]` with **Open**. A multi-file copy keeps the first file only (A).
  - **Ctrl+Shift+P** pins the newest copy of the session in front from any app.
- Also on Windows: copy a Claude app reply with headings and a code block → Pin → **Open** on another PC shows the same Markdown; Pull on `[pc-3]` lists `[pc-2]`'s copies of the session and **Pull** brings one into Copies within 2 s; a copied API key shows **Masked** and cannot be pinned; Settings → Clipboard: Clip count 5 keeps 5 copies per session.
