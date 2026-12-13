# Distill — Tester notes (checks for Grant on Windows, iPad and phone)

Lydia (Tester) and the Planner add a line for every check the cloud cannot run. Grant ticks them on his devices.

## From the run start
- [ ] T15: `Distill-Setup-0.1.0-offline.exe` installs and runs on Windows against the fakes, with the white-on-slate icon in the window, taskbar and installer.
- [ ] T2/T6: a real Obsidian vault opened as a Distill library shows its notes, links, tags, embeds and properties (fixtures in the run are invented).
- [ ] T12: a drawing saved by Distill opens and edits in Obsidian's Excalidraw plugin.
- [ ] T12/T13: pen pressure and palm rejection on an iPad with Apple Pencil and on a Windows pen screen (the cloud only has a touch emulator).
- [ ] T13: the web build inside the real Hoard on an iPhone, iPad and Android phone (Hoard's own run does the real mount, O18).
- [ ] T16: recording in Safari (m4a/AAC) and Chrome (webm/Opus) on a phone; real Parakeet transcription on the Netting host (the run uses a fake transcriber).
- [ ] T8: two real PCs on the tailnet against the real Netting host (the run uses a fake host and two local instances).

## T1 (retest, Lydia)
Cloud run PASS (60 tests). Checks only Grant can do on Windows:
- [ ] T1: run the app (`pnpm start`, or the T15 installer when it exists). The white-on-slate Distill icon shows in the window title bar and in the taskbar, not the Electron default icon. (The cloud test checks only that the icon file is the right bytes, not how Windows draws it.)
- [ ] T1: the in-app mark in the header is readable in Light, Dark and Aura, and the slate accent `#5C7474` looks as in the design.
- [ ] T1: user-data folder is `%APPDATA%\Distill` after first launch.

## T2 (retest, Lydia)
Cloud run PASS (350 tests). Checks only Grant can do:
- [ ] T2: open a real Obsidian vault copy as a library; open and save without edits. Every file round-trips byte-identical (compare with a folder diff or `git diff` on a copy).
- [ ] T2: a note titled like `con.md` (also `aux`, `nul`, `com1`, `lpt1`) saves on Windows and reopens. Also try `COM¹`, which the code does not handle yet.
- [ ] T2: a key with an inline `# comment` that Distill rewrites (for example `tags`) — note whether the comment is lost.
