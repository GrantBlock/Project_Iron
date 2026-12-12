# Hoard — Feature Spec (Run 1)

2026-12-11 · Planner (Claude) with Grant. **Draft (not yet approved by Grant).** Grant's answers are marked **[stated]**. (A) marks an assumption the run uses until Grant answers; open items are in the OPEN table at the end. Placeholders: server `[netting-host]`, computers `[pc-1]`, `[pc-2]`, `[pc-3]`, phone `[phone-1]`.

**Supersedes** the stub `products/hoard/README.md` on `shatter/run`, which says "Shatter (formerly Netting)". Per Grant 2026-12-11: **Netting** is the server and **Shatter** is remote desktop and app sessions. Hoard talks to **Netting**.

## Goal

Hoard is the phone app for a person's own Netting server **[stated]**. It **behaves like the designengineering.ai mobile app** **[stated 2026-12-11]**: the same shell, a responsive web app, and a composer you type into from the home screen. It does four things:

1. **Jolt:** browse and open Jolt Shared and the Shared clipboard; upload photos to Jolt for marking up in Collide on the desktop; view and edit Markdown files **[stated]**.
2. **Frag sessions:** add notes and photos to a specific Frag session, and talk through the session with Frag **[stated]**.
3. **Mobile ports:** open the custom ports of AI projects Grant is building and test them on a phone. The same ports work in Shatter **[stated]**.
4. **Status:** which computers are online, and whether Netting is healthy **[stated: OPEN-4]**.

All traffic goes between the phone and your own server over your own tailnet. No Google, Apple or Microsoft account, cloud, analytics or CDN is involved in Hoard's own traffic **[stated: audience]**.

### What Hoard is not **[stated 2026-12-11]**

- **Not Shatter:** no remote desktop, no VNC, no session control. Mobile ports are the only Shatter overlap.
- **Not Collide [stated]:** no callouts or image markup on the phone. To mark up, save the photo or `.md` file to Jolt, then open it in Collide on the desktop. Markdown editing on the phone is plain text with a preview.
- **Not a sync client or server console:** no mirroring of Shared onto the phone. User, VPN and AI settings stay in the Netting dashboard.

### Run 1 scope

| Must | Stretch | Later |
| --- | --- | --- |
| Pairing and connection states · Home (computer and server status, quick note) · Jolt (Shared files and clipboard, photo upload, Markdown view and edit) · Frag sessions (notes, photos, chat) · Mobile ports (list, open full screen, health) | Send a text clip from the phone | Share-sheet target · automatic photo backup · notifications · tablet layout |

## Success criteria (Run 1)

1. A new phone is paired from the Netting dashboard in 6 steps or fewer, including trusting the CA (H3).
2. Home shows each computer's online or offline state and catches up within 5 s of a change while the app is open (H4).
3. Any file in Jolt Shared opens on the phone in 2 taps or fewer. Images, PDF, Markdown and text preview in the app (H5).
4. A photo uploaded to Jolt from the phone shows in Collide's Recent on a PC within 10 s and opens there for markup (H5).
5. A `.md` file edited on the phone and saved is the new version on a PC within 5 s. If it changed on the PC in the meantime, neither edit is lost (H8).
6. A note or photo added on the phone to a Frag session shows in that session on a computer within 5 s, labelled "from [phone-1]". A message sent in the session gets Frag's answer streamed on the phone (H6).
7. A mobile port marked "Show on phones" in Shatter shows in Hoard within 5 s and opens full screen. The same URL loads in Shatter's viewing area (H7).
8. With the server unreachable, Hoard opens in under 2 s on cached data labelled "as of [time]". Notes, uploads and saves made offline send once on reconnect, with no duplicates (H2).
9. Hoard's own traffic goes only to the Netting origin and its port subdomains (H1 network test).
10. Revoking the phone in the dashboard makes Hoard wipe its cache and return to pairing on the next request (H3).

## Features

