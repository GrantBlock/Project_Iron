# Shatter — Starting Handoff (Run 1 brief, v9; formerly Netting)

Dec 10, 2026 · Grant. **Status: D1–D8, D17–D26, D30 and D33 decided by Grant (2026-12-10). D9, D27–D29 and D34 decided later the same day: the recommended defaults in section B (Grant). D31–D32 wait for the Frag run.**

> **Initial build scope (Grant, 2026-12-10): Frag will be built later. In the right sidebar, the clipboard (Clipboard + Copies) is the only thing in scope for the initial build.** Everything about Frag in this brief describes the later run, so the sidebar is laid out with room for it now.

Proposed home: `products/shatter/` in `project_iron`. Design reference: the "Shatter app design" canvas (claude.ai artifact `WtNsWuoCrj3ycDp4QSTjJb`, renamed from "Netting app design" on 2026-12-10), copied to `design/screens/` (8 boards: 1, 1b–1e, 2, 3, 4). Frag reference: `products/frag/` brief (Frag-START v5) (not in this repository yet: Grant designs the Frag prototype first; not needed for Run 1).

**Icons (Grant 2026-12-10):** the coloured white-on-olive icon outside the app, including the tray; inside the app a plain mark that always matches the text colour (white on dark themes). Files and rules: `design/icons/` and `RUN.md`. Run setup: `RUN.md`. Placeholders for every "What Grant still needs to provide" item in Run 1 (Grant).

**Changes in v9:** Frag moves out of the initial build (D33 decided). Run 1's right sidebar has Clipboard and Copies only; T5b, D31–D32 and the Frag success criteria move to the later Frag run.

**Changes in v8:** **Netting is renamed Shatter.** Every "Netting" name becomes "Shatter": app, host, helper, files, the `shatter` command, the inbox folder and the repo path `products/shatter/`. This is the same Shatter the Frag brief describes: it includes Frag (right sidebar) and, per Frag D-A7, Collide (see D34). Frag's open question D9 ("what is Shatter") is answered by this brief.

**Changes in v7:** Frag is now part of Shatter and sits in the **right sidebar**. From top to bottom the sidebar has the Frag header, Clipboard, Copies, the chat history (newest message at the bottom) and the message box fixed at the bottom (D30, new section "Right sidebar: Frag + clipboard"). Shatter is one of Frag's host apps, with Collide; Frag also runs as its own app.

## Use case (Grant, 2026-12-10) — this sets the scope

- **3 PCs** on one tailnet, each running **Claude Code sessions** (3 in total).
- **No GitHub hosting** for Shatter's data and **no Claude or OpenAI API calls**. Shatter's transfer core has no AI; everything moves PC to PC over the mesh VPN. The only AI will be **Frag** in the right sidebar (later run, not the initial build), which goes through Netting core; with no Netting host reachable, it calls Claude directly only if this PC is connected to Claude, otherwise its AI actions are hidden (Grant 2026-12-12; Frag D1; see D31).
- **Shatter's core job is transfer:**
  1. **Snips from Collide**: the image plus its callouts.
  2. **Markdown files from Collide sessions.**
  3. **Text and Markdown taken automatically from the Claude and ChatGPT apps** (and from Claude Code sessions).

T1–T6 deliver this core. Remote viewing (web view, embedded VNC, Open port, saved chats) is T7–T10 and comes after it.

## Goal

Shatter is a desktop app that ties together every active piece of work Grant has open across his PCs: **work in progress** and **finished, usable apps**. Each piece of work is a **session**, and each session keeps three things together:

1. **Clipboard**: everything copied in or out of that session, captured automatically, with important items pinned to a shared **communal clipboard**.
2. **Session summary**: where the work stands, requested from the session on demand and saved to its Shatter file.
3. **Source shortcuts**: one click opens the actual source (the app, the remote desktop, the Claude session, a local project folder), inside the right session, with that session's clipboard beside it.

The session's clipboard and, in a later run, **Frag** share the **right sidebar**: the clipboard shows what moved, and Frag answers questions about what is on screen in the viewing area.

