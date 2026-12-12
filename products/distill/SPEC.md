# Distill — Feature Spec (Run 1)

2026-12-12 · Grant (planning chat). **Status:** draft v5. Grant answered every OPEN decision (O1–O19) on 2026-12-12 (`HANDOFF.md`, section A); none blocks a ticket. Lines marked (A) are assumptions the run uses until Grant answers. Placeholders: Netting host `[netting-host]`, PCs `[pc-1]`, `[pc-2]`, `[pc-3]`, Netting core port `[netting-port]`.

## Goal

Distill is the notes app of the Netting ecosystem: the place where notes get **written, organized and found**, typed on a PC or handwritten on an iPad. Notes are plain Markdown files the user owns, kept only on their own PC (Local) or their own Netting server (Shared). Nothing goes to Google, Apple or Microsoft, and there is no Distill cloud. **Obsidian is the compatibility target** (O11): a Distill library opens as an Obsidian vault and the other way round, with no conversion.

**Distill vs Collide**

| | Collide | Distill |
| --- | --- | --- |
| Job | Mark up a thing that already exists: a snip, a PDF, an `.md` file | Write and organize notes |
| Unit | One markup (source + callouts) | A library of linked notes |
| Core tools | Crop, shapes, numbered callouts, export | Live editor, handwriting, folders, tags, links, backlinks, node map, search, distill |
| Hand-off | **One way** (O12): Distill sends a note to Collide; nothing comes back. Collide's markup goes into a Frag session for advice. Distill has no callouts | Collide can open any Distill note, because it is just an `.md` file |

**Run 1 (must):** the desktop app on the Collide shell: Markdown notes in Local and Shared, user-chosen libraries, note tree, tabs, live-preview editor, tags, wiki links, backlinks, search, offline editing of Shared notes, sync with the Jolt conflict window, and the "distill" actions that need no AI.
**Run 1 (stretch):** Jolt picker and clips, Send to Collide, Insert from Frag, AI sidebar and AI actions, handwriting (Excalidraw, O15), the web build that runs inside Hoard (O16), audio recorder with transcription on the Netting host (O19).
**Later:** node map (O14), version history, templates and daily notes, Ask across all notes (needs embeddings), encryption at rest on the server, web clipper, shared notes between users.

**Success criteria (Run 1)**

1. A new note is ready to type in 1 action (Ctrl+N or New note) and saves on its own within 1 s of the last keystroke.
2. Every note on disk is a plain `.md` file that opens unchanged in Obsidian, Collide, Hoard or a text editor; an Obsidian vault opened as a Distill library shows its notes, links, tags, embeds and properties correctly.
3. Find any note by title or body text in under 1 s with 5,000 notes.
4. Every note and folder shows as **Local** or **Shared**; moving a note between them is 1 action and keeps its links and attachments working.
5. A Shared note saved on one PC shows on the other PCs within 5 s while the Netting host is online.
6. With the Netting host offline, Local notes work as normal and Shared notes stay editable from the PC's cache; queued changes are sent when the host is back, with no data lost.
7. When two PCs changed the same Shared note, the Jolt conflict window opens and offers **Save as a copy**, **Merge** or **Overwrite** (O6); no version is lost without that choice, and an overwritten version goes to trash.
8. Distill runs with no Netting host at all (Local libraries only). With no host, AI actions show only if the device is connected to Claude; otherwise they are hidden, not broken.
9. In a manual note, AI output only ever appears in the note's AI sidebar, never in the note body. In an AI-enabled note, generated content enters the body only when the user accepts it.

## Workflow