| Feature | Run 1 version | Hard parts | Run 1 |
| --- | --- | --- | --- |
| **Jolt: Shared files** | Folder browser, search in folder, preview (image, PDF, Markdown, text), download, share out to other phone apps. No rename, move or delete in Run 1 (A) | PDFs in a phone browser; large files on mobile data; the phone only sees Shared, since Local means local to a PC (A) | Must |
| **Jolt: photo upload for Collide [stated]** | Camera or library → upload to a Shared folder (default `Shared/Hoard/Photos/YYYY-MM/` (A), or pick a folder) → shows in Collide's Recent on the PCs for markup | Resumable upload on mobile data; HEIC from iPhone (A: kept as uploaded, plus a JPEG copy only if Collide can't open HEIC; logged for the Collide team); location metadata (OPEN-9) | Must |
| **Jolt: Markdown view and edit [stated]** | Open `.md` → rendered preview; Edit → plain-text editor with a small toolbar (heading, bold, list, checkbox, link) → Save. New `.md` file in a folder. **No callouts [stated]**: callouts are added later in Collide on the desktop | Two people (or two devices) editing the same file: save uses the file's version; if it changed, Hoard keeps both (saves "name (phone conflict).md") and says so; offline edits queue with the version they started from | Must |
| **Jolt: Shared clipboard** | Pinned and recent clips, tagged by source PC and app; tap to copy to the phone. Masked clips never show their content | Browser clipboard rules (writing is fine; reading needs a tap) | Must (view and copy); sending a clip is Stretch |
| **Frag sessions: notes, photos, chat [stated]** | Session list → open a session: its thread (messages, Take shot captures, summary) newest at the bottom, like Shatter's sidebar. The composer has two modes: **Note** (saved to the session, no AI call) and **Ask** (a message to Frag; the answer streams back). Add photo works in both | Frag must store phone notes and answer phone messages on the server, using the server's configured AI **[stated]** (a Frag change, logged for the Frag team). A photo sent with Ask reaches that AI, which may be a cloud service (OPEN-15). Streaming over flaky mobile data | Must |
| **Mobile ports** | List the ports marked "Show on phones" in Shatter, with project, computer and a health dot; open one **full screen in Hoard [stated]** with a thin back bar (label, reload, Open in browser as a fallback). **Created in Shatter only [stated]** | One port registry shared with Shatter (a Shatter change, logged for the Shatter team); proxying through Netting so the phone never reaches PC ports directly; WebSockets for dev servers' live reload; apps that refuse to be framed (they get the Open in browser fallback) | Must |
| **Computer and server status** | Computers: online, last seen, direct or relayed, apps running. Netting: health, version, disk free, relay | Needs a Netting Agent heartbeat per PC on top of VPN presence (A) | Must |

## UI

The shell is the **designengineering.ai mobile shell** **[stated]** (`GrantBlock/designengineering-ai`, `Builder v0.1/design/`: P02 chat start mobile; MobileHeader, MobileComposer, TabBar, ActionCard). It's dark graphite with one light island (the composer) and a single accent: Hoard's antique gold `#9A7420` replaces Steel Blue.

```
┌───────────────────────────────┐
│ [mark] HOARD          ● [G]  │  ← MobileHeader: mark, name, status dot, avatar → Settings
├───────────────────────────────┤
│ WHAT ARE WE TESTING TODAY?    │
│ ┌─────────────┐ ┌───────────┐ │
│ │ Ask Frag    │ │ Photo to  │ │  ← ActionCards
│ │ about a     │ │ Jolt      │ │
│ │ session     │ └───────────┘ │
│ └─────────────┘ ┌───────────┐ │
│                 │ Open a    │ │
│                 │ port      │ │
│                 └───────────┘ │
│ COMPUTERS   pc-1 ● pc-2 ● …   │
│ RECENT IN SHARED              │
│ ⚠ Offline · as of 14:02      │  ← only when unreachable
│ ╭───────────────────────────╮ │
│ │ Ask [session] …  📷   [→] │ │  ← MobileComposer (light island), Ask/Note
│ ╰───────────────────────────╯ │
├───────┬───────┬───────┬───────┤
│ Home  │ Jolt  │ Frag  │ Ports │  ← TabBar: four equal tabs
└───────┴───────┴───────┴───────┘
```