Shatter uses the **same stack and shell as Collide**, with two differences. **Open** opens a **port**, not a file: it connects to a node's port and can start a **new VNC session** to any computer, or reopen one from the **saved chat list** directly on that chat. And the viewing area it shows the live source itself, either a **web page** or an **embedded VNC desktop**, reached over Grant's **mesh VPN (self-hosted Headscale with its DERP relay; Grant 2026-12-12)**.

## Terms used in this brief

| Term | Meaning |
| --- | --- |
| **Mesh VPN** | A private network where every device connects directly to every other device, encrypted end to end (self-hosted Headscale with its own DERP relay; Tailscale clients on each device, built on WireGuard; Grant 2026-12-12). No central VPN gateway; the DERP relay carries traffic only when two devices cannot connect directly. |
| **Tailnet** | Grant's own mesh VPN network: all of his PCs, laptops and servers that are signed in to it. |
| **Node** | One device on the tailnet. Each has a fixed mesh address (100.x.x.x) and a device name (MagicDNS, e.g. `server-pc`). |
| **Shatter host** | The PC that runs the Shatter server: stores sessions, Shatter files and the communal clipboard. (Collide's "Server" mode.) |
| **Connected PC** | Any other PC running Shatter against the host. (Collide's "Connected" mode.) |
| **Session** | One project or app, work in progress or usable. It can span several nodes. |
| **Source** | The real thing a session points at: a web app, a remote desktop, a Claude Code session, a local project folder. |
| **Source shortcut** | A typed link that opens the source in its session, not a copied URL. |
| **Local clip history** | Clips captured automatically on one PC. Stays on that PC. |
| **Communal clipboard** | Clips pinned to the Shatter host. Every PC sees them, and they're saved with the session. |
| **Peer pull** | Fetching an unpinned clip straight from another connected PC's local clip history. |
| **Port connection** | A live link from Shatter to one port on one node (e.g. `server-pc:5900` for VNC, `server-pc:8088` for a web app). What **Open** creates. |
| **Saved chat list** | Grant's saved chats and sessions. Each entry remembers its node, port and chat, so one click starts a VNC session that lands on that chat. |
| **Shatter file** | A session's saved record: details, summaries, pinned clips and shortcuts, stored in the save location. |
| **View only / Control** | Whether mouse and keyboard input reaches the remote source. View only is the default. |
| **Right sidebar** | The docked panel on the right of every session tab: Frag header, Clipboard, Copies, Frag chat history, message box (D30). |
| **Frag** | Grant's screen-reading assistant (by default no personality; characters Thud the octopus, Batter and Quiver can be picked). In Shatter it captures the viewing area (web page or VNC desktop) and answers in the right sidebar. |
| **Clipboard (sidebar)** | The session's communal clipboard: pinned clips, visible on every PC. |
| **Copies (sidebar)** | This PC's local clip history for the session (automatic), plus Pull from the other PCs. |

## Success criteria (first pass)

- A Collide snip or Markdown file saved on one PC is available on the other two within 5 seconds, with no manual export.
- Copying a reply in the Claude or ChatGPT app saves it automatically as a Markdown clip in the active session, tagged with the app it came from.
- A Claude Code session's summary lands in its Shatter session when the session ends, with no API call.
- From a cold start, Grant is back inside any saved session, with its clipboard showing, in 2 clicks or fewer.
- Shatter connects the mesh VPN itself and shows its state; a dropped route is visible within 5 seconds.
- A clip copied on one PC can be pulled from another PC in the same session within 2 seconds; a pinned clip is on the communal clipboard within 2 seconds.
- A summary can be requested from a session and saved to its Shatter file in 2 actions.
- **Open** lists the tailnet's nodes and their open ports; a new VNC session to any node starts in 2 clicks.
- Opening an entry from the saved chat list starts a VNC session on that chat's computer with the chat in front.
- A remote desktop opens **embedded in Shatter** and in **View only** mode; nothing reaches equipment until Grant switches to Control.
- No passwords or keys are saved in Shatter files, summaries or synced clips.
- The right sidebar shows Clipboard and Copies for the active session; switching session tabs switches both lists.

*Later, with Frag (not the initial build):*
- The right sidebar shows Frag, Clipboard, Copies, chat history and the message box in that order, and the message box stays at the bottom at every window height.
- A question asked in the right sidebar is answered about the current viewing area (web page or VNC frame) within 10 seconds, and the capture never includes the sidebar, other windows or other monitors.
- A Frag answer can be pinned to the Clipboard in one action.

## What carries over from Collide (do not rebuild)

| Area | Reuse from `products/collide/app` |
| --- | --- |
| Stack | Electron 33, React 18, Vite, TypeScript, Vitest, Playwright, electron-builder |
| Shell | Sidebar (Recents/Tags/Search), tab bar, header, compact view, status bar |
| Modes | Server / Connected (renamed Shatter host / Connected PC), tray, access password, Settings cards |
| Design | Design system and Aura themes; Shatter defaults to **Lichen** (matches the icon) |
| Editor | CodeMirror 6 live Markdown editor (from T49), reused for summaries |
| Markup | Snip + callouts, used for Mark mode in a later run |
| Process | `SPEC.md` task loop: Lydia tests first → Hrongar builds → Farengar reviews → Lydia tests |

## Core objects

```
Session
  id, name, state: wip | usable | archived
  nodes[]            (tailnet devices this session uses)
  connections[]      (PortConnection)
  shortcuts[]        (SourceShortcut)
  tags[], pinned, lastActivity, shatterFile (path)
SourceShortcut
  id, label, type: web | vnc | claude-code | folder | app
  target             (URL, node + display, Claude Code project folder, path, app id)
  opensIn: viewing-area | vnc-embedded | external
PortConnection
  id, sessionId, node, port, protocol: vnc | web | custom
  mode: view-only | control, openedAt, openedFrom (PC)
SavedChat
  id, label, sessionId, node, port (VNC)
  chatRef            (Claude session URL, Agent Chat chat id, or window title)
  lastOpened, pinned
Clip
  id, sessionId, type: text | markdown | image | snip | file
  origin: collide | claude-app | chatgpt-app | claude-code | other-app
  content or fileRef, sourcePC, createdAt
  scope: local | communal, pinnedBy, flagged (safety filter)
Summary
  id, sessionId, requestedAt, source (Claude Code hook / pasted reply / Grant)
  body (Markdown), savedTo (Shatter file)
```

## Decisions

### A. Decided by Grant (2026-12-10)

| ID | Decision | Grant's answer | What it means for the build |
| --- | --- | --- | --- |
| D1 | What is one session? | **Project/app** | A session can span several nodes; servers are properties of a session. |
| D2 | What do shortcuts open? | **All source types, opened in the correct session with the shared clipboard visible.** A shortcut to the source, not a copied URL. | Each shortcut type has its own opener; opening one also switches Shatter to that session's tab and clipboard. |
| D3 | How is VNC shown? | **Embedded in Shatter** | noVNC client inside the viewing area plus a VNC-to-WebSocket bridge (see "Embedded VNC: compatible options"). |
| D4 | Who makes the VPN connection? | **Shatter** | Shatter connects and disconnects the mesh VPN and reads its state and node list. |
| D5 | Where does the communal clipboard live? | **Shatter** (its own server) | Shatter host runs its own server on its own port (3600 proposed), separate from Collide's 3500. |
| D6 | Clipboard scope | **All: text, images, files** | Files need a size limit (D20). |
| D7 | Capture | **Automatic, plus Pin to save to the communal clipboard.** Each connected PC can pull from the others' unsaved clips. | Three layers: local clip history (auto) → peer pull (on demand) → communal clipboard (pinned). |
| D8 | Summaries | **Requested from the session manually; easy save to the Shatter file and save location** | A "Request summary" action plus a one-click "Save summary". |
| D17 | Which mesh VPN | ~~Tailscale~~ **Self-hosted Headscale with its DERP relay** (Grant 2026-12-12) | Shatter drives the installed Tailscale client pointed at the Headscale server (connect, disconnect, status, node list) (A). The Headscale server address `[headscale-url]` is a **Settings field**, and connect passes it to the client (`--login-server`) so a PC that is not signed in yet can join (Grant 2026-12-12); a Shatter Run 2 task. |
| D18 | VNC server on each remote PC | **Runs only on request, with a main server for private cloud capabilities** | No VNC server is left running. The **Shatter helper** on each remote PC starts the VNC server when Shatter asks and stops it on Disconnect. The **Shatter host is the main server**: Grant's private cloud for storage, the communal clipboard, Shatter files and the VNC bridge. VNC software: UltraVNC (recommended), started on request. |
| D19 | Shatter file format | **One folder per session, with Export as zip** | `session.json`, `summaries/`, `clips/`, `shortcuts.json` on the Shatter host. |
| D20 | Pinned file size | **100 MB pin limit; larger files go PC to PC** | Larger files are peer pulls only. |
| D21 | Local clip history | **5 to 15 clips, or a data storage limit** | Two settings per PC: **clip count** (5–15, default 10) and **storage limit** (default 250 MB). The oldest clip drops off when either limit is reached. |
| D22 | How "Request summary" reaches a session | **Clipboard prompt; Shatter has a copy field for the request** | Each session shows a **Summary request** field with a Copy button. Grant pastes it into the session; Shatter captures the reply and saves it to the Shatter host. |
| D23 | What does **Open** do? | **Opens a port, not a file.** Connects to other ports, can start a new VNC session to any computer, and starts VNC sessions from a saved chat list, landing on that chat. | Collide's Open button becomes **Open port**: pick a node, pick or type a port, connect. **New VNC session** and the **Saved chat list** sit with it in the sidebar. Shatter files are still saved, through Save and the save location. |
| D24 | What Open port lists | **Saved ports + scan for common VNC and web ports on request, plus a port input Claude can use** | Open port has a port input field. Claude Code uses the same input through the `shatter open-port` command (no API, no add-in). |
| D25 | How a saved chat lands on that chat | **Shatter helper** | The helper (already on each remote PC for D18) brings the chat window or URL to the front when the VNC session opens. |
| D26 | What goes in the saved chat list | **Claude sessions + Agent Chat chats in Run 1; any app window later** | SavedChat.chatRef is a Claude session URL or an Agent Chat chat id. |
| D33 | When Frag lands in Shatter | **Later. Frag is built in a later run; the clipboard is the only thing in scope for the initial build** | Run 1's right sidebar has Clipboard and Copies only. No Frag rows, placeholders or Host API in Run 1. |
| D30 | Right sidebar | **Frag goes in Shatter's right sidebar. Top to bottom: app icon + Frag · Clipboard · Copies · chat history (bottom to top) · message box fixed at the bottom** | Shatter includes `packages/frag` and is a Frag host app. The clipboard panel and Frag's Ask panel become one sidebar. See "Right sidebar: Frag + clipboard". |

### B. Still open (decide before Run 1)

| ID | Decision | Options | Recommended |
| --- | --- | --- | --- |
| D27 | How Claude Code hands summaries to Shatter (no API) | a) copy field only (D22) · b) a session-end **hook** in each Claude Code project writes the summary as a Markdown file into Shatter's **inbox folder** | **b**, plus the copy field as a backup |
| D28 | How Collide hands snips and Markdown to Shatter | a) Shatter **watches Collide's save folders** on each PC · b) a **Send to Shatter** button in Collide | **a** in Run 1 (no Collide change); add b later |
| D29 | How replies are taken from the Claude and ChatGPT apps | a) capture what Grant copies from those apps (copy button or Ctrl+C), tagged by app · b) read the apps' local data | **a** only; b is unreliable and reads private app data |
| D9 | Concept layout approval | design screens 1–3 as is · with improvements 1–6 | Screens 1–3 + improvements 1, 2, 4, 5, 6 (Grant working on it), with the right sidebar from D30 |
| D34 | How Shatter includes Collide (Frag D-A7) | a) Run 1 takes Collide's files only by watching its save folders (D28); Collide opens in the viewing area as a tab type in Run 2 · b) embed Collide's viewing area in Run 1 | **a**: keeps Run 1 on the transfer core; Frag reads both viewing areas once (b) lands, with the Collide version pinned (Frag D23) |

