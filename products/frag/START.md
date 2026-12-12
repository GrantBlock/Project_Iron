# Frag — Starting Handoff (Run 1 brief, v8)

Dec 10, 2026 · Grant. **Status:** draft; decisions marked OPEN block tickets.
Proposed home: `products/frag/` in `project_iron`. Character reference: `Agent_Profile_Setup.md` (Thud, Batter, Quiver; there the octopus is named Frag, the dog Bracket and the cat Rupert, and all three need renaming).
Answer the decisions in section B (add your answer in the last column) or reply "use the defaults."

**Changes on 2026-12-12 (Grant):**
- **AI rule for every app:** Netting core does all AI processing (`products/netting/README.md`). With no Netting host reachable, Frag shows AI actions only if this device is connected to Claude directly; otherwise they are hidden. D1 is replaced.
- **Collide → Frag:** Collide's markup is pasted into a Frag session, which advises on it. Distill → Collide is one way: nothing returns to Distill.

**Changes after v8 (Grant, 2026-12-11, built on `frag/run`):**
- App restarted on the Collide shell, scaffolded like Shatter T1. No left panel; Appearance and Settings sit in the top bar; the chat is the right panel and collapses.
- **Take shot** is the main action: a button in the viewing area. It minimizes Frag, captures the screen, and brings Frag back with the shot shown in the viewing area. **The Frag circle** is an always-on-top round button shown only while Frag is minimized; pressing it takes the shot the same way. Nothing is sent until Grant asks.
- **Sessions are the header tabs** ("Session 1", "Session 2", …; **+** starts one, closing a tab ends it). Each session keeps its own shots, photos added with **Add photo** (for context) and chat. The viewing area shows one item of the session in front, picked from a strip; Frag sees it with every question. Take shot adds to the session in front. This replaces "Never in scope: capture of anything outside a viewing area" for this button; the success criterion "the capture contains only the active viewing area" no longer holds for it. Snapshots save to Local (`<user data>/Local/captures/`).
- D8 answered: Grant's standard icons (white on umber; black and white marks).

**Changes in v8:**
- **Characters renamed:** the octopus is now **Thud**, the dog **Batter** and the cat **Quiver** (earlier names: octopus Frag; dog Bracket/Quake; cat Rupert/Thud). Pack folders: `packs/thud/`, `packs/batter/`, `packs/quiver/`.
- **Frag is the standard option:** the no-personality option (called Plain in v3) is now named **Frag** and uses the default Frag app icon (D8). Pack folder: `packs/frag/`. It is the default on first run (D25).

**Changes in v5:** **Netting is renamed Shatter.** The app planned as Netting (remote sessions, clipboard transfer, embedded VNC) *is* Shatter, so Shatter's brief is now Shatter-START v8. This answers D9 and R4: Shatter is on the Collide stack, its repo path is `products/shatter/`, and its viewing area shows a web page or an embedded VNC desktop. Frag sits in Shatter's right sidebar (D-A12), and there are still three host apps.

**Changes in v4:** Frag added to the right sidebar of the app then called Netting.

**Changes in v3:** added **Plain** (now the standard **Frag** option), a no-personality option that follows all the shared rules (D-A11, D24, D25).

**Changes from v1:** Frag is its own app as well as an add-in. Shatter includes Collide and Frag, and Collide includes Frag. All apps run on the tailnet with host and Connected modes. Frag uses the same file location model as the other apps. New cross-app requirement: every app shows **Local** and **Shared**.

## Use case (sets the scope)
- **PCs / users:** Grant, the 3 PCs on the tailnet. One PC is the host for each app's Shared items; the others are Connected PCs.
- **The system:**

  | App | Runs alone | Includes |
  |---|---|---|
  | Frag | Yes | — |
  | Collide | Yes | Frag |
  | Shatter | Yes | Collide and Frag (Frag in the right sidebar) |