### Screens and navigation

| # | Screen | Reached from | Contents |
| --- | --- | --- | --- |
| S0 | **Pair** | First launch, after revoke | 1. Tailscale app signed in to your Headscale (dashboard QR pre-auth key) · 2. Install and trust the Netting CA (Hoard checks it) · 3. Scan the Hoard pairing code · 4. Name this phone |
| S1 | **Home** | Tab 1 | Heading, ActionCards (Ask Frag about a session, Photo to Jolt, Open a port), Computers strip, Recent in Shared (5), composer for the last-used Frag session |
| S1a | Computer detail | Home → computer | Status, apps running, mobile ports on that computer |
| S2 | **Jolt** | Tab 2 | Segmented: **Files** (Shared browser, breadcrumb, search; Upload photo and New `.md` buttons) · **Clipboard** (Pinned, Recent) |
| S2a | File preview | Jolt → file | Image, PDF, Markdown, text; Download, Share out; on `.md`: Edit; on images: "Open in Collide on a PC" note (A) |
| S2b | Markdown editor | S2a → Edit, or New `.md` | Plain-text editor, small toolbar, Preview toggle, Save; conflict message if the file changed elsewhere |
| S2c | Upload | Upload photo | Camera or library, destination folder, queue with progress and retry |
| S3 | **Frag** | Tab 3 | Session list (title, last activity) → session thread (messages, captures, notes, summary), newest at the bottom; composer with **Ask** / **Note** switch and Add photo; answers stream in; New session is OPEN-18 |
| S4 | **Ports** | Tab 4 | Mobile ports grouped by project: label, computer, health dot; tap → S4a |
| S4a | Port view | Ports → port | Full screen in Hoard **[stated]** with a thin back bar (label, reload, Open in browser fallback) |
| S5 | Settings | Avatar | Server and device name, Forget this phone, cache size and Clear, photo metadata rule, theme, About and licenses |

Navigation (A): tabs keep their own stack; Back never leaves the app; the status dot is always visible; Forget this phone needs a confirm.

## Platform and stack

Grant 2026-12-11: Hoard doesn't have to use Collide's stack **[stated]**. The designengineering.ai mobile app is a responsive web app, with native apps Later (designengineering-ai `review-queue.md` RQ03).

| | **PWA** (responsive web app, installable) | **React Native (Expo)** | **Native** (Swift + Kotlin) |
| --- | --- | --- | --- |
| Matches the designengineering.ai mobile app | Yes: same kind of app, same shell components | Shell rebuilt in RN primitives | Rebuilt twice |
| Install | From the browser, from your own server; no store | App Store and Play, or sideloading | Same as RN |
| Fit for "off Google/Apple/Microsoft" | Best | Store accounts and review | Same |
| Camera and photo pick | Yes | Yes | Yes |
| Opening mobile ports full screen | Full-screen frame in the app; apps that refuse framing fall back to the browser | In-app WebView | Same |
| Share sheet, background upload, push | No share sheet on iOS; no background upload on iOS; no push (OPEN-7: none) | Yes | Yes |
| Private CA (OPEN-6) | Must be trusted by the phone's OS and browser | Can pin the CA in the app | Same |
| Cloud testing by agents | Full (Playwright at phone viewports) | Partial | Low |

**Decided [stated 2026-12-11, OPEN-1]: PWA**, like the designengineering.ai mobile app. Vite + React + TypeScript (React like the rest **[stated]**), served by Netting at `https://[netting-host]/hoard/`. The data layer goes in `packages/netting-client` (no DOM), so a native shell could reuse it later.