### C. Can decide during or after Run 1

| ID | Decision | Notes |
| --- | --- | --- |
| D10 | Live/Mark (freeze frame + Collide callouts) | Needs the viewing area and snip work first: Run 2 |
| D11 | Control mode keyboard routing | In Control, do Ctrl+W / Ctrl+Alt+S go to Shatter or the remote desktop? |
| D12 | Session states beyond wip/usable | blocked, waiting on customer, archived |
| D13 | Summary template | Fixed headings (Status / Changed / Next / Blockers / Shortcuts) or free Markdown |
| D15 | Phone / browser access | ~~View-only page at `http://shatter-host:3600`~~ **Dropped (Grant 2026-12-14):** Hoard takes over phone access |
| D31 | Frag vs the "no AI / no API" rule | Decide before the Frag run. Options: a) allowed, since Frag uses the Claude Code CLI on the asking PC with no API key · b) Frag off until a local model exists. Recommended **a**. Grant 2026-12-12: all AI goes through Netting core (`products/netting/README.md`); direct Claude only with no Netting host and only if the PC is connected to Claude |
| D31 (as built) | Frag vs the "no AI / no API" rule, as built in S6 | 2026-12-16 (S6, Hrongar): Frag in Shatter asks Netting core whenever the Netting host saved in Settings → Frag (`frag.json` per PC, never in a session folder or synced) answers `/v1/health`; only with no Netting host reachable does it ask Claude Code on this PC, and only when `claude auth status` says signed in; otherwise Frag's AI actions are hidden (no message box, Subject picker or Send; the AI-off line says why), and they start hidden until the first status answer. The status is asked at start, after a Settings → Frag save and every 30 s while the right sidebar is shown. |
| D32 | What Frag may capture in Shatter | Decide before the Frag run. Options: web pages and VNC frames · web pages only · VNC only in View only. Recommended **web pages and VNC frames**, captures Local by default, Pause capture toggle, no capture while the VNC stream is stale |
| D16 | Merge with Collide later? | Replaced by D34 (Frag D-A7 says Shatter includes Collide) |

