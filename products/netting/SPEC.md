# Netting — Feature Spec (core, Agent, desktop app)

2026-12-12 · Grant (plan chat). **Status: planning draft.** Grant's decisions are marked *(Grant 2026-12-12)* and repeat `HANDOFF.md` "Decided". Everything else is `Draft (not yet approved by Grant):` or (A). Where the app handoffs disagree with each other or with Netting, the disagreement is listed in §9 as **C1–C28**; this spec does not pick a side. Open decisions are **N1–N26**. Tickets are cut only after Grant answers both lists.

Placeholders: host `[netting-host]`, core port `[core-port]`, Agent loopback port `[agent-port]`, Headscale URL `[headscale-url]`, PCs `[pc-1]`, `[pc-2]`, `[pc-3]`. No real names, addresses or keys go in this public repository.

Sources read for this spec: `README.md` and `VOICE.md` (this folder), `desktop/README.md`; `../collide/SPEC.md`, `HANDOFF.md`; `../shatter/SPEC.md`, `HANDOFF.md` (`shatter/run`); `../frag/SPEC.md`, `HANDOFF.md` (`frag/run`); `../../docs/LOCAL-SHARED.md` (`frag/run`); `../jolt/SPEC.md`, `HANDOFF.md`, `README.md`; `../distill/SPEC.md`; `../burst/SPEC.md`, `HANDOFF.md`; `../hoard/SPEC.md`, `HANDOFF.md`; `../../design/app-icons/App_Icon_Design_Tokens.md` rev 3; `../../docs/agentic-dev-plan.md`, `app-roadmap.md`, `run-queue.md`, `unified-app-plan.md`.

## Goal

Netting is an always-on, self-hosted private server and AI orchestrator. It connects the apps and unifies the PCs *(Grant 2026-12-12)*. Its audience is people who want off Google, Apple and Microsoft. Everything is self-owned, and data lives only on the user's own server.

**Success criteria (Run 1)**: see `HANDOFF.md` NA1–NA16. In short:

- Every app reaches every Netting service through one documented contract (`packages/netting-api`).
- Core can be reached only over the tailnet. A revoked device is locked out within 5 s.
- A Shared change reaches the other PCs within 5 s, and a pin within 2 s. A secret-looking clip never leaves the PC.
- All AI goes through core's router to the user's configured service. Voice runs only on the host.
- A PC's VNC server runs only while a session needs it.

## 1. Architecture

```
                         Internet (only what N5 decides to expose)
                                     │
                     ┌───────────────┴────────────────┐
                     │  public listener (N5)           │  fail2ban on 443 (Grant)
                     │  Headscale control + DERP/STUN  │
                     └───────────────┬────────────────┘
 ┌───────────────────────────────────┼────────────────────────────────────────────────┐
 │ NETTING HOST (Linux, dedicated or partly dedicated PC; about 2 TB)  [netting-host] │
 │                                   │                                                │
 │  headscale ──(local API)── NETTING CORE (tailnet address + loopback only)          │
 │  (embedded DERP)              ├─ identity & auth      ├─ AI service router ──────────┼──▶ configured AI
 │                               ├─ device registry      ├─ voice (→ speech service)   │    service (per user)
 │  speech service (Python, GPU) ├─ session store        ├─ Burst schedule store       │
 │    Parakeet STT, VAD, TTS(N11)├─ Shared file store    ├─ remote connections         │
 │  websockify (spawned by core) ├─ pinned clips         │    (VNC broker, port proxy) │
 │  Radicale CalDAV (Burst O4)   ├─ event feed (SSE)     └─ desktop app + Hoard PWA     │
 │  private CA                   └─ store: DB [N3] + files on the 2 TB volume (N14)    │
 └───────────────────────────────────┬────────────────────────────────────────────────┘
                       WireGuard tailnet (Tailscale clients signed in to Headscale)
                       direct, or relayed by DERP on the host; peer relays later (Grant)
          ┌──────────────────────────┼───────────────────────────┬────────────────────────┐
 ┌────────┴─────────┐     ┌──────────┴─────────┐      ┌──────────┴─────────┐    ┌─────────┴────────┐
 │ PC (Windows)      │     │ PC (Linux)          │      │ Phone / iPad        │    │ Desktop browser   │
 │ NETTING AGENT     │     │ NETTING AGENT       │      │ Hoard PWA            │    │ (any PC on the    │
 │  enrol, heartbeat │     │  same as Windows    │      │  (+ Distill web      │    │  tailnet)         │
 │  metrics, roots   │     │                     │      │   build, voice)      │    │ Netting desktop   │
 │  clip capture +   │     │                     │      └──────────────────────┘    │ app UI served by  │
 │   clip filter     │     │                     │                                  │ core              │
 │  VNC on request   │     │                     │                                  └───────────────────┘
 │  app launch,      │     │                     │
 │   window stream   │     │                     │
 │  AI workloads     │     │                     │
 │  local API ◀──────┼─ 127.0.0.1:[agent-port] ── apps: Shatter, Collide, Frag, Jolt, Distill, Burst
 │ Netting desktop   │     │                     │        (Electron, React)
 │ app (taskbar)     │     │                     │
 └──────────────────┘     └─────────────────────┘
```

- **Netting core** *(Grant)*: the server. It runs every core service in §2. Language and runtime: Node 22 + TypeScript (A, the same as the apps' main processes), with a separate Python speech service (VOICE). N3 confirms.
- **Netting Agent** *(Grant)*: a lightweight background service on each PC (Windows and Linux first, macOS later). It is the only Netting process on a PC. It is Apache-2.0 *(Grant)*.
- **Relays** *(Grant)*: Headscale's built-in DERP on the host; peer relays are planned. Off-site devices can reach Headscale and DERP only if something is exposed to the internet, which is in tension with tailnet-only exposure. N5 decides what is exposed.
- **Access clients** *(Grant)*: the desktop browser, iPad and phone through Hoard, and the Netting desktop app (§5).
- **What is not drawn:** backups (later phase, Grant); the second-location peer relay (no device yet).

## 2. Core services

Each service lists its job, what it stores, who calls it and the open items. API spellings are in §3.

### 2.1 Identity and auth

- **Users** *(Grant: the AI service is configurable per user)*: `User { id, name, role: admin | member }`. Whether Run 1 has more than one user is **N13**. The app specs assume one (C18).
- **Devices** get a **device token** at pairing. It is scoped, revocable and stored only in the device's OS credential store (Windows Credential Manager, libsecret on Linux, the phone's PWA storage per Hoard (A)).
- **Pairing**: a short-lived, single-use code shown in the Netting desktop app or dashboard (C14). A phone also gets a single-use Headscale pre-auth key by QR (Hoard OPEN-5).
- **App tokens**: a PC app registers once with its own Agent and gets an app token (Jolt `POST /v1/apps/register`). The Agent attaches the device token to calls it forwards. Whether PC apps call core directly or only through the Agent is **C2**.
- **Scopes (Draft):** `status`, `files:read`, `files:write`, `clips`, `sessions`, `ai`, `voice`, `schedules`, `remote`, `ports`, `admin`. Hoard's set (`status`, `jolt:read`, `jolt:write`, `frag`, `ports`) maps onto these (C3).
- **Revoke**: one action in the desktop app. Every call with that token gets 401 within 5 s, and the device's tailnet node is expired in Headscale (A).
- **Today's per-app schemes** (access password with scrypt hash and `x-<app>-key` header in Frag, Shatter and Collide Server mode) conflict with this (**C3**).