## Connection model

**1. Tailnet (network layer)**

- The phone runs the official **Tailscale app pointed at the self-hosted Headscale** **[stated: Headscale]**. (A: the iOS and Android apps accept a custom server; Grant checks on his phones.) Hoard doesn't embed a VPN.
- **Join [stated 2026-12-11, OPEN-5]:** the dashboard's "Add phone" shows a QR code with a **single-use, short-lived Headscale pre-auth key** tagged `tag:phone`.
- **ACL (Draft):** `tag:phone` may reach `[netting-host]:443` only. Mobile ports go through Netting's proxy (part 3), never straight to a PC.
- **Relay:** the host's DERP relay when no direct path exists **[stated]**; Home shows "relayed".

**2. App auth and HTTPS**

- The same dashboard screen shows a **pairing code** (single use, 10 min (A)). `POST /api/v1/devices/pair` returns a **device token** with scopes (`status`, `jolt:read`, `jolt:write`, `frag`, `ports`), revocable per device in the dashboard. It's never put in URLs, logs, Shared or notes.
- **HTTPS [stated 2026-12-11, OPEN-6]: private CA on each phone.** Netting runs its own CA and signs `[netting-host]` and the wildcard `*.ports.[netting-host]` (A). Pairing includes installing and trusting the CA profile (iOS: install, then turn on full trust; Android: user CA (A)). Hoard checks trust before pairing and shows how to fix it. The CA's private key stays on the server.
- **fail2ban on 443 [stated]:** Hoard never auto-retries a 401 or 403. Network errors back off exponentially with jitter (1 s → 60 s cap), and SSE reconnects follow the same backoff. (A: the jail counts auth failures only; logged for the Netting run.)

**3. Mobile ports through Netting (Draft)**

- A port is registered once on Netting, **by Shatter only in Run 1 [stated]**: Shatter's Open port gets a new "Show on phones" toggle (and the `shatter` command an option for it). Netting proxies it at `https://<port-id>.ports.[netting-host]/`, with WebSockets passed through. The app under test gets its own origin, so absolute paths and live reload work.
- Hoard and Shatter open the **same URL**. Shatter's PCs are on the tailnet and use the proxy too, so a port behaves the same in both.
- Access to the proxy needs a short-lived per-device cookie that Netting issues when Hoard opens the port (`POST /ports/{id}/open`). The app under test never sees Hoard's device token.
- Health: Netting probes each port every 15 s (A) and pushes `port.status`.

**4. States shown**

