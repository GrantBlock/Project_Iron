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

## T3 (retest, Lydia)
Cloud run PASS (423 tests). Checks only Grant can do on Windows (NTFS) with a copy of a real vault:
- [ ] T3: create a folder named `.Obsidian` (capital O) in a library on NTFS. Distill refuses to write into it (`protected`) and does not list it; Windows treats it as the same folder as `.obsidian`.
- [ ] T3: edit a note in Explorer or Notepad while Distill watches the library; the change is seen within 1 s (`fs.watch` recursive on Windows). Also create, rename and delete a file, and delete a whole folder with `rm -r` or Explorer: note whether every file gets a delete event (ISSUES 25).
- [ ] T3: a note edited by Distill (save, move, delete with `.assets/`) does not show up as an external change in the app.
- [ ] T3: put a symlink and a junction (`mklink /D`, `mklink /J`) inside a library pointing outside it; Distill lists neither, and read, write, move and delete through them are refused. Check the outside folder is unchanged. Also a symlink to a file.
- [ ] T3: names with a trailing dot or space, or `:`, in a real vault (from macOS/Linux or via `\\?\` paths): note that Distill refuses them (`bad-path`) and what the sidebar shows (T4 should say "unsupported name").
- [ ] T3: open a real Obsidian vault as a Local library, do create, edit, move, delete and restore; `.obsidian/` is byte-identical afterwards (folder diff on a copy) and `.distill/trash/<date>/` holds the deleted note with its `.assets/`.
- [ ] T3: a long path (over 260 characters) in a vault: note whether read and write work.
- [ ] T3: with no network or Netting host, the app starts, Local notes show and Shared shows "No Netting host".

## T5 (retest, Lydia)
Cloud run PASS (581 tests). Checks only Grant can do on Windows:
- [ ] T5: typing feel and live preview: type quickly in a long note; no lag, no cursor jumps, marks (`**`, `#`, `[[ ]]`, `==`) hide and show as the cursor moves by mouse and arrows; headings, bold, tasks, callouts and images look as in `Main.dc.html` in Light, Dark and Aura.
- [ ] T5: paste from the Windows clipboard: a screenshot (Win+Shift+S, Print Screen), an image copied from a browser and one from Paint, a file copied in Explorer, and text copied from Word and a web page. Each lands in `<note>.assets/` with a sensible name and extension and renders; two quick pastes get two names.
- [ ] T5: drop one and several files (image, PDF) from Explorer onto the editor; embeds appear for each that landed.
- [ ] T5: CRLF: open a note written by Notepad or an Obsidian vault on Windows (CRLF), change one character, save; a folder diff on a copy shows only that line and `updated` changed (no whole-file diff), and Notepad still shows line breaks. Also a note with mixed line ends (ISSUES 34).
- [ ] T5: close and quit with unsaved text: type, then at once click the window X, Alt+F4, and quit from the taskbar menu and from the Windows shutdown prompt; reopen and the last words are there. Also with a read-only or locked file (open in another program) and a full disk: the window stays open once and names the note (ISSUES 32).
- [ ] T5: IME input: Japanese or Chinese (Microsoft IME) and an accent dead key (`^` then `e`); the composition underline shows, nothing is saved or hidden mid-composition, and marks do not flicker.
- [ ] T5: the window icon (white on slate) still shows in the title bar and taskbar with an editor open and a tab dirty.
- [ ] T5: fonts under the CSP: the design system's fonts load (Google Fonts hosts are allowed, ISSUES 36); with no internet the app falls back to a system font without errors, and no CSP violation shows in the DevTools console.
- [ ] T5: autosave feel: "Saved HH:MM" updates about half a second after you stop typing; the word count is right for your language.
- [ ] T5: external edit with Notepad or Obsidian on a note that is open in a clean tab (reloads) and in a dirty tab (banner "Changed on disk"; Keep mine and Load theirs).
- [ ] T5: shortcuts on a Windows keyboard layout (German, French): Ctrl+E, Ctrl+Tab, Ctrl+Shift+T, Ctrl+W, Ctrl+N work and do not clash with the system or the browser.
- [ ] T5: file names: a title with `?`, `:`, `[`, `]`, `#` or `CON` saves under a safe name and an image pasted into it embeds correctly.

## T4 (retest, Lydia)
Cloud run PASS (694 tests). Checks only Grant can do on Windows (NTFS), with a copy of a real vault and a real Netting host:
- [ ] T4: drag and drop feel: drag a note onto a folder, a library header, and from LOCAL to SHARED and back. The drop target highlights, the drag image looks right, and nothing moves on a plain click. Also the press-and-release fallback (ISSUES 45): press on a note and release over a folder without a drag starting (slow mouse, touchpad, pen, remote desktop); it should do what the drop does. Look for accidental moves from a small slip, and for a stuck press after releasing outside the window (Farengar nit 1).
- [ ] T4: right-click menu on a note, a folder, a library header and Recent/Pinned rows: New note, New folder, Rename, Delete, Pin / Unpin, Reveal in Jolt (stub). The menu opens at the pointer, closes on Esc and on a click outside, and does not clash with the Windows context menu.
- [ ] T4: F2 renames the selected item on a Windows keyboard layout (German, French, a laptop with Fn lock); Enter commits, Esc cancels; a name with `?`, `:`, `CON` or a trailing dot is refused or made safe.
- [ ] T4: Share and Make local against the real Netting host: the confirm names both places and Cancel changes nothing. After OK the note and its `.assets/` are on the target, a `[[link]]` from another note still opens it, and the Local source is in the Local trash (restorable; ISSUES 43, Question 1). Also with a large attachment (seconds of copy) while typing in the open note: nothing typed is lost, or the notice "changed while it was being copied" shows. Also a host that goes away mid-copy (pull the cable or stop the host), then retry.
- [ ] T4: NTFS junctions and symlinks in `.assets/` (`mklink /J`, `mklink /D`, a file symlink): Share and Make local refuse the note with the "hold something Distill cannot copy" notice and change nothing; the folder the junction points to is untouched. Also a note whose `.assets/` is itself a junction, and a `.assets/` with a hidden file (Farengar nit 2: it is not copied).
- [ ] T4: Recent (last 20) and Pinned survive an app restart and a Windows restart; the expanded folders and the selected item come back; a pinned note that was renamed or deleted outside Distill does not break the list. A second Windows user or a new `%APPDATA%\Distill` starts with the first-view defaults (roots and top-level folders open).
- [ ] T4: sidebar look against `LeftNav.dc.html` in Light, Dark and Aura: mark and name in the top row, badges (Local / Shared, 9 px), "offline" flag, group headings, row height and indent, hover, selected and drag-over states, scrollbar, and the footer (Appearance, Trash). At 100%, 125% and 150% Windows scaling. Note any difference for ISSUES.
- [ ] T4: Shared items greyed with "offline" when the Netting host is off or the tailnet is down, and back to normal when it returns without a restart (the page polls every 4 s, ISSUES 42); "Sign in again" shows for a bad token.
- [ ] T4: Ctrl+N with a Shared library selected, a Local one selected, and no host: the new note lands where the notice says and the editor has focus; Ctrl+N does not clash with the system on your layout.
- [ ] T4: Delete and Restore on NTFS with a note that has `.assets/`: the trash holds both under `.distill/trash/<date>/`; two deletes of the same name on one day restore each to its own path (`Idea 2.md`); Delete forever asks first.
- [ ] T4: Jolt-link warning: link a Local Jolt file from a Shared note; the warning shows once, the wavy marker stays on that link in the note.

## T6 (retest, Lydia)
Cloud run PASS (916 tests). Checks only Grant can do, with a copy of a real Obsidian vault opened as a Local library:
- [ ] T6: links, aliases and backlinks resolve as in Obsidian: `[[Name]]`, `[[Name|text]]`, `[[Name#Heading]]`, an alias from `aliases:`, `[[Folder/Name]]`, a note with namesakes in two folders (which one opens), and a link in a Shared note to a Local note. Compare the Backlinks list (one item per linking line) and the `Backlinks · n` count with Obsidian's backlinks pane for the same notes; note every difference for ISSUES.
- [ ] T6: rename a note in the real vault (copy) in Distill, then rename the same note in Obsidian on another copy; run a folder diff of both. Only links that meant that note change; nothing else is touched (no `updated` stamp). Note any link Obsidian rewrites that Distill does not, and the reverse, in particular `![[Old.assets/pic.png]]` path embeds (Question 1 of the T6 report) and a rename that creates a namesake. Try Undo from the notice, once after the rename and once after editing a linked note.
- [ ] T6: `[[` autocomplete feel: the list opens as you type, ranks file names before aliases, shows the folder for namesakes, Enter and Tab accept, Escape closes without inserting, it works inside `![[`, and `[[Note#` lists headings. No lag in a library with thousands of notes.
- [ ] T6: the Properties form on real notes (various front matter from Obsidian plugins, dates, nested keys, lists, comments): editing tags, aliases or title changes only those lines and `updated`; unknown keys and comments stay; a note with broken YAML refuses the form and Raw YAML Apply is the way out; CRLF notes keep their line ends.
- [ ] T6: the right sidebar against `RightPanel.dc.html` in Light, Dark and Aura: Outline, Backlinks, Tags, Properties and the raw YAML block (the design is tabbed and read only, ISSUES 47 (11)); collapse state survives a restart; the look at 100%, 125% and 150% Windows scaling. Note any difference for ISSUES.
- [ ] T6: the left Tags section: the collapse toggle, the 40 % share when open with a long real tag tree (Question 2), parents collapsed, a click lists the notes (`tag-results`), the library tree stays usable and drag to a folder still works; collapsed state survives a restart.
- [ ] T6: click an unresolved link in a real vault: the note appears next to the linking note, with id and `# Target`; in a Shared library the click while the host is slow shows "Still reading the libraries" and makes nothing.

## T8 (retest, Lydia)
Cloud run PASS (1102 tests, against a fake host and a fake Jolt). Checks only Grant can do, with the real Netting host:
- [ ] T8: two real PCs on the tailnet, one Shared library on the real Netting host. Save on PC 1; PC 2 shows it in its open clean tab and in the sidebar within 5 s (time it with a stopwatch; the cloud run measured about 50 ms on a local fake host). PC 2 shows no banner and no conflict, and writes nothing.
- [ ] T8: offline on a real laptop: turn Wi-Fi off, edit two Shared notes. The pill says "Offline, 2 queued", the notes stay editable, the sidebar lists the library from the cache. Turn Wi-Fi on: the queue drains in order, both notes land on the host, the pill returns to "Synced" with 0 queued. Also try sleeping the laptop with edits queued, and a flaky connection (a hotspot that drops).
- [ ] T8: a real conflict through the window: edit the same note on both PCs (PC 2 offline, or both within a moment). The tab shows the Conflict badge and the pill "Conflict · 1". Try each: Save as a copy (both versions exist, the copy is named `Note (copy from <pc name> YYYY-MM-DD).md`, byte-identical to what each PC wrote), Merge on non-overlapping edits (both edits in the result), Merge with overlaps (your pick is used, default theirs; neighbouring lines are asked, ISSUES 54 (b)), Overwrite (your version on the host, the replaced one in `.distill/trash/` on the host). Close the window without choosing: nothing is written, the badge stays, the window opens again from the badge.
- [ ] T8: a note edited offline on PC 1 that PC 2 deleted or moved meanwhile: the window says the note was moved or deleted on the host and offers Save as a copy only; the copy is a new file beside; nothing is lost. Say what the open tab should do afterwards (Question 7).
- [ ] T8: quit mid-sync: with several notes queued, quit Distill while the queue drains (and once with the task manager's End task). Start again: no queued write is lost or doubled, and the notes on the host equal the notes on the PC.
- [ ] T8: the conflict window against `Conflict.dc.html` in Light, Dark and Aura: the revisions line, the Mine and Theirs panes, the overlap colours, the "Overlap n · heading" labels, the summary "N changes don't overlap · M does", the three buttons and the close button at the left of the title bar (ISSUES 55 (8)); at 100%, 125% and 150% Windows scaling. Note any difference for ISSUES.
- [ ] T8: the pill states on the real thing: No host, Syncing, Synced, Offline (n queued), Conflict (n), Sign in again for a refused token; the pill never says "Synced" while an edit waits (a host that returns errors is the test: stop Netting's service half-way, or break the token).
- [ ] T8: a note with a BOM or CRLF line ends from a real vault, edited offline and drained, copied, and overwritten: the host file keeps the same first bytes and line ends.

## T7 (acceptance tests written, Lydia; code not yet built)
Checks only Grant can do on Windows (the cloud measures the 1 s budget on its own runner):
- [ ] T7: open your own big vault (thousands of notes) as a library on Windows; after the first build, a title query in Ctrl+K and a word from a note's text in Ctrl+Shift+F show their results in about a second at most, and the library folder gets no new file (the index cache is in `%APPDATA%\Distill\search-index\`).
- [ ] T7: delete `%APPDATA%\Distill\search-index\index.json` and start Distill: search works as before (it rebuilds).

## T7 (retest, Lydia)
Checks only Grant can do. The cloud runner measures the 1 s budget on 5,000 invented notes; your PC, your vault and your eyes are not covered. Install the build from `distill/T7-search`.
- [ ] T7: open a real vault of 5,000 or more notes as a Local library with the library tree visible (no panel open). Start Distill and watch the first minute: the window should keep answering (scroll, click, type in Quick open) while the notes are read. Note the longest freeze (Farengar saw one of about 1 s when the tree first appears) and how long until the status shows everything indexed (about 5 s on the cloud runner).
- [ ] T7: Ctrl+K on that vault: type part of a title, an alias, and a path segment. Rows should appear as you type with no wait you can feel; Enter opens, Ctrl+Enter opens in a new tab; type a new title and Create note makes it in the selected folder. Quit and start again: the selected note and folder come back (T4 rule 6).
- [ ] T7: Ctrl+Shift+F: search a word from a note's text and a word that is in thousands of notes (it should say how many and show the first 100). Try each filter (library, folder, tag, updated range) and Reset filters; click a result and a match line and check the tab opens at the match. Check the match marks are on the right letters, including a title with an accented or dotted capital letter.
- [ ] T7: change a note in another program while Distill is open, and make a new one: the search finds the new text within a few seconds without a restart.
- [ ] T7: Shared library: turn the host off or the PC offline and restart Distill: Shared notes still appear in Search and Quick open, flagged offline. Unplug the drive or rename the folder of a Local library: its results are flagged "unreachable" and a click shows the notice instead of opening.
- [ ] T7: the cache sits in `%APPDATA%\Distill\search-index\` and holds the text of every note, Shared ones included; the library folder gets no new file. Delete `index.json`, start Distill: it rebuilds and gives the same results. Decide whether the plain-text cache is acceptable (question 2 in `reports/T7.md`).
- [ ] T7: look: the Quick open palette and the Search panel against `Search.dc.html` in Light, Dark and Aura (frame, input row, footer, rows; chips, matched lines with marks, count, empty text). The design draws one palette with chips; the app splits it (palette and sidebar panel); say if the split is what you want.

## T14 (retest, Lydia)
Cloud run PASS (1,597 tests, against fakes and a fake credential store). Checks only Grant can do, on Windows. Install the build from `distill/T14-settings`.
- [ ] T14: real `safeStorage` with Windows DPAPI: in Settings enter a Claude key and Save. Check `%APPDATA%\Distill\settings.json` (no key in it) and `credentials.bin` (a base64 blob, not the key; search both for a fragment of the key). Replace the key, then remove it: `credentials.bin` follows. Quit, start again: the key is still used (offline Claude connection works) and Settings never shows it.
- [ ] T14: Settings round-trip and restart: change every setting (Libraries, default scope, host address, Claude connection, Editor font size, line width, Source by default, spellcheck, Pen tool and pressure, Theme), Save, quit, start. Each value is where you left it. Damage `settings.json` by hand: Distill starts with defaults, shows the notice once, and keeps the old file as `settings.bad.json`. Make `settings.json` unreadable (permissions or lock): the page says read-only, Save is disabled, and it recovers within about 15 s when you fix the file.
- [ ] T14: theme before first paint: set Dark, then Aura with a dark ground, restart several times and watch the window open: no white flash, no light frame before the theme. Try System with the PC on Light and on Dark.
- [ ] T14: Aura colours by eye: the scope badge in the status bar and the Synced pill on each of the 14 Aura grounds, in particular black on Moss and Ash and white on Slate, Umber, Cobalt, Olive (question 5). Readable? Acceptable look?
- [ ] T14: status bar and sync pill against `StatusBar.dc.html` and `TabBar.dc.html` in Light, Dark and Aura at 100%, 125% and 150% Windows scaling: height, mono size, gaps, scope badge, library/path, Saved HH:MM, word count, "Syncing…", "Offline, n queued"; the pill in all five states (turn the host off for Offline, edit the same note on two PCs for Conflict; a click opens the conflict).
- [ ] T14: a slow or unreachable real Shared host at start-up: with the Netting host off, then with a host that answers very slowly (a firewall that drops packets), start Distill. The window should be usable in about a second, the Shared library should show as offline from its cache, and the Local library should work; the pill ends on Offline. Report the time to first usable window.
- [ ] T14: Libraries: add a Local folder, rename it (the name changes only on this PC; nothing appears in the folder), remove it. Remove a folder from disk while it is a library: the row shows "Could not list ... Trying again." and the window keeps working.

## T9 (retest, Lydia)
Cloud run PASS (1,737 tests, against the fake Agent and the fake Netting host). Checks only Grant can do, on Windows with the real Jolt Agent, real Netting host and real Frag. Install the build from `distill/T9-integrations`.
- [ ] T9: Insert file with the real Jolt Agent: pick a file in Jolt's picker (take longer than 10 s to choose: the picker has its own, longer limit). The note gets a Jolt link and no file is copied (look in the note's `.assets/` folder and in the Shared library). In a Shared note, a Local Jolt file shows the warning and the marker; a Shared Jolt file does not.
- [ ] T9: Open in Jolt on a note, a note in a Shared library and a folder: Jolt opens the right place (a folder only when the Agent is running). Send to Collide on a note with unsaved edits: the note is saved first, Collide opens that file, and Distill reads nothing back.
- [ ] T9: Clipboard section (collapsed by default, ISSUES 70 (1)): open it with the real host. Newest clips first, text exact, images as thumbnails; Insert clip puts text at the cursor and an image in `<note>.assets/` byte for byte. Copy a password with your password manager or mark a clip secret in Hoard: it must never show in the list, and the count of hidden clips is only for what the page dropped.
- [ ] T9: Insert from Frag with a real session: the shots land unchanged in `<note>.assets/`, the summary is a quote block at the cursor, `source:` is set in the front matter. Try a note whose front matter is broken (an unclosed `[`): Distill must refuse with the Properties notice and change nothing (no shots copied, file byte-identical). New note from a Frag session: named after the session, ` 2` the second time.
- [ ] T9: switch the Agent off and the host off, one at a time, with a note open: the matching buttons are disabled (not hidden) within about 6 s with a reason on hover, nothing shows a console error, and Insert from Frag still works with no Agent.
- [ ] T9: look: toolbar, Clipboard section and Frag dialog in Light, Dark and Aura at 100%, 125% and 150% Windows scaling; the "Send ↗" label (question 3 in `reports/T9.md`).

## T10 (retest, Lydia)
Cloud run PASS (1,901 tests, against the fake AI, the fake Netting core and a fake Claude endpoint; no real model, no real key). Checks only Grant can do, on Windows with the real Netting core AI and your own Claude connection. Install the build from `distill/T10-ai-actions`.
- [ ] T10: no host and no Claude connection (Netting off, Settings connection off): the Distill menu shows Outline, Collect actions, Collect highlights and the hint "Turn on an AI service in Settings to Summarize and Extract."; no AI notes section. Collect actions on a note, a folder and a tag makes a new note whose links open the source line (click one: the caret lands on the task). Collect highlights does the same for `==marks==` and `>` quotes (not callouts).
- [ ] T10: with the real Netting host up, run each of the five actions on a manual note and on a note from a Frag session. The note file must not change at all (compare it before and after, for example in Obsidian's file recovery or a diff); the output is in `<note>.assets/ai-notes.md`, newest first, with the service and time. Check the service label in the menu names the host's real service, and that Distill selection shows a diff.
- [ ] T10: turn the host off with your Claude connection on: the menu says "Claude" within a few seconds and requests go to Claude; turn the host on again: back to Netting core. A host that is up but whose AI fails shows an error and does NOT go to Claude. Wrong key: an error that never shows the key.
- [ ] T10: AI-enabled note (the AI button pressed): run Summarize, then Insert into note at the cursor in the middle of a paragraph and at the start of a line before text. Look at what Obsidian shows: the callout is a "[!ai]" callout with action, service and time. See the question about a blank line after it in `reports/T10.md`.
- [ ] T10: slow or very long answers: a real model can take longer than the fake. Check the 120 s limit, a long note (about 1 MB of text) and a long answer; say if the limits (120 s, 1 MB in, 4 MB out) are wrong for you.
- [ ] T10: sync: run an action on one PC with a Shared note, and see the AI notes list on the other PC update within a few seconds (the list follows `ai-notes.md`). Delete an entry on one, it disappears on the other.
- [ ] T10: look: the Distill menu and the AI notes entries against `Distill.dc.html` in Light, Dark and Aura at 100%, 125% and 150% Windows scaling; the AI button (`AI ●` / `AI ○`) next to Distill.
