<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T2 contract the tests demand (Lydia)

The Coder (Hrongar) implements exactly this; the tests are the definition of done and are never edited by the Coder. Anything marked (A) is a choice the tests made where the SPEC is silent.

New dependency: `zod` (runtime dependency, `pnpm add zod`). Config already changed by Lydia: `vitest.config.ts` also includes `test/**/*.test.ts` (the contract tests carry `// @vitest-environment node`), `tsconfig.json` includes `test`, `playwright.config.ts` has `globalSetup: ./e2e/global-setup.ts`. Test files: `test/contract/{core,agent}.contract.test.ts`, `test/contract/seed-data.test.ts` (helpers in `test/contract/helpers.ts`), `src/contract/schemas.test.ts`, `e2e/t2-status.spec.ts`, `e2e-electron/t2-status.spec.ts`, `e2e/{fakes-control,global-setup}.ts`.

## 1. `src/contract/index.ts` (zod; re-exports everything below)

Dates are ISO-8601 strings (A). `sha256` is any string (empty for folders). `Item.version` is optional (shared only). Each schema is also the app's type (`z.infer`).

| Export | Shape |
| --- | --- |
| `DeviceSchema` | SPEC Device (`os` enum windows/macos/linux/android/ios; `online` boolean) |
| `SourceAppSchema` | enum of the nine SPEC apps |
| `ItemSchema` | SPEC Item + `format: "jolt"\|"plain"` (required) + `ownerApp?: "collide"\|"frag"`; `scope` local/shared; `kind` file/folder |
| `ClipSchema` | SPEC Clip; a `masked` or `blocked` clip with `content` is invalid (refine); `filter.reason` enum os-private/app-denylist/secret-pattern/size-limit |
| `PinnedClipSchema` | SPEC PinnedClip (`type` text/markdown/image/file/snip; `content` or `blobRef`; `pinnedBy`, `clipId` required) |
| `PickRequestSchema`, `PickResultSchema` | SPEC; `items` entries `{kind:"item",item}` or `{kind:"clip",clip: Clip\|PinnedClip}` |
| `ErrorSchema` | `{ error: { code: string, message: string } }` |
| `ConflictSchema` | `{ error: { code: "conflict", message }, current: Item }` |
| `NettingStatusSchema` | `z.enum(["connected","connecting","unreachable"])` |
| Core: `DevicesResponseSchema` | `{ devices: Device[] }` |
| `FsListResponseSchema` | `{ path: string, items: Item[] }` |
| `TrashResponseSchema` | `{ id: string, item: Item }` (item.trashed true) |
| `SearchResponseSchema` | `{ q: string, items: Item[] }` |
| `PinsResponseSchema` | `{ pins: PinnedClip[] }` |
| `PeerPullResponseSchema` | `{ clip: Clip }` |
| `QuotaSchema` | `{ usedBytes: number, limitBytes: number }` |
| `CoreEventSchema` | discriminated on `type`: `fs.changed {path}`, `pin.added {pin}`, `pin.removed {id}`, `device.online {deviceId}`, `device.offline {deviceId}` |
| Agent: `AgentStatusSchema` | `{ agentVersion, device: Device, tailnetUp: boolean, coreReachable: boolean }` |
| `ClipsResponseSchema` | `{ clips: Clip[] }` |
| `AppRegisterResponseSchema` | `{ app: SourceApp, token: string (>= 16 chars) }` |
| `LocalRootsResponseSchema` | `{ roots: { id, name, path }[] }` |
| `LocalListResponseSchema` | `{ path: string, items: Item[] }` (scope `local`, absolute `path`) |
| `JoltListResponseSchema` | `{ items: (Item \| PinnedClip)[] }` |
| `FilterSettingsSchema` | `{ denylist: string[], extraPatterns: string[] }` |
| `AgentEventSchema` | discriminated on `type`: `clip.captured {clip}`, `clip.deleted {id}`, `item.changed {path?}`, `core.status {coreReachable: boolean}` |

## 2. HTTP conventions (both fakes)

- JSON, `/v1`, bodies and answers pass the schemas above. Success is **200** (Range: **206**). Error body is `ErrorSchema`: **400** bad input (missing/ill-typed field, invalid JSON, `ifVersion` not an integer, relative or `..` path), **401** (Agent `/v1/jolt/*` without a registered token), **403** refused, **404** unknown (also unknown route), **409** conflict, **502** Agent could not reach core (`code "core_unreachable"`).
- **Masked/blocked = 403** everywhere: Agent clip blob; core `POST /v1/pins` of a masked/blocked clip; core `peer/pull` of a masked clip. The refusal check runs before any blob lookup.
- Protected or out-of-root local paths = **403** (not 404); a missing path under the root = 404.
- SSE `GET /v1/events`: `content-type: text/event-stream`, headers flushed at once, then `: connected\n\n`; each message `event: <type>\ndata: <json>\n\n` where the JSON has `type` equal to the event name.
- The Agent sends `Access-Control-Allow-Origin: *` on every answer and answers `OPTIONS` (allow headers `authorization, content-type, range`); the browser build calls it cross-origin. Core needs no CORS.
- Binary bodies (`PUT /v1/fs/file`, file GETs, blobs) are raw bytes. `contentBase64` fields are standard base64.