## Right sidebar: Frag + clipboard (D30)

Docked on the right of every session tab, collapsible. One sidebar per window, showing the active session.

**Initial build (Run 1): clipboard only.** The sidebar shows rows 2 and 3 (Clipboard and Copies). Rows 1, 4 and 5 (Frag) are not built and not shown; Copies fills the space down to the bottom. The layout below is the full sidebar once Frag is added in a later run, so Run 1 should keep the row order and leave room above Clipboard and below Copies.

```
┌──────────────────────────────┐
│ [Frag icon] Frag     ▾ Frag  │  1. App icon + Frag: character picker, Local/Shared badge,
│                     ⏸  ●     │     Pause capture, engine status light
├──────────────────────────────┤
│ CLIPBOARD (pinned)       ▾   │  2. Clipboard: session's communal clips, every PC
│  ▸ snip  cell-3 HMI   PC2    │     Copy · Unpin · Open
│  ▸ md    Run notes    PC1    │
├──────────────────────────────┤
│ COPIES (this PC)   Pull ▾    │  3. Copies: automatic local clip history (5–15),
│  ▸ claude-app  reply  12:04  │     tagged by app; Pin · Copy; Pull shows other PCs
│  ▸ chatgpt-app reply  11:58  │
├──────────────────────────────┤
│            ↑ older           │  4. Chat history, bottom to top: newest message sits
│  Grant: what's faulted?      │     just above the message box; scroll up for older.
│  Frag: [thumb] Seen: …       │     Each answer: capture thumbnail (labelled web or
│        Assumed: …  📌 Pin    │     VNC + node), seen/assumed, Pin to Clipboard
├──────────────────────────────┤
│ [General ▾] [📷 new|reuse]   │  5. Message box, fixed at the bottom: subject picker,
│ Ask Frag…           [Send]   │     new / reuse capture, Enter or Ctrl+Shift+F
└──────────────────────────────┘
```