1. **Write.** New note (Ctrl+N) in the selected folder; new notes are **Shared** by default (O3). Type Markdown; formatting shows as you type (live preview, O8). Paste or drop an image and it goes into the note's attachments. On a phone, tablet or pen screen, switch to the pen to handwrite (O15).
2. **Organize.** Drag into folders, add `#tags` inline or in Properties, link notes with `[[` (autocomplete). Backlinks show how notes connect (node map in a later run, O14).
3. **Pull in.** Insert a Jolt clip, a link to a Jolt file, or a Frag shot or session summary (stretch, T9).
4. **Distill.** Run an action on the note or a selection: outline, collect actions, collect highlights (no AI); Summarize, Extract actions, Condense Frag session (AI, stretch, T10). Results go to the AI sidebar; in an AI-enabled note they can also be accepted into the body.
5. **Hand off.** Send to Collide (one way), Open in Jolt, Share or Make local.

## Note format and storage

**Plain Markdown files on disk are the source of truth; any index is a rebuildable cache.** Reasons: the user owns and can read every note without Distill (the point of Netting); Obsidian, Collide, Hoard and any editor already handle `.md`; Jolt already syncs files, so Distill needs no sync engine of its own; a backup is a folder copy. A database as the store would lock the notes in, need its own sync and break Obsidian compatibility.

**Libraries (O2):** the user picks the folders. A **library** is any folder they add in Settings, Local (on this PC) or Shared (on the Netting host, through Jolt). More than one library of each kind is allowed. An existing Obsidian vault can be added as a library. A library holds Distill's own data in a hidden `.distill/` folder and ignores `.obsidian/` (left untouched).

```
<any Local folder the user adds>/            ← Local library: this PC only
<any Shared folder the user adds>/           ← Shared library: on the Netting host, every PC
   Projects/
      Conveyor retrofit.md
      Conveyor retrofit.assets/              ← this note's own files: pasted images, Frag shots, ink, AI notes
         paste-2026-12-12-0912.png
         ink-01JF3Z9A.excalidraw.md          ← handwriting, Excalidraw (O15); opens in Obsidian's Excalidraw plugin
         ai-notes.md                         ← the note's AI sidebar content (A)
         audio-2026-12-12-0930.m4a           ← recording (Hoard or desktop)
         audio-2026-12-12-0930.transcript.md ← written by the Netting host (O19)
   Inbox/
   .distill/                                 ← trash/, library.json; never shown as notes
   .obsidian/                                ← if present, left as-is
<per PC> %APPDATA%/Distill/                  ← index cache, cache of Shared notes, edit queue, settings; never synced
```

**Front-matter** (YAML, Obsidian "Properties" compatible; all keys optional except `id`; unknown keys kept byte for byte)

```yaml
---
id: 01JF3Z8K6Q2W9X7V4T0RMB5N1C     # ULID, set on first save, never changes
title: Conveyor retrofit           # else the first H1, else the file name
created: 2026-12-12T15:04:00Z
updated: 2026-12-12T15:20:11Z
tags: [conveyor, triumph]          # merged with inline #tags
aliases: [CR retrofit]             # Obsidian aliases: [[CR retrofit]] resolves here
ai: manual                         # manual (default) | enabled  (O7)
source: { app: frag, ref: <session-id> }
---
```

- **Obsidian conventions (O11):** `[[Note]]`, `[[Note|label]]`, `[[Note#Heading]]`, `![[image.png]]` and `![[Note]]` embeds, `#tag` and `#nested/tag`, `==highlight==`, `> [!note]` callouts-as-admonitions (render only), `- [ ]` tasks. Standard Markdown links also work. Links resolve by file name and `aliases` like Obsidian; Distill also stores `id` so a rename can update links in every note of the library (A).
- **File name** = title, made file-safe, on the first save; renaming the title asks whether to rename the file (A).
- **Attachments:** files Distill creates (pastes, Frag shots, ink, AI notes) go in `<note>.assets/` with relative links, so a note and its files move as a pair (A). **Files inserted from Jolt are links to their Jolt path, not copies (O4).** A Shared note that links a Local Jolt file can't show it on other PCs, so Distill warns when that link is made and marks it in the note (A).
- **Index:** titles, ids, aliases, tags, links (for backlinks and the node map) and full text, per PC, rebuilt from the files at any time (search library is a new dependency and needs a Planner line in `PLAN.md`) (A).
- **Delete** moves the note and its `.assets/` to `.distill/trash/` (30 days (A)); permanent delete asks first.