| State | Detected by | UI |
| --- | --- | --- |
| Online | `/health` ok, SSE open | Gold dot |
| Relayed | `/health` reports a DERP path for this device (A) | Amber dot, "relayed" on Home |
| No tailnet | Netting unreachable; the Tailscale app is probably off (A: a PWA can't check the VPN directly) | "Open Tailscale and connect" |
| Server down | Tailnet up, but `/health` fails | "Netting not answering · as of [time]" |
| CA not trusted | TLS error on first contact | Pairing step 2 instructions |
| Revoked | 401 on a stored token | Wipe cache and token → S0 |

**5. Offline**

- **Cache (read):** status, folder listings visited, clips, Frag threads and port list, plus thumbnails, all stamped "as of". File bodies are cached once opened, up to 100 MB LRU (A, OPEN-13).
- **Outbox (write):** Frag notes, photo uploads and Markdown saves, with an idempotency key each, sent in order on reconnect. Uploads are chunked and resumable, and nothing is removed from the phone until the server confirms. Ask needs the server: offline, Ask is disabled and Note stays on. Ports can't open offline.
- **Conflicts:** notes and messages are append-only. A Markdown save carries the version it was edited from; if the server's copy changed, the save becomes `name (phone conflict).md` next to it and Hoard says so. Nothing is overwritten.

## Netting core APIs Hoard needs

**Decided [stated 2026-12-11, OPEN-3]:** contract first. Run 1 builds against a **fake Netting server** generated from the contract, and the real Netting core implements it later. The contract lives in `packages/netting-api` (OpenAPI 3.1 + zod). Hoard Run 1 doesn't touch the Shatter host (:3600). The Jolt brief (`products/jolt/`), Frag, Shatter and the Netting core run review this contract rather than invent their own. Per Jolt (Grant 2026-12-11), Jolt owns clipboard history and sync, the Netting Agent on each PC captures clips with the password/key filter, and Netting core stores pinned clips.

Base `https://[netting-host]/api/v1`. JSON. `Authorization: Bearer <device token>`. Lists use cursors and ETag. Every POST takes `Idempotency-Key`. Errors return `{ code, message }`.

| Area | Endpoint | Purpose | Run 1 |
| --- | --- | --- | --- |
| Devices | `POST /devices/pair` · `GET /me` · `GET /devices` · `DELETE /devices/{id}` | Pair, scopes, list, revoke | Must |
| Health | `GET /health` | Version, uptime, disk free, relay, this device's path | Must |
| Computers | `GET /nodes` · `GET /nodes/{id}` | Online, last seen, path, apps running (Netting Agent heartbeat) | Must |
| Events | `GET /events` (SSE, `Last-Event-ID`) | `node.status`, `clip.added`, `clip.pinned`, `file.changed`, `frag.note.added`, `frag.delta`, `frag.done`, `frag.session.updated`, `port.added`, `port.status`, `port.removed` | Must |
| Jolt files | `GET /jolt/shared?path=&q=` · `GET /jolt/files/{id}` (Range) · `GET /jolt/files/{id}/thumb?size=` | Browse, search, download, preview | Must |
| Jolt writes | `PUT /jolt/files/{id}` (text body, `If-Match: <etag>`; 412 → conflict copy) · `POST /jolt/files` (new file in a folder, or an upload id) | Save and create `.md`; place uploaded photos in Shared | Must |
| Jolt clips | `GET /jolt/clips?scope=shared` · `POST /jolt/clips` | List (masked by the server); sending is Stretch | Must / Stretch |
| Frag | `GET /frag/sessions` · `GET /frag/sessions/{id}` (thread, summary) · `POST /frag/sessions/{id}/notes` (Markdown + upload ids) · `POST /frag/sessions/{id}/messages` (text + upload ids; reply streams as `frag.delta` / `frag.done`) | Read sessions, add notes, talk with Frag | Must |
| Uploads | `POST /uploads` → `PUT /uploads/{id}/parts/{n}` → `POST /uploads/{id}/complete` (SHA-256) | Resumable photo upload for Jolt and Frag (A: 5 MB parts) | Must |
| Ports | `GET /ports?mobile=true` · `POST /ports/{id}/open` (proxy cookie) | List and open (Shatter creates them with `POST /ports`, not Hoard) | Must |

## Data model (phone side)

```
Device      id, name, scopes[], pairedAt, serverUrl
NodeStatus  id, name, os, online, lastSeen, path: direct | relayed, apps[]: { app, running, version }
FileEntry   id, path, name, kind: folder | file, mime, size, modifiedAt, modifiedBy, etag
Clip        id, type: text | markdown | image | file, origin, sourcePC, createdAt, pinned, masked, preview
FragSession id, title, updatedAt, summary?
FragItem    id, sessionId, kind: message | answer | note | capture, body (Markdown), attachments[], fromDevice, createdAt
MdDraft     fileId | newPath, baseEtag, body, savedAt
MobilePort  id, label, project, nodeId, port, scheme: http | https, path, showOnPhones, createdBy: shatter | hoard | cli,
            status: up | down | unknown, lastChecked, proxyUrl
OutboxItem  id, idempotencyKey, kind: note | upload | md-save | clip, payload, attempts, state
```

`MobilePort` is the same object as Shatter's `PortConnection` with `protocol: web` plus `showOnPhones` (A; a Shatter change, logged for the Shatter team).

## Design system

- **Shell [stated]:** the designengineering.ai mobile look. Hoard **rebuilds** that pattern (MobileHeader, MobileComposer, TabBar, ActionCard, graphite surfaces, one light island) with its own `design-system/tokens` and doesn't import the designengineering.ai `system-kit` (A). The reason: designengineering.ai is proprietary **[stated]**, and Hoard's license is OPEN-10. Antique gold `#9A7420` is the single accent, used where Steel Blue appears in the source.
- **Icon [stated]:** speckled pixel-art Celtic gold stater (rim, beaded border, triskele) on antique gold. Files are in `design/app-icons/Hoard/` (on `shatter/run`): white-on-gold for the home-screen icon and manifest, plus black-on-transparent. In the app the mark is inlined with `fill="currentColor"`; never redraw or recolour it.
- No web fonts or icon CDNs; everything is bundled. Touch targets are at least 44 px. Light and dark themes follow the system (dark graphite is the default).

## Build phases and task board

| ID | Task | Acceptance check | Depends on | Must/Stretch |
| --- | --- | --- | --- | --- |
| H1 | Scaffold `products/hoard/app/` (PWA: Vite + React + TS, manifest, service worker), Hoard tokens, the shell (header, tab bar, composer, ActionCard), icons, `window.__hoard.state()`, **fake Netting server**, network-allowlist test | Shell renders at 390×844 and 360×800 like the P02 reference; manifest icons valid; a test fails if any request leaves the fake origins | — | Must |
| H2 | `packages/netting-api` + `packages/netting-client`: contract, zod, auth, SSE resume, backoff, cache, outbox, resumable uploads | Outbox replayed twice gives one server change; a 401 is never retried; backoff caps at 60 s; a 20 MB upload survives a dropped connection | H1 | Must |
| H3 | Pairing and connection states (S0, status dot, banners, revoke) | e2e: pair from a QR payload; CA-not-trusted path; revoke → wipe → S0; every state renders | H2 | Must |
| H4 | Home and computer detail (S1, S1a) | e2e: a node goes offline on the fake → UI within 5 s; relayed shows amber | H3 | Must |
| H5 | Jolt: Files, Clipboard, photo upload (S2, S2a, S2c) | e2e: browse, search, preview image, PDF and Markdown, download; clip copy writes the clipboard; masked clip never shows; photo upload lands in the chosen Shared folder with checksum match and location stripped | H2, H3 | Must |
| H6 | Frag sessions: thread, Note, Ask, photos (S3, composer) | e2e: note with 2 photos shows on the fake's session within 5 s; Ask streams an answer; offline: Ask disabled, Note queues and sends once | H2, H3 | Must |
| H7 | Mobile ports (S4, S4a) | e2e: a port added on the fake (as Shatter) shows within 5 s; opens full screen through the proxy URL; WebSocket echo works; port down shows red; a frame-refusing app offers Open in browser | H3 | Must |
| H8 | Markdown editor (S2b) | e2e: edit and save → fake has the new body; save against a changed file → conflict copy, both bodies kept; new `.md` in a folder; offline save queues | H5 | Must |
| H9 | Stretch: send a text clip from the phone | e2e: a clip sent shows on the fake's Shared clipboard | H5 | Stretch |
| H10 | Test build and handoff: installable PWA from the fake host, `TESTER-NOTES.md` phone checks, `HANDOFF.md` | Installs from a test URL; handoff matches the board | All attempted | Must |

**Changes logged for other teams (not built by this run):** Frag runs sessions on the server so the phone can add notes and Ask (answers from the server's AI); Shatter's Open port gets "Show on phones" and uses the Netting proxy URL; Collide's Recent shows photos uploaded from Hoard (and HEIC support, if missing); Netting core implements `packages/netting-api`, the CA, the port proxy and the device list.

**Out of scope (Run 1):** remote desktop or VNC, callouts or image markup on the phone, file rename, move or delete, share-sheet target, background photo backup, push notifications, tablet layout, multiple servers.

## Acceptance criteria (Run 1 done)

1. Every Must task is Done. Tests pass in the cloud: Vitest, and Playwright at 390×844 and 360×800 against the fake Netting server.
2. Success criteria 1–10 pass against the fake and are listed in `TESTER-NOTES.md` for Grant's phones.
3. A network test proves Hoard requests only the Netting origin and its port subdomains: no fonts, CDNs, analytics or telemetry.
4. No token, password or key in the repo, logs, cache dumps, URLs, notes, messages or Shared. A masked clip is never shown in full.
5. Never retries a 401 or 403. A 10-minute flaky-network soak against the fake stays under 1 failed auth per minute.
6. Offline open is under 2 s on cache. The outbox replays with no duplicates.
7. The shell matches the designengineering.ai mobile pattern, with Hoard tokens only, the inlined mark, 44 px touch targets, and text scaling to 200%.
8. The draft pull request into `development` is open. Nothing has been merged by an agent.

## OPEN decisions (for Grant)

| # | Decision | Status |
| --- | --- | --- |
| OPEN-1 | Platform | **Decided 2026-12-11:** PWA, like the designengineering.ai mobile app |
| OPEN-2 | Shatter on the phone | **Decided 2026-12-11:** no remote desktop; only mobile ports for AI projects, which also work in Shatter |
| OPEN-3 | What Run 1 talks to | **Decided 2026-12-11:** contract + fake Netting server; real Netting core later |
| OPEN-4 | Run 1 Must list | **Decided 2026-12-11:** status, Jolt, Frag, mobile ports (refined twice the same day; see OPEN-17) |
| OPEN-5 | Tailnet join | **Decided 2026-12-11:** dashboard QR with a single-use pre-auth key |
| OPEN-6 | HTTPS | **Decided 2026-12-11:** private CA installed on each phone |
| OPEN-7 | Notifications | **Decided 2026-12-11:** none in Run 1 |
| OPEN-8 | Photos | (A) manual uploads to Jolt and Frag; no camera-roll backup. Grant didn't answer |
| OPEN-9 | Photo metadata | (A) strip location, keep date, camera and orientation. Grant didn't answer |
| OPEN-10 | License | (A) AGPLv3 + commercial dual, like Collide, Frag and Jolt (Hoard needs Netting, like Jolt). Grant didn't answer |
| OPEN-11 | Distribution | Not needed (PWA) |
| OPEN-12 | Test phones | **Open:** Grant's iPhone and Android models and OS versions |
| OPEN-13 | Offline cache | (A) metadata, thumbnails and opened files up to 100 MB |
| OPEN-14 | Tablets | (A) the same phone layout, scaled |
| OPEN-15 | Photos sent with Ask when the server's AI is a cloud service | **Open, to discuss.** Now that Ask is in, a phone photo can reach the server's AI. Proposal: Ask follows Frag's own Local/Shared and AI rules; Hoard adds nothing of its own |
| OPEN-16 | Run date | **Open** |
| OPEN-17 | What the phone can do | **Decided 2026-12-11:** upload photos to Frag sessions; talk through Frag sessions; upload photos to Jolt for Collide on the desktop; view and edit `.md` files; no callouts (add them in Collide) |
| OPEN-18 | New Frag session from the phone | **Open** (not answered) |
| OPEN-19 | Where mobile ports open | **Decided 2026-12-11:** full screen in Hoard |
| OPEN-20 | Who creates mobile ports | **Decided 2026-12-11:** Shatter only |
---

# Run 1 — Planner brief

The Planner reads the whole spec above, then runs the team against this brief. Same process as Collide and Shatter: agents never merge, and Grant merges.

## Mission and defaults

Ship the Must tasks (H1–H8, H10) with passing tests on `hoard/run`, cut from `development` plus the latest `shatter/run` (icons and the stub), and open one draft pull request into `development`. H9 runs only if every Must task is Done.

- **Order:** H1 → H2 → H3, then H4, H5, H7 in any order, then H6, then H8, then H9, with H10 last.
- **Defaults:** none for Open items. OPEN-12, 15, 16 and 18 must be answered in `HANDOFF.md` before the run starts. Items marked (A) run as written unless Grant changes them.
- **Target:** latest iOS Safari and Android Chrome at 360–430 px. `pnpm`, TypeScript strict. No dependency beyond React, Vite, zod, Vitest, Playwright and a PWA plugin without Planner approval in `PLAN.md`.
- **Never:** requests to any host but the Netting origins; Google, Apple or Microsoft SDKs (Firebase, analytics, crash reporters); real tailnet names, keys or tokens in the repo (it's public); copying files from the proprietary designengineering.ai repo.

## Team

| Role | Agent | Model (A) | Owns |
| --- | --- | --- | --- |
| Planner | Irileth | Opus 5.5 | Tickets, order, scope calls, `PLAN.md`, `PROGRESS.md`, `HANDOFF.md` |
| Tester | Lydia | Sonnet 5.5 | Acceptance tests first; full suites; `reports/H<n>.md` |
| Coder | Hrongar | Opus 5.5 | Builds until tests, lint and typecheck pass; never edits Lydia's acceptance tests |
| Reviewer | Farengar | Sonnet 5.5 | Diff against ticket, spec, tokens and rules; at most 2 rounds |

## Task loop (from `../shatter/SPEC.md`)

1. Planner writes `tickets/H<n>.md` and marks it In progress in `PROGRESS.md`.
2. Lydia writes the acceptance tests on `hoard/H<n>-<slug>`; they fail before the code exists.
3. Hrongar builds on the same branch.
4. Farengar reviews: approve, or a numbered fix list.
5. Lydia runs every suite and the acceptance check, then writes `reports/H<n>.md`.
6. Pass → Planner squash-merges into `hoard/run`, marks it Done, pushes. Fail → back to Hrongar. After 2 failed Coder cycles → Blocked, a row in `ISSUES.md`, next independent task.
7. From 4 h 15 min after the start, or at the first usage warning: start no new task; finish or park, update `HANDOFF.md`, push.

## Stop conditions (log the reason in `HANDOFF.md`)

- Must tasks (and H8 if attempted) Done and the draft pull request open
- Usage limit reached (park and push; no auto-resume unless Grant says so)
- 3 tasks Blocked in a row
- Any step would need real credentials, push to `development` or `main`, or delete files outside the repo

## Morning handoff

`HANDOFF.md` holds the board, what merged, what's blocked, test counts and the next 3 tasks. A comment on issue #2 "Nightly report", signed "Lydia (Tester)". `TESTER-NOTES.md` lists the phone checks agents can't do:

- [ ] Tailscale app on the phone connects to Grant's Headscale with the dashboard QR code
- [ ] The Netting CA installs and is trusted; Hoard shows Online
- [ ] Pair, then Revoke from the dashboard → Hoard returns to Pair
- [ ] A Frag note with an iPhone (HEIC) and an Android (JPEG) photo shows in Frag on a PC; location removed; Ask gets an answer
- [ ] A photo uploaded to Jolt opens in Collide's Recent on a PC
- [ ] Edit a `.md` on the phone, save, open it on a PC; edit both at once and check the conflict copy
- [ ] A dev server on a PC, marked "Show on phones" in Shatter, opens full screen in Hoard and in Shatter; live reload works on the phone
- [ ] Jolt Shared: open a PDF and a photo; copy a clip and paste it in a phone app
- [ ] Airplane mode: app opens on cache; a queued note sends once when back online
- [ ] Mobile data through the DERP relay: Home shows "relayed"
- [ ] fail2ban log on the host shows no ban for the phone after these checks