## 3. Fakes (`test/fakes/`, Node `http`, in-memory, SPDX AGPL-3.0-only)

`start(opts)` returns a controller. `port` omitted or 0 = free port. `url` is `http://127.0.0.1:<port>`. `stop()` closes the server **and every open connection (SSE too)**; `start()` on the controller reopens the **same port** with the **same in-memory state**. Both are `Promise<void>`.

**`fakeCore.ts`**: `start({ port? })` returns `{ url, port, stop, start, setOnline(deviceId, online): void\|Promise<void>, peerClip: Clip, maskedPeerClip: Clip }`. `setOnline` changes `/v1/devices` and emits `device.online`/`device.offline`. `peerClip` is a clean text clip of an online device other than the Agent's; `maskedPeerClip` a masked stub of an online device; both known to `peer/pull`.
- Seed: devices named `pc-1`, `pc-2`, `pc-3` (ids free, e.g. `dev-1`; all online); a Shared tree like the prototype's sample folders (at least one folder at `/`); `sourceDevice` values are device ids. No IPv4 other than 127.0.0.1, no key shapes, no other device names (`seed-data.test.ts`).
- Endpoints as in SPEC "Netting core" table, with: `GET /v1/devices`, `GET /v1/fs/list?path` (404 unknown), `GET /v1/fs/stat?path` (an Item), `GET /v1/fs/file?path` (bytes; `Range: bytes=a-b` and `bytes=a-` -> 206 + `Content-Range: bytes a-b/total`), `PUT /v1/fs/file?path[&ifVersion]` (raw body; creates with `version 1`, each write +1; with `ifVersion` not equal to the current version -> 409 `ConflictSchema`, file untouched; response Item), `POST /v1/fs/mkdir {path}` -> Item (+`fs.changed {path}`), `POST /v1/fs/move {from,to}` -> Item, `POST /v1/fs/copy {from,to}` -> Item (new id), `POST /v1/fs/trash {path}` -> `{id,item}` (the path then 404s on stat), `POST /v1/fs/restore {id}` -> Item (`trashed false`, original path), `DELETE /v1/fs/trash/:id` -> `{ok:true}` (then restore/delete of that id 404), `GET /v1/fs/search?q` (case-insensitive name contains; `q` required), `GET /v1/pins` -> `{pins}`, `POST /v1/pins {clip, pinnedBy, label?, sessionRef?, blobBase64?}` -> PinnedClip (text: `content` copied; image: `blobRef` assigned and the bytes kept; emits `pin.added {pin}`), `DELETE /v1/pins/:id` -> `{ok:true}` (+`pin.removed {id}`; 404 if unknown), `GET /v1/pins/:id/blob` (bytes; 404 unknown), `POST /v1/peer/pull {deviceId, clipId}` -> `{clip}` (unknown clip 404; masked 403; device offline **409 `code "device_offline"`**), `GET /v1/quota`, `GET /v1/events`.
- All writes emit `fs.changed {path}`.