- **Works with:** Shatter and Collide as hosts. The answers come from Netting core, or from Claude directly when no Netting host is reachable and this device is connected to Claude (D1, Grant 2026-12-12).
- **Never in scope:** GitHub hosting, cloud storage of captures or threads, capture of anything outside a viewing area (desktop, other windows, other monitors), Frag clicking or typing in a host, paid API keys (no new provider options; Grant 2026-12-12).
- **Core job:**
  1. Capture the active viewing area when Grant asks.
  2. Send the capture, the question and the selected subject to the engine, using the active character's personality.
  3. Show the answer in the Ask panel and keep the thread as Local or Shared.

## Goal
Frag is a standalone app and an add-in. When Grant asks a question, Frag takes a screenshot of the active viewing area only, works out what is on screen, and answers about the subject Grant picked. Run alone, Frag has its own viewing area. Inside Collide it reads Collide's viewing area, and inside Shatter it reads whichever viewing area is active: Shatter's (a web page or VNC desktop) or the embedded Collide's. Like the other apps, Frag runs on the tailnet: Local items stay on the PC, and Shared items live on the host so every PC sees them. By default Frag answers with no personality (the standard **Frag** option). Three characters can be picked instead: **Thud** (octopus) ships in Run 1; **Batter** (dog) and **Quiver** (cat) are added later as separate packs, each with its own subject expertise and tool set.

## Terms used in this brief
| Term | Meaning |
|---|---|
| Host app | An app Frag runs inside: Collide or Shatter |
| Standalone | Frag running as its own app, with its own window and viewing area |
| Viewing area | An app's main content region (page, canvas or document view), not its menus, side panels or title bar |
| Active viewing area | The one Grant last clicked in, when a window has more than one (Shatter with Collide inside) |
| Capture | One PNG of a viewing area, taken at the moment of a question |
| Ask panel | Frag's docked panel: question box, thread, capture thumbnail, Local/Shared |
| Character / pack | Frag (standard), Thud, Batter or Quiver; a pack is the folder holding a character's profile, subjects and tools |
| Frag (standard option) | The default, no-personality option, shown with the default Frag app icon: same capture, engine, subjects and shared rules, with no character layer, humor, motto or animal voice |
| Subject | The topic Grant picks for a question (e.g. CAD, PLC, General) |
| Engine | The model that reads the capture and writes the answer (D1) |
| Tailnet host | The PC that holds an app's Shared items and serves them to Connected PCs |
| Connected PC | Any other PC on the tailnet using that app |
| Local | Stored only on this PC, in its save location; not visible to other PCs |
| Shared | Stored on the tailnet host; visible on every PC |
| Host API | The small contract each host app exposes to Frag (capture, context, panel) |

## Success criteria (first pass)
- One click or one hotkey from question to sent; answer shown in **10 seconds or less** for a typical capture (engine time included).
- The capture contains **only** the active viewing area; no other window, monitor or Frag's own panel is ever in it.
- Answers default to **3 sentences or fewer** and keep what is seen separate from what is assumed.
- Switching characters changes tone only and does **not** reset the thread.
- With the standard **Frag** option, answers have no jokes, motto, animal references or character name; they follow every shared rule (3 sentences, seen vs assumed, no made-up screen details).
- Every thread, capture and pack shows clearly as **Local** or **Shared**, and moving one between them is one action.
- A Shared thread started on one PC opens on the other two within **5 seconds** of saving, when the host is online.
- Nothing leaves the tailnet. Captures are Local unless Grant shares them.
- The same Frag build works standalone, in Collide and in Shatter's right sidebar.

## What carries over from Collide (do not rebuild)
| Area | Reuse |
|---|---|
| Stack | Electron 33, React 18, Vite, TypeScript, Vitest, Playwright, electron-builder; Windows x64 offline installer |
| Modes | Server / Connected (host / Connected PC), tray, access password, Settings cards |
| File locations | Same model as Collide and Shatter: a save location set in Settings, one folder per item while live, Export as zip (Grant to confirm, D21) |
| Shell | Sidebar, tab bar, header, compact view, status bar; Frag adds one panel and one toolbar button in hosts |
| Design system | Collide tokens, themes, colorways used for the Collide/Shatter icons |
| Markdown | Collide's renderer for answers |
| Process loop | Lydia tests first → Hrongar builds → Farengar reviews → Lydia tests; SPEC/PLAN/PROGRESS/HANDOFF/ISSUES/TESTER-NOTES |
| Builds | No .exe builds unless Grant asks; builds copied to Downloads |

