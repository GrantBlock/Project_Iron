# Jolt

Desktop file explorer (Local and Shared tabs), synced clipboard history and a file picker for the other apps. Priority 4 (`docs/app-roadmap.md`).

- Prototype: `design/prototype/index.html`, updated 2026-12-12 from Grant's "Jolt concept prototype" artifact (`TByD1feRyZ5U8TVpoB751U`, version 1797098099). Layout rules: "Prototype layout" below.
- Icon: draft, `design/app-icons/` (Rev 2).
- Brief: `SPEC.md` (feature spec, Draft, 2026-12-11) and `HANDOFF.md` (draft board T1–T11, not scheduled), from Grant's Jolt planning chat, added 2026-12-12. **Ready (Grant 2026-12-12):** J1–J12 answered with the recommended defaults (`SPEC.md` "Answers").
- Note (Planner, 2026-12-12): `SPEC.md` screens 1–2 (Local/Shared split) predate the prototype redlines below; the build follows the prototype layout. J11 (Shatter T5 clipboard) is overtaken: Shatter Run 1 finished T5 with its own clipboard. The 2026-12-12 decisions (conflict window, links not copies, AI rule, .jolt) are not in `SPEC.md` yet.

## Recorded for the brief (Grant 2026-12-12)

- **Conflict window (Grant 2026-12-12):** Jolt owns the conflict window the other apps use. It shows both versions, with buttons **Save as a copy**, **Merge** and **Overwrite** (the overwritten version goes to trash). Contract, Draft (not yet approved by Grant): `jolt.resolveConflict({ path, mine, theirs, baseRev })` → `copy | merge | overwrite`, through the Netting Agent on the PC.
- **Links, not copies (Grant 2026-12-12):** other apps insert Jolt files as links to the Jolt path, not as copies.
- **AI (Grant 2026-12-12):** Jolt's AI actions go through Netting core (`products/netting/README.md`); with no Netting host reachable, they show only if this PC is connected to Claude directly, otherwise they are hidden.
- **.jolt format:** Jolt SPEC ".jolt file format rev 3" (2026-12-12, not in this repo yet). Netting core's part is in `products/netting/README.md`. OPEN: .jolt conflicts use **Update / Merge**, this window uses **Save as a copy / Merge / Overwrite**; how the two fit is not decided.

## Prototype layout (Grant's redlines, 2026-12-11 to 2026-12-12)

The build matches `design/prototype/index.html` (screens 1 Main explorer, 3 Picker, 4 Open file; screen 2 now shows the Clipboard sidebar). Sample data only.

- **Window:** Windows File Explorer layout. Title bar: Jolt icon and name, then folder tabs. Each tab is its own path with its own Back/Forward history; ✕ closes a tab, + opens one. No Local/Shared toggle in the title bar.
- **Address bar (Shatter's session bar):** round Back, Forward, Up and Refresh; folder icon tile; bold folder name over a monospace path (`netting://shared/…` or `<pc>:/…`) with clickable segments and a location suffix (Netting, this PC, offline); round search box on the right.
- **Columns, left to right:** Open | folder sidebar | files | Clipboard.
- **Open (far left, the canvas):** read-only view of the selected file's last save, on the Collide dotted canvas. **Open in Collide to edit** for every file type. Grows with the window. Collapses to a thin strip with its icon and vertical name.
- **Folder sidebar sections:**
  1. **Frequent:** pinned folders, then folders added automatically by how often they are opened.
  2. **History:** straight list of the last-opened folders, newest first; collapsed by default.
  3. **Shared · Netting:** folder tree.
  4. **This PC:** this PC's folder tree.
  5. **Other devices:** each device expands to its folders; an offline device shows its last-known list.
  - Only Shared and the devices have folders and subfolders. Frequent and History hold folders, never files; files cannot be pinned.
  - **Pinning:** a pin shows on hover on any folder row and pins it to Frequent. The orange pinned marker shows only in Frequent.
- **Files:** one Collide-style toolbar line inside the file area, no function repeated elsewhere: **New ▾** (folder, Markdown file, snip), Add files, Cut, Copy, Paste, Rename, Share to Netting, Delete, Sort, List/Grid, •••. Columns: Name, Date modified, Type, Size, From (PC · app), Status (Local · PC, on this PC, on Netting). Folders list first and open on click.
- **Clipboard (far right):** sync switch, All/Text/Images/Code filters, Pinned then Recent clips with source PC, app and time; per clip Copy, Pin, Save to Shared. Collapses to a thin strip like Open.
- **Status bar:** text only (item count, selection size, Netting host, tailnet, offline devices).
- **Theme:** flame accent `#E25822`; Collide scrollbars (thin, transparent track, pill thumb at 24% of the text colour, 42% on hover).
- **Sizes and limits (Grant 2026-12-12, from the prototype):** folder sidebar 260 px, file area 530 px while Open is expanded, Clipboard 270 px, collapsed strips 44 px; Frequent adds up to 3 automatic folders; History keeps 12.
- **Not redlined yet:** the Picker (opened from Collide Recent, Shatter clipboard and Frag Add photo) keeps its first-pass layout.