**`fakeAgent.ts`**: `start({ port?, coreUrl, localRoot? })` returns `{ url, port, stop, start, capture(clip: Clip, blob?: Uint8Array): Promise<Clip>\|Clip, localRoot: string, dataDir: string }`.
- `localRoot`: a fresh temp folder (`mkdtemp`) when not given; the only Local root. `dataDir` = `<localRoot>/AppData/Local/Netting Agent` (the fake's own data folder; protected). Protected folders, never listed and 403 on direct access: `<localRoot>/.ssh`, `<localRoot>/AppData/Roaming/Microsoft/Credentials`, `dataDir`. Paths are OS paths (the tests build them with `node:path.join`). A path outside `localRoot` is 403. Paths are resolved with `realpath` (for a write, the deepest existing ancestor): a symlink inside the root that points outside it or at a protected folder gives 403 on `local/list`, `local/file`, `local/write`, `local/rename` and `local/trash` (as the target or through the link, and for the link itself), and such links are not listed (Farengar r1, change 2).
- `capture(clip, blob?)` stores the clip as given (validated with `ClipSchema`; throws if invalid), keeps `blob` under `clip.blobRef`, emits `clip.captured {clip}`. No filtering in the fake (T5 is the filter).
- `GET /v1/status` -> `AgentStatusSchema`; `device.name` is `pc-1`; `coreReachable` is **probed live on every call** (GET core `/v1/quota`, 1 s timeout), `tailnetUp` true. No token needed (also none for clips, local, settings, core relay).
- `POST /v1/apps/register {app}` -> `{app, token}` (auto-approved in the fake; unknown app 400); tokens are kept in memory. `/v1/jolt/*` need `Authorization: Bearer <token>`: missing or unknown -> 401 (checked before body validation), then body validation -> 400. Stubs: `pick` and `save` answer `{requestId, status:"cancelled"}`; `put {name, scope, folder?, contentBase64, sessionRef?}` -> an Item of that scope; `GET list?sourceApp&sessionRef&scope&type&limit` -> `{items}` (bad `scope` -> 400); `open {itemId}` -> `{ok:true}`.
- Clips: `GET /v1/clips?since&limit&type` -> `{clips}` newest first (`since` ISO, exclusive; `limit` positive integer; `type` one of the five clip types; bad values 400). `GET /v1/clips/:id` -> Clip (a masked/blocked clip has **no `content` key**); 404 unknown. `GET /v1/clips/:id/blob`: masked/blocked **403** first, then 200 bytes, 404 if there is no blob or no clip. `DELETE /v1/clips/:id` -> `{ok:true}` + `clip.deleted {id}` (404 unknown); `DELETE /v1/clips` -> `{ok:true}`.
- Local: `GET /v1/local/roots` -> `{roots:[{id,name,path: localRoot}]}`; `GET /v1/local/list?path` -> `{path, items}` (scope `local`); `GET /v1/local/file?path` bytes; `POST /v1/local/write {path, contentBase64}` -> Item; `POST /v1/local/rename {path, newName}` -> Item (`newName` containing `/` or `\` is 400); `POST /v1/local/trash {path}` -> `{ok:true}` (removes it from the listing).
- `GET`/`PUT /v1/settings/filter` (`FilterSettingsSchema`; GET default has a `denylist` array; PUT replaces and echoes; bad body 400).
- Core relay (A): `/v1/core/<rest>` forwards method, query, body, and `Range`/`If`-style headers to core `/v1/<rest>` and returns core's status, headers (`content-type`, `content-range`) and body unchanged. Core unreachable -> 502 `core_unreachable`. Unknown core route passes core's 404.
- Events (`GET /v1/events`): `clip.captured`, `clip.deleted`, `item.changed {path}` (emitted when core's event stream reports `fs.changed`, i.e. the Agent subscribes to core `/v1/events`), `core.status {coreReachable}` (emitted when the Agent's core connection drops or reconnects, and so within 5 s of `core.stop()`; the Agent re-subscribes and retries about every 1 s). Core's `stop()` makes `coreReachable:false`; `core.start()` makes it true again within 5 s.

## 4. App side

- `src/native/agentClient.ts`: factory with `fetch` (and an EventSource-like or fetch-stream reader) passed in, never imported. Polls `GET {agent}/v1/status` every 2 s and listens to `core.status`; state `connecting` before the first answer, `connected` when the answer has `coreReachable: true`, `unreachable` when the Agent does not answer or says `coreReachable: false`. Unreachable within 5 s of the core stopping; connected within 5 s of its start.
- Electron: `JOLT_FAKES=1` (unpackaged only; ignored when packaged): main starts both fakes in-process (Agent pointed at the core) and points the Agent client at the fake Agent. With `JOLT_E2E=1` as well, `globalThis.__joltMain.fakes = { core, agent }`: the controllers returned by the fakes' `start()` (`core.stop()/start()/setOnline()`, `agent.capture()`, `url`, `port`). Without `JOLT_FAKES` there is no `fakes` field; without `JOLT_E2E` no `__joltMain`.
- Preload bridge `window.jolt.netting`: `status(): Promise<{state, coreReachable}>` (state per `NettingStatusSchema`; the test expects exactly `{state:"connected",coreReachable:true}` and `{state:"unreachable",coreReachable:false}` objects, so no extra fields) and `onStatus(cb): () => void`, `cb` called with the same object on each change.
- Browser build (no `window.jolt?.netting`): Agent address from the query parameter `agent` (`/?agent=http%3A%2F%2F127.0.0.1%3A17811`), else `import.meta.env.VITE_JOLT_AGENT`; the page itself polls `/v1/status` every 2 s and listens to `/v1/events` (`core.status`). Same states as above.
- Browser e2e fakes: `e2e/global-setup.ts` starts core `:17810`, Agent `:17811` (`coreUrl http://127.0.0.1:17810`) and a control server `:17812` (`POST /core/stop`, `POST /core/start`). It dynamic-imports `../test/fakes/fakeCore` and `fakeAgent` and calls `start({port})` / `start({port, coreUrl})`.
- UI test ids: `netting-pill` (visible in the address bar or status bar; trimmed text exactly `connected`/`connecting`/`unreachable`, case-insensitive; `data-state` the same lower-case word), `sidebar-shared` and `sidebar-devices` (the Shared and Other devices sections in `col-sidebar`; **`data-offline="true"` while unreachable, `"false"` otherwise**; `aria-disabled` may also be set but is not tested), `location-suffix` (the address bar's location suffix; trimmed text `offline` while unreachable, anything else when connected; kept in the address bar for the Shared tab).
- `window.__jolt.state().netting`: `"connected"|"connecting"|"unreachable"`, always equal to the pill's `data-state`. Update `reference/HOOK.md`.
- Last-known lists stay but are never shown as current (SPEC J2); not tested in T2.

## 5. Not run yet
The tests need `zod` and the Coder's code, so none of them can pass yet; `tsc` reports only the missing modules (`zod`, `src/contract`, `test/fakes/*`) and the types that cascade from them. `eslint` is clean.
