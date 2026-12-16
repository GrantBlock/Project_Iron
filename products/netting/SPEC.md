# Netting — Feature Spec (core, Agent, desktop app)

2026-12-12 · Grant (plan chat). **Status: approved for Run 1.** Grant's decisions are marked *(Grant 2026-12-12)*. Grant answered every conflict (C1–C28) and open decision (N1–N26) with **"use defaults"** *(Grant 2026-12-12)*; the answers are in §9 and are written into the sections below. Lines marked (A) are engineering assumptions the run may refine; any change to a number or decision goes back to Grant.

**Netting OS is the priority** *(Grant 2026-12-12)*: this spec fixes the contracts first. The queue order is unchanged. The apps that are built or queued keep their own contracts and fakes for now. Each app is changed to fit Netting in a later run, after Grant's feedback on the built apps (§10).

Placeholders: host `[netting-host]` (tailnet name), public control name `[headscale-url]`, PCs `[pc-1]`, `[pc-2]`, `[pc-3]`. No real names, addresses or keys go in this public repository.

Sources read: `README.md`, `VOICE.md`, `desktop/README.md` (this folder); `../collide/SPEC.md`, `HANDOFF.md`; `../shatter/SPEC.md`, `HANDOFF.md`, `RUN2.md`; `../frag/SPEC.md`, `HANDOFF.md`, `../../docs/LOCAL-SHARED.md` (`frag/run`); `../jolt/SPEC.md`, `HANDOFF.md`, `README.md`; `../distill/SPEC.md`; `../burst/SPEC.md`, `HANDOFF.md`; `../hoard/SPEC.md`, `HANDOFF.md`; `../../design/app-icons/App_Icon_Design_Tokens.md` rev 3; `../../docs/agentic-dev-plan.md`, `app-roadmap.md`, `run-queue.md`, `unified-app-plan.md`.

## Goal

Netting is an always-on, self-hosted private server and AI orchestrator. It connects the apps and unifies the PCs *(Grant 2026-12-12)*. Its audience is people who want off Google, Apple and Microsoft. Everything is self-owned, and data lives only on the user's own server.

**Names (C14):** **Netting OS** is the whole system: core, the Agents, the desktop app and the clients. **Netting core** is the server on the host. The **Netting hub** is the Netting app inside the desktop app (devices, services, users, AI, storage). Hoard's "Netting dashboard" is the hub.

**Success criteria (Run 1)**: `HANDOFF.md` NA1–NA16. In short:

- Every app reaches every Netting service through one contract, `packages/netting-api`.
- Core is reachable only over the tailnet. A revoked device is locked out within 5 s.
- A Shared change reaches the other PCs within 5 s, and a pin within 2 s. A secret-looking clip never leaves its PC.
- All AI goes through core's router to the user's configured service. Voice runs only on the host.
- A PC's VNC server runs only while a session needs it.

## 1. Architecture

```
                                   Internet
                                      │  router forwards 443/TCP and 3478/UDP to the host's LAN address (N5)
             ┌────────────────────────┴──────────────────────────┐
             │ PUBLIC LISTENER  (host LAN IP :443, :3478)         │  fail2ban on 443 (Grant)
             │ Headscale control + embedded DERP relay + STUN     │  public name [headscale-url], Let's Encrypt cert (N5)
             └────────────────────────┬──────────────────────────┘
 ┌────────────────────────────────────┼────────────────────────────────────────────────────┐
 │ NETTING HOST — the Boxx booted into Linux (Grant), Ubuntu on 500 GB + mirrored 2×1 TB data (N14) │
 │                                    │ local API                                           │
 │  NETTING CORE  (binds the host's tailnet IP :443 + 127.0.0.1 only; private-CA HTTPS)       │
 │   identity & auth · device registry · session store · Shared file store · pinned clips     │
 │   event feed (SSE) · AI service router ─────────────────────────────────────────────────────┼─▶ the user's AI service
 │   voice (→ speech service) · Burst schedule store · remote connections (VNC broker,         │    (Claude, OpenAI or a
 │   websockify per session, port proxy *.ports.[netting-host]) · agent link · hub UI · Hoard  │     local model; N10)
 │  netting-speech (Python, GPU): Parakeet STT, Silero VAD, Kokoro TTS, Pipecat (VOICE)        │
 │  radicale (CalDAV, Burst O4) · private CA (in core) · fail2ban · SQLite + files on /srv/netting │
 └────────────────────────────────────┬────────────────────────────────────────────────────┘
                     WireGuard tailnet — Tailscale clients signed in to Headscale
                     direct, or relayed by DERP on the host; peer relays later (Grant)
        ┌─────────────────────────────┼──────────────────────────────┬─────────────────────────┐
 ┌──────┴──────────────┐   ┌──────────┴───────────┐      ┌───────────┴─────────┐   ┌───────────┴──────────┐
 │ PC (Windows)          │   │ PC (Linux)            │      │ Phone / iPad          │   │ Desktop browser       │
 │ NETTING AGENT         │   │ NETTING AGENT         │      │ Hoard PWA (+ Distill   │   │ hub + app web builds  │
 │  agent link ═════════════▶ core (outbound WebSocket; core sends commands down it)  │   │ served by core        │
 │  enrol, heartbeat,    │   │                       │      │  web build, voice)     │   │ (device kind browser) │
 │  metrics, roots       │   │                       │      └────────────────────────┘   └──────────────────────┘
 │  clip capture+filter  │   │                       │
 │  VNC on request       │   │                       │
 │  local API 127.0.0.1:3800 ◀── Shatter, Collide, Frag, Jolt, Distill, Burst, Netting desktop app
 └──────────────────────┘   └───────────────────────┘
```

- **Netting core** *(Grant)*: Node 22 + TypeScript, one process, SQLite for metadata, files on disk (N3). The Python speech service is separate (VOICE).
- **Netting Agent** *(Grant)*: the only Netting process on a PC (Windows and Linux in Run 1, macOS later). It holds the PC's device token. PC apps talk only to their Agent (C2). The Agent keeps one outbound **agent link** (WebSocket) to core, so core never needs to reach into a PC: VNC start/stop, peer pulls and remote folder reads arrive as commands on it (A).
- **Relays** *(Grant)*: Headscale's embedded DERP on the host. Peer relays come when a second-location device exists (N25).
- **Exposure** (N5): only Headscale's control endpoint, DERP and STUN face the internet, on the host's LAN address. Core binds only the tailnet address, so it and Headscale can both use port 443 without a proxy.
- **Not in Run 1:** backups (later phase, Grant), peer relays, window streaming, Agent AI workloads, 3D apps on the host (§9c).

## 2. Core services

### 2.1 Identity and auth

