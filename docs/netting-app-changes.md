# App changes for Netting core

2026-12-14 · Planner (Irileth). This is one change list per app, for each app's Netting change run. Sources: `products/netting/SPEC.md` §3.3 (per-app map) and §10 (app changes, Draft), plus Grant's 2026-12-14 points:

1. **The Shatter host is replaced by Netting.** The port-3600 host, its access password and its HTTP server go; Netting core takes over sessions, clips, VNC and ports.
2. **Frag uses agents assigned from Scramble.** OPEN: Scramble is not in the repo yet (questions at the end).
3. **Shatter and Collide use the Netting clipboard from Jolt.** Clips are captured by the Netting Agent, listed through Jolt's contract and pinned on core. No app keeps its own clip store.

Every row is **Draft (not yet approved by Grant)** unless marked *(Grant)*. Each app's change goes into its next run, together with Grant's feedback on the built app (`products/netting/SPEC.md` §10). Netting core Run 1 does not edit other apps' folders.

**Common to every app.** These follow from `packages/netting-api` and the AI rule:

- **C1. One contract:** every call goes to `packages/netting-api` (base `/api/v1`). Calls from a PC go through the **Agent** at `127.0.0.1:3800/api/v1/agent/…` with an app token (`POST /agent/apps/register`). Phones call core directly with a device token.
- **C2. Conflicts:** writes use `If-Match`, and a 412 response opens Jolt's conflict window (`/agent/jolt/resolve-conflict`). This replaces each app's own `ifVersion`/`rev`/409 handling.
- **C3. Events:** each app subscribes to `GET /events?topics=…` (SSE), or to `/agent/events` on a PC, in place of its own polling or WebSocket.
- **C4. AI** *(Grant 2026-12-12)*: `POST /ai/run` through the Agent. With no host reachable, AI actions show only if the PC is connected to Claude; otherwise they are hidden.
- **C5. Users:** every record carries `userId`. The apps stay single-user until their change run (SPEC §2.1).
- **C6. Files are links, not copies** *(Grant 2026-12-12)*. Multi-part work is saved as `.jolt` (`@netting/jolt-format`).

## Shatter (proprietary) · Shatter Run 3 (Grant 2026-12-14: after Netting core is on the Boxx; Run 2 keeps the host and does the demo goal, `products/shatter/RUN2.md`)

| # | Change | Replaces | Contract |
| --- | --- | --- | --- |
| SH1 | **Retire the Shatter host** *(Grant 2026-12-14)*: remove the port-3600 HTTP server, its access password and `host.json`; Shatter becomes a Netting client on each PC | Host on 3600 (T2) | Agent + core |
| SH2 | **Sessions on core:** `/sessions?kind=shatter`, `session.updated` events; the saved chat list (T10) reads the same store | Host session store | `/sessions*` |
| SH3 | **Netting clipboard from Jolt** *(Grant 2026-12-14)*: Clipboard = `/pins`; Copies = `/agent/clips` (this PC) plus `/nodes/{id}/clips` and Pull (other PCs); Pin = `POST /pins`. Remove Shatter's own capture, filter and clip store | T5 clipboard, RUN2 S5 | `@netting/jolt-client`, `/agent/clips`, `/pins` |
| SH4 | **VNC through core:** `POST /remote/sessions`; the Agent starts the VNC server on request and core runs websockify; remove Shatter's bridge and helper; Control needs the owner or an admin and shows a red frame | T8 bridge, Shatter helper | `/remote/sessions*` |
| SH5 | **Ports on core:** `POST /ports` with `showOnPhones`; Shatter opens the same proxy URL that Hoard uses | T9 Open port, RUN2 S4 | `/ports` |
| SH6 | **Claude Code hand-off:** the `shatter` command and the session-end hook post to the Netting hook script → `/run-events`; the inbox stays local (A) | T6 hook | `/run-events` |
| SH7 | **Mesh:** the Headscale address comes from the Netting hub's pairing; drop Shatter's own Tailscale control if the Agent owns it (A) | T3, RUN2 S1 | Agent `/agent/status` |
| SH8 | **Frag in Shatter:** the Frag panel uses core sessions and the Scramble-assigned agent, the same as Frag (FR1–FR3 below); a pinned answer goes to `/pins` instead of `runtime.clips.add` | Frag T8b adapter | — |

Run 2 keeps S1 (Headscale field; SH7 may replace it), S2, S3 and S6 (→ C4). S4 → SH5 moves to Run 3. S5 → SH3 moves to Run 3 too, and S3 becomes the Collide sidebar in Shatter in Run 3 (Grant 2026-12-14).

## Collide (AGPL) · Collide's next run (Grant is working on it himself)

| # | Change | Replaces | Contract |
| --- | --- | --- | --- |
| CO1 | **Netting clipboard from Jolt** *(Grant 2026-12-14)*: a Clipboard section, or Paste from clipboard, lists Pinned and this PC's clips; an image or snip clip pastes onto the canvas; Copy still writes the OS clipboard, which the Agent captures for Jolt; Pin a copy = `POST /pins` | Nothing (Collide has no clip list) | `/agent/clips`, `/pins` |
| CO2 | **Recent and Save through Jolt:** Recent = `/agent/jolt/list` + `subscribe`; Save and Save as = `/agent/jolt/save`/`put`; photos uploaded from Hoard show in Recent | Documents\Collide\Markups + server storage | `/agent/jolt/*` |
| CO3 | **Markups as `.jolt`:** `@netting/jolt-format` (`ownerApp "collide"`); `.collide` files are retired, and none need converting (Jolt SPEC) | `.collide` package (T35) | `@netting/jolt-format` |
| CO4 | **AI through the Agent** (C4) | Per-PC Ollama / Claude picker | `/ai/run` |
| CO5 | **Remove Server mode on 3500** and the Connected-mode pill's own reachability check; status comes from `/agent/status` | T36, Run 4 T44 | `/agent/status` |
| CO6 | **Exports:** Copy and Save to Downloads go through Jolt's `export(itemId, target, purpose)` once J-F3 is decided; until then, as built | — | `/files/{id}/export` |