**Behavior**
- **Order is fixed** top to bottom as above. Clipboard and Copies are collapsible and capped (default 5 rows each, then scroll) so the chat keeps the remaining height; the message box never scrolls away.
- **Chat history** is Frag's thread for the **current Shatter session** (Frag's "per document" thread = Shatter session, Frag D7). Switching session tabs switches the thread and both clip lists together.
- **What Frag captures**: only Shatter's viewing area: the Electron web view or the noVNC canvas, via the Host API `capture()`. Never the sidebar, the session bar, other windows or the remote PC beyond the frame on screen. Labelled with the node and port (e.g. `server-pc:5900`).
- **Frag never sends input** to the remote source, in View only or Control (Frag "never": no clicking or typing in a host).
- **Answers to clips**: **Pin** puts a Frag answer on the Clipboard as a Markdown clip with `origin: frag`; Copy lands in Copies like any other copy. This delivers Frag L3 (send an answer to the clipboard).
- **Local / Shared**: Frag threads and captures default to Local; sharing a thread asks once about captures (Frag D16, D18). Frag uses Shatter's host connection (port 3600), so one PC setting covers both (Frag D15).
- **Stale stream**: if the VNC stream is stale (improvement 8), the capture button is disabled and the message box says "Last frame at [time]: reuse capture or reconnect."
- **Without Frag** (initial build): only Clipboard and Copies show; no placeholder rows.