**Jolt mapping:** Distill does not own a store. Its libraries are folders that Jolt also shows, so a note is the same file in Jolt, Distill, Collide, Hoard and Obsidian. Share and Make local are Jolt moves of the note plus its `.assets/` folder. Links survive the move because they resolve by name and alias within the library, and Distill updates them on rename.

## Screens and layout

Collide/Shatter visual family: same shell (header with tabs, left sidebar, viewing area, right sidebar, status bar), Collide tokens and Aura themes, Lucide icons, glass panels. **Distill accent: slate `#5C7474`** (O17), rationed like Collide's signal (about one per view: the active note, the primary button).

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ [mark] Distill │ Conveyor retrofit ×│ Meeting 12-11 ×│ +   Search  Map  ● Synced │
├───────────────┬──────────────────────────────────────────┬───────────────────┤
│ ⌕ Quick open  │ Toolbar: B I H • ☐ [[ ]] Img Clip Frag ✎ │ Outline           │
│ New note      │                         Distill ▾  AI: ○ │ Backlinks (3)     │
│ ▸ Recent      │──────────────────────────────────────────│ Tags · Properties │
│ ▸ Pinned      │ Conveyor retrofit          (live editor) │───────────────────│
│ LOCAL         │ Notes from site visit…                    │ AI notes          │
│  ▸ Lab notes  │ ☐ Quote side guides                       │  Summary 15:22    │
│ SHARED        │ [image]                                   │  Actions (4)      │
│  ▸ Work vault │ [handwriting block]                       │  Summarize ·      │
│    ▸ Inbox    │                                           │  Extract actions  │
│ Tags          │                                           │                   │
├───────────────┴──────────────────────────────────────────┴───────────────────┤
│ SHARED · Work vault/Projects/Conveyor retrofit.md · Saved 15:20 · 412 words   │
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Header:** app mark, one tab per open note (Collide tab rules), Search, sync pill (Map button added with the node map, later) (Synced / Syncing / Offline, n queued / Conflict).
- **Left sidebar:** Quick open (Ctrl+K), New note, Recent, Pinned, then **LOCAL** and **SHARED** groups, each listing its libraries as folder trees with a scope badge on every item, then Tags. Drag to move; drag between groups = Share / Make local (confirm). Collapsible like Collide's.
- **Viewing area:** toolbar (format, task, link, image, Insert clip, Insert from Frag, pen ✎, Distill menu, AI on/off for this note) over a **live-preview editor** (O8): Markdown syntax hides away from the cursor and shows when the cursor is on it, like Obsidian's Live Preview; a Source view toggle shows the raw text. Links open in a new tab; Ctrl+click opens a split (A).
- **Handwriting (O8, O15):** the pen inserts an embedded Excalidraw drawing (`![[ink-<id>.excalidraw.md]]`) at the cursor; it opens an Excalidraw canvas (freedraw pen, highlighter, eraser, lasso, colours, shapes and text) and saves into `.assets/`, with an SVG preview inline. Pen pressure and palm rejection on iPad (Apple Pencil), phones and Windows pen screens (A). The file format is the Obsidian Excalidraw plugin's, so drawings open and edit there.
- **Audio recorder (O19):** a mic button in the toolbar (and a large one in Hoard) records into the note; the note gets `![[audio-<time>.m4a]]` at the cursor, which plays inline and in Obsidian. When recording stops, Distill uploads it and asks the Netting host to transcribe it; a "Transcribing…" chip shows until the transcript lands. With no Netting host, or no transcription model installed, the recording is still saved and the Transcribe button is hidden.
- **Right sidebar:** Outline, Backlinks (with the line that links), Tags, Properties (front-matter as a form; raw YAML toggle), and **AI notes** (O7): the note's AI output, newest first, each with its action, service and time; Copy, Delete, and, in AI-enabled notes, **Insert into note**. Each section collapses.
- **Node map (O11; later run, O14):** the library's notes as nodes and their links as edges; filters for folder, tag and scope; local map (this note and n hops) in the right sidebar, full map in its own tab; click a node to open the note. Not built in Run 1; T6's link index already holds what it needs.
- **Search (Ctrl+Shift+F):** full-text results in the left sidebar; filters for scope, library, folder, tag, date; matches highlighted.
- **Conflicts (O6):** Distill opens the **Jolt conflict window**, not its own dialog: both versions side by side and three buttons, **Save as a copy**, **Merge** and **Overwrite**. The tab shows a Conflict badge until it is resolved.
- **Settings:** libraries (add Local or Shared folders), default scope (Shared), Claude connection for offline use (optional), editor and pen options, theme.
- **In Hoard (O13, O16):** Distill opens as a Hoard screen with the **full** app on phones and iPads (iPhone, iPad, Android): libraries, note list, the same live editor, the pen, search, AI notes as a sheet. Layout follows Hoard's look (designengineering.ai mobile) with Distill's slate accent (A).
- **Icon (O17):** slate `#5C7474` (Netting moved to black ink, so slate is Distill's alone), white mark split at the horizontal centreline (white top with slate bubbles, slate bottom with white bubbles), speckle pixel art like Collide and Netting. Outside the app: the coloured icon (window, taskbar, installer, favicon, Hoard tile). Inside the app: the plain mark inlined with `fill="currentColor"`, never an `<img>`, never recoloured by hand (Shatter rule). Files: `design/app-icons/Distill/` (white-on-slate, black-on-transparent; Draft), received 2026-12-12, in the same place as the other apps' icons.

## Integrations

Cross-app calls go through the Netting contract below; Run 1 builds them against the contract and a fake server (the Hoard approach), because Netting core and Jolt are not built yet.

| With | What Distill does | Run |
| --- | --- | --- |
| Jolt | **Open in Jolt** (reveal the note or folder). **Insert file** opens the Jolt picker and inserts a **link** to the Jolt path (O4). **Clips panel** lists recent Jolt clips; click inserts at the cursor (text and Markdown as-is; an image is saved into `.assets/`, since a clip has no Jolt path (A)). Clips Jolt flags as secrets are never listed. **Conflict window** (O6) is Jolt's. | Must (conflict window, T8); stretch (rest, T9) |
| Collide | **Send to Collide** opens the note (with its images) in Collide. **Nothing returns** (O12): no callouts or markup files come back to Distill. Collide's markup is pasted into a **Frag session**, which advises on it. | Stretch (T9) |
| Frag | **Insert from Frag** lists Frag sessions; pick shots (copied into `.assets/`) and/or the session summary (inserted as a quote block, `source:` set). **New note from Frag session**; with AI on, Condense runs on it into the AI sidebar (T10). | Stretch (T9, T10) |
| Hoard | Distill **lives inside Hoard** on phones and iPads (O8), with the full app on both (O13): the same React app, built for the web, mounted as a Hoard screen. Run 1 builds the web build against a Hoard stub (stretch, O16); Distill runs before Hoard (O18), so Hoard's own run does the real mount. | Stretch (T13) |
| Netting host (transcription) | Recordings from Hoard and the desktop are sent to Netting core's transcription service, which runs **NVIDIA Parakeet TDT 0.6B v3** on the host (O19); specified in `../netting/VOICE.md` (V1, V2). Audio never leaves your own server. | Stretch (T16) |
| Netting core (talk-through) | Distill is a **user** of Netting core's voice agent (`../netting/VOICE.md`): you paste open questions into a note in Distill (any format, often copied from a Claude session), Hoard talks it through, and the answers land in an Answers section appended to the same note. Distill only needs to render the file and its link to the Frag session; no voice code in Distill. | Nothing to build in Run 1 |
| Shatter | Distill opens in a Shatter tab like any app (A); no Shatter code in Run 1. | Later |

## AI ("distill")

Distill ships with no model and makes no AI decisions of its own. **All AI processing goes through Netting core** (O9, revised 2026-12-12; the same rule for every app in the ecosystem):

| Situation | AI actions |
| --- | --- |
| Netting host reachable | Shown. Distill sends the request to Netting core (`POST /ai/run`), which uses the AI service configured on the host (Claude, ChatGPT or local) |
| No Netting host (offline or standalone), device connected to Claude | Shown. Distill calls Claude directly with the user's own connection set in this device's Settings |
| No Netting host, no Claude connection | **Hidden.** Only the no-AI actions are available |

When the host comes back, requests go to Netting core again; nothing is queued for later AI processing (A).

**Two kinds of note (O7):**

| Note | `ai:` | Where AI output goes |
| --- | --- | --- |
| Manual (default) | `manual` | **Only** the note's AI sidebar (`<note>.assets/ai-notes.md`). The note body stays the user's own writing. |
| AI-enabled | `enabled` | The AI sidebar, and the body when the user picks **Insert into note**; inserted text is marked as generated (A: a `> [!ai]` callout with action, service and time, so it stays visible in Obsidian). |

The toggle "AI: on/off for this note" in the toolbar switches `ai:` (A). **Cloud services (O10):** a cloud AI the user connects (Claude, ChatGPT) does the same job as a Netting (local) AI, Local and Shared notes alike; no extra gate. The service label still shows where the text goes.

| Action | Input | Output |
| --- | --- | --- |
| Summarize | Note or selection | A summary entry in AI notes |
| Extract actions | Note or selection | A `- [ ]` task list with owner and date only where the text names them; never invented |
| Condense Frag session | Session summary, messages, shot captions | Context, What was found, Decisions, Actions; with the shots it cites |
| Suggest title and tags | Note | Title and up to 5 tags, tags already in use first |
| Distill selection | Selection | A tighter rewrite, shown as a diff (insertable only in AI-enabled notes) |

Rules: one request at a time per note (A); a label shows which service will receive the text before the first send each session (A); nothing is sent without a user action; AI notes are plain Markdown and sync like the note.

**Transcription (O19)** also runs on Netting core (Parakeet on the host). With no Netting host, recordings are saved but not transcribed; the direct Claude connection does not transcribe (A).

1. Hoard (or the desktop) records the audio and saves it into the note's `.assets/` (Jolt `PUT`, the same as any file).
2. It calls `POST /v1/transcribe { path }`; the host queues the job and answers with a job id at once.
3. The host runs Parakeet on its GPU, writes `<audio>.transcript.md` (text with timestamps) beside the recording, and posts a `transcript.done` event on the change feed. The job finishes even if Hoard is closed or the phone goes offline.
4. Distill shows the transcript in the note's AI sidebar. In an AI-enabled note it can be inserted into the body; in a manual note it stays in the sidebar (O7) (A: the transcript counts as AI output). Summarize and Extract actions can then run on it through Netting core, per O9.

**With no AI turned on:** AI actions and the AI-notes section are hidden; the Distill menu keeps the no-AI actions, which always work offline:
- **Outline** and **Collect actions** (every `- [ ]` in this note, a folder or a tag, into one list linking back to each source line).
- **Collect highlights** (`==text==` and `> quotes`) into a new note with links back.
- A one-line hint: "Turn on an AI service in Settings to Summarize and Extract."

## Sync, conflicts and offline

- **Local libraries:** files on this PC only; never sent anywhere. Distill runs with no Netting host at all (O1): Shared groups then show "No Netting host" and the rest works.
- **Shared libraries:** files on the Netting host over the tailnet (Headscale, DERP relay), HTTPS with the private CA. Each write sends the base revision (`If-Match: <rev>`); the host refuses a stale write with 409.
- **Change feed:** Distill subscribes to the host's change feed (SSE) for its Shared libraries, so other PCs' edits arrive within 5 s; on reconnect it asks for changes since its last cursor.
- **Offline (O5):** every Shared note is cached on each PC and stays editable. Edits go to a per-PC queue (`%APPDATA%/Distill/queue/`); the sync pill shows "Offline, n queued"; the queue drains in order when the host is back. Each queued write carries its base revision, so a change made elsewhere meanwhile becomes a conflict, never an overwrite.
- **Conflicts (O6):** on a 409 (or a changed file under an open tab with unsaved edits), Distill calls Jolt's conflict window with both versions. **Save as a copy** keeps the server version and saves this PC's version as `Note (copy from [pc-2] 2026-12-12).md` beside it. **Merge** writes the merged text as the new version; the merge view pre-fills changes that don't overlap and asks only about the ones that do (A). **Overwrite** writes this PC's version over the server's; the replaced version goes to `.distill/trash/` (A), so it can still be recovered.
- **External edits:** a file watcher picks up edits from Obsidian, Collide, Hoard or a text editor; an open tab with no unsaved changes reloads; one with unsaved changes goes to the conflict window.
- **Never:** live co-editing (Run 1 is one user, several devices), an overwrite the user didn't choose, a version lost outside trash.

**Netting core APIs Distill needs** — Draft (not yet approved by Grant). Built as a contract (`products/distill/app/src/netting/contract.ts`) plus a fake server; real Netting core later. Base `https://[netting-host]:[netting-port]/v1`.

| Area | Calls |
| --- | --- |
| Auth | Device token for this PC on the tailnet (issued by Netting core); stored in the OS credential store, never in notes or settings files |
| Files (Jolt store) | `GET /files?scope=shared&path=` list · `GET /files/{path}` (body + `rev`) · `PUT /files/{path}` with `If-Match` · `POST /files/move` (path + its `.assets/`) · `DELETE /files/{path}` (to trash) |
| Change feed | `GET /changes?paths=<libraries>&since=<cursor>` as Server-Sent Events |
| Jolt | `GET /jolt/clips?limit=50` (secrets already filtered) · on the PC, through the Netting Agent (A): `jolt.pick({ types })`, `jolt.reveal(path)`, `jolt.resolveConflict({ path, mine, theirs, baseRev })` → `{ choice: copy, copyPath } \| { choice: merge, text } \| { choice: overwrite }` |
| Frag | `GET /frag/sessions` · `GET /frag/sessions/{id}` (summary, messages, shots with file paths) |
| Transcription (O19) | `GET /transcribe/status` (is a model installed: `{ model: "parakeet-tdt-0.6b-v3" \| null }`) · `POST /transcribe { path, language?: auto }` → `{ jobId }` · `GET /jobs/{jobId}` → `queued \| running \| done \| failed` · change-feed event `transcript.done { path, transcriptPath }`. The host converts Safari's m4a/AAC and Chrome's webm/Opus to 16 kHz WAV with ffmpeg before transcribing (A) |
| Apps | `POST /apps/open { app: "collide", path }` through the Netting Agent on this PC (A) |

| AI (O9) | `POST /ai/run { action, noteId, selection?, input }` → streamed text; Netting core applies its configured AI service. Offline fallback only: the device's direct Claude connection, same request shape (A) |

## Tech stack

Same shell and build process as Collide, not Next.js: Electron 33, React 18, Vite, TypeScript strict, Vitest, Playwright, electron-builder, pnpm, Windows x64 offline installer (the `resedit` route, no Wine). App in `products/distill/app/`, copied from the Collide shell (`src/shell`, `src/ds`, `electron/`, configs) and renamed; main-process logic in `src/native/`, unit-tested with fakes (Electron, fs and network passed in), as in Collide and Shatter.

- **Two builds from one React app:** the Electron desktop app, and a **web build** that Hoard mounts as a screen (O8). Everything that touches the disk, the Netting Agent or the OS sits behind one `platform` interface with a desktop and a web implementation, so the web build is a separate entry point, not a fork (A).
- **Editor:** live preview needs an editor component Collide doesn't have; CodeMirror 6 with a Markdown live-preview layer (the approach Obsidian uses) is the expected pick, a new dependency for a Planner line in `PLAN.md` (A). Collide's Markdown renderer is reused for Preview and embeds.
- **Ink:** Excalidraw (`@excalidraw/excalidraw`, MIT, AGPLv3-compatible), saving the Obsidian Excalidraw plugin's `.excalidraw.md` format (O15) (A: the package; new dependency for a Planner line).
- zod checks every file and network object. No dependency beyond Collide's without a Planner line in `PLAN.md` (expected asks: CodeMirror 6, YAML parser, search index, ULID, diff/merge, Excalidraw).

**Licence:** AGPLv3 with dual licensing (commercial licence only from Grant). SPDX header `AGPL-3.0-only` on every source file (A).

## Data model

```
Library     id, name, root, scope: local | shared, isObsidianVault
Note        id (ULID), libraryId, path, scope, title, aliases[], tags[], links[], ai: manual | enabled,
            created, updated, rev (shared only), source?: { app: frag | jolt | hoard | collide, ref }
Attachment  noteId, path, kind: image | pdf | excalidraw | audio | transcript | ai-notes | file, ref: assets | jolt-link
AiNote      id, noteId, action, service, createdAt, body (Markdown), insertedIntoNote: bool
QueuedWrite id, path, baseRev, body, queuedAt, attempts            // per PC, never synced
Conflict    path, mineRev, theirsRev, theirsPC, detectedAt, resolution?: copy | merge | overwrite
Settings    libraries[], defaultScope: shared, claudeConnection? (offline fallback only), editor, pen, theme   // per device
```

Test hook: `window.__distill.state()`, read-only, a fresh plain object each call (Collide's `__collide` rules, `app/reference/HOOK.md` from T1).

## Build phases and task board

| ID | Task | Acceptance check | Depends on | Waits on OPEN | Status |
| --- | --- | --- | --- | --- | --- |
| T1 | Scaffold from the Collide shell, `platform` interface (desktop + web stub), icon, reference harness, `__distill` hook | Empty shell in Distill colours; Vitest, Playwright, Electron smoke pass; web entry builds | — | — (icon files pending; placeholder mark allowed) | Not started |
| T2 | Note model: front-matter (zod), ULID, title rules, Obsidian syntax parse (links, embeds, tags, aliases) | Round trip keeps unknown keys and body bytes; 50 fixture notes incl. an invented Obsidian vault | T1 | — | Not started |
| T3 | Libraries and store: add Local/Shared folders, fs adapter + watcher, Netting contract + fake server, trash, no-host mode | CRUD, move with `.assets/`, external edit seen within 1 s; app runs with the host absent | T2 | — | Not started |
| T4 | Sidebar: Recent, Pinned, LOCAL / SHARED libraries, badges, Share / Make local, Jolt-link warning | e2e: create, rename, move, share, make local, delete to trash; links still resolve | T3 | — | Not started |
| T5 | Live-preview editor: tabs, Source toggle, autosave, paste or drop image | Saved within 1 s of the last key; syntax hides off-cursor; pasted image lands in `.assets/` | T3 | — | Not started |
| T6 | Links, backlinks, tags, Properties, Outline, rename updates links | `[[` autocomplete incl. aliases; renaming updates links library-wide; tag counts match | T5 | — | Not started |
| T7 | Search: index, Ctrl+K quick open, Ctrl+Shift+F with filters | 5,000 fixture notes under 1 s; index rebuilds from files | T6 | — | Not started |
| T8 | Sync and conflicts: change feed, rev checks, Shared cache, offline queue, Jolt conflict window (fake Jolt) | Three-instance e2e (fake host + two PCs): 5 s propagation, queue drains, conflict → merge and → copy both keep every version | T3, T5 | — | Not started |
| T9 | Integrations: Jolt picker (links), clips panel, Open in Jolt, Send to Collide, Insert from Frag | Against the fake server: clip inserts at cursor, Jolt file inserted as link, Frag shot copied, Collide open call sent | T5 | — | Not started (stretch) |
| T10 | Distill actions: no-AI actions; AI through Netting core, direct-Claude fallback when offline; AI-notes sidebar; manual vs AI-enabled; Insert into note | No host and no Claude: AI UI hidden, no-AI actions work. Host present: requests go only to the fake Netting core. Offline with Claude set: requests go only to a fake Claude endpoint. Fake AI: manual note body byte-identical after any action; AI-enabled insert marked | T5, T9 | — | Not started (stretch) |
| T11 | Node map: full map tab, local map, filters | 5,000-note fixture renders and pans smoothly (A: 30 fps); clicking a node opens it | T6 | — | Later run (O14) |
| T12 | Handwriting: pen, Excalidraw block, canvas tools, save to `.assets/` | Drawing saved as `.excalidraw.md`, reopens editable, shows inline; the fixture file opens in Obsidian's Excalidraw plugin format check | T5 | — | Not started (stretch) |
| T13 | Web build for Hoard: web `platform`, mount into a Hoard stub, full touch layout for phone and iPad | Web build runs in phone- and iPad-sized Playwright browsers against the fake server; pen on a touch emulator | T8, T12 | — | Not started (stretch) |
| T16 | Audio recorder: record in desktop and Hoard web build, embed, upload, transcribe job, transcript in AI sidebar | Against the fake server with a fake transcriber: recording embeds and plays; job states shown; transcript lands within one change-feed event; with the host absent the recording still saves | T8, T10, T13 | — | Not started (stretch) |
| T14 | Settings, status bar, sync pill | Every setting persists per device; the pill shows each sync state | T8 | — | Not started |
| T15 | Test build (offline installer) and handoff (runs last, after T16) | `Distill-Setup-0.1.0-offline.exe` with icon and version; `HANDOFF.md` matches the board | All attempted | — | Not started |

**Priority:** T1–T8 and T14 must finish before any stretch task. T16 depends on the transcription side of Netting core, which Netting core builds; in this run it is tested against a fake transcriber only. A finished T8 beats a half-built T9.

**Out of scope (Run 1):** node map, live co-editing, other users, version history, encryption at rest, web clipper, Ask across notes, callouts in Distill, any Google, Apple or Microsoft service.

## Rules for every task

- Tests first (Lydia), on `distill/T<n>-<slug>` cut from `distill/run`; commit messages start with the task ID (`T4: share and make local`).
- Design tokens only (Collide's `design-system/`, read-only from `../../collide/design-system/styles.css`); never redraw the logo or the mark; the run never edits `products/collide/` or `products/hoard/`.
- No secrets, keys, customer data, personal contact details or real tailnet names in the repository (it is public). Fixture notes and vaults are invented.
- A note is never overwritten unless its base revision matches or the user picked Overwrite; an overwritten version goes to trash.
- In a manual note, no code path writes AI output into the note body.
- All AI goes through Netting core; the only other AI call allowed is the direct Claude fallback when no Netting host is reachable.
- Never: a call to Google, Apple or Microsoft services; an AI call without a user action; an AI model bundled in the app; writing into `.obsidian/`.

## Task loop

Same as `../shatter/SPEC.md` "Task loop": Lydia writes acceptance tests first → Hrongar builds until tests, lint and typecheck pass (never edits Lydia's tests) → Farengar reviews against the ticket, this spec and the design system (at most 2 rounds) → Lydia runs all suites and writes `reports/T<n>.md` → Planner squash-merges into `distill/run`. Two failed Coder cycles → Blocked, row in `ISSUES.md`, next independent task. From 4 h 15 min after the start, or at the first usage warning: no new task; finish or park, update `HANDOFF.md`, push. No agent merges into `development` or `main`; Grant merges.