**Confirmed (v5):** Shatter is on the same stack as Collide (Shatter-START: "What carries over from Collide").

## Core objects
```
CharacterPack  { id, name, animal?, icon, motto?, personality?, subjects[], tools[], enabled, scope }
                 // Frag (standard): animal, motto and personality empty; icon = default app icon
Subject        { id, name, promptNotes }
Capture        { id, app (frag|collide|shatter|shatter), viewingAreaId, documentRef, rect,
                 pngPath, takenAt, pinned, scope }
HostContext    { app, viewingAreaId, mode, documentName, selectionText?, zoom? }
Thread         { id, app, documentRef, messages[], scope, ownerPC, updatedAt }
Message        { id, role (grant|character), characterId, subjectId, captureId?,
                 text, visibleFacts[], assumptions[], createdAt }
Settings       { engine, enginePath, hotkey, retentionDays, activeCharacterId,
                 saveLocation, mode (host|connected), hostAddress }   // always Local
scope          = local | shared
```

## Decisions

### A. Decided by Grant
| ID | Decision | Answer | What it means for the build |
|---|---|---|---|
| D-A1 | App name and first character | App: Frag. First character: the octopus, now named **Thud** (v8) | Thud pack ships enabled in Run 1 |
| D-A2 | Form | Standalone app and add-in | One Frag package used three ways: Frag app, inside Collide, inside Shatter |
| D-A3 | What Frag sees | Screenshot of the viewing area | Capture through the app, not a screen grab |
| D-A4 | Purpose | Advise on the subject Grant selects | Subject picker in the Ask panel |
| D-A5 | Other characters | Batter and Quiver added separately, each with subject expertise and tools later | Pack format holds subjects and tools from day one |
| D-A6 | Character behavior | As written in Agent_Profile_Setup.md | Shared rules plus personality layer in the prompt |
| D-A7 | System layout | Shatter includes Collide and Frag; Collide includes Frag; each also runs alone | Embedding by package; Shatter's Frag can read both viewing areas |
| D-A8 | Network | All apps on the tailnet | Host / Connected modes like Collide and Shatter |
| D-A9 | File locations | Same model as the other apps | Save location in Settings; folder per item; Export as zip |
| D-A10 | Local and Shared | Every app shows Local and Shared (changing requirement for all apps) | Scope on every stored item; one shared library for all apps (D19) |
| D-A11 | Standard option | A Frag option with no character personality that still follows the shared rules; named **Frag** with the default icon (v8) | `packs/frag/` with no character layer; listed first in the character picker |
| D-A12 | Frag in Shatter (formerly Netting) | Frag sits in Shatter's right sidebar. Top to bottom: app icon + Frag · Clipboard · Copies · chat history (bottom to top) · message box fixed at the bottom | Shatter adapter (T8). Panel must mount as separate pieces: header on top, chat and message box below Shatter's Clipboard and Copies. Threads are per Shatter session; answers can be pinned to Shatter's Clipboard (replaces L3) |

