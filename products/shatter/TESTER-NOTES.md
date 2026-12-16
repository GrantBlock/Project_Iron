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

### T6 Claude Code hand-off: inbox, `shatter` command, hook, summaries
- Automated: `src/native/inbox/router.test.ts`, `src/native/cli/shatter.test.ts` (real `node bin/shatter.mjs`, no network for `save-summary`), `src/native/local/server.test.ts`, `src/native/host/summaries.test.ts`, `src/native/handoff/handoff.test.ts`, `src/t6-hook-doc.test.ts`, `src/shell/summaries.test.tsx`, `e2e/t6-claude-code.spec.ts` (`?fake`).
- **Grant checks on Windows (A): the `shatter` command after install.** electron-builder copies `bin/shatter.mjs` and `bin/shatter.cmd` to `<install folder>\resources\bin\` (`build.extraResources`), and the NSIS installer (`build/installer.nsh`, `nsis.include`) writes a one-line `shatter.cmd` into `%LOCALAPPDATA%\Microsoft\WindowsApps\` (already on every user's PATH on Windows 10/11; the PATH itself is not edited). A `shatter.cmd` there that Shatter did not write (no `rem Shatter:` marker on line 2) is left alone, and the uninstaller deletes only Shatter's own. Check, in a new terminal:
  - `shatter --help` prints the usage; `shatter sessions` lists the sessions while Shatter runs, and says "Shatter is not running" (exit 3) when it is closed.
  - `shatter.cmd` uses `node` when Node is installed, else Shatter's own runtime (`Shatter.exe` with `ELECTRON_RUN_AS_NODE=1`). If the other branch's `afterPack` step turns Electron's RunAsNode fuse off, the second path stops working on PCs without Node: tell Hrongar.
  - The portable exe has no installer, so no `shatter` on the PATH (run `resources\bin\shatter.cmd` from the unpacked folder).
- Windows, end to end: in a Claude Code project folder add the hook of `app/docs/claude-code-hook.md` to `.claude/settings.json` (session name in place of `[Session name]`); end a session that wrote `SHATTER-SUMMARY.md` → within 5 s the session's Summaries list on every PC shows a **Hook** row and `%USERPROFILE%\Shatter\sessions\<slug>\summaries\<date>-1.md` holds it; the inbox file moved to `%USERPROFILE%\Shatter\inbox\done\`. A wrong session name lands in `inbox\unsorted\`. Check whether Claude Code runs the hook in cmd or Git Bash (the sample uses a relative file name so both work).
- Session tab → Summary: **Copy request** → paste into the Claude app → copy Claude's reply → **Save summary** (2 Shatter actions); **View** shows it. **Disconnect** asks "End session" with Request summary / Not now (it ends nothing yet: the session bar comes in T7/T8).
- Settings → Clipboard card: **Claude Code project folders** is empty with a `[bracketed]` placeholder until Grant types them (no auto-fill); **Summary request wording** is empty until Grant sets it (the session shows the draft, marked).

### T11 Test build (offline installer)

- Install `Shatter-Setup-0.1.0-offline.exe` (unsigned: "Windows protected your PC" → More info → Run anyway): installer, Start menu and desktop shortcut show the olive Shatter icon; Shatter.exe → Properties → Details shows Shatter, 0.1.0, Block Concepts LLC.
- Start: window title Shatter, tray icon is the coloured icon, tooltip Shatter.
- `shatter --help` in a new terminal (the installer puts `shatter.cmd` on the PATH; T6).
- Uninstall from Settings → Apps: Shatter and `shatter.cmd` are removed; `%APPDATA%/Shatter/` and `%USERPROFILE%\Shatter\` stay.
- Portable `Shatter-0.1.0-portable.exe` starts without installing.

## T8 Embedded VNC (Windows, by hand)
- UltraVNC (waits on Grant's ultravnc.ini, ISSUES 16): with Settings, Remote viewing, **UltraVNC settings file** empty, opening a `vnc` shortcut for this PC says Shatter does not start UltraVNC. With the path of Grant's `ultravnc.ini` (port, password, AuthHosts limited to the mesh): Shatter runs `winvnc.exe -settings <file> -run`; check that UltraVNC really reads that file, listens where the file says (`netstat -ano`) and that Disconnect stops it.
- With UltraVNC installed on a PC and the mesh VPN connected: open a `vnc` shortcut for that PC's own node. Shatter starts UltraVNC bound to the mesh address only (check with `netstat -ano`: no `0.0.0.0:5900`), the screen appears in View only, **Disconnect** stops UltraVNC (the process is gone).
- Control switch: red frame; typing and clicking reach the PC; **Send keys** opens the secure screen on the remote PC.
- Windows Credential Manager (Control Panel, Credential Manager, Windows Credentials) holds one `Shatter VNC` entry; the password is in no file under `%APPDATA%/Shatter/` or the save location.
- Settings, Remote viewing: **VNC ports** and **Control rule** are empty with their placeholders until Grant fills them in.

## Run 2

### S12 Demo launcher (`tools/iron-demo/`, Windows by hand on `[pc-1]`)
- First time: `pnpm install --frozen-lockfile` in `products/hoard/app`, `products/frag/app`, `products/distill/app`, `products/burst/app`, `products/jolt/app`, `products/jolt/format`, `products/jolt/client`.
- In a terminal at the repo root: `node tools/iron-demo/launcher.mjs` prints `iron-demo launcher on http://127.0.0.1:4400`. `http://127.0.0.1:4400/status` in a browser lists hoard, frag, distill, jolt, burst, netting-desktop, all `stopped`, with `branch` = the checked-out branch.
- `netstat -ano | findstr :4400` shows `127.0.0.1:4400 ... LISTENING` only (no `0.0.0.0:4400`, no `[::]:4400`).
- In PowerShell: `Invoke-RestMethod -Method Post http://127.0.0.1:4400/apps/hoard/start`, then `/status` goes `building` → `starting` → `running` within 60 s and `http://127.0.0.1:4318/hoard/` shows Hoard. No console window opens for the build or the app (pnpm.cmd runs hidden).
- `Invoke-RestMethod -Method Post http://127.0.0.1:4400/apps/hoard/stop`: within a few seconds `netstat -ano | findstr :4318` shows nothing LISTENING and Task Manager has no `node.exe` left from Hoard (`taskkill /T /F` killed the tree).
- Repeat start/stop for frag (4401), distill (4402), jolt (4403), burst (4404), netting-desktop (4405); each page opens at `http://127.0.0.1:<port>/`.
- `Invoke-RestMethod -Method Post http://127.0.0.1:4400/apps/ghost/start` fails with 404; `.../apps/hoard/restart` fails with 404.
- Ctrl+C in the launcher's terminal with an app running: the app's port is freed too.
- Start with Windows (A): shortcut to `tools\iron-demo\start-hidden.vbs` in `shell:startup` (README "Start with Windows"). After sign-in no window appears, `http://127.0.0.1:4400/status` answers, and `tools\iron-demo\launcher.log` has the start line.

