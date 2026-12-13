# Shatter — Feature Spec (Run 1)

2026-12-10 · Planner (Irileth) from `START.md` v9 and `RUN.md` (Grant 2026-12-10). `START.md` is the source of truth for decisions D1–D34; this file turns it into what Run 1 builds. Lines marked (A) are assumptions the run uses until Grant answers; every (A) also has a row in `ISSUES.md` once a task relies on it. Placeholders: host PC `[host-pc]`, nodes `[pc-1]`, `[pc-2]`, `[pc-3]`.

## Goal

Shatter is a Windows desktop app (Electron) that moves Grant's work between his 3 PCs over his tailnet with no GitHub hosting and no Claude or OpenAI API calls: Collide snips and Markdown (T4), replies copied from the Claude and ChatGPT apps (T5), and Claude Code summaries (T6), all kept per **session** (D1) with a communal clipboard on the **Shatter host** (D5). Remote viewing (web view, embedded VNC, Open port, saved chats) is T7–T10.

## Success criteria (Run 1, from START.md)

1. A Collide snip or Markdown file saved on one PC is on the other two within 5 s, with no manual export (T4).
2. Copying a reply in the Claude or ChatGPT app saves it as a Markdown clip in the active session, tagged with the app (T5).
3. A Claude Code session's summary lands in its Shatter session when the session ends, with no API call (T6).
4. From a cold start Grant is back inside any saved session, with its clipboard showing, in 2 clicks or fewer (T2, T7).
5. Shatter connects the mesh VPN itself and shows its state; a dropped route is visible within 5 s (T3).
6. A clip copied on one PC can be pulled from another PC in the same session within 2 s; a pinned clip is on the communal clipboard within 2 s (T5).
7. A summary can be requested and saved to the Shatter file in 2 actions (T6).
8. Open lists the tailnet's nodes and their open ports; a new VNC session starts in 2 clicks (T9).
9. A saved chat opens a VNC session on that chat's computer with the chat in front (T10).
10. A remote desktop opens embedded, in View only; nothing reaches it until Control (T8).
11. No passwords or keys are saved in Shatter files, summaries or synced clips (T5 safety filter, every task).
12. The right sidebar shows Clipboard and Copies for the active session; switching session tabs switches both lists (T5).

## Stack (carried over from Collide, START.md)

Electron 33, React 18, Vite, TypeScript strict, Vitest, Playwright, electron-builder, pnpm. App in `products/shatter/app/`, copied from the Collide shell (`products/collide/app/src/shell`, `src/ds`, `electron/`, configs), renamed. Main-process logic in `src/native/` in TypeScript, unit-tested with fakes (Electron and OS modules passed in, never imported), the same pattern as Collide. No dependency beyond Collide's without Planner approval in `PLAN.md`.

- **Design system (A):** Shatter imports Collide's tokens read-only (`../../collide/design-system/styles.css`) and the Aura themes from the copied shell; the run never edits `products/collide/`. Default theme **Aura Lichen** (START.md). The design screens in `design/screens/` are the layout reference (D9).
- **Icons (Grant 2026-12-10):** out of the app, the coloured icon (`design/icons/icon.png`, `icon.ico`, `favicon.svg` → `app/electron/icons/`): window, taskbar, tray, installer, shortcuts, browser favicon. Inside the app, the plain mark `design/icons/shatter-mark.svg` inlined as a React component with `fill="currentColor"` (header, sidebar, splash, About), never an `<img>`, never recoloured by hand.

## Architecture (A unless marked)