### B. Still open (recommended default in **bold**)
| ID | Decision | Options | Recommended | Grant's answer |
|---|---|---|---|---|
| D1 | Engine | Claude Code CLI on the PC · local vision model (Ollama) · Claude API key | ~~Claude Code CLI on the PC that asks~~ | **Grant 2026-12-12: all AI goes through Netting core.** With no Netting host reachable, AI actions show only if this device is connected to Claude directly; otherwise hidden. Run 1 (A): T4's engine adapter has two routes, Netting core (stub, Draft `POST /v1/ai/run`) and direct Claude through the signed-in Claude Code CLI (read-only, limited to Frag's capture folder) |
| D2 | How apps include Frag | In-process package · separate Frag process the hosts call · Frag app hosting the others | **In-process package** with a versioned Host API; the Frag app is the same package in its own shell | |
| D3 | How to ask | Toolbar button · hotkey · right-click | **Toolbar button + Ctrl+Shift+F**; new capture with each question, plus "reuse last capture" | |
| D4 | Panel placement | Docked right · floating · bottom drawer | **Docked right, collapsible** | |
| D5 | Capture scope | Whole viewing area · drag a region | **Whole active viewing area**; drag-a-region as an option | |
| D6 | Retention | Session only · N days · forever | **Threads kept; Local captures deleted after 7 days unless pinned**; Shared captures kept until deleted | |
| D7 | Thread scope | Per window · per document · one shared | **Per document** | |
| D8 | Icon | Pixel frog drawn today · new pixel octopus | **New pixel octopus** in the same colorways. This is the Frag app icon and the standard Frag option's icon (default icon); Thud gets his own character art from `Agent_Profile_Setup.md` | |
| D9 | Shatter | What Shatter's viewing area shows and its repo path | **Answered by the rename:** `products/shatter/`; viewing area = web page or embedded VNC desktop (Shatter-START) | Answered (v5) |
| D10 | Characters in Run 1 | Frag only · all | **Frag (standard) and Thud on; Batter and Quiver included but off** | |
| D11 | Subjects in Run 1 | General only · starter list | **General plus CAD, PLC/automation, Windows/software, Documents** | |
| D12 | Layout approval | Ask panel in Frag, Collide and Shatter | **Approve before T6** | |
| D13 | Standalone Frag's viewing area | Opens files (image, PDF, Markdown, web page) · captures another app's window · Collide snips only | **Opens files and web pages in its own viewing area**; Collide snips can be dropped in. Never captures other apps' windows | |
| D14 | Frag inside Shatter | One Frag panel for the window · one per viewing area | **One panel per window**, in the right sidebar (D-A12); it captures the active viewing area and labels which one ("Shatter" + node:port, or "Collide") | |
| D15 | Shared host and port | Own Frag host · reuse Collide's host (3500) · reuse Shatter's (3600, formerly Netting's) | **Frag's own host on port 3700**; in Shatter or Collide, Frag uses that app's host connection so one PC setting covers all | |
| D16 | Default scope for new items | Local · Shared · ask each time | **Threads and captures Local**; packs Shared, so edits to a character reach every PC; Settings always Local | |
| D17 | How Local/Shared shows | Two sidebar groups · a filter toggle · a badge on each item | **Two sidebar groups (Local, Shared) plus a badge on each item**, with Share and Make local actions | |
| D18 | Sharing a thread with captures | Captures go with it · text only · ask | **Ask once per thread**, default text only, since captures may show customer data | |
| D19 | Cross-app Local/Shared | Each app builds its own · one shared library | **One shared library** `packages/scope/` used by Frag first, then Collide and Shatter | |
| D20 | Name in Shatter (formerly Netting) | Keep "communal" · rename to "Shared" | **Rename to Shared** for one word across all apps | |
| D21 | File location model | Confirm the model the team uses for Collide and Shatter | **Save location in Settings → `Frag/Local/` and, on the host, `Frag/Shared/`; one folder per thread (`thread.json`, `captures/`); Export as zip** | |
| D22 | Offline host | Block Shared · queue changes | **Queue Shared changes on the PC and send when the host is back**; show "waiting for host" | |
| D24 | Standard option's name and icon | Decided by Grant (v8): **named "Frag", with the default Frag icon** (D8) | Picker shows "Frag" with the app icon; characters show their own art | Frag, default icon |
| D25 | Character on first run | Frag (standard) · Thud · ask on first open | **Frag (standard)**, with Thud one click away in the picker; the last choice is remembered per PC (Local setting) | |
| D23 | Versions inside Shatter | Shatter pins Collide and Frag versions · always latest | **Pinned versions**, updated on purpose so one app's change can't break another | |

### C. Later
| ID | Decision | Notes |
|---|---|---|
| L1 | Subject expertise per character | Grant assigns, e.g. Thud: controls/PLC, Quiver: CAD/Onshape, Batter: documents |
| L2 | Tool sets per character | Read a PDF, look up a part, open a file in the host; each needs Grant's approval |
| L3 | Send an answer to the clipboard | Done by D-A12: Pin to Clipboard in Shatter's sidebar. Still later: sending from standalone Frag or Collide |
| L4 | Local model fallback | When the CLI is unavailable or over its limit |
| L5 | Frag acting in a host | Not planned; needs its own safety design |

## How Frag fits the apps (key technical section)

**Packages (one Frag build, three uses):**
```
packages/frag/      Ask panel, capture pipeline, prompt builder, engine adapter, packs
packages/scope/     Local/Shared storage, host sync, offline queue   (shared by all apps, D19)
products/frag/      Frag app shell: own viewing area + packages/frag
products/collide/   Collide + packages/frag (Host API adapter)
products/shatter/   Shatter + Collide + packages/frag (one adapter: both viewing areas, right sidebar)
```

**Host API (each app implements it; Frag only talks to this):**
```
listViewingAreas()  -> [{ id, label, webContentsId, rect }]
activeViewingArea() -> id
capture(id, rect?)  -> PNG buffer        // webContents.capturePage(rect)
getContext(id)      -> HostContext
mountPanel(el) / unmountPanel()
mountPanelParts({ header, thread, composer })   // optional; Shatter places them around its clip rows
addToolbarButton(def), registerHotkey(def)
scope()             -> the app's Local/Shared store and host connection
apiVersion          -> "1.0"
```
- Capturing through Electron's `capturePage` takes only the app's own content; no OS screen-capture permission is needed, and other windows can never appear.
- In Shatter, `listViewingAreas()` returns both Shatter's and Collide's; Frag captures the active one.

**Local and Shared:**
| Item | Local (this PC) | Shared (tailnet host) |
|---|---|---|
| Threads | Default | After Share |
| Captures | Default | Only if Grant includes them (D18) |
| Character packs | Draft edits | Default |
| Settings | Always | Never |

- Local path: `<save location>\Frag\Local\…`. Shared path on the host: `<host save location>\Frag\Shared\…`, served over the tailnet only.
- Connected PCs keep a read cache of Shared items so they open offline; edits queue until the host is back (D22).
- Same rule for every app once `packages/scope/` exists, so Collide and Shatter show Local and Shared the same way.

**One question, start to finish:**
1. Grant types a question (or presses the hotkey) and picks a subject.
2. Frag captures the active viewing area and saves the PNG to Local.
3. Prompt builder joins: shared rules → character (skipped for the standard Frag option) → subject → (tools, later) → context → question.
4. Engine call on this PC (`claude -p`, PNG path, JSON output, read-only, 60 s timeout).
5. Panel shows the answer, the capture thumbnail and a "seen / assumed" list. The thread saves to Local or Shared.

## Suggested improvements
1. Thumbnail next to every answer so Grant sees what Frag saw, labelled with the viewing area (Shatter or Collide).
2. "Pause capture" toggle for screens with customer data.
3. "Reuse last capture" for quick follow-ups.
4. Structured answer (`visibleFacts`, `assumptions`) to enforce the "visible facts vs assumptions" rule.
5. Tag each message with the character that wrote it.
6. Clear status for engine missing, signed out or over limit, and for host offline.
7. Packs as ordinary folders so personality text can be edited without a rebuild.
8. Write the Local/Shared rules once as `docs/LOCAL-SHARED.md` at the repo level, so each app's next run follows the same spec.
9. Show which PC owns a Shared thread and when it last changed, to avoid two PCs editing the same thread unknowingly.

## Run 1 scope, in build order
| ID | Task | Covers |
|---|---|---|
| T1 | `packages/scope/`: Local/Shared stores, host sync on port 3700, offline queue, read cache | D15, D16, D19, D21, D22 |
| T2 | `packages/frag/` Host API contract | D2 |
| T3 | Capture pipeline: active viewing area, Local capture folder, retention | D5, D6 |
| T4 | Engine adapter: Netting core route (stub) and direct-Claude route (Claude Code CLI, signed in on this device); AI actions hidden when neither is available; timeout and error states (Grant 2026-12-12, D1) | D1 |
| T5 | Prompt builder, standard Frag pack and Thud pack (General subject) | D-A6, D-A11, D11 |
| T6 | Ask panel: question box, thread, thumbnail, answer, subject picker, Local/Shared groups, Share / Make local | D3, D4, D12, D17, D18 |
| T7 | Frag standalone app: shell, own viewing area for files and web pages, host/Connected modes | D13, D-A8 |
| T8 | Collide adapter, then Shatter adapter: both viewing areas (Shatter's web view / VNC and embedded Collide), right sidebar parts (header, chat history bottom to top, message box at the bottom), Pin answer to Shatter's Clipboard. Pairs with Shatter T5b | D9, D14, D23, D-A12 |
| T9 | Threads per document, pin capture | D7 |
| T10 | Character picker (Frag standard, Thud, Batter, Quiver); Batter and Quiver off | D10, D24, D25 |
| T11 | Settings, Frag app icon (pixel octopus, also the standard option's icon) | D8 |
| T12 | Test builds: Frag, Collide with Frag, Shatter with Collide and Frag; Windows x64 on 2 PCs (host + Connected) | — |

**Core line:** T1–T8 deliver the core job in all three apps with Local and Shared.
**Out of Run 1:** Local/Shared in Collide and Shatter themselves (they adopt `packages/scope/` in their next runs), subject expertise beyond the starter list, tool sets, local model.
**Never:** GitHub hosting, cloud storage, capture outside a viewing area, Frag acting on screen.

## What Grant still needs to provide
- [ ] Answers to D1–D23 (or "use the defaults")
- [x] What Shatter is, what its viewing area shows, and its repo path (D9): answered by the rename
- [ ] Confirm the file location model the other apps use (D21)
- [ ] Which PC is the tailnet host for Frag
- [ ] Layout approval for the Ask panel and the Local/Shared sidebar (D12, D17)
- [ ] 10–20 real test screenshots across subjects
- [ ] Confirm Claude Code CLI is signed in on each PC
- [ ] Test plan: which questions count as a pass; which PC tests Connected mode

## Risks
| ID | Risk | Mitigation |
|---|---|---|
| R1 | CLI answers are slow or hit limits | Timeout, status message, reuse last capture, local fallback later |
| R2 | CLI image handling differs on Windows | Spike in T4 before the panel |
| R3 | Captures show customer data | Captures Local by default, ask before sharing, pause toggle, 7-day deletion |
| R4 | Shatter is not on the Collide stack | Closed (v5): Shatter is on the Collide stack |
| R5 | Nesting breaks: a Collide or Frag change breaks Shatter | Pinned versions in Shatter (D23); tests run in all three builds |
| R6 | Two PCs edit the same Shared thread | Last change wins per message (messages are append-only); owner PC and time shown |
| R7 | Host offline | Read cache plus queued changes; "waiting for host" status |
| R8 | Local/Shared built differently in each app | One library and one spec doc (D19, improvement 8) |
| R9 | Model describes things not on screen | Structured seen/assumed answer; shared rule against fabricating screen information |
| R10 | Personality drowns out the answer | Shared rules first in the prompt; 3-sentence default; standard Frag option is the default |
| R11 | The standard Frag option picks up character tone from earlier messages in a mixed thread | Its prompt says "no character voice"; tester checks a thread switched Thud → Frag |

## Files the team should create
SPEC.md, PLAN.md, PROGRESS.md, HANDOFF.md, ISSUES.md, TESTER-NOTES.md, tickets/, app/, packs/frag/, packs/thud/, packs/batter/, packs/quiver/
Repo level: `packages/frag/`, `packages/scope/`, `docs/LOCAL-SHARED.md`