### 2.2 Device registry

- **Source of truth for presence**: the Headscale node list (online, last seen, tags) through Headscale's local API. For path, `direct` or `relayed` comes from the Agent's own `tailscale status` (A).
- **Agent heartbeat** *(Grant: online status, CPU/GPU/RAM/storage reporting)*: every [interval] (N16), it reports `{ cpu%, ram used/total, gpu[] { name, util%, vram used/total }, disks[] { mount, used/total }, appsRunning[] }`. History is kept [N16].
- **Authorized drives/folders** *(Grant)*: per device, a list of roots the Agent will serve to other devices, each `read` or `read-write`. How this relates to Jolt J1 ("Local = the whole PC minus protected folders") is **C28**.
- **Capabilities**: what the device offers, such as `vnc`, `window-stream`, `ai-workload` (with models), `clip-capture`.
- **Device kinds**: `host | pc | phone | tablet | browser`.

### 2.3 Session store

`Draft (not yet approved by Grant):` one store for the session kinds other apps define. Core stores, versions and syncs them. The owning app defines each kind's schema and UI (`HANDOFF.md`, Components).

| Kind | Owner | What it is | Today |
| --- | --- | --- | --- |
| `shatter` | Shatter | A workspace: nodes, connections, shortcuts, tags, Shatter file, pinned clips (Shatter `Session`) | Shatter host `%USERPROFILE%\Shatter\sessions\<slug>\` (C10) |
| `frag` | Frag | A contextual-AI thread: messages, shots, summary, document threads; .jolt `ownerApp: "frag"` | Local by default; Shared on a Frag host on port 3700 (C9) |
| `voice` | Netting core | A talk-through record, saved as a Frag session (VOICE) | Not built |

- Each record is `{ id, kind, ownerApp, scope: local | shared, ownerDevice, version, createdAt, modifiedAt, body }`. `body` is validated by the owner app's zod schema, which is published in `packages/netting-api` (A).
- Local sessions never reach core. Shared ones follow `docs/LOCAL-SHARED.md` rules 4–8 (append-only messages, owner PC kept, later change wins for single fields) (A: adopt LOCAL-SHARED for core).
- Retention: Frag shots keep Frag's 7-day default (Frag T9). Anything else is **N21**.

### 2.4 Jolt shared store and pinned clips

Decided *(Grant 2026-12-11)*: Jolt owns all clipboard history and sync. The Agent captures clips and applies the filter. Core stores pinned clips.

- **Unpinned clips** stay in each PC's Agent history: 5–15 per PC, default 10, 250 MB per PC, no age limit (J5). Core never holds their content.
- **Pinned clips** live on core and never expire (J5). They are visible to every device of the user.
- **Peer pull** (J4): core relays a request from one device to the owning PC's Agent. The Agent answers only for clean clips. Content passes through core and is not stored there (A).
- **Masked or blocked clips**: only the stub is stored, and only on the Agent (J7). Core refuses a pin of anything not `clean`.
- **Filter**: `@netting/clip-filter` (Apache-2.0, Jolt T5), run in the Agent before anything is stored, including locally.
- Shatter Run 1 has its own capture, filter and communal clip store on its host (port 3600). It moves to Jolt in Shatter's next run (J11; **C7**). The three clip objects differ (**C8**).

### 2.5 Shared file storage

- **Volume:** about 2 TB at the start *(Grant)*. Layout and disk encryption are **N14** (J6 relies on host disk encryption).
- **Model:** Jolt `Item` (§4) with `scope: "shared"`. Folders and files are addressed by Netting path (`/Projects/x.png`) and by id (Hoard) (**C5**).
- **Writes:** optimistic concurrency. A stale write is refused, then the client takes one of the conflict paths (C12).
- **Versions** *(Grant 2026-12-12)*: core keeps version history for .jolt files. Plain files are Netting OPEN 4 (**N22**).
- **Trash:** deleted items go to Trash and can be restored. Retention is **N22**. Distill keeps its own `.distill/trash/` inside libraries (C12).
- **Uploads:** resumable, chunked, with SHA-256 on completion (Hoard, A: 5 MB parts).
- **Quota:** used/limit per user (N13, N14).
- **Exports:** core runs `export(itemId, target, purpose)` for Hoard (Netting README). Renderers stay stubs until J-F3.
- **Distill libraries:** any Shared folder can be a library; Distill stores nothing outside its files and `.distill/`.

### 2.6 AI service router

Decided *(Grant 2026-12-12)*: Netting core does all AI processing for every app. The service is configurable per user. Offline (no Netting host), apps show no AI actions unless they are connected to Claude.

- **One entry point:** every app sends `{ action, input, stream }` (README Draft `POST /v1/ai/run`). The router adds the user's configured service, its limits and a request id, then streams text back.
- **Configured service** per user: `{ kind, model, endpoint?, credentialRef }`. Which kinds are allowed is **N10**. Today's docs name Claude, ChatGPT or a local model.
- **Actions** (from the app specs): `frag.ask`, `distill.summarize`, `distill.extract-actions`, `distill.condense-frag`, `distill.suggest-title-tags`, `distill.selection`, `voice.extract-issues`, `voice.turn`. The `action` list needs approval (Netting README OPEN 8; **N26**).
- **Queue:** per user, [N] at a time (unified plan Q6 assumed 2).
- **Agent-hosted workloads** *(Grant: AI workload hosting on the Agent)*: the router can send an action to a PC that offers `ai-workload` with the model. Which PCs and models is **N10**. Draft: Run 2.
- **Logging:** request id, action, user, service, tokens, timing. Never prompt or response bodies (A).
- **Offline:** clients decide. With core unreachable and no direct Claude connection, AI actions are hidden. Frag's direct route is the Claude Code CLI (Frag D1); Distill's is the user's own Claude connection.

### 2.7 Voice

Decided *(Grant 2026-12-12)*: voice is built into core, self-hosted only, with Parakeet on the host. It is used to talk through open issues from Hoard. There is no ElevenLabs and no other provider until the stack is chosen.

- **Spec:** `VOICE.md` (draft v2) is the voice part of this brief, unchanged. Tasks V1–V9 are on this board.
- **Decided:** Parakeet TDT 0.6B v3 for speech-to-text. **Draft in VOICE.md:** Silero VAD, Kokoro-82M text-to-speech, Pipecat, WebRTC. Whether text-to-speech (and so Call mode) is in Run 1 is **N11**.
- **Transcription jobs** serve Distill T16 and Hoard audio notes.
- **Talk-through records** are saved as Frag sessions (§2.3, `voice` kind).

### 2.8 Burst schedule store

From Burst SPEC (Burst O1–O14 answered with defaults, 2026-12-12): core owns schedules, runs and logs. Burst only views them in its Run 1.

- **Objects:** `Device`, `Agent` (Burst's sense: an Iron agent or job, not the Netting Agent; naming is in §4), `Schedule`, `Run`, `RunEvent`, `OutputRef`, `Conflict`.
- **Occurrences** are expanded server-side (cron + RRULE + IANA tz), so Burst and Hoard agree.
- **Ingest:** `run-events`, idempotent on `(runId, seq)`. Sources: the Iron manifest `agents/schedule.yaml` plus a public-repo poller (O2 a); Claude Code hooks through the Netting Agent, for opted-in projects only (O3 c); systemd timers on the host; Frag session events. Shatter T6 already built a Claude Code hook path into Shatter's inbox (**C22**).
- **Conflict rules:** all 5 from Burst; 1 heavy run per device; 75% per Claude account window; business hours 9:00 AM – 9:00 PM Central (O7). The rules engine is Burst B09's shared module, used by core.
- **Retention:** 90 days of runs, 30 days of full logs; outputs stay in Jolt (O12).
- **Personal events:** Radicale CalDAV on the host, read-only in Burst Run 1 (O4 a).
- **Later:** Netting becomes the scheduler (O2 c); `.ics` feed (O5 b).

### 2.9 Remote connection management

Decided *(Grant 2026-12-12)*: VNC servers on each PC run only on request and are viewed through noVNC. The websockify bridge runs on core.

**VNC session lifecycle (Draft):**
1. A client (Shatter) asks core for a session to a device: `{ deviceId, mode: view-only | control }`.
2. Core asks that device's Agent to start its VNC server bound to the PC's tailnet address, with a one-time password (A).
3. Core starts a websockify bridge for that session only, on a per-session path, behind core's HTTPS with a single-use ticket.
4. The client opens noVNC on that path. View only is the default; Control is a deliberate switch (Shatter improvement 4).
5. On disconnect, or after [idle timeout] (N9), core stops the bridge and the Agent stops the VNC server.

- **Per-OS server:** UltraVNC on Windows was Shatter T8's pick, x11vnc in tests; Linux is **N9**.
- **Shatter today:** Shatter T8 built noVNC plus a VNC bridge in the Shatter host, and starts UltraVNC from a Grant-provided `ultravnc.ini` (**C11**).
- **Ports:** a registry of web ports on PCs (Shatter `PortConnection` with `protocol: web`). Ports marked "Show on phones" are proxied at `https://<port-id>.ports.[netting-host]/` with WebSockets (Hoard). Core probes each port every 15 s (A) (**C11**, **C23**).
- **App launch and window streaming** *(Grant: Agent job)*: Run 2 (Draft). The technology is **N8**.
- **3D on the host** *(Grant: parametric modeling plus mesh files only)*: which apps, and how they are reached, is **N12**.