### S14 Device frame (Windows, by hand on the Omen)
- Start Hoard with the demo launcher (S12) and open it in a session (S13 **Open**, or a web shortcut to `http://127.0.0.1:4318/hoard/`). In the session bar choose **Phone**: Hoard lays out as a phone (412 wide; check with DevTools on the view or Hoard's own narrow layout), centred with a thin rounded border, scaled down whole if the window is short. **Tablet**: 834 × 1194. **Fit** fills the view again. Close the view and reopen Hoard, and restart Shatter: the last choice comes back; another app (another first path segment or port) keeps its own. With Windows display scaling at 125 % / 150 % the page still reports 412 wide (CSS px). A VNC view has no Phone / Tablet / Fit.

### S16 Frag on demo tabs (Windows, by hand on the Omen)
- Start the demo launcher (S12) and, in Shatter's **Project Iron builds**, Start hoard and frag. New session, **Open** hoard; ask Frag a question: the thumbnail says `Shatter · hoard`. New session, **Open** frag: the Frag thread is empty; ask: `Shatter · frag`. Click the two tabs back and forth: each shows only its own app's questions. In one session, Open hoard, then frag, then hoard again: Hoard's earlier questions come back. With **Phone** chosen (S14) the thumbnail is the phone-shaped page, not the grey ground. A page at `http://127.0.0.1:<port>/` (a web shortcut) is labelled `Shatter · 127.0.0.1:<port>`. Threads live only while the window is open: after a restart they are empty.

### S6 AI rule for Frag (Windows, by hand on the Omen)
- Settings → **Frag** on the Omen with **Netting host** empty: with Claude Code signed in on the Omen (`claude auth status` OK), Frag's message box and Send show in the right sidebar; sign out of Claude Code (or set **Claude Code path** to a program that does not exist) and Save: within a moment the message box, Subject picker and Send are gone and the line "AI is off: …" says why (Pause capture, earlier answers and their Pin to Clipboard stay). Sign in again: it comes back by itself within 30 s (sidebar shown). With a Netting host typed that answers, Frag asks Netting core only. A host with `user:password@` is refused (field marked, Save off). `%APPDATA%/Shatter/frag.json` holds the two values; no session folder file does.

### S2 Collide as a tab type (Windows, by hand on the Omen)
- With Collide 0.1.2 installed and a session in front: snip a screen in Collide (it lands in the session's Clipboard), click **Open in Collide** on its row: Collide's editor (toolbar, canvas, callouts) shows in the viewing area with the snip's callouts; draw a rectangle, press **Save** (or Ctrl+S): `source.collide` appears beside `source.png` in `<save location>\<session>\clips\<id>\`, the PNG is unchanged, and Collide itself opens that `.collide` with both shapes. Do the same with a Markdown file from Collide's Markups folder dropped from Explorer onto the viewing area (it saves back as Markdown, readable in Notepad) and with a `.collide` from that folder (Collide reopens it). Drop a file from the Desktop (not a Collide folder): the toast says it is not in the session folder or a Collide folder, nothing opens. With the right sidebar shown, ask Frag a question: the capture is the editor area only (no Shatter header), labelled `Shatter · <file name>`.

### S1 Headscale server (Windows, by hand on the Omen and the work laptop)
- On each PC, Settings → **This computer** → **Headscale server**: type `[headscale-url]` (Grant's Headscale address, `https://…`) and Save, then **Connect** in the left panel: the PC joins Grant's Headscale (Tailscale's own app may open a sign-in page for it; approve the node in Headscale) and the mesh light turns green; `%APPDATA%\Shatter\settings.json` holds `headscaleUrl`. Restart Shatter: the field still shows it. Clear the field, Save, Connect: Tailscale runs exactly as before S1 (no `--login-server`). A value with `user:password@`, `http://` (other than localhost), `?` or `#` shows an error under the field and Save stays off.