| Part | Where | What |
| --- | --- | --- |
| Shatter host server | main process, `src/native/host/` | Node `http` server on port **3600** (D5), separate from Collide's 3500. REST + Server-Sent Events for pushes (A, for the 2 s / 5 s criteria). Every request needs the access password (Collide's Server mode pattern; stored as a salted hash in `%APPDATA%/Shatter/`, never in Shatter files). Binds to the tailnet address in production, `127.0.0.1` in tests (A). |
| Connected PC | main process, `src/native/client/` | Talks to the host over HTTP; keeps its local clip history; answers peer pulls from other PCs through the host (A: the host relays pull requests over its SSE channel, so PCs never open ports to each other). |
| Data on the host (D19) | `%USERPROFILE%\Shatter\sessions\<slug>\` (A: the save location setting, default here) | `session.json`, `shortcuts.json`, `summaries/*.md`, `clips/` (pinned clips: `<id>.json` + file), Export as zip. |
| Per-PC data | `%APPDATA%/Shatter/` (A: Electron's user-data folder named Shatter) | `settings.json` (mode, host address, clip count 5–15 default 10, storage limit default 250 MB, Collide folders, theme), `history/` (local clip history, never synced on its own). |
| Inbox (D27) | `%USERPROFILE%\Shatter\inbox\` | Any `.md` or image dropped here goes to a session: front-matter `session:` or file name prefix `<session>__` (A); unknown names go to **Unsorted** (R10b). |
| `shatter` command | `app/bin/shatter.mjs` (A), installed with the app | `save-summary`, `pin`, `open-port`, `sessions`. `save-summary` and `pin` write into the inbox (no auth, no network, works when the app is closed) (A); `open-port` and `sessions` ask the running app on a local-only port `127.0.0.1:3601` (A). No API, no key. |
| Adapters with fakes | `src/native/adapters/` | Tailscale CLI (`status --json`, `up`, `down`); clipboard reader (Electron `clipboard`, polled every 500 ms (A)); foreground app name (Windows: process of the foreground window; fake in tests) for tagging `claude-app` / `chatgpt-app` / `claude-code` / `other-app` (D29); Windows private-clip flag (`ExcludeClipboardContentFromMonitorProcessing`) (A: read through a small PowerShell/FFI adapter; Grant checks on Windows); Credential Manager (VNC passwords, T8); UltraVNC start/stop (T8, Shatter helper). |
| Test hook | renderer | `window.__shatter.state()`: read-only, a fresh plain object each call (same rules as Collide's `__collide`, see `app/reference/HOOK.md` from T1). |

**Cloud limits (RUN.md):** no Tailscale, Windows or real VNC server in the cloud. Windows-only pieces sit behind adapters with unit tests and go in `TESTER-NOTES.md`. "3 PCs" in tests = three Shatter instances on one machine on different ports and data folders (one host, two connected). Embedded VNC is tested against TigerVNC/x11vnc if installable, else a fake RFB server.

## Data model (START.md "Core objects")

```
Session        id, name, state: wip | usable | archived, nodes[], connections[], shortcuts[], tags[], pinned, lastActivity, shatterFile
SourceShortcut id, label, type: web | vnc | claude-code | folder | app, target, opensIn: viewing-area | vnc-embedded | external
PortConnection id, sessionId, node, port, protocol: vnc | web | custom, mode: view-only | control, openedAt, openedFrom
SavedChat      id, label, sessionId, node, port, chatRef, lastOpened, pinned
Clip           id, sessionId, type: text | markdown | image | snip | file, origin: collide | claude-app | chatgpt-app | claude-code | other-app,
               content | fileRef, sourcePC, createdAt, scope: local | communal, pinnedBy, flagged
Summary        id, sessionId, requestedAt, source: hook | pasted | grant, body (Markdown), savedTo
```

All objects are checked with zod (A, Collide's dependency) when read from disk or the network.

## Layout (D9: screens 1, 1b–1e, 2, 3 + improvements 1, 2, 4, 5, 6; right sidebar from D30)

- **Left sidebar:** Connect button + **Nodes** list with online/offline marks (improvement 1), then **Sessions** (Recents/Tags/Search from the Collide shell), Open port, New VNC session, Saved chats (T9, T10).
- **Header:** tabs per session; the header pill shows the mesh VPN status light (connected / connecting / dropped, improvement 2) and the Shatter mark.
- **Viewing area:** web view or embedded VNC (T7, T8) with the session bar (Fit, Send keys, Full screen, Disconnect; auto-hides, improvement 5); View only by default, Control is a deliberate switch with a red frame (improvement 4); stale banner (improvement 8).
- **Right sidebar (Run 1):** rows 2 and 3 only: **Clipboard** (pinned, every PC: Copy · Unpin · Open) and **Copies** (this PC, automatic, tagged by app: Pin · Copy; **Pull** shows the other PCs). No Frag rows or placeholders; Copies fills to the bottom; order and room kept for Frag (START.md "Right sidebar"). Collapsible, capped at 5 rows each then scroll.
- **Status bar** and **Settings** (screen 3): mode (Shatter host / Connected PC), host address, access password, save location, Collide folders, clip count and storage limit, theme.

## Rules for every task

- Tests first (Lydia), on a task branch `shatter/T<n>-<slug>` cut from `shatter/run`; commit messages start with the task ID (`T3: ...`).
- Design tokens only; never redraw the logo or the mark.
- No secrets, keys, customer data or personal contact details in the repository (it is public). No real tailnet names: placeholders only.
- Safety (R2, improvement 9): a clip flagged private by Windows is never captured; a clip that looks like a password, key or token is masked and is never synced or pinned.
- Never: GitHub hosting of Shatter data; Claude or OpenAI API calls; Frag code in Run 1.

## Task loop (from `../collide/SPEC.md` and `RUN.md`)

1. Planner writes the ticket (`tickets/T<n>.md`) and marks the task In progress in `PROGRESS.md`.
2. **Lydia (Tester)** writes the acceptance tests first on the task branch (Vitest + Playwright, reference specs where the screens show the flow); they fail before the code.
3. **Hrongar (Coder)** builds on the same branch until the tests, lint and typecheck pass; never edits Lydia's acceptance tests (a wrong test goes to `ISSUES.md`).
4. **Farengar (Reviewer)** reviews the diff against the ticket, this spec, the design screens and the rules; approve or a numbered fix list. At most 2 review rounds.
5. **Lydia** runs the full suites and the acceptance check, writes `reports/T<n>.md`.
6. Pass → Planner squash-merges into `shatter/run`, marks Done, commits and pushes. Fail → back to Hrongar. 2 failed Coder cycles → Blocked, row in `ISSUES.md`, next independent task.
7. From 4 h 15 min after the start, or at the first usage warning: no new task; finish or park, update `HANDOFF.md`, push.