**Host API in Shatter** (later Frag run; not built in Run 1):
```
listViewingAreas()  -> [{ id: sessionTabId, label: "server-pc:5900 (VNC)" | "Web: <title>", ... }]
activeViewingArea() -> the active session tab's viewing area
capture(id, rect?)  -> webContents.capturePage() of the viewing area only
getContext(id)      -> { app: "shatter", session, node, port, protocol, mode: view-only|control }
mountPanel(el)      -> rows 1, 4, 5 of the right sidebar
scope()             -> Shatter's host connection (3600)
```

## Embedded VNC: compatible options

Shatter's embedded viewer is **noVNC** (JavaScript VNC client). noVNC talks over WebSockets, so the Shatter host runs a small **WebSocket-to-VNC bridge** (websockify, Node version) that forwards to each node's VNC port over the mesh VPN. The mesh VPN encrypts the traffic between nodes.

| VNC server (remote PC) | Works with noVNC | Notes |
| --- | --- | --- |
| **UltraVNC** (Windows, free) | Yes: classic VNC password and MSLogonII sign-in | Recommended. Windows-focused; has file transfer and clipboard sync. |
| **TightVNC** (Windows, free) | Yes: classic VNC password | Simple and reliable; fewer features. |
| **TigerVNC** | Yes | Best on Linux nodes. |
| **x11vnc / libvncserver** (Linux) | Yes, built-in WebSocket | No bridge needed. |
| **RealVNC Server** | Maybe | noVNC 1.4+ supports RealVNC's RSA-AES sign-in; older setups needed encryption lowered, which RealVNC v7 no longer allows. Test in T7 before relying on it. |
| **Apache Guacamole** (gateway) | Its own client, not noVNC | Adds RDP (native Windows remote desktop), but needs a separate gateway service. Run 2 option if RDP is wanted. |

Rules (D18): VNC servers run **only on request**: the Shatter helper starts one when Shatter connects and stops it on Disconnect. They listen **only on the mesh address**, never on the LAN or internet. All traffic goes through the bridge on the Shatter host (the main server). Shatter stores VNC passwords only in Windows Credential Manager.

## Transfer: what moves between the 3 PCs

| Content | Where it comes from | How Shatter gets it | Stored as |
| --- | --- | --- | --- |
| Collide snip | Collide on any PC | Watches Collide's save folders (D28) | Image + callouts JSON, in the session's `clips/` |
| Collide Markdown | Collide sessions | Watches Collide's save folders (D28) | `.md` file, in `clips/` |
| Claude / ChatGPT app reply | Grant copies it in the app | Automatic clipboard capture, tagged by app (D29) | Markdown clip |
| Claude Code summary | End of a Claude Code session | Hook writes a `.md` into the inbox folder (D27) | `summaries/` |
| Anything pinned | Any PC | Pin (D7) | Communal clipboard on the Shatter host |

All transfers go over the tailnet to the Shatter host and from there to the other PCs. Nothing goes through GitHub or any cloud service.

## Claude Code connection: no API, no hosting

Claude Code already runs commands and writes files on each PC, so it needs no add-in or API key:

- **Inbox folder** on each PC (e.g. `%USERPROFILE%\Shatter\inbox\`). Any `.md` or image dropped there is picked up and sent to the right session.
- **`shatter` command** installed with the app, which Claude Code can run in its terminal:
  - `shatter save-summary --session <name> <file.md>`
  - `shatter pin <file or text>`
  - `shatter open-port <node>:<port>` (the port input from D24)
  - `shatter sessions` (list sessions and saved chats)
- **Session-end hook** in each Claude Code project's settings runs `shatter save-summary` so the summary saves automatically (D27).

The Claude and ChatGPT desktop apps need nothing installed: Shatter captures what Grant copies from them (D29).

## Suggested improvements

From the design (drawn on screen 4):

1. **Connect button + Nodes list** above Recents, filled from the tailnet's device list, with online/offline marks.
2. **Mesh VPN status light** in the header pill: connected, connecting, or dropped.
3. **Live / Mark toggle**: callouts go on a frozen frame, never on a moving page.
4. **View only by default**: Control is a deliberate switch and shows a red frame (equipment safety).
5. **Session bar**: Fit, Send keys (Ctrl+Alt+Del), Full screen, Disconnect; auto-hides.
6. **Sign-ins via Windows Credential Manager**; every snip and clip stamped with node and time.

New, for the clipboard, summary and shortcut goal:

7. **Resume** button on each session card: opens the primary source shortcut, restores the clipboard panel, nothing pasted.
8. **Stale banner**: if the mesh VPN drops, the viewing area greys out with "Last frame at [time]".
9. **Clip safety filter**: skip anything a password manager marks as private (the Windows "exclude from clipboard history" flag), and mask clips that look like passwords, keys or tokens. Masked clips are never synced or pinned.
10. **Pin with one key** (e.g. Ctrl+Shift+P) from any app; the pinned clip lands in the active session's communal clipboard.
11. **Pull panel**: shows each connected PC's recent clips for this session (preview only) with a Pull button. Lives in the **Copies** section of the right sidebar (D30).
12. **End-session prompt**: on Disconnect, offer Request summary so the next return starts with context.
13. **Copy session as Markdown** (summary + shortcuts) for email, monday.com or a handoff doc.
14. **Shortcut health check**: mark broken or offline shortcuts before Grant clicks.
15. **Activity line per session**: which PC connected, View or Control, when.

## Run 1 scope, in build order

Anything not reached in Run 1 rolls to Run 2 in the same order.

**Run 2 adds (Grant 2026-12-12):** a Settings field for the Headscale server address `[headscale-url]`; connect passes it to the Tailscale client (`--login-server`); the fake CLI tests check it is passed (D17).

| ID | Task | Covers |
| --- | --- | --- |
| T1 | Scaffold `products/shatter/app` from the Collide shell | Rename to Shatter, Shatter icon (Collide colorways), Lichen default, port 3600 (D5) |
| T2 | Sessions + Shatter files + save location setting + Sessions list | D1, D19 |
| T3 | Mesh VPN control: connect/disconnect, status light, Nodes list from the tailnet | D4, D17, improvements 1, 2 |
| T4 | **Collide transfer**: watch Collide's save folders, send snips (image + callouts) and Markdown to the host, available on all 3 PCs | D28 |
| T5 | Clipboard: automatic capture tagged by app (Claude, ChatGPT, other), Markdown kept as Markdown, safety filter, clip count 5–15 and storage limit, Pin to communal, peer pulls. Built as the **right sidebar** with **Clipboard and Copies only** (Frag is a later run) | D6, D7, D20, D21, D29, D30, improvements 9–11 |
| T6 | **Claude Code hand-off**: inbox folder, `shatter` command, session-end hook, Summary request copy field, Save summary | D8, D22, D27, improvement 12 |
| T7 | Source shortcuts + Resume; web sources in the viewing area with View only default and stale banner | D2, improvements 4, 7, 8, 13 |
| T8 | Embedded VNC: noVNC + bridge on the Shatter host, **Shatter helper** that starts/stops the VNC server on request, View only/Control, session bar, full screen; test against TigerVNC in the cloud, Grant checks on Windows | D3, D18, improvement 5 |
| T9 | **Open port** + **New VNC session**; port scan on request; `shatter open-port` | D23, D24 |
| T10 | **Saved chat list**: save a Claude Code session with node + port; open it into a VNC session that lands on it (Shatter helper) | D25, D26 |
| T11 | Test build (offline installer) | Use the Wine fix from Collide Run 4b (ISSUES 63) |

**Core line:** T1–T6 deliver the use case. If the run is short, stop after T6 and T11.

**Out of Run 1:** **Frag in the right sidebar** (former T5b: Host API adapter, Frag header, chat history bottom to top, message box, Pin answer to Clipboard; needs `packages/frag`, D31–D32), Collide embedded in the viewing area (D34), Live/Mark callouts, Guacamole/RDP, Send to Shatter button in Collide, phone access.
**Never (use case):** GitHub hosting of Shatter data, Claude or OpenAI API calls.

## What Grant still needs to provide

- [ ] **Concept layout** approved (D9), including the right sidebar mock above.
- [ ] **Answers to D27–D29 and D34** (or "use the recommended defaults").
- [ ] **Which of the 3 PCs is the Shatter host**, and the tailnet name of each.
- [ ] **Collide save folders** on each PC (where snips and Markdown are saved).
- [ ] **The 3 Claude Code project folders**, so the session-end hook can be added to each.
- [ ] **3–5 real sessions** for test data: name, nodes, and the source shortcuts each needs (placeholders fine for addresses).
- [ ] **Remote PCs** that need the Shatter helper, and whether UltraVNC can be installed on them (started only on request).
- [ ] **Saved chat list starters**: which PC each of the 3 Claude Code sessions runs on.
- [ ] **Ports in use** on each node that Open port should show (VNC, web apps, custom).
- [ ] **One sample summary** written the way he wants them to read, plus the wording for the Summary request field (D22).
- [ ] **Control rule**: which sources, if any, may ever be put in Control mode.
- [ ] **Windows test plan**: who checks a snip and a Markdown file arriving on all 3 PCs.

## Risks

| ID | Risk | Mitigation |
| --- | --- | --- |
| R1 | VNC on request needs the Shatter helper installed with rights to start the VNC service | T7 checks the rights needed; without the helper, Grant starts the VNC server himself |
| R1b | RealVNC v7 may refuse noVNC's sign-in | Use UltraVNC (D18); test RealVNC only if a PC must keep it |
| R2 | Automatic capture picks up passwords and keys | Honor the Windows private-clip flag, safety filter, local history never syncs on its own, masked clips can't be pinned |
| R3 | Peer pulls expose one PC's clips to another | Pulls only between PCs signed in to the same Shatter host with the access password, and only over the mesh VPN; preview before pull |
| R4 | Shatter controlling the Tailscale client needs it installed and may need admin rights on Windows | The client is installed and signed in once to the Headscale server by Grant (Grant 2026-12-12); Shatter never stores the login; T3 checks the rights needed |
| R5 | A stray click moves equipment | View only default; Control is a deliberate switch with a red frame |
| R6 | Remote web pages block being shown inside another app | Use an Electron web view (not an iframe); fall back to its own window |
| R7 | Large file clips slow the host | 100 MB pin limit; larger files go PC to PC |
| R8 | Port scanning looks like an attack to security tools | Scan only Grant's own tailnet nodes, only on request, common ports only |
| R9 | Landing on a chat needs software on the remote PC | Shatter helper is optional; without it, VNC opens the desktop |
| R10b | A Claude Code summary lands in the wrong session | The hook passes the session name set in each project; unknown names go to an Unsorted inbox |
| R10c | Copying from the Claude or ChatGPT app can give plain text instead of Markdown | Capture the richest format on the clipboard; keep plain text if that's all there is |
| R10d | Collide changes its save folder layout | Shatter reads Collide's settings for the folder path; T4 tests against the current Collide build |
| R10 | Cloud build of the Windows installer fails | Reuse the Collide Run 4b Wine fix |
| R11 | (Frag run) Frag captures customer or equipment screens over VNC | Captures Local by default, ask before sharing, Pause capture in the Frag header, 7-day deletion (Frag R3) |
| R12 | Right sidebar gets crowded and the chat has no room | Clipboard and Copies collapsible and capped at 5 rows; message box fixed at the bottom |
| R14 | (later runs) Shatter, Collide and Frag version drift | Shatter pins its Collide and Frag versions (Frag D23) |

## Files the team should create

`products/shatter/`: `SPEC.md` (from this file once D9, D27–D29 and D34 close), `PLAN.md`, `PROGRESS.md`, `HANDOFF.md`, `ISSUES.md`, `TESTER-NOTES.md`, `tickets/T1.md`–`T11.md`, `app/`.