## Frag (AGPL) · Frag Run 2

| # | Change | Replaces | Contract |
| --- | --- | --- | --- |
| FR1 | **Agents assigned from Scramble** *(Grant 2026-12-14)*: Frag's assistant comes from an agent that Scramble assigns, in place of the bundled packs and the character picker (A) | Bundled packs (T5), character picker (T10) | **OPEN (Scramble)** |
| FR2 | **Shared threads on core:** `/sessions?kind=frag`, `session.updated`; remove the port-3700 Frag host, `x-frag-key` and polling | T7 Shared host | `/sessions*` |
| FR3 | **Engine:** `/health` and `/ai/run` through the Agent; offline, the Claude Code CLI (unchanged) | T4 stub | `/ai/run` |
| FR4 | **Talk-through record:** each voice talk-through is saved as a Frag session (`.jolt`, `ownerApp "frag"`) *(Grant 2026-12-12)* | — | `/voice/sessions*`, `@netting/jolt-format` |
| FR5 | **Add photo:** use the Jolt picker `/agent/jolt/pick`; phone notes and photos from Hoard arrive as `frag.note.added` | Local Add photo | `/agent/jolt/pick`, events |
| FR6 | **Pin an answer:** `POST /pins` (Netting clipboard) | Host adapters' own clip calls | `/pins` |

## Jolt (AGPL) · Jolt Run 2

| # | Change | Contract |
| --- | --- | --- |
| JO1 | `/v1/fs/*` → `/files/*` (`If-Match`, 412); `fs.changed` → `file.changed` | `/files*`, events |
| JO2 | `/v1/peer/pull` → `/nodes/{id}/clips/{clipId}/pull`; `/v1/devices` → `/nodes` | clips, nodes |
| JO3 | Agent paths `/v1/*` → `/agent/*`; swap the fakes for the real Agent and core | Agent |
| JO4 | **Jolt is the one clipboard for every app** *(Grant 2026-12-14)*: `@netting/jolt-client` `list`/`subscribe`/`pin` becomes the clipboard API that Shatter (SH3), Collide (CO1) and Frag (FR6) import | `@netting/jolt-client` |

## Distill (AGPL) · Distill Run 2 (Run 1 is still in progress)

| # | Change | Contract |
| --- | --- | --- |
| DI1 | `/v1/files/{path}` (`rev`, 409) → `/files/*` (`If-Match`, 412); `/v1/changes` → `/events?topics=files` | files, events |
| DI2 | `/v1/jolt/clips` → `/agent/clips` and `/pins` (Netting clipboard) | clips |
| DI3 | `/v1/frag/sessions` → `/sessions?kind=frag`; `/v1/transcribe/status` → `/speech/status` | sessions, speech |
| DI4 | Shared Trash on core (30 days), in place of `.distill/trash` for Shared libraries; offline AI → Claude Code CLI | `/trash` |

## Hoard (AGPL PWA) · Hoard Run 2

| # | Change | Contract |
| --- | --- | --- |
| HO1 | `/jolt/*` → `/files/*`, `/pins`; `/frag/sessions*` → `/sessions*` | files, clips, sessions |
| HO2 | Event renames: `node.status` → `device.status`, `clip.added` → `clip.pinned` | events |
| HO3 | Replace Hoard's draft `packages/netting-api` with Netting core's real one; pair through the hub's QR | contract |
| HO4 | Talk-through screen against the real voice API (V8) | `/voice/sessions*` |

## Burst (AGPL) · Burst Run 2

| # | Change | Contract |
| --- | --- | --- |
| BU1 | `/api/*` → `/api/v1/*`; WebSocket `/api/live` → SSE `/events?topics=runs,devices` | contract, events |
| BU2 | `/agents` → `/run-agents` | schedules |
| BU3 | **Scramble's agents on the calendar (A):** if Scramble assigns agents, their runs come in through `/run-events` and show as runs (OPEN) | `/run-events` |

## Netting desktop app

- Every app is opened from the lower taskbar *(Grant 2026-12-12)*. A Netting change run also adds the app's tile and the hub's device scope.

## Questions for Grant

1. **What is Scramble?**
   - Is it a new Netting app (it would go on the end of the order), a Netting core service, or Burst's agent list?
   - What does "assigned" mean: does Scramble pick the model, the prompt pack (Frag's characters) or a role (Planner, Coder…), per session or per PC?
2. **Frag's bundled packs and character picker (Frag T5, T10, Shatter RUN2 S7):** does Scramble replace them, or do the packs become Scramble agents?
3. **Collide's clipboard:** a Clipboard panel in the left sidebar, or only a Paste from clipboard picker? (CO1 assumes either works.)
4. **Order of the change runs:** Shatter Run 2 first (it has the most to retire), then Frag Run 2, then Collide (yours), Jolt, Distill, Hoard and Burst?