## 3. API contracts per app

### 3.1 What every app already agrees on

All of the app specs that draft a Netting call already share these points, so this spec adopts them:

- JSON bodies, validated with zod on both sides.
- Tailnet only, with no request to any non-Netting host except the configured AI service (Hoard H1, Burst A12, Jolt).
- Optimistic concurrency on writes, with a version or etag; a stale write is refused, never merged silently.
- A server push channel for live updates, with resume after a reconnect.
- `Idempotency-Key` on every POST that creates something (Hoard; Burst's `(runId, seq)` is the same idea).
- 401 and 403 are never retried; network errors back off up to 60 s (Hoard, LOCAL-SHARED).
- Logs hold ids, never content.
- Contract first: Run 1 of each app builds against a fake; the real core implements the same contract later.

### 3.2 What they don't agree on (see §9)

Base path and port (C1). Whether PC apps call core or only the Agent (C2). Auth scheme (C3). HTTP or HTTPS (C4). File API shape and conflict status (C5). Event feed (C6). Clip owner and object (C7, C8). Where Frag and Shatter sessions live (C9, C10). VNC and port bridge location (C11). Conflict choices and trash (C12). Speech status path (C13).

**Notation below.** `{base}` is the unified base path once C1 is answered. Each row shows the call **as drafted in that app's spec**, unchanged, so nothing is picked. The core service and the conflicts are listed beside it. "Agent" means the PC's `127.0.0.1:[agent-port]`.

### 3.3 Shatter (proprietary; Run 1 built, Run 2 next)

Shatter Run 1 talks to its own host on port 3600 and makes no Netting call. Netting needs these from Shatter's next runs (from Shatter, Hoard and Jolt specs):

| Need | As drafted | Core service | Auth | Events | Conflicts |
| --- | --- | --- | --- | --- | --- |
| Sessions | Shatter host files `session.json`, `shortcuts.json`, `summaries/`, `clips/` | 2.3 session store, kind `shatter` | Device token (C3) | `session.changed` (A) | C10 |
| Nodes, mesh state | Tailscale CLI `status --json`, `up`, `down`; Headscale `--login-server [headscale-url]` (Run 2) | 2.2 registry | — | `device.online/offline` (Jolt) / `node.status` (Hoard) | C6 |
| Clipboard sidebar | Jolt `list({type:"pinned", sessionRef})`, `list({type:"clip", deviceId})` + Pull, via Agent | 2.4 | App token via Agent | `clip.*` | C7, C8 |
| Remote view | T8 noVNC + Shatter host bridge; UltraVNC | 2.9 VNC broker | Device token | `remote.session.*` (A) | C11 |
| Open port / mobile ports | T9 Open port; Hoard `POST /ports` with `showOnPhones` | 2.9 port registry | Device token | `port.added/status/removed` (Hoard) | C11, C23 |
| Claude Code summaries | T6 hook → `shatter` command → inbox | 2.8 run events and 2.3 | Agent | `run.*` | C22 |
| Frag panel | `packages/frag` Host API 1.0 (T8b) | 2.6 via Frag | — | — | C17 |

### 3.4 Collide (AGPLv3; Run 4b built)

| Need | As drafted | Core service | Auth | Events | Conflicts |
| --- | --- | --- | --- | --- | --- |
| AI | Collide SPEC "AI route": all AI through Netting core; hidden unless the PC is connected to Claude | 2.6 `{base}/ai/run` | Device or app token (C2) | Stream | C1, C2 |
| Recent | Jolt `list({sourceApp:"collide", limit:20})` + `subscribe` via Agent | 2.5 | App token | `item.*` | — |
| Save to Shared | Jolt `save` / `put` via Agent | 2.5 | App token | `item.changed` | C5 |
| .jolt markups | `@netting/jolt-format` | 2.5 versions | — | — | C12 |
| Server storage | T36 Server mode, port 3500, no network server yet | Moves to 2.5 (A) | Access password today | — | C3, C4 |
| Frag panel | `packages/frag` Host API (T8a) | via Frag | — | — | — |
| Open from Distill | Distill `POST /apps/open { app:"collide", path }` via Agent | Agent | App token | — | — |

### 3.5 Frag (AGPLv3; Run 1 built)

| Need | As drafted | Core service | Auth | Events | Conflicts |
| --- | --- | --- | --- | --- | --- |
| Health | `GET /v1/health` at Settings `nettingHost` | core | none (A) | — | C1 |
| Ask | `POST /v1/ai/run { action:"frag.ask", input:{prompt, images[]}, stream:true }` | 2.6 | Device or app token | Stream | C1, C2 |
| Shared threads | `packages/scope` host on 3700, `x-frag-key`, `/events thread-changed`, 500 ms poll | 2.3 kind `frag` | Access password today | `session.changed` (A) | C3, C4, C6, C9 |
| Sessions for phone and voice | Hoard `/frag/sessions*`; VOICE "Frag record" | 2.3 | Device token | `frag.note.added`, `frag.delta`, `frag.done`, `frag.session.updated` | C9 |
| Add photo | Jolt `pick({accept:["image/*"], ...})` via Agent | 2.5 | App token | — | — |
| Run events | Frag posts session start and end (Burst) | 2.8 | Agent | `run.*` | — |

### 3.6 Jolt (AGPLv3; Run 1 next)

Jolt's SPEC drafts the most complete Netting contract. It is reproduced here by reference, not copied: `../jolt/SPEC.md` "Netting core and Agent APIs Jolt needs".

| Need | As drafted | Core service | Auth | Events | Conflicts |
| --- | --- | --- | --- | --- | --- |
| Devices | `GET /v1/devices` | 2.2 | Device key | `device.online/offline` | C6 |
| Shared files | `GET /v1/fs/list|stat|file`, `PUT /v1/fs/file?path&ifVersion` (409), `POST /v1/fs/mkdir|move|copy|trash|restore`, `DELETE /v1/fs/trash/:id`, `GET /v1/fs/search`, `GET /v1/quota` | 2.5 | Device key | `fs.changed` | C5, C6 |
| Pins | `GET/POST /v1/pins`, `DELETE /v1/pins/:id`, `GET /v1/pins/:id/blob` | 2.4 | Device key | `pin.added/removed` | C8 |
| Peer pull | `POST /v1/peer/pull` | 2.4 | Device key | — | — |
| Agent API (loopback) | `/v1/apps/register`, `/v1/status`, `/v1/clips*`, `/v1/events`, `/v1/local/*`, `/v1/jolt/pick|save|put|list|open`, `/v1/settings/filter` | Agent | App token | `clip.captured/deleted`, `item.changed`, `core.status` | C2, C28 |
| Conflict window | `jolt.resolveConflict({path, mine, theirs, baseRev})` → `copy | merge | overwrite`, via Agent | Agent + 2.5 | App token | — | C12 |
| Enrolment | One-time code in Jolt Settings → device key | 2.1 | — | — | C3 |

### 3.7 Distill (AGPLv3; Run 1 after Jolt)

| Need | As drafted (base `https://[netting-host]:[netting-port]/v1`) | Core service | Auth | Events | Conflicts |
| --- | --- | --- | --- | --- | --- |
| Files | `GET /files?scope=shared&path=`, `GET /files/{path}` (+ `rev`), `PUT /files/{path}` with `If-Match` (409), `POST /files/move`, `DELETE /files/{path}` | 2.5 | Device token | — | C5 |
| Change feed | `GET /changes?paths=&since=<cursor>` (SSE) | 2.5 | Device token | `file.changed` (A) | C6 |
| Clips | `GET /jolt/clips?limit=50` | 2.4 | Device token | — | C2, C8 |
| Jolt on the PC | `jolt.pick`, `jolt.reveal`, `jolt.resolveConflict` via Agent | Agent | App token | — | C12 |
| Frag | `GET /frag/sessions`, `GET /frag/sessions/{id}` | 2.3 | Device token | — | C9 |
| Transcription | `GET /transcribe/status`, `POST /transcribe {path}`, `GET /jobs/{id}`; event `transcript.done` | 2.7 | Device token | `transcript.done` | C13 |
| AI | `POST /ai/run { action, noteId, selection?, input }` | 2.6 | Device token | Stream | — |
| Open in Collide | `POST /apps/open` via Agent | Agent | App token | — | — |

### 3.8 Burst (AGPLv3; Run 1 last in the queue)

| Need | As drafted (prefix `/api`, port `[burst-port]` / "[Netting core port]") | Core service | Auth | Events | Conflicts |
| --- | --- | --- | --- | --- | --- |
| Devices, agents | `GET /api/devices`, `GET /api/agents` | 2.2, 2.8 | Device token | — | C1, C20 |
| Schedules | `GET /api/schedules`, `/:id`; Run 2: `POST`, `PATCH`, pause, resume, `DELETE` | 2.8 | Device token | — | — |
| Occurrences | `GET /api/occurrences?from&to&agent&device` | 2.8 | Device token | — | — |
| Runs, logs | `GET /api/runs?...`, `/:id`, `/:id/log?tail=200` | 2.8 | Device token | — | — |
| Ingest | `POST /api/run-events` (idempotent on `(runId, seq)`) | 2.8 | Agent / poller | — | C22 |
| Live | `WS /api/live` topics `runs`, `devices`, `conflicts` | event feed | Device token | `runs`, `devices`, `conflicts` | C6 |
| Conflicts | `GET /api/conflicts?from&to` | 2.8 | Device token | — | — |
| Personal events | `/dav/` (Radicale proxied) | Radicale | CalDAV auth (A) | — | — |
| Outputs | Jolt API | 2.5 | — | — | — |

### 3.9 Hoard (licence OPEN-10 (A); Run 1 after Distill)

Hoard drafts its contract as `packages/netting-api` (OpenAPI 3.1 + zod) and says the other runs should review it rather than invent their own. Base `https://[netting-host]/api/v1`, `Authorization: Bearer <device token>`, cursors and ETag, `Idempotency-Key`, errors `{ code, message }`.

| Need | As drafted | Core service | Events | Conflicts |
| --- | --- | --- | --- | --- |
| Devices | `POST /devices/pair`, `GET /me`, `GET /devices`, `DELETE /devices/{id}` | 2.1 | — | C3 |
| Health | `GET /health` (version, uptime, disk free, relay, this device's path) | core | — | — |
| Computers | `GET /nodes`, `GET /nodes/{id}` | 2.2 | `node.status` | C6 |
| Events | `GET /events` (SSE, `Last-Event-ID`) | feed | `node.status`, `clip.added`, `clip.pinned`, `file.changed`, `frag.*`, `port.*` | C6 |
| Files | `GET /jolt/shared?path=&q=`, `GET /jolt/files/{id}` (Range), `/thumb`, `PUT /jolt/files/{id}` (`If-Match` etag; 412 → conflict copy), `POST /jolt/files` | 2.5 | `file.changed` | C5, C12 |
| Clips | `GET /jolt/clips?scope=shared`, `POST /jolt/clips` | 2.4 | `clip.*` | C8 |
| Frag | `GET /frag/sessions`, `/{id}`, `POST .../notes`, `POST .../messages` (streams `frag.delta`/`frag.done`) | 2.3, 2.6 | `frag.*` | C9 |
| Uploads | `POST /uploads`, `PUT /uploads/{id}/parts/{n}`, `POST /uploads/{id}/complete` | 2.5 | — | — |
| Ports | `GET /ports?mobile=true`, `POST /ports/{id}/open` (proxy cookie) | 2.9 | `port.*` | C11 |
| Voice | VOICE `/voice/sessions*`, WebRTC, captions data channel (V8 contract) | 2.7 | — | — |

### 3.10 Netting desktop app

The desktop app is a client of the same contract, with `admin` scope for the hub screens: devices, pairing, users (N13), services health, AI service, storage, remote sessions. It needs no endpoint of its own beyond `{base}/admin/*` for service health and settings (Draft).

### 3.11 Event names (as drafted, to unify after C6)

| Meaning | Jolt | Hoard | Distill | Burst | LOCAL-SHARED |
| --- | --- | --- | --- | --- | --- |
| Device came online or went offline | `device.online`, `device.offline` | `node.status` | — | topic `devices` | — |
| Shared file changed | `fs.changed` | `file.changed` | change feed entry | — | — |
| Pin added or removed | `pin.added`, `pin.removed` | `clip.pinned` | — | — | — |
| Clip captured | `clip.captured` (Agent) | `clip.added` | — | — | — |
| Frag thread changed | — | `frag.session.updated`, `frag.note.added` | — | — | `thread-changed` |
| AI stream | — | `frag.delta`, `frag.done` | stream body | — | — |
| Run changed | — | — | — | topic `runs` | — |
| Transcript done | — | — | `transcript.done` | — | — |

## 4. Data model

Core owns these objects. Schemas live in `packages/netting-api` (zod, exported as OpenAPI 3.1) (A, Hoard's choice). Where app specs define the same thing differently, both are noted.

```ts
User          { id, name, role: "admin" | "member", aiService: AiServiceConfig, quotaBytes?, createdAt }   // N13

Device        { id, userId, name, kind: "host" | "pc" | "phone" | "tablet" | "browser",
                os: "windows" | "linux" | "macos" | "ios" | "android",
                headscaleNodeId, tags: string[],                 // e.g. tag:pc, tag:phone (N24)
                online, lastSeen, path?: "direct" | "relayed",
                agentVersion?, capabilities: Capability[],
                scopes: Scope[], pairedAt, revokedAt? }
Capability    "vnc" | "window-stream" | "ai-workload" | "clip-capture" | "app-launch"
DeviceReport  { deviceId, at, cpuPct, ram: {used, total}, gpus: {name, utilPct, vramUsed, vramTotal}[],
                disks: {mount, used, total}[], appsRunning: {app, version, running}[] }   // N16 interval, retention
AuthorizedRoot{ deviceId, path, access: "read" | "read-write", label }                   // C28 vs Jolt J1
DeviceToken   { id, deviceId, scopes, createdAt, lastUsedAt, revokedAt? }                // value never stored in clear (A: hash)
AppToken      { id, deviceId, app: SourceApp, createdAt, revokedAt? }                    // issued by the Agent
PairingCode   { id, userId, expiresAt, usedAt?, kind: "pc" | "phone" }                    // single use, 10 min (Hoard A)

SourceApp     "shatter" | "collide" | "frag" | "jolt" | "distill" | "burst" | "hoard" | "netting"
              | "claude-app" | "chatgpt-app" | "claude-code" | "other-app"           // Jolt list + distill, burst, netting

Item          { id, scope: "local" | "shared", name, kind: "file" | "folder", mime, size, sha256,
                path, sourceDevice, sourceApp, createdAt, modifiedAt,
                version,                 // Jolt; Distill calls it rev, Hoard etag (C5)
                format: "jolt" | "plain", ownerApp?: "collide" | "frag",
                trashed, tags: string[], sessionRef? }                                // Jolt SPEC
ItemVersion   { itemId, version, sha256, size, savedAt, savedBy, reason: "update" | "overwrite" | "merge" }   // .jolt now; plain per N22
TrashEntry    { id, itemId, path, trashedAt, trashedBy, expiresAt? }                   // C12, N22
Upload        { id, path | folderId, size, sha256, parts, state }                      // Hoard

Clip          // three shapes today (C8):
              //  Shatter:  { id, sessionId, type, origin, content|fileRef, sourcePC, createdAt, scope: local|communal, pinnedBy, flagged }
              //  Jolt:     { id, deviceId, sourceApp, capturedAt, type, content?, blobRef?, preview, size, sha256,
              //              filter: { status: clean|masked|blocked, reason?, rule? } }
              //  Hoard:    { id, type, origin, sourcePC, createdAt, pinned, masked, preview }
PinnedClip    { id, clipId, type, content? | blobRef, sourceDevice, sourceApp, capturedAt,
                pinnedBy, pinnedAt, label?, sessionRef? }                              // Jolt SPEC; stored on core

SessionRecord { id, kind: "shatter" | "frag" | "voice", ownerApp, scope, ownerDevice,
                sharedId?, version, createdAt, modifiedAt, body }                        // 2.3; body per owner schema

AiServiceConfig { kind: [N10], model, endpoint?, credentialRef }                        // credential in the host secret store (N15)
AiRequest     { id, userId, deviceId, app, action, service, startedAt, endedAt, tokensIn?, tokensOut?, status }   // no bodies

VoiceSession, IssueEntry, Turn, PendingWrite, TranscribeJob                              // VOICE.md "Data model", unchanged

BurstAgent, Schedule, Run, RunEvent, OutputRef, Conflict, Event                          // Burst SPEC "Data model", unchanged
                                                                                         // "Agent" is renamed BurstAgent here only,
                                                                                         // to avoid a clash with the Netting Agent (A)

RemoteSession { id, deviceId, requestedBy: deviceId, protocol: "vnc", mode: "view-only" | "control",
                state: "starting" | "live" | "ended" | "failed", bridgePath, ticketExpiresAt,
                startedAt, endedAt?, endReason?: "user" | "idle" | "revoked" | "error" }
Port          { id, label, project, deviceId, port, scheme: "http" | "https", path,
                protocol: "vnc" | "web" | "custom", showOnPhones, createdBy: "shatter" | "hoard" | "cli",
                status: "up" | "down" | "unknown", lastChecked, proxyUrl? }              // Shatter PortConnection + Hoard MobilePort (C23)

FeedEvent     { id (monotonic), type, at, userId, scope?, subject: { kind, id }, payload }   // C6 decides names and transport
```

**Rules**

- Times are stored in UTC and shown in the viewer's zone (America/Chicago for Grant, Burst O6).
- Every id that crosses PCs is unique across PCs (LOCAL-SHARED §2).
- Settings are always Local and never Shared (LOCAL-SHARED §3; Frag D16).
- Every write is all-or-nothing: a temp file, then a rename (LOCAL-SHARED §2).

## 5. Netting desktop app screens

Decided *(Grant 2026-12-12)*: a copy of the Shatter design, with a Windows-style lower taskbar for the applications and the upper tab bar kept for each app's own tabs. React (the same as Collide), not Next.js.

`Draft (not yet approved by Grant):` one window. The upper tab bar holds the **active app's** tabs (Shatter's session tabs, Jolt's folder tabs, Distill's note tabs). The viewing area shows the active app with its own left and right sidebars. The lower taskbar switches apps. The prototype (`desktop/`) instead uses floating windows with title bars; that difference is **C15**. Whether the shell is Electron or the browser build served by core is **N19**.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ [app mark] Tabs of the ACTIVE app:  Conveyor HMI ×  Server PC ×  +       ● Host  ⚙    │  ← upper tab bar (Shatter header)
├──────────────┬─────────────────────────────────────────────────────┬───────────────────┤
│ App's left   │                                                     │ App's right       │
│ sidebar      │          Active app's viewing area                   │ sidebar           │
│ (as in that  │          (Shatter: live view; Jolt: files;           │ (Shatter: Clip-   │
│ app's spec)  │           Distill: editor; Burst: week grid …)       │ board, Copies,    │
│              │                                                     │ Frag)             │
├──────────────┴─────────────────────────────────────────────────────┴───────────────────┤
│ App status bar (the active app's own)                                                  │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ [NETTING] [N][S][C][F][J][D][B]  …                  [netting-host · tailnet] [pc-1] 12:41│  ← lower taskbar
│           ▔▔▔    ▔▔▔ ▔▔▔ (open marks; the active app has a long bar)          Sat Dec 12 │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

| # | Screen | What it shows | Source |
| --- | --- | --- | --- |
| D1 | Desktop (taskbar + active app) | Above. Taskbar: NETTING launcher button; one tile per app with the app's icon on its ground; a short bar under open apps, a long bar under the active one; right side: host and tailnet status, this PC's name, clock and date | Distill canvas "Netting OS taskbar"; Shatter canvas board 5 |
| D2 | Launcher | NETTING opens it: search apps and screens, recent items, tile or close all, sign out | `desktop/README.md` launcher |
| D3 | Netting hub (the Netting app itself) | Tabs: **Devices** (online, path, figures, authorized folders, capabilities, revoke), **Services** (core, Headscale, DERP, speech, CalDAV, CA, fail2ban, disk: green/amber/red), **Storage** (used / about 2 TB, quota), **AI** (the user's service, test, queue), **Remote** (live VNC sessions, end), **Users** (N13) | Draft |
| D4 | Add device | Choose PC or phone → pairing code (and, for phones, the Headscale pre-auth QR and the CA profile) → waits for the device → name it | Hoard S0; Jolt enrolment |
| D5 | First-run setup (host) | Runs once on the host: admin user, host name, CA, Headscale, storage volume, AI service, speech models download, fail2ban; ends on D4 | §7.1; N6 |
| D6 | Host unreachable | Taskbar tray turns amber or red; apps follow their own offline rules (Jolt J2, Distill O5, Frag "waiting for host"); AI actions hidden unless the PC is connected to Claude | AI rule |
| D7 | Conflict window | Jolt's window, shown over any app | Jolt; C12 |
| D8 | Settings | This PC: Agent status, clip capture on/off, denylist (Jolt T9), authorized folders, VNC on request allowed, AI workloads offered; appearance | Draft |

- **Taskbar order:** the icon tokens rev 3 order is Netting, Shatter, Collide, Frag, Jolt, Distill. Burst and Hoard are not in that list (**C16**, **N20**).
- **Icons:** the coloured icon goes outside the app (window, taskbar tile, installer); inside the app, the mark is drawn in `currentColor` (icon rules, 2026-12-10). The Netting icon is black ink `#0B0B0A`, draft.
- **Design tokens:** Collide's `design-system/`, read-only, like Shatter, Jolt and Burst. Theme Aura Lichen (A, the same as Shatter and Jolt).

## 6. Security model

**Exposure**

- Core binds only to the host's tailnet address and to loopback (LOCAL-SHARED §5 rule, applied to core). It never binds `0.0.0.0` or `::`. It answers only requests whose Host header is its own name, else 421.
- Headscale and its DERP relay are the only things that may face the internet, and only if N5 says so. fail2ban guards 443 *(Grant)*. If core and Headscale share 443, a reverse proxy routes by hostname (N5).
- Headscale ACL (Draft, N24): `tag:pc` may reach the host and other PCs' VNC ports only during a RemoteSession (A); `tag:phone` may reach `[netting-host]:443` only (Hoard); `tag:host` may reach Agents' `ai-workload` ports.
- HTTPS everywhere on the tailnet with the private CA (Hoard, Distill, Burst, VOICE). The plain-HTTP app hosts (3500, 3600, 3700) are **C4**.

**Secrets**

- Where secrets live: device tokens in each device's OS credential store. App tokens in the Agent's store (Windows Credential Manager, A). AI service keys, the CA key and the Headscale API key in the host secret store (**N15**). VNC one-time passwords exist only in memory for one session.
- Never stored in plain text: passwords (scrypt hash only, LOCAL-SHARED §5), tokens (hash only, A).
- Never in: the repository (public), logs, settings files, Shared, events, URLs or query strings.

**Clip filter** (Jolt SPEC "Security", unchanged)

- Never captured: clips Windows marks private, clips from denylisted apps, and Netting's own secrets.
- Masked or blocked clips keep only a stub on the Agent, can never be pinned, pulled, listed or saved, and never reach core.
- `@netting/clip-filter` rules and synthetic fixtures (Jolt T5).

**What never syncs** (to core or to another device)

1. Settings (every app; LOCAL-SHARED §3).
2. Device keys, app tokens, Headscale pre-auth keys, the CA key, AI service keys, VNC passwords.
3. Masked or blocked clip content, and unpinned clip content (except one peer pull on request).
4. Local items, unless the user shares them (Jolt, Distill, Frag).
5. Picture data in a Frag "Text only" share (Frag D18).
6. Protected folders: `~/.ssh`, `%APPDATA%\Microsoft\Credentials`, the Agent's own data folder (Jolt).
7. Per-PC caches, queues and indexes (Distill `%APPDATA%/Distill/`, LOCAL-SHARED read cache).
8. Prompt and response bodies in AI logs; audio outside the host (VOICE).

**Abuse limits:** 5 wrong credentials from one address, then 1 s per try (LOCAL-SHARED §5); request bodies capped (6 MB outside uploads, LOCAL-SHARED §5) (A); uploads chunked.

**Licence boundaries:** apps under other licences call Netting through the Apache-2.0 SDK and API (`@netting/jolt-client`, `packages/netting-client` (A)), so proprietary Shatter never links AGPL code. Shatter's existing AGPL parts are **C17**.

## 7. Install and setup

### 7.1 Host (Linux)

`Draft (not yet approved by Grant):` the steps; the distro and packaging are **N4**, first-run access is **N6**.

1. **Hardware.** A dedicated PC (the isolated setup) or a partly dedicated one *(Grant)*; a GPU for Parakeet (VOICE assumes a 16 GB card, C19); about 2 TB of storage *(Grant)*. A Linux VM under Windows is for testing only *(Grant)*.
2. **OS.** Install [distro] (N4). Turn on full-disk encryption (J6 relies on it; N14).
3. **Netting installer.** It installs and enables these services: `netting-core`, `headscale` (with embedded DERP), `netting-speech`, `fail2ban` (with the 443 jail), `radicale` (if Burst O4 = a), and the private CA. websockify is started by core on demand.
4. **First-run setup (D5).** Admin user; host name; generate the CA; Headscale server URL `[headscale-url]` and its public reachability (N5); storage volume and Shared root; AI service for the admin user (N10); download the speech models (weights are fetched at install, never stored in the repo, VOICE).
5. **Join the host to its own tailnet** as `tag:host`.
6. **Check.** The hub's Services tab shows every service green (NA1). Reboot and check again.

### 7.2 Each PC (Agent)

1. Download the Agent installer from the host (over the LAN at first setup, then the tailnet; N6). Windows: offline installer by the resedit route (no Wine), as Shatter T11. Linux: [package] (N4).
2. The installer installs the Tailscale client if missing and signs in to Headscale with `--login-server [headscale-url]` and a single-use pre-auth key from D4 (Shatter Run 2 field; Hoard OPEN-5).
3. **Enrol** with the one-time pairing code from D4 (Jolt T9). The Agent gets its device token and stores it in the OS credential store.
4. **Choose** the authorized drives and folders (C28), whether clip capture is on, whether VNC on request is allowed, and whether this PC offers AI workloads (Run 2).
5. **Apps register** with the Agent on first run and get app tokens (Jolt T8).
6. **Check.** The device is online in D3 within 5 s, with its figures (NA3).

### 7.3 Phone and iPad (Hoard)

Hoard S0, unchanged: Tailscale app signed in to Headscale (QR pre-auth key) → install and trust the Netting CA → scan the Hoard pairing code → name the phone.

### 7.4 Desktop browser

Any PC on the tailnet opens `https://[netting-host]/` (with the CA trusted) and signs in with a pairing code. It gets the `browser` device kind and no Agent features (A).

## 8. Test plan

Same loop as Collide, Shatter and Frag: Lydia writes the acceptance tests first, Hrongar builds, Farengar reviews, Lydia retests. Windows, GPU and real-network pieces sit behind adapters with fakes; they also go in `TESTER-NOTES.md`.

| Layer | What | Where it runs |
| --- | --- | --- |
| Unit | Each core service with fakes (Headscale API, OS metrics, VNC server, websockify, AI service, speech models); clip filter; occurrence expansion; conflict rules | Cloud (Vitest; pytest for the speech service) |
| Contract | `packages/netting-api` schemas; every app's recorded fake calls replayed against real core (NA9); event names and resume | Cloud |
| Integration | Core + Headscale (binary from its GitHub release, A) + 3 Agents on one machine on different ports and data folders, as Shatter's "3 PCs" | Cloud |
| e2e | Desktop app (Playwright); pairing; three-instance Shared sync and conflicts; pins and peer pull; VNC via x11vnc through websockify (as Shatter T8); revoke | Cloud |
| Security | Bind addresses; Host header 421; 401 never retried; brute-force delay; body caps; egress allowlist (NA12); never-sync list §6 (each item has a test); secrets scan of repo, logs, settings and events (NA14); fail2ban jail filter matches synthetic log lines | Cloud |
| Voice | `VOICE.md` V1–V9 checks with a scripted client | Cloud with fake models; host for real models |
| Perf | Event latency (feed ≤ 1 s, Shared ≤ 5 s, pins ≤ 2 s); 5,000 files listed; Burst A11 against real core | Cloud |
| Host checks | Install, reboot, GPU, DERP from cellular, fail2ban ban and unban, disk-full behaviour | Grant, real host |
| Windows checks | Agent install, Credential Manager, clipboard private flags, UltraVNC on request, metrics, uninstall | Grant, Windows PCs |
| Linux PC checks | Agent install, clipboard (X11 and Wayland, N18), VNC server (N9) | Grant |

Rules: no real keys, tailnet names, device names or customer data in fixtures (the repo is public). Tests never call a real AI service; they use a fake. Model weights are downloaded only in host checks.

## 9. OPEN decisions (for Grant, before tickets are cut)

### 9a. Conflicts between the app handoffs, or with this brief

Each conflict is listed, not resolved.

| # | Conflict | Side A | Side B (and C) |
| --- | --- | --- | --- |
| C1 | Base path and port | `/v1` on `[core-port]` / `[netting-port]` (Jolt, Distill, Frag, VOICE, Netting README) | `/api/v1` on 443 (Hoard); `/api` on `[burst-port]` (Burst) |
| C2 | Who PC apps call | Only the PC's Agent over loopback; apps never call core directly (Jolt) | Apps call core directly with a device token or a Settings host (Distill, Frag, Burst); Grant: the Agent does "registration/auth" |
| C3 | Auth scheme | Per-app access password, scrypt hash, `x-<app>-key` header (LOCAL-SHARED, Frag, Shatter, Collide Server mode) | Agent enrolment code → device key (Jolt); pairing code → scoped bearer device token (Hoard); access code → device token (unified plan) |
| C4 | Transport | Plain HTTP on 3500, 3600, 3700 (Collide, Shatter, LOCAL-SHARED `http://<host>:<port>`) | HTTPS with the private CA (Hoard, Distill, Burst, VOICE); fail2ban on 443 |
| C5 | Shared file API | Path-addressed `/fs/*`, `ifVersion`, 409 → conflict window (Jolt) | `/files/{path}`, `If-Match: rev`, 409 → conflict window (Distill); id-addressed `/jolt/files/{id}`, `If-Match: etag`, **412 → automatic conflict copy** (Hoard) |
| C6 | Event feed | SSE `/events` with `fs.changed`, `pin.*`, `device.*` (Jolt) | SSE `/events` with `Last-Event-ID`, `file.changed`, `node.status`, `clip.*`, `frag.*`, `port.*` (Hoard); SSE `/changes?since=cursor` (Distill); `WS /api/live` topics (Burst); 500 ms polling + `/events thread-changed` (LOCAL-SHARED) |
| C7 | Clipboard owner now | Shatter Run 1 captures, filters and stores communal clips on its host (3600) until its next run (J11) | Jolt owns history; the Agent captures and filters; core stores pins (Grant 2026-12-11) |
| C8 | Clip object | Shatter `Clip` (scope `local` / `communal`, `pinnedBy`, `flagged`) | Jolt `Clip` / `PinnedClip` (`deviceId`, `filter.status`); Hoard `Clip` (`pinned`, `masked`) |
| C9 | Where Shared Frag sessions live | Frag's own host on 3700 with `packages/scope` (Frag Run 1) | Core, so Hoard can add notes and Ask (Hoard) and voice can save talk-throughs (VOICE) |
| C10 | Where Shatter sessions live | Shatter host `%USERPROFILE%\Shatter\sessions\` on a Windows PC (Shatter D19) | Netting core session store on the Linux host (this brief, Draft) |
| C11 | VNC and port bridge | Shatter T8: noVNC + a bridge in the Shatter host, UltraVNC from an `.ini`; T9 Open port through the Shatter host | Grant: VNC on request, websockify on core; Hoard: port proxy `*.ports.[netting-host]` on core |
| C12 | Conflict choices and trash | Jolt window: Save as a copy / Merge / Overwrite (overwritten version to Trash) | .jolt: Update / Merge (replaced version to history) (Netting OPEN 3); Hoard: automatic conflict copy on 412; Distill: overwritten version to `.distill/trash/` (30 days, A) |
| C13 | Speech status path | `GET /speech/status` (VOICE) | `GET /transcribe/status` (Distill) |
| C14 | Admin surface name | "Netting dashboard" holds pairing, users, VPN and AI settings (Hoard) | The Netting desktop app (Grant 2026-12-12); "Netting core" vs "Netting OS" (Netting README OPEN 1) |
| C15 | Desktop layout | Grant: Shatter design, one window, lower taskbar, upper tab bar per app | The prototype `desktop/`: floating windows with title bars and a launcher |
| C16 | App order | Icon tokens rev 3: Netting, Shatter, Collide, Frag, Jolt, Distill | Burst and Hoard not in it; `desktop/os/apps.js` "core" group stops at Jolt |
| C17 | Licences | Grant: core, Collide, Frag, Jolt AGPL; Agent/SDK/API Apache; Shatter, DEAI proprietary | Shatter is built from the AGPL Collide shell and mounts AGPL `packages/frag` (Frag T8b); Burst says AGPL; Distill AGPL (A); Hoard AGPL (A, OPEN-10); `packages/scope`, `netting-api`, `netting-client` not set; the desktop app copies the proprietary Shatter design |
| C18 | Users | Grant: AI service configurable per user | One user in Distill, Jolt ("multiple users" later) and the unified plan |
| C19 | Host GPU and machine | VOICE: the host GPU is a 16 GB RTX A4000 | Grant: a dedicated or partly dedicated Linux PC (which machine not named) |
| C20 | Core port in Burst | `[burst-port]` (Burst HANDOFF O11) | "[Netting core port]" (Burst SPEC) |
| C21 | Agent API spelling | Jolt Agent `/v1/jolt/pick` etc. | Distill `jolt.pick({ types })`, `jolt.reveal`, `POST /apps/open` |
| C22 | Claude Code session hook | Shatter T6: hook → `shatter` command → Shatter inbox (summaries) | Burst: hook → Netting Agent → `POST /api/run-events` |
| C23 | Port object | Shatter `PortConnection` on the Shatter host | Hoard `MobilePort` on core (`showOnPhones`, `proxyUrl`) |
| C24 | Offline AI route | Frag: direct Claude through the Claude Code CLI on the PC | Distill: the user's own Claude connection in Settings (the same request shape as core) |
| C25 | Where `@netting/jolt-format` lives | `products/jolt/format/` (Jolt A) | Netting core's folder (Netting README OPEN 5) |
| C26 | Agent vs app capture | Shatter T5 reads the clipboard in the Shatter app | The Agent captures for Jolt (Grant) |
| C27 | Run 1 targets | Jolt Run 1 is Windows only (J12) | Grant: the Agent targets Windows and Linux first |
| C28 | Local scope on a PC | Jolt J1: Local = the whole PC minus protected folders | Grant: the Agent serves "authorized drives/folders" |

### 9b. Other open decisions

| # | Decision | Notes |
| --- | --- | --- |
| N1 | Run 1 size: one run (about 25 tasks with V1–V9), or Run 1a (core + Agent) and 1b (voice)? Must vs stretch on the Draft board | `HANDOFF.md` board |
| N2 | Write `packages/netting-api` as a contract-only task **before Jolt Run 1**, so every fake shares one contract? | Changes the queue order |
| N3 | Core runtime and database: Node 22 + TypeScript (A), and which DB (SQLite, Postgres, other)? | §1 |
| N4 | Host Linux distro and packaging (packages + systemd, or containers); Linux Agent package format | §7 |
| N5 | Public reachability for Headscale and DERP: hostname, DNS, router ports (443/TCP, 3478/UDP), and whether core and Headscale share 443 behind a proxy | §6 |
| N6 | First-run access: how setup is reached before the tailnet exists (host console, LAN-only page, other) | §7.1 |
| N7 | Private CA: built into core or a separate CA service; certificate lifetimes; does the Agent installer trust the CA on PCs? | §6 |
| N8 | Window streaming technology for "app launch and window streaming", and is it Run 1 or later? | §2.9 |
| N9 | VNC server per OS (Windows: UltraVNC as Shatter T8? Linux: which?), idle timeout, who may request Control | §2.9 |
| N10 | AI router: which service kinds are allowed; per-user setting UI; Agent-hosted models (which PCs, which models, Run 1 or 2); photos and files sent to a cloud service (Hoard OPEN-15) | §2.6 |
| N11 | Voice in Run 1: STT only (Parakeet, decided), or also the Draft picks Kokoro TTS, Silero VAD and Pipecat (needed for Call mode)? | §2.7, VOICE |
| N12 | 3D on the host: which parametric and mesh apps, how they are reached (VNC on the host, web viewer), and the GPU budget next to Parakeet | §2.9 |
| N13 | Users in Run 1: one admin, or several users with roles? Quotas per user? | §2.1 |
| N14 | Storage: which disk and filesystem for the 2 TB, disk encryption method, Shared root path | §2.5 |
| N15 | Host secret store (systemd credentials, TPM, encrypted file, other) | §6 |
| N16 | Agent report interval and history retention; GPU vendors supported for metrics | §2.2 |
| N17 | Agent local port `[agent-port]` and core port `[core-port]` values | C1, C20 |
| N18 | Linux clip capture scope (X11, Wayland) and the Linux private-clip rule | §6 |
| N19 | Desktop app shell: Electron (like Collide) or the browser build served by core, or both from one React app; its licence | §5, C17 |
| N20 | Which apps go on the taskbar and in what order (Burst? Hoard is mobile) | §5, C16 |
| N21 | Session store: approve kinds `shatter`, `frag`, `voice`; retention per kind | §2.3 |
| N22 | Version history for plain files, number of versions, Trash retention on core | §2.5, Netting OPEN 4 |
| N23 | When backups come in (before the first outside user or hardware sale?) | Deferred by Grant |
| N24 | Headscale ACL tags and rules | §6 |
| N25 | Peer relays: when, and on which device | §1 |
| N26 | Netting README OPEN 1–8 (name; talk-through as .jolt; conflict choices; version scope; `jolt-client` location; shared-package licences; offline exports; AI endpoint and `action` list) | `README.md` |

### 9c. Out of scope (Run 1, Draft)

Window streaming, Agent AI workloads, peer relays, backups, macOS Agent, multi-tenant enterprise, per-file encryption, Netting as the scheduler, CalDAV editing, notifications, 3D apps on the host, Netting hardware image.