- **Users** (C18, N13): every record carries `userId`. Run 1 has roles `admin` and `member`. The admin adds users in the hub. Each user has their own AI service setting *(Grant)* and a Shared quota. The apps' own Run 1 builds stay single-user until their Netting change runs.
- **Devices** (C3): every device is paired with a single-use **pairing code** (10 min) shown in the hub. Pairing returns a **device token** with scopes. The token lives only in the device's OS credential store (Windows Credential Manager, Linux libsecret; PWA storage on phones per Hoard).
- **Phones and tablets** also get a single-use Headscale pre-auth key by QR, tagged `tag:phone` (Hoard OPEN-5).
- **PC apps** (C2): each app registers once with its Agent (`POST /api/v1/agent/apps/register`, approved in the Agent's prompt) and gets an **app token**. The Agent forwards core calls with the device token. Apps never hold a core credential.
- **Scopes:** `status`, `files:read`, `files:write`, `clips`, `sessions`, `ai`, `voice`, `schedules`, `remote`, `ports`, `admin`. Hoard's `jolt:read` = `files:read`, `jolt:write` = `files:write`, `frag` = `sessions` + `ai`.
- **Revoke:** one action in the hub. Every call with that token gets 401 within 5 s, the agent link is closed, and the device's Headscale node is expired.
- **Retired** in each app's Netting change run: per-app access passwords and `x-<app>-key` headers (Frag, Shatter, Collide Server mode).

### 2.2 Device registry

- **Presence:** Headscale's node list (online, last seen, tags) through its local API. Path (`direct` or `relayed`) comes from each Agent's `tailscale status` report.
- **Heartbeat and figures** *(Grant: online status, CPU/GPU/RAM/storage)* (N16): `{ cpuPct, ram, gpus[], disks[], appsRunning[] }` every **10 s while a client is watching that device, else every 60 s**. History is kept **7 days**. GPU figures are **NVIDIA only** in Run 1 (`nvidia-smi`).
- **Authorized drives and folders** *(Grant)* (C28): what **other devices** may browse on this PC through its Agent. The default is **none** until the user grants a root (`read` or `read-write`). On the PC itself, Jolt's This PC still shows the whole PC minus protected folders (J1).
- **Capabilities:** `vnc`, `clip-capture`, `app-launch`; `window-stream` and `ai-workload` come later.
- **Kinds:** `host | pc | phone | tablet | browser`.

### 2.3 Session store

Core stores, versions and syncs the session kinds that other apps define (C9, C10, N21). The owning app defines each kind's schema and UI.

| Kind | Owner | What it is | Moves here in |
| --- | --- | --- | --- |
| `shatter` | Shatter | Workspace: nodes, connections, shortcuts, tags, summaries, Shatter file | Shatter's Netting change run (replaces `%USERPROFILE%\Shatter\sessions\`) |
| `frag` | Frag | Contextual-AI thread: messages, shots, summary, document threads (.jolt `ownerApp: "frag"`) | Frag's Netting change run (replaces the Frag host on 3700) |
| `voice` | Netting core | A talk-through record, saved as a Frag `.jolt` session (N26) | Netting Run 1b |

- Record: `{ id, kind, ownerApp, userId, scope: local | shared, ownerDevice, sharedId?, version, createdAt, modifiedAt, body }`. `body` is validated by the owner app's zod schema, published in `packages/netting-api`.
- Local sessions never reach core. Shared sessions follow `docs/LOCAL-SHARED.md` §4–8: messages are append-only, the owner PC is kept, and for a single field the later change wins.
- **Retention** (N21): sessions are kept until deleted. Frag shots follow Frag's "Keep shots (days)" setting (default 7, Frag T9). Voice audio is kept with its session.

### 2.4 Jolt shared store and pinned clips

Decided *(Grant 2026-12-11)*: Jolt owns clipboard history and sync. The Agent captures clips and applies the filter. Core stores pinned clips.

- **Unpinned clips** stay in each PC's Agent: 5–15 per PC (default 10), 250 MB per PC, no age limit (J5). Core never stores their content.
- **Listing another PC's clips** (J4): core relays the list request over the agent link. Metadata only.
- **Pull:** the content is fetched once, through core, and is not stored on core.
- **Pinned clips** live on core and never expire (J5).
- **Masked or blocked clips** keep only a stub, only on their Agent (J7). Core refuses to pin anything that is not `clean`.
- **Filter:** `@netting/clip-filter` (Apache-2.0, Jolt T5), run in the Agent before anything is stored, even locally (C26). On Linux there is no private-clip flag, so the denylist and the filter are the only guards (N18).
- **Clip object** (C8): Jolt's `Clip` / `PinnedClip` are the model (§4). Hoard's `pinned` and `masked` are derived fields. Shatter's own clip store stays until its next run (C7, J11).

### 2.5 Shared file storage

- **Volume** (N14): *(Grant 2026-12-12)* Ubuntu on the Boxx's 500 GB Samsung 980 PRO (Disk 0, LUKS). Shared data on the two 1 TB Samsung 980 PRO drives as a RAID 1 mirror, LUKS-encrypted, ext4, about 0.9 TB at `/srv/netting`. One data drive can fail without data loss or downtime. This replaces the about-2 TB start for this host; more space means adding drives later.
- **Addressing** (C5): every item has an `id` and a `path`. Reads work by either (`GET /files/{id}`, `GET /files/by-path?path=`). Writes are by id.
- **Writes** (C5): `If-Match: <etag>`, where the etag is the item's `version`. A stale write gets **412**. Then:
  - On a **PC**, the app calls Jolt's conflict window through the Agent.
  - On a **phone**, Hoard saves a conflict copy (Hoard's rule).
- **Conflict choices** (C12): plain files show **Save as a copy / Merge / Overwrite** *(Grant)*; the overwritten version goes to Trash *(Grant)*. `.jolt` files show **Update / Merge** *(Grant)*; the replaced version goes to version history.
- **Version history** (N22): kept for `.jolt` files *(Grant)* and for plain files. The last **10 versions** per item.
- **Trash** (N22): deleted and overwritten items, kept **30 days**. Distill uses core Trash for Shared libraries and `.distill/trash/` only for Local libraries.
- **Uploads:** resumable, 5 MB parts, with SHA-256 checked at completion (Hoard).
- **Exports:** `POST /files/{id}/export`, run by core for Hoard. Offline, PC apps export locally with `@netting/jolt-format`, and Hoard hides Copy and Save for .jolt items (N26). Renderers stay stubs until J-F3.

### 2.6 AI service router

Decided *(Grant 2026-12-12)*: Netting core does all AI processing for every app. The service is configurable per user. Offline (no Netting host), apps show no AI actions unless they are connected to Claude.

- **One entry point:** `POST /api/v1/ai/run { action, input, stream: true }` → streamed text (N26 approves this). The router adds the user's configured service, the queue and a request id.
- **Allowed service kinds** (N10): `claude` (Anthropic API), `openai` (OpenAI API), and `local` (an OpenAI-compatible endpoint on the host, such as the planned Nemotron model). Set per user in the hub's AI tab, with a Test button.
- **Actions:** `frag.ask`, `distill.summarize`, `distill.extract-actions`, `distill.condense-frag`, `distill.suggest-title-tags`, `distill.selection`, `voice.extract-issues`, `voice.turn`. A new action needs Grant's approval and a line in this list.
- **Queue:** 2 requests at a time per user (unified plan Q6).
- **Images sent to a cloud service** (Hoard OPEN-15, N10): this follows Frag's own Local/Shared and share rules; Netting adds none of its own. The hub's AI tab shows where the text and images go.
- **Logging:** request id, user, device, app, action, service, timing, token counts. Never prompt or response bodies.
- **Offline route** (C24): each PC app's direct route is the **Claude Code CLI on that PC** (Frag D1, already built). Distill adopts it in its Netting change run. Phones have no offline AI.
- **Agent-hosted workloads** *(Grant: an Agent job)*: Run 2 (N10).

### 2.7 Voice

Decided *(Grant 2026-12-12)*: voice is built into core, self-hosted only, with Parakeet on the host, and is used to talk through open issues from Hoard. There is no ElevenLabs and no other provider.

- `VOICE.md` (draft v2) is the voice part of this brief, **as written** (N11). It runs in **Run 1b** (N1). The Kokoro, Silero and Pipecat picks are self-hosted, so they are not providers; they stay in.
- Endpoints move under `/api/v1` (§3.2). Speech status is `GET /api/v1/speech/status` (C13).
- Talk-through records are saved as Frag `.jolt` sessions (N26): `content/` holds `transcript.md`, `summary.md`, `issues.json` and `decisions.json`; `assets/` holds `audio.opus`.

### 2.8 Burst schedule store

From Burst SPEC (O1–O14 defaults, 2026-12-12). Core owns schedules, runs and logs. Burst only views them in its Run 1.

- **Objects:** `RunAgent` (Burst's "Agent", renamed so it doesn't clash with the Netting Agent), `Schedule`, `Run`, `RunEvent`, `OutputRef`, `Conflict` (§4).
- **Occurrences** are expanded server-side (cron + RRULE + IANA tz).
- **Ingest:** `POST /api/v1/run-events`, idempotent on `(runId, seq)`. Sources:
  - the Iron manifest `agents/schedule.yaml` plus a public-repo poller (O2 a);
  - one **Netting hook script** for Claude Code in opted-in projects (O3 c). It calls the Agent, which forwards to core. The session summary is attached to the run, and to the Shatter session if the run has a `sessionRef` (C22). Shatter's own inbox hook is retired in its Netting change run;
  - systemd timers on the host;
  - Frag session events.
- **Rules:** all 5; 1 heavy run per device; 75% per Claude account window; business hours 9:00 AM – 9:00 PM Central (O7). The rules engine is Burst B09's shared module.
- **Retention:** 90 days of runs, 30 days of full logs; outputs stay in Jolt (O12).
- **Personal events:** Radicale (CalDAV) on the host at `/dav/`, read-only in Burst Run 1 (O4 a).

### 2.9 Remote connection management

Decided *(Grant 2026-12-12)*: VNC servers on each PC run only on request and are viewed through noVNC; the websockify bridge runs on core.

**VNC session** (C11):
1. A client asks `POST /api/v1/remote/sessions { deviceId, mode }`. View only is the default.
2. Core sends `vnc.start` down that PC's agent link. The Agent starts the VNC server bound to the PC's tailnet address, with a one-time password.
3. Core starts websockify for this session only, at `/api/v1/remote/sessions/{id}/ws`, opened with a single-use ticket.
4. The client opens noVNC there. Switching to Control is a deliberate action, allowed only to the device's owner or an admin, and shown with a red frame (Shatter improvement 4) (N9).
5. On disconnect, or after **30 minutes idle** (N9), core stops websockify and the Agent stops the VNC server.

- **Servers** (N9): UltraVNC on Windows (Shatter T8, with its `.ini`). On Linux, x11vnc for X11 and wayvnc for Wayland (A).
- **Ports** (C11, C23): one `Port` registry on core. Shatter creates ports (Hoard OPEN-20). Those marked **Show on phones** are proxied at `https://<port-id>.ports.[netting-host]/`, with WebSockets. Core probes each port every 15 s. Shatter's own host bridge is retired in its Netting change run.
- **App launch and window streaming** *(Grant: an Agent job)*: Run 2. The technology is picked then (N8).
- **3D on the host** *(Grant: parametric modeling plus mesh files only)* (N12): Run 2. FreeCAD (parametric) and MeshLab (mesh) run on the host and are opened through the same VNC-on-request path. The speech service has GPU priority.

## 3. API contract

### 3.1 Conventions (`packages/netting-api`, OpenAPI 3.1 + zod)

- **Base** (C1): `https://[netting-host]/api/v1` on port 443, from phones, browsers and the Agent. On a PC, apps call their Agent at `http://127.0.0.1:3800/api/v1` (N17). The Agent serves `/agent/*` itself and forwards every other path to core unchanged, adding the device token (C2).
- **Transport** (C4): HTTPS with the private CA on the tailnet. Plain HTTP only on loopback (app → Agent).
- **Auth:** `Authorization: Bearer <token>`: the device token to core, the app token to the Agent.
- **Bodies:** JSON, validated with zod on both sides. Errors are `{ code, message }`.
- **Status codes:** 400 validation · 401 bad or revoked token (never retried) · 403 missing scope · 404 · 409 state clash (name exists, not empty) · **412 stale `If-Match`** · 413 too large · 421 wrong Host · 429 slow down.
- **Writes:** `If-Match: <etag>` on every update. `Idempotency-Key` on every POST that creates something.
- **Lists:** cursors (`?cursor=&limit=`) and an `ETag` on the list.
- **Push** (C6): one SSE stream, `GET /api/v1/events?topics=a,b`, resumed with `Last-Event-ID`. Burst's WebSocket and LOCAL-SHARED's polling are retired in those apps' change runs.
- **Backoff:** network errors back off with jitter, from 1 s up to 60 s. 401 and 403 are never retried.
- **Spelling** (C21): Jolt's Agent calls, under `/agent/jolt/*`.

### 3.2 Endpoints

**Identity and devices**

| Call | Scope | Notes |
| --- | --- | --- |
| `POST /devices/pair { code, name, kind, os }` → `{ deviceId, token, scopes }` | none (code) | Single use, 10 min |
| `GET /me` · `GET /devices` · `PATCH /devices/{id}` · `DELETE /devices/{id}` (revoke) | `status` / `admin` | |
| `POST /pairing-codes { kind, userId }` · `GET /users` · `POST /users` · `PATCH /users/{id}` | `admin` | Hub only |
| `GET /health` | none | Version, uptime, disk free, relay, the caller's path |
| `GET /admin/services` | `admin` | Core, Headscale, DERP, speech, CalDAV, CA, fail2ban, disk |

**Devices, figures, roots**

| Call | Scope | Notes |
| --- | --- | --- |
| `GET /nodes` · `GET /nodes/{id}` | `status` | Online, last seen, path, apps running, capabilities |
| `GET /nodes/{id}/reports?from&to` | `status` | 7-day history |
| `GET /nodes/{id}/roots` · `PUT /nodes/{id}/roots` | `status` / owner | Authorized drives and folders (C28) |
| `GET /nodes/{id}/fs/list?path` · `GET /nodes/{id}/fs/file?path` | `files:read` | Relayed to that Agent; only inside its authorized roots |
| `GET /agent-link` (WebSocket) | device token | Agent only: heartbeat up, commands down (`vnc.start`, `vnc.stop`, `clips.list`, `clips.pull`, `fs.list`, `fs.read`) |

**Events**: `GET /events?topics=` (SSE). Topics and types:

| Topic | Types |
| --- | --- |
| `devices` | `device.status` (online, offline, path, revoked) |
| `files` | `file.changed`, `file.deleted`, `file.restored` |
| `clips` | `clip.pinned`, `clip.unpinned` (core); `clip.captured`, `clip.deleted` (Agent-local stream) |
| `sessions` | `session.updated`, `frag.note.added`, `frag.delta`, `frag.done` |
| `ports` | `port.added`, `port.status`, `port.removed` |
| `runs` | `run.updated`, `conflict.updated` |
| `speech` | `transcript.done` |
| `remote` | `remote.session.updated` |
| `core` | `core.status` (Agent-local stream only) |

**Files** (Jolt store)

| Call | Scope | Notes |
| --- | --- | --- |
| `GET /files?path=&q=&cursor=` | `files:read` | List a folder or search names |
| `GET /files/by-path?path=` · `GET /files/{id}` (Range) · `GET /files/{id}/meta` · `GET /files/{id}/thumb?size=` | `files:read` | |
| `POST /files { path, uploadId? | body? }` | `files:write` | New file or folder; 409 on a name clash |
| `PUT /files/{id}` (`If-Match`) | `files:write` | 412 → conflict path (§2.5) |
| `POST /files/{id}/move { path }` · `POST /files/{id}/copy { path }` | `files:write` | A move takes the note's `.assets/` with it if `withAssets` (Distill) |
| `DELETE /files/{id}` | `files:write` | To Trash |
| `GET /trash` · `POST /trash/{id}/restore` · `DELETE /trash/{id}` | `files:write` | 30 days |
| `GET /files/{id}/versions` · `POST /files/{id}/versions/{v}/restore` | `files:write` | 10 versions |
| `POST /files/{id}/export { target, purpose }` | `files:read` | Hoard; renderers stubbed (J-F3) |
| `GET /quota` | `files:read` | Used and limit for the caller's user |
| `POST /uploads` · `PUT /uploads/{id}/parts/{n}` · `POST /uploads/{id}/complete { sha256 }` | `files:write` | 5 MB parts |

**Clips**

| Call | Scope | Notes |
| --- | --- | --- |
| `GET /pins` · `POST /pins { clipId, deviceId, label?, sessionRef? }` · `DELETE /pins/{id}` · `GET /pins/{id}/blob` | `clips` | A pin of a non-clean clip → 403 |
| `GET /nodes/{id}/clips?since&limit&type` | `clips` | Another PC's unpinned clips, metadata only, relayed |
| `POST /nodes/{id}/clips/{clipId}/pull` | `clips` | Content once, not stored on core |
| `POST /pins/text { text }` | `clips` | Hoard H9 "send a text clip": goes straight to Pinned after the filter (A) |

**Sessions**

| Call | Scope | Notes |
| --- | --- | --- |
| `GET /sessions?kind=&app=&cursor=` · `GET /sessions/{id}` | `sessions` | |
| `POST /sessions` · `PUT /sessions/{id}` (`If-Match`) · `DELETE /sessions/{id}` | `sessions` | |
| `POST /sessions/{id}/items` | `sessions` | Append a message, note or shot (append-only) |
| `POST /sessions/{id}/notes` · `POST /sessions/{id}/messages` | `sessions`, `ai` | Hoard's Frag calls; a message streams `frag.delta` and `frag.done` |

Hoard's `/frag/sessions*` become `/sessions?kind=frag` and `/sessions/{id}/…`.

**AI**: `POST /ai/run` (streamed) · `GET /ai/config` · `PUT /ai/config` · `POST /ai/config/test` · `GET /ai/actions`.

**Voice** (`VOICE.md`, now under `/api/v1`): `GET /speech/status` · `POST /transcribe { path, language? }` · `GET /jobs/{id}` · `POST /voice/sessions` · `POST /voice/sessions/{id}/answer` · `POST /voice/sessions/{id}/mode` · `POST /voice/sessions/{id}/end` · `GET /voice/sessions/{id}`; WebRTC data channel for captions.

**Schedules** (Burst): `GET /run-agents` · `GET /schedules` · `GET /schedules/{id}` · `GET /occurrences?from&to&agent&device` · `GET /runs?from&to&agent&device&status&since` · `GET /runs/{id}` · `GET /runs/{id}/log?tail=` · `POST /run-events` · `GET /conflicts?from&to`; CalDAV at `https://[netting-host]/dav/`.

**Remote and ports**: `POST /remote/sessions { deviceId, mode }` · `GET /remote/sessions` · `POST /remote/sessions/{id}/mode { mode }` · `DELETE /remote/sessions/{id}` · `GET /remote/sessions/{id}/ws?ticket=` (WebSocket) · `GET /ports?mobile=` · `POST /ports` · `PATCH /ports/{id}` · `DELETE /ports/{id}` · `POST /ports/{id}/open` (proxy cookie).

**Agent-local only** (`http://127.0.0.1:3800/api/v1/agent/…`, app token)

| Call | Who uses it |
| --- | --- |
| `POST /agent/apps/register` · `GET /agent/status` | Every PC app |
| `GET /agent/clips?since&limit&type` · `GET /agent/clips/{id}` · `GET /agent/clips/{id}/blob` · `DELETE /agent/clips/{id}` · `DELETE /agent/clips` · `GET /agent/events` | Jolt, Shatter |
| `GET /agent/local/roots` · `GET /agent/local/list?path` · `GET /agent/local/file?path` · `POST /agent/local/write` · `POST /agent/local/rename` · `POST /agent/local/trash` | Jolt, Distill |
| `POST /agent/jolt/pick` · `POST /agent/jolt/save` · `POST /agent/jolt/put` · `GET /agent/jolt/list` · `POST /agent/jolt/open` · `POST /agent/jolt/reveal` · `POST /agent/jolt/resolve-conflict` | Collide, Shatter, Frag, Distill |
| `POST /agent/apps/open { app, path }` | Distill → Collide, Burst → Shatter |
| `GET /agent/settings/filter` · `PUT /agent/settings/filter` | Jolt Settings |

### 3.3 Per-app map

The "Was" column is each app's own draft. It stays as built until that app's Netting change run (§10). The "Now" column is the contract above.

| App | Was | Now |
| --- | --- | --- |
| **Shatter** (proprietary) | Own host on 3600 (HTTP, access password): sessions, communal clips, VNC bridge, Open port; Tailscale CLI; T6 inbox hook | Sessions → `/sessions?kind=shatter`; clips → `/agent/clips`, `/pins` (Jolt client); VNC → `/remote/sessions`; ports → `/ports` with `showOnPhones`; hook → Netting hook script → `/run-events`; Headscale `--login-server` (Run 2 S1) |
| **Collide** (AGPL) | Server mode on 3500 (no network server); AI "through Netting core" | Recent and Save → `/agent/jolt/*`; markups as `.jolt` (`@netting/jolt-format`); AI → `/ai/run` through the Agent |
| **Frag** (AGPL) | `GET /v1/health`, `POST /v1/ai/run`; Shared threads on a Frag host on 3700 (`x-frag-key`, polling) | `/health`, `/ai/run` through the Agent; Shared threads → `/sessions?kind=frag`, `session.updated` events; offline → Claude Code CLI (unchanged) |
| **Jolt** (AGPL) | `/v1/fs/*` (`ifVersion`, 409), `/v1/pins`, `/v1/peer/pull`, `/v1/devices`, SSE `fs.changed`; Agent `/v1/*` | `/files/*` (`If-Match`, 412), `/pins`, `/nodes/{id}/clips/{clipId}/pull`, `/nodes`, `file.changed`; Agent `/agent/*` |
| **Distill** (AGPL) | `/v1/files/{path}` (`rev`, 409), `/v1/changes`, `/v1/jolt/clips`, `/v1/frag/sessions`, `/v1/transcribe/status` | `/files/*` (`If-Match`, 412), `/events?topics=files`, `/agent/clips` and `/pins`, `/sessions?kind=frag`, `/speech/status`; offline AI → Claude Code CLI |
| **Burst** (AGPL) | `/api/*` on `[burst-port]`, `WS /api/live` | `/api/v1/*` as above, `/events?topics=runs,devices`; `/agents` → `/run-agents` |
| **Hoard** (AGPL) | `/api/v1/*` (its `packages/netting-api` draft) | The same base; `/jolt/*` → `/files/*`, `/pins`; `/frag/sessions*` → `/sessions*`; `node.status` → `device.status`; `clip.added` → `clip.pinned` |
| **Netting desktop app** | — | Same contract, with `admin` scope in the hub |

## 4. Data model

The schemas live in `packages/netting-api` (zod, exported as OpenAPI 3.1, Apache-2.0).

```ts
User            { id, name, role: "admin" | "member", quotaBytes, aiService: AiServiceConfig, createdAt }

Device          { id, userId, name, kind: "host" | "pc" | "phone" | "tablet" | "browser",
                  os: "windows" | "linux" | "macos" | "ios" | "android",
                  headscaleNodeId, tags: ("tag:host" | "tag:pc" | "tag:phone")[],
                  online, lastSeen, path?: "direct" | "relayed", agentVersion?,
                  capabilities: ("vnc" | "clip-capture" | "app-launch" | "window-stream" | "ai-workload")[],
                  scopes: Scope[], pairedAt, revokedAt? }
DeviceReport    { deviceId, at, cpuPct, ram: { used, total },
                  gpus: { name, utilPct, vramUsed, vramTotal }[], disks: { mount, used, total }[],
                  appsRunning: { app, version, running }[] }                 // 10 s watched / 60 s, 7 days
AuthorizedRoot  { deviceId, path, access: "read" | "read-write", label }    // default none
DeviceToken     { id, deviceId, scopes, tokenHash, createdAt, lastUsedAt, revokedAt? }
AppToken        { id, deviceId, app: SourceApp, tokenHash, createdAt, revokedAt? }   // on the Agent
PairingCode     { id, userId, kind: "pc" | "phone" | "browser", codeHash, expiresAt, usedAt? }

SourceApp       "shatter" | "collide" | "frag" | "jolt" | "distill" | "burst" | "hoard" | "netting"
                | "claude-app" | "chatgpt-app" | "claude-code" | "other-app"

Item            { id, userId, scope: "local" | "shared", name, kind: "file" | "folder", mime, size, sha256,
                  path, sourceDevice, sourceApp, createdAt, modifiedAt,
                  version,                    // also the etag; Distill "rev" and Hoard "etag" are this
                  format: "jolt" | "plain", ownerApp?: "collide" | "frag",
                  trashed, tags: string[], sessionRef? }
ItemVersion     { itemId, version, sha256, size, savedAt, savedBy, reason: "update" | "merge" }   // last 10
TrashEntry      { id, itemId, path, trashedAt, trashedBy, reason: "delete" | "overwrite", expiresAt }   // 30 days
Upload          { id, userId, targetPath, size, sha256, partSize: 5242880, partsDone, state }

Clip            { id, deviceId, sourceApp, capturedAt, type: "text" | "markdown" | "image" | "file" | "snip",
                  content?, blobRef?, preview, size, sha256,
                  filter: { status: "clean" | "masked" | "blocked",
                            reason?: "os-private" | "app-denylist" | "secret-pattern" | "size-limit", rule? } }
                  // lives on the Agent; masked = filter.status != "clean"
PinnedClip      { id, clipId, userId, type, content? | blobRef, sourceDevice, sourceApp, capturedAt,
                  pinnedBy, pinnedAt, label?, sessionRef? }                  // on core, never expires

SessionRecord   { id, kind: "shatter" | "frag" | "voice", ownerApp, userId, scope, ownerDevice,
                  sharedId?, version, createdAt, modifiedAt, body }

AiServiceConfig { kind: "claude" | "openai" | "local", model, endpoint?, credentialRef }   // key in the host secret store
AiRequest       { id, userId, deviceId, app, action, service, startedAt, endedAt?,
                  tokensIn?, tokensOut?, status }                            // no bodies

VoiceSession, IssueEntry, Turn, PendingWrite, TranscribeJob                  // VOICE.md, unchanged
RunAgent, Schedule, Run, RunEvent, OutputRef, Conflict, Event                // Burst SPEC; its "Agent" is RunAgent here

RemoteSession   { id, deviceId, requestedBy, protocol: "vnc", mode: "view-only" | "control",
                  state: "starting" | "live" | "ended" | "failed", ticketHash, ticketExpiresAt,
                  startedAt, lastActivityAt, endedAt?, endReason?: "user" | "idle" | "revoked" | "error" }
Port            { id, userId, label, project, deviceId, port, scheme: "http" | "https", path,
                  protocol: "vnc" | "web" | "custom", showOnPhones, createdBy: "shatter" | "cli",
                  status: "up" | "down" | "unknown", lastChecked, proxyUrl? }   // Shatter PortConnection + Hoard MobilePort

FeedEvent       { id (monotonic), topic, type, at, userId, subject: { kind, id }, payload }
```

**Rules**

- Times are stored in UTC and shown in the viewer's zone.
- Ids that cross PCs are unique across PCs (LOCAL-SHARED §2).
- Settings are always Local and never Shared.
- Writes are all-or-nothing: a temp file, then a rename.
- Tokens, codes and tickets are stored as hashes only.

## 5. Netting desktop app screens

Decided *(Grant 2026-12-12)*: a copy of the Shatter design, with a Windows-style lower taskbar for the applications and the upper tab bar kept for each app's own tabs. React (the same as Collide), not Next.js.

- **One window** (C15): the upper tab bar holds the **active app's** tabs. The viewing area shows the active app with its own sidebars. The lower taskbar switches apps. The `desktop/` prototype (floating windows) stays the prototype base, not the layout.
- **Shell** (N19): one React app with two builds. The Electron shell on PCs, which runs next to the Agent; and the browser build, served by core at `https://[netting-host]/`.
- **Licence** (C17): AGPLv3 with dual licensing, like core. Grant owns the Shatter design it reuses.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ [mark] Tabs of the ACTIVE app:  Conveyor HMI ×  Server PC ×  +            ● Host  ⚙   │  ← upper tab bar (Shatter header)
├──────────────┬─────────────────────────────────────────────────────┬───────────────────┤
│ App's left   │            Active app's viewing area                 │ App's right       │
│ sidebar      │  (Shatter live view · Jolt files · Distill editor ·  │ sidebar           │
│              │   Burst week grid · Netting hub …)                    │                   │
├──────────────┴─────────────────────────────────────────────────────┴───────────────────┤
│ App status bar                                                                         │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ [NETTING]  [N][S][C][F][J][D][B]                    [netting-host · tailnet] [pc-1] 12:41│  ← lower taskbar
│             ▔▔▔   ▔  ▔  (short bar = open, long bar = active)                Sat Dec 12 │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

**Taskbar order** (C16, N20): Netting, Shatter, Collide, Frag, Jolt, Distill, Burst (the token rev 3 order, then Burst at the end). Hoard is the mobile app and is not on the desktop taskbar.

| # | Screen | What it shows |
| --- | --- | --- |
| D1 | Desktop | Above. Taskbar: NETTING launcher button; one tile per app (icon on its ground); open and active bars; right side: host and tailnet state (green, amber relayed, red unreachable), this PC's name, clock and date |
| D2 | Launcher | Search apps and screens, recent items, tile or close all, sign out |
| D3 | Netting hub | Tabs: **Devices** (online, path, figures, authorized folders, capabilities, Revoke) · **Services** (core, Headscale, DERP, speech, CalDAV, CA, fail2ban, data disk: green/amber/red) · **Storage** (used of the mirror, per-user quotas, Trash, mirror health) · **AI** (this user's service, model, Test, queue, where data goes) · **Remote** (live VNC sessions, End) · **Users** (admin: add, role, quota) |
| D4 | Add device | PC, phone or browser → pairing code; phones also get the Headscale QR and the CA profile → waits → name it |
| D5 | First-run setup | On the host only (§7.1 step 6): admin user, names, CA, Headscale, data disk, AI service, speech models, fail2ban; ends on D4 |
| D6 | Host unreachable | Tray turns red; each app follows its own offline rule (Jolt J2, Distill O5, Frag "waiting for host"); AI actions hidden unless the PC has the Claude Code CLI signed in |
| D7 | Conflict window | Jolt's window over any app (§2.5) |
| D8 | This PC | Agent status, clip capture on/off, denylist, authorized folders, "Allow VNC on request", appearance |

- **Icons:** the coloured icon outside the app (window, taskbar tile, installer); the mark in `currentColor` inside the app (icon rules, 2026-12-10). The Netting icon is black ink `#0B0B0A` (draft).
- **Design tokens:** Collide's `design-system/`, read-only. Theme Aura Lichen, as Shatter and Jolt.

## 6. Security model

**Exposure**

- Core binds only the host's tailnet address (port 443) and 127.0.0.1. It never binds `0.0.0.0` or `::`, and it answers 421 to a wrong Host header.
- Headscale binds the host's LAN address on 443 (control and DERP) and 3478/UDP (STUN). These are the only ports forwarded from the router (N5).
- fail2ban guards the public 443 *(Grant)*: Headscale auth failures and a TLS-handshake flood jail (A). Core has its own limit: after 5 wrong credentials from one address, each try waits 1 s.
- **Headscale ACL** (N24):
  - `tag:pc` reaches `tag:host:443`, and other PCs' VNC ports only while a RemoteSession is live (core updates the rule).
  - `tag:phone` reaches `tag:host:443` only.
  - `tag:host` reaches every PC (the agent link is outbound, so this is only for VNC and probes).
- **Certificates** (N7): the private CA is built into core. Root valid 10 years; host and `*.ports.[netting-host]` certificates valid 90 days, renewed automatically. The Agent installer adds the root to the PC's trust store after the user agrees. Phones install the CA profile (Hoard S0). The public Headscale name uses a Let's Encrypt certificate, so Tailscale clients trust it without the CA (N5).

**Secrets**

- Where they live (N15): host secrets (CA key, AI service keys, Headscale API key, session-signing key) are files with mode 0600 under `/etc/netting/secrets/`, on the encrypted system disk, and passed to services with systemd `LoadCredential`. TPM sealing comes later. Device tokens are in each device's OS credential store. App tokens are in the Agent's store.
- Stored as hashes only: passwords, tokens, pairing codes, tickets.
- Never in: the repository (it's public), logs, settings files, Shared, events, URLs or query strings.

**Clip filter** (Jolt SPEC "Security", unchanged): private-flag clips, denylisted apps and Netting's own secrets are never captured. Masked or blocked clips keep only a stub on the Agent. `@netting/clip-filter` with synthetic fixtures.

**Never syncs** (to core or to another device)

1. Settings, in every app.
2. Device keys, app tokens, Headscale pre-auth keys, the CA key, AI service keys, VNC passwords.
3. Masked or blocked clip content, and unpinned clip content (except one Pull on request).
4. Local items, unless the user shares them.
5. Picture data in a Frag "Text only" share (Frag D18).
6. Protected folders (`~/.ssh`, `%APPDATA%\Microsoft\Credentials`, the Agent's data folder), and anything outside a PC's authorized roots.
7. Per-PC caches, queues and indexes.
8. Prompt and response bodies in AI logs. Audio never leaves the host (VOICE).

**Licence boundaries** (C17): proprietary Shatter calls Netting through the Apache-2.0 packages (`netting-api`, `netting-client`, `@netting/jolt-client`). Shatter's existing AGPL parts (the Collide shell, `packages/frag`) are fine while Grant holds every copyright. All agent-written code is Grant's, and a contributor licence agreement is needed before any outside contribution.

## 7. Install and setup guide

Grant's next step is installing Netting OS on the Boxx, booted into Linux (2026-12-12). These steps are the guide until the installer exists; the installer (NT14 task) automates them. Commands follow each tool's docs at the time of writing; check versions on the day (A).

### 7.0 Router and network

**Today** *(Grant 2026-12-12)*: a Google Nest Wifi Pro. The public name is a dynamic-DNS name *(Grant 2026-12-12)*. Grant is specifying a router to replace or sit in front of the Nest.

**What Netting needs from the router**

| # | Requirement | Why | Nest Wifi Pro |
| --- | --- | --- | --- |
| R1 | Port forwarding (443/TCP, 3478/UDP) to a reserved LAN address | Headscale control, DERP and STUN for off-site devices | Yes (Google Home app) |
| R2 | DHCP reservation | The forwards follow the host | Yes |
| R3 | A public WAN IPv4 (no CGNAT) | Without it, port forwarding can't work | Yes: public IPv4 by DHCP, checked 2026-12-12 (it can change, so dynamic DNS) |
| R4 | Built-in dynamic-DNS client | Keeps `[headscale-url]` current without a host job | No (use `ddclient` on the host) |
| R5 | Local admin, no vendor account or cloud management | The off-Google/Apple/Microsoft goal; the same for Netting hardware buyers | No: needs a Google account; managed through Google's services |
| R6 | Wired 2.5GbE or faster to the host | Shared file transfers to and from the Shared store | No: 1 Gbps ports |
| R7 | VLANs or a separate network segment for the host | Isolates the internet-facing host from the home LAN | Limited |
| R8 | Firewall logs and rules the admin can read | Pairs with fail2ban; shows what reaches 443 | Limited |
| R9 | Open firmware with long-term updates | Security over the host's life; a known base for Netting hardware sales | No |
| R10 | Power-loss recovery (back on by itself) | Always-on host | Yes |
| R11 | UPnP off | No device on the LAN can open ports to the internet by itself; only the two Netting forwards are open | Can be turned off (on today) |

**Options** `Draft (not yet approved by Grant):`

| Option | What | Meets | Trade-off |
| --- | --- | --- | --- |
| **A. Keep the Nest Wifi Pro** | Forwards and a reservation in the Google Home app; `ddclient` on the host | R1, R2, R10 (R3 by ISP) | Works now; Google account and cloud management stay; 1 Gbps; little visibility |
| **B. OPNsense appliance in front (recommended)** | A fanless 4-port 2.5GbE Intel N150 box running OPNsense (open source, local web admin, DDNS plugin, VLANs, firewall logs). The host goes on its own port or VLAN; the Nest stays behind it for Wi-Fi for now | R1–R10 | About $300–$470 barebones for the box class (Protectli VP2430 or similar) plus RAM and SSD; more to set up; Wi-Fi clients behind the Nest get double NAT until the Nest is replaced by local-admin access points |
| C. GL.iNet Flint 2 | One OpenWrt-based Wi-Fi router replaces the Nest: local admin, DDNS, 2.5GbE, VLANs | R1–R8, R10 | About $160; one box; its OpenWrt base lags upstream, so R9 is weaker |

**Chosen (Grant 2026-12-12): B**, an OPNsense appliance in front; the exact box is not picked yet. Earlier recommendation: It meets every requirement, keeps the network self-owned, and doubles as the reference router for Netting hardware sales. The Boxx plugs into its own port, and the Nest Wi-Fi is replaced later. **A** is fine for the first host check if the new router isn't in yet.

### 7.0b Power (UPS) and backup drive

**UPS** `Draft (not yet approved by Grant):`

| # | Requirement | Why |
| --- | --- | --- |
| P1 | Pure sine wave output | The Boxx's power supply uses active PFC; stepped-sine UPS units can make such supplies drop out on battery |
| P2 | About 1500 VA / 1000 W or more, line-interactive with AVR | Covers the Boxx at normal load plus the router, modem, Nest and switch; rides through short outages |
| P3 | USB HID link to the Boxx, supported by Network UPS Tools (NUT) | The host sees "on battery" and shuts down cleanly before the battery runs out |
| P4 | Battery-backed outlets for the Boxx, the OPNsense box, the modem and the Wi-Fi | The tailnet and DERP stay up through short blips |
| P5 | User-replaceable battery | Batteries wear out in 3–5 years (A) |

- **Load (A):** the Boxx idles low but can draw far more with the RTX A4000 plus the planned RTX 3090 under AI load; BOXX lists a 1200 W power supply for current APEXX S4 builds. A 1000 W UPS covers normal use and a clean shutdown, not long runtime at full GPU load.
- **Pick (Draft):** CyberPower CP1500PFCLCD (1500 VA / 1000 W, pure sine, line-interactive, USB; MSRP about $275). Step up to a 2200 VA class unit if long runtime at full GPU load is wanted.
- **Shutdown policy (NUT, Draft):** on battery for 2 minutes or battery under 50 %, Netting core stops services and the host shuts down. BIOS "restore on AC power loss" = **On**, so it boots when power returns, and the TPM unlocks it. The hub shows UPS state on the Services tab.

**Backup drive for the NVMe mirror** `Draft (not yet approved by Grant):` (backups were deferred to a later phase; this sets the hardware now)

| # | Requirement | Why |
| --- | --- | --- |
| B1 | At least 2 TB (about twice the 0.9 TB mirror) | Room for versioned snapshots |
| B2 | A separate device from the mirror: an external USB-C drive, or a drive in a spare bay | A mirror protects against a drive failing, not against deletion, ransomware or a host failure |
| B3 | Encrypted backups | The drive may leave the house |
| B4 | Two drives rotated, one kept away from the Boxx | Fire, theft, a surge |
| B5 | No cloud | Netting's self-owned rule |

- **Software (Draft):** `restic` (BSD-2) nightly snapshots of `/srv/netting`, core's database and the CA (encrypted by restic), keep 7 daily, 4 weekly, 6 monthly; a monthly test restore. Shown on the hub's Services tab.
- **Pick (Draft):** two 2 TB USB-C SSDs, or two 4 TB USB hard drives if cost matters more than speed.
- **Scope:** the backup job is not on the Run 1 board yet (backups were "later" *(Grant)*). Adding it as task NT17 in Run 1a waits on Grant.

### 7.1 Host (the Boxx, Linux)

1. **Disks** *(Grant 2026-12-12)*. Ubuntu goes on Disk 0, the Samsung 980 PRO 500 GB (today Windows: EFI, C:, Recovery). Windows is removed; the whole disk goes to Ubuntu *(Grant 2026-12-12)*. Disks 1 and 2 (Samsung 980 PRO 1 TB each) are erased and mirrored for data. Check first that nothing on any of them is needed (Windows shows one "unknown" and two RAW partitions on Disks 1 and 2, likely an earlier Linux or encrypted install).
   - In the Ubuntu Server installer choose **Custom storage layout**.
   - **Disk 0:** EFI partition (1 GB), `/boot` (2 GB), the rest as an **encrypted (LUKS)** partition with `/` on ext4.
   - **Disks 1 and 2:** one partition each, joined as **software RAID 1** (md), **encrypted (LUKS)**, ext4, mounted at `/srv/netting` (about 0.9 TB). It unlocks at boot with a key file kept on the encrypted system disk.
   - **Unlock** *(Grant 2026-12-12)*: the system disk unlocks automatically from the Boxx's TPM 2.0 (`clevis` with `clevis-tpm2` and `clevis-initramfs`), so the host comes back by itself after a power cut. The LUKS passphrase stays as a second key slot for recovery (BIOS change, TPM reset, a moved disk). Keep the passphrase offline, not in the repo or on the host.
   - After install: `cat /proc/mdstat` shows `[UU]` (both drives in sync). Core's Services tab reports the mirror and warns if a drive drops.
2. **Boot.** Set the BIOS boot order to Linux by default. Set it to power on after power loss (always-on).
3. **GPU.** `sudo ubuntu-drivers install`, reboot, then check `nvidia-smi` shows the card.
4. **Network** (router per §7.0).
   - Give the host a fixed LAN address in the router (a DHCP reservation).
   - Forward 443/TCP and 3478/UDP to it.
   - Check that the router's WAN address is a public IP, not CGNAT (`100.64.0.0/10`) or another private range. If it isn't public, port forwarding can't work; ask the ISP for a public IPv4.
   - Create the dynamic-DNS name `[headscale-url]` *(Grant 2026-12-12: dynamic DNS)* and keep it updated: by the router's own DDNS client if it has one, otherwise `ddclient` on the host.
5. **Headscale.**
   - Install the `.deb` from Headscale's GitHub releases: `sudo apt install ./headscale_<version>_linux_amd64.deb`.
   - In `/etc/headscale/config.yaml`:
     - `server_url: https://[headscale-url]`
     - `listen_addr: <LAN IP>:443`
     - `tls_letsencrypt_hostname: [headscale-url]`
     - the embedded DERP on: `derp.server.enabled: true`, `stun_listen_addr: 0.0.0.0:3478`
     - the ACL file from §6
   - Start it: `sudo systemctl enable --now headscale`.
   - Create the user: `headscale users create <name>`.
6. **Join the host to its own tailnet.**
   - Install the Tailscale client: `curl -fsSL https://tailscale.com/install.sh | sh`.
   - Make a single-use key: `headscale preauthkeys create --user <user-id> --expiration 1h`.
   - Join: `sudo tailscale up --login-server https://[headscale-url] --authkey <key> --advertise-tags tag:host`.
7. **Netting core and services** (Run 1 installer):
   - Installs `netting-core`, `netting-speech`, `radicale` and `fail2ban` (`sudo apt install fail2ban`, with the Netting jail file), each as a systemd unit.
   - Core binds the tailnet IP on 443 and starts the first-run page on `https://127.0.0.1/setup`.
8. **First-run setup (D5)** (N6): open it on the host's own screen, or from a PC with `ssh -L 8443:127.0.0.1:443 <host>`, then browse to `https://localhost:8443/setup`.
   - Create the admin user.
   - Generate the CA.
   - Confirm the data disk.
   - Set the AI service (Claude, OpenAI or local) and paste its key. It goes to the secret store, not a settings file.
   - Download the speech models.
   - Turn on the fail2ban jail.
9. **Check.** The hub's Services tab shows everything green. Reboot, and check again.

### 7.2 Each PC (Agent)

1. In the hub: **Add device → PC**. It shows a pairing code and a single-use Headscale key.
2. Install the Tailscale client and join:
   - Windows: install from tailscale.com, then `tailscale up --login-server https://[headscale-url] --authkey <key> --advertise-tags tag:pc`.
   - Linux: as in §7.1 step 6, with `tag:pc`.
3. Download the Agent installer from `https://[netting-host]/install` (tailnet only). Windows: an offline installer built by the resedit route, no Wine. Linux: a `.deb` (N4).
4. The installer asks to trust the Netting CA, then asks for the pairing code. The Agent stores its device token in Credential Manager or libsecret.
5. In the Agent's settings (D8):
   - Clip capture: on by default.
   - Authorized folders: none by default.
   - Allow VNC on request: off by default (A).
6. Open each app once. It registers with the Agent (one prompt per app).
7. **Check.** The PC shows online in the hub within 5 s, with its figures.

### 7.3 Phone and iPad (Hoard)

Hoard S0, unchanged:
1. Install the Tailscale app and set a custom control server, `https://[headscale-url]`.
2. Scan the hub's QR (pre-auth key, `tag:phone`).
3. Install and fully trust the Netting CA profile.
4. Open `https://[netting-host]/hoard/` and scan the pairing code.
5. Name the phone.

### 7.4 Desktop browser

A PC on the tailnet with the CA trusted opens `https://[netting-host]/` and pairs with a code as a `browser` device. It gets the hub and the apps' web builds, without Agent features.

## 8. Test plan

Same loop as the other apps: Lydia writes the tests first → Hrongar builds → Farengar reviews → Lydia retests. Windows, GPU and real-network pieces sit behind adapters with fakes, and are also listed in `TESTER-NOTES.md`.

| Layer | What | Where |
| --- | --- | --- |
| Unit | Each service with fakes (Headscale API, OS metrics, VNC server, websockify, AI service, speech models); clip filter; occurrences; conflict rules; CA issue and renew | Cloud (Vitest; pytest for speech) |
| Contract | `packages/netting-api` schemas; one recorded-call suite per app (its "Now" column in §3.3), run against core. App fakes switch to the same suite in their change runs | Cloud |
| Integration | Core + Headscale (release binary) + 3 Agents on one machine (separate ports and data folders), as Shatter's "3 PCs" | Cloud |
| e2e | Desktop app and hub (Playwright); pairing; Shared sync and both conflict paths; pins and Pull; VNC through websockify against x11vnc; revoke within 5 s | Cloud |
| Security | Bind addresses; 421; 401 never retried; brute-force delay; body caps; egress allowlist (NA12); one test per never-sync item (§6); secrets scan of repo, logs, settings and events; fail2ban filter against synthetic log lines | Cloud |
| Voice | `VOICE.md` checks with a scripted client and fake models | Cloud; real models on the host |
| Perf | Feed ≤ 1 s; Shared ≤ 5 s; pins ≤ 2 s; 5,000 files listed; Burst A11 against core | Cloud |
| Host checks | §7.1 on the Boxx; reboot; GPU; DERP from a phone on cellular; fail2ban ban and unban; disk full | Grant |
| Windows checks | Agent install, CA trust, Credential Manager, clipboard private flags, UltraVNC on request, figures, uninstall | Grant |
| Linux PC checks | Agent install, X11 and Wayland clips, x11vnc or wayvnc | Grant |

Fixtures are synthetic: no real keys, tailnet names, device names or customer data. Tests never call a real AI service.

## 9. Decisions (Grant 2026-12-12: "use defaults")

### 9a. Conflicts

| # | Conflict | Answer |
| --- | --- | --- |
| C1 | Base path and port | `https://[netting-host]/api/v1` on 443 (Hoard's) |
| C2 | Who PC apps call | Only their Agent (`127.0.0.1:3800`), which forwards to core; phones and browsers call core |
| C3 | Auth | Pairing code → scoped device token; Agent app tokens; per-app passwords retired |
| C4 | Transport | HTTPS with the private CA; HTTP only on loopback |
| C5 | File API | `/files`, id and path; `If-Match` etag; 412; PCs → Jolt conflict window, phones → conflict copy |
| C6 | Event feed | One SSE `/events?topics=` with `Last-Event-ID`; names in §3.2 |
| C7 | Clipboard now | Shatter keeps its own until its next run (J11); then the Agent and Jolt |
| C8 | Clip object | Jolt's `Clip` / `PinnedClip`; Hoard's fields derived |
| C9 | Frag Shared sessions | Core session store, kind `frag`; the 3700 host is retired in Frag's change run |
| C10 | Shatter sessions | Core session store, kind `shatter`, in Shatter's change run |
| C11 | VNC and ports | websockify and the port proxy on core; UltraVNC stays the Windows server, started by the Agent |
| C12 | Conflict choices | Plain files: Save as a copy / Merge / Overwrite (to Trash); .jolt: Update / Merge (to history); phones: conflict copy; Distill Shared → core Trash |
| C13 | Speech status | `GET /speech/status` |
| C14 | Names | Netting OS = the system; Netting core = the server; Netting hub = the admin screens ("dashboard") |
| C15 | Desktop layout | Grant's: one window, taskbar, tab bar per app; the prototype stays a prototype |
| C16 | App order | Netting, Shatter, Collide, Frag, Jolt, Distill, Burst; Hoard not on the desktop |
| C17 | Licences | As decided; Burst, Distill, Hoard AGPLv3 + dual; `scope`, `netting-api`, `netting-client` Apache-2.0; desktop app AGPLv3 + dual; CLA before outside contributions |
| C18 | Users | Multi-user data model; admin and member roles in Run 1 |
| C19 | Host machine | The Boxx booted into Linux (Grant 2026-12-12); NVIDIA GPU as VOICE assumes |
| C20 | Burst port | Gone: Burst uses the common base |
| C21 | Agent API spelling | Jolt's names under `/agent/jolt/*`; `reveal` and `apps/open` added |
| C22 | Claude Code hook | One Netting hook → Agent → `/run-events`; the summary is attached to the run and the Shatter session |
| C23 | Port object | One `Port` on core (§4) |
| C24 | Offline AI route | Claude Code CLI on the PC (Frag's); Distill adopts it |
| C25 | `@netting/jolt-format` | `products/jolt/format/` (Jolt builds it first) |
| C26 | Clip capture | The Agent; Shatter stops in its change run |
| C27 | Platforms | Jolt app Windows only (J12); Agent Windows and Linux |
| C28 | Local vs authorized | J1 for the PC itself; authorized roots (default none) for other devices |

### 9b. Open decisions

| # | Decision | Answer |
| --- | --- | --- |
| N1 | Run 1 size | **Run 1a** = core, Agent, desktop app, install (NT01–NT16); **Run 1b** = voice V1–V9; both in queue slot 6 |
| N2 | Contract before Jolt | **No** (Grant 2026-12-12: queue order unchanged; apps change after Grant's feedback) |
| N3 | Runtime, DB | Node 22 + TypeScript; SQLite (the library is a Planner line in `PLAN.md`) |
| N4 | Distro, packaging | Ubuntu Server 24.04 LTS; `.deb` + systemd; no containers; Linux Agent `.deb` |
| N5 | Public exposure | Headscale on the LAN IP 443 + 3478/UDP; router forwards those two; Let's Encrypt for `[headscale-url]`; core on the tailnet IP 443 |
| N6 | First-run access | Loopback-only setup page, on the host's screen or through an SSH tunnel |
| N7 | CA | Built into core; root 10 years, leaves 90 days auto-renew; the Agent installer adds the root after consent |
| N8 | Window streaming | Run 2; technology picked then |
| N9 | VNC | UltraVNC (Windows); x11vnc / wayvnc (Linux); 30 min idle; Control by the owner or an admin |
| N10 | AI services | `claude`, `openai`, `local`; per user in the hub; Agent workloads Run 2; images follow Frag's rules (Hoard OPEN-15) |
| N11 | Voice scope | `VOICE.md` as written (STT, VAD, TTS, Pipecat), in Run 1b |
| N12 | 3D on the host | Run 2: FreeCAD and MeshLab on the host through VNC on request; speech has GPU priority |
| N13 | Users | See C18; quota per user |
| N14 | Storage | *(Grant 2026-12-12)* Ubuntu on the 500 GB drive (LUKS); data on the two 1 TB drives as a RAID 1 mirror (LUKS, ext4), about 0.9 TB at `/srv/netting`; Windows removed; TPM auto-unlock with the passphrase as fallback |
| N15 | Host secrets | 0600 files in `/etc/netting/secrets/` + systemd `LoadCredential`; TPM later |
| N16 | Figures | 10 s watched / 60 s; 7 days; NVIDIA only |
| N17 | Ports | Core 443 (tailnet IP); Agent `127.0.0.1:3800` |
| N18 | Linux clips | X11 and Wayland (`wl-clipboard`); denylist + filter only |
| N19 | Desktop shell | One React app: Electron on PCs + browser build from core |
| N20 | Taskbar apps | See C16 |
| N21 | Session kinds | `shatter`, `frag`, `voice`; kept until deleted; Frag shots per Frag Settings |
| N22 | Versions, Trash | 10 versions for every file; Trash 30 days |
| N23 | Backups | Netting Run 2, before the first outside user or hardware sale |
| N24 | ACL | Tags `tag:host`, `tag:pc`, `tag:phone`; rules in §6 |
| N25 | Peer relays | When a second-location device exists (Run 2 or later) |
| N26 | README OPEN 1–8 | 1: C14 · 2: talk-throughs are Frag `.jolt` (§2.7) · 3: C12 · 4: N22 · 5: C25, `@netting/jolt-client` in `products/jolt/client/` · 6: shared packages Apache-2.0, core AGPLv3 · 7: offline exports run locally on PCs; Hoard hides them · 8: `POST /api/v1/ai/run` and the §2.6 action list approved |

### 9c. Out of scope (Run 1)

Window streaming, Agent AI workloads, 3D apps on the host, peer relays, backups, macOS Agent, multi-tenant enterprise, per-file encryption, Netting as the scheduler, CalDAV editing, notifications, the Netting hardware image, the app changes in §10, and the further scope in §9d (F1 coworker permissions, F2 browser access, F3 guest and client viewing).

### 9d. Further scope (Grant 2026-12-15)

Not in any run yet. Each item needs Grant's approval of its design before a run takes it.

| # | Item | What Grant asked for | Draft (not yet approved by Grant): first design notes |
| --- | --- | --- | --- |
| F1 | **Multi-user permissions for coworkers and shared files** | Coworkers get their own users on Grant's Netting, and Shared files can be shared between users with permissions | Builds on C18 (users with `admin` and `member`, `userId` on every record). Adds: a coworker user kind with no access to other users' devices, VNC, ports or Shatter; per-folder and per-file grants on Shared items (`read`, `read-write`, owner) to a user or a group; a "Shared with me" view in Jolt, Hoard and Distill; grants checked by core on every file call and event; an audit line per grant change. Outside people are covered by F3 (Grant 2026-12-15). Open: groups, quota for shared folders, how conflicts work when two users write |
| F2 | **Browser access from someone else's PC** (Grant's use case: a Distill note, Burst or Hoard while working at a customer site) | Reach his notes and apps from a PC he doesn't own, without installing the VPN client there | Cloudflare Tunnel from the Boxx (outgoing only, no new router ports) with Cloudflare Access sign-in in front, on names under netting.dev (for example `hoard.` and `burst.`); short sessions; only the listed web apps, never PCs, VNC, Shatter or the hub. Changes N5 ("Headscale is the only public listener"). Needs F1's permissions, Distill T13 and Hoard H13 (Distill in Hoard), and a Burst web build on the Boxx. Phones and Grant's own laptop already work through the tailnet |
| F3 | **Guest and client viewing of shared docs and hosted exports** | Sharing is in designengineering.ai's scope too, so Netting must share documents, or hosted exports of them, for **guest viewing** (consumer Netting) and **client viewing** (commercial Netting) | One sharing model in Netting core that designengineering.ai also uses. Consumer: a view-only link to a document or a hosted export (PDF, HTML page, image), with expiry, optional passcode, revoke, and a view log; the guest needs no account. Commercial: named client accounts (outside the company) that see only what was shared with them, per project, view-only or comment by default; the same expiry, revoke and log. Both are served through F2's public route under the owner's domain (netting.dev for Grant), never through the tailnet; downloads off by default. Needs F1 (grants) and F2 (public route). Open: comments for clients, watermarks, whether designengineering.ai hosts its own viewer or links to Netting's |

## 10. App changes for Netting (later runs, after Grant's feedback)

`Draft (not yet approved by Grant):` these are listed now so that nothing is lost. Each goes into that app's next run, together with Grant's feedback on the built app. Netting Run 1 does not edit any other product's folder.

| App | Netting changes | Where it goes |
| --- | --- | --- |
| Shatter | Sessions → core; clipboard → Agent/Jolt (S5); VNC → `/remote/sessions`; ports → `/ports` (S4); hook → Netting hook; drop the 3600 host, the access password and the HTTP server; AI rule (S6) | Shatter Run 2 (`RUN2.md`) or the run after it |
| Collide | Recent and Save through the Agent; `.jolt` markups; AI through the Agent; drop Server mode on 3500 | Collide's next run (Grant is working on it himself) |
| Frag | Shared threads → core sessions; `/health` and `/ai/run` through the Agent; drop the 3700 host and polling | Frag Run 2 |
| Jolt | `/v1/fs/*` → `/files/*` (412); `/v1/peer/pull` → `/nodes/{id}/clips/{id}/pull`; `fs.changed` → `file.changed`; Agent paths → `/agent/*` | Jolt Run 2 (Run 1 runs as approved) |
| Distill | `/files/*` (412), `/events`, `/speech/status`, `/sessions?kind=frag`; offline AI → Claude Code CLI; core Trash for Shared | Distill Run 2 |
| Hoard | `/jolt/*` → `/files/*`, `/pins`; `/frag/sessions*` → `/sessions*`; event renames | Hoard Run 2 |
| Burst | `/api/*` → `/api/v1/*`; WebSocket → SSE; `/agents` → `/run-agents` | Burst Run 2 |
