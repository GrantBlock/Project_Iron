<!-- SPDX-License-Identifier: Apache-2.0 -->
# @netting/jolt-client

The client kit host apps (Collide, Shatter, Frag) use to get files and clips from Jolt, and to save into it. Every call goes to the **Netting Agent on this PC** (loopback only); the Agent relays picks and saves to the running Jolt app: a pick opens a new tab in Jolt's main window with an orange request bar, and resolves when the user presses **Open in <Host>** there; a save opens a tab the same way, with a name field and **Save here** (the file goes into the folder on screen). No separate picker window opens for either. Apache-2.0. Runtime dependency: `zod` only. No Node modules: it runs in Node 18+, Electron and browsers (global `fetch`, `crypto.randomUUID`).

The full contract is `../app/test/T8-CONTRACT.md` section 1 (R2-2 and R2-3 add `start` and the request tab: `../app/test/R2-2-CONTRACT.md`, `../app/test/R2-3-CONTRACT.md`); the SPEC is `../SPEC.md` "Integration contract".

## Create

```ts
import { createJoltClient } from "@netting/jolt-client";

const jolt = createJoltClient({ app: "frag" }); // http://127.0.0.1:3800
```

`createJoltClient({ baseUrl?, port?, token?, app?, fetch?, retries?, backoffMs? })`

- Address: `baseUrl`, else `http://127.0.0.1:<port>`, else `http://127.0.0.1:3800` (A, placeholder until the Agent's port is decided). Only `127.0.0.1`, `localhost` and `[::1]` are accepted; any other host throws at creation.
- `fetch`: defaults to the global one.
- Retries: only a connection that fails (the Agent is not running, connection refused) is retried, `retries` times (default 3, so up to 4 attempts), waiting `backoffMs` (default 200 ms) doubled each time. An HTTP answer is never retried. After the last attempt the call rejects with `JoltUnavailable`.
- `client.token` (read only): `undefined` until set by the `token` option or by `register`. Every call sends `Authorization: Bearer <token>` when there is one.
- `app`: the host app, used as `hostApp` of `pick` and `save`; `register` sets it too.
- No client timeout on `register`, `pick` or `save`: the user may take minutes to approve or choose.

## Registration and grants

`register(appName, { grants? })` → `POST /v1/apps/register {app, grants?}` → `{app, token}`; the token is kept and sent on every later call.

The Agent asks the user in Jolt first: Jolt shows "Allow <App> to use Jolt?" with the folders the app asks for. Allow issues the token; Deny rejects with `JoltForbidden` (code `registration_denied`). A call without a valid token is `JoltUnauthorized` (401).

`grants` is the list of `{ scope: "shared" | "local", folder }` the app may `put` into without showing any UI (a Shared Netting path such as `/Inbox`, or an absolute folder on this PC inside a Local root). Below a granted folder is allowed; anything else is `JoltForbidden` (code `not_granted`). `grants: []` allows no `put`; grants omitted: no restriction (Run 1, A).

Every call is logged by the Agent with the app, the action and the item id, never the content.

## Calls

| Call | Request | Resolves |
| --- | --- | --- |
| `register(appName, { grants? })` | `POST /v1/apps/register` | `{ app, token }` |
| `pick(req)` | `POST /v1/jolt/pick` with the whole PickRequest `{requestId, hostApp, purpose, mode: "pick", accept, sources, multiple, sessionRef?, start?}`; `multiple` is `req.multiple ?? false` (`true`: several files may be chosen, every one accepted), `start` is sent only when given (a Shared path such as `/Snips` or a This PC folder such as `pc-1:/Documents`: the request tab opens there; absent or not listable: the Shared root); `requestId` is a fresh UUID when absent, `hostApp` is `req.hostApp ?? app` (neither: `JoltError`, nothing sent) | `PickResult` |
| `save(req, content)` | `POST /v1/jolt/save`: PickRequest with `mode: "save"`, `saveAs: {name, mime, blobRef: "inline"}`, `accept`/`sources` `[]` when absent, `start` only when given (as `pick`: the save tab opens there; absent: Shared `/Inbox`, made if missing; not listable: the Shared root), and `contentBase64` (a string is sent as UTF-8). The user may rename the file and choose any Shared or This PC folder; a taken name gets ` (2)`. No `saveAs` or no content: `JoltError`, nothing sent | `PickResult` with the new Item |
| `put({ blob, name, scope, folder?, sessionRef? })` | `POST /v1/jolt/put {name, scope, folder?, sessionRef?, contentBase64}`, no UI, only inside the grants | `Item` |
| `list(query)` | `GET /v1/jolt/list?sourceApp&sessionRef&scope&type&limit` (only the keys given); `type`: `item` (default), `pinned`, `clip` (clean clips only) | `(Item \| PinnedClip \| Clip)[]` |
| `subscribe(filters, onEvent, { onOpen?, onError? })` | `GET /v1/events` (SSE); `filters.types`: event-type prefixes (`["clip.", "item."]`), `filters.sourceApp` narrows `clip.captured` | an `unsubscribe()` function (idempotent, closes the connection) |
| `pin(clipId, { label?, sessionRef? })` | `POST /v1/jolt/pin` | `PinnedClip` |
| `unpin(pinnedId)` | `POST /v1/jolt/unpin {pinnedId}` | nothing |
| `open({ itemId })` | `POST /v1/jolt/open {itemId}`: Jolt shows the item in its main window | nothing |

`subscribe` delivers zod-checked events `clip.captured`, `clip.deleted`, `item.changed` and `core.status`; Jolt's own `jolt.*` events and unknown types are dropped. After a drop it reconnects (backoff, capped at 8 s) until unsubscribed, calling `onError` each time.

### PickResult and `localPath`

```ts
{ requestId, status: "ok" | "cancelled" | "error", items?: ({kind: "item", item} | {kind: "clip", clip})[], localPath?, error? }
```

Cancel in the request bar, or closing the request tab, gives `{ requestId, status: "cancelled" }`. For an `ok` pick the Agent fills `localPath`, a file the host can read at once: for a Shared item, a temp copy named like the item (kept 24 h, A); for a Local item, the item's own path; for an image, file or snip clip, a temp file of its bytes; a text clip has none (its `content` is in the clip).

A masked or blocked clip is never offered by Jolt and never returned: defence in depth, a `pick` result or `list` answer holding a clip whose `filter.status` is not `clean` rejects with `JoltProtocolError`.

## Errors

All extend `JoltError extends Error`, with `status?: number` (the HTTP status), `code: string` (the Agent's `error.code`; `"error"` when the body is not JSON) and `message` (the Agent's `error.message`, else the body text).

| Class | When |
| --- | --- |
| `JoltBadRequest` | 400 |
| `JoltUnauthorized` | 401 (`code "unauthorized"`): no token or an unknown one |
| `JoltForbidden` | 403: `not_granted`, `clip_refused`, `registration_denied`, `app_mismatch` |
| `JoltNotFound` | 404 |
| `JoltUnavailable` | any status >= 500, or no connection after the retries |
| `JoltProtocolError` | an answer that is not JSON, fails the schema, or carries a masked or blocked clip |
| `JoltError` | anything else, and the checks done before sending (no host app, no `saveAs`, no content, a non-loopback address) |

## Develop

`pnpm install`, `pnpm test` (Vitest, against the Jolt app's fake Agent in `../app/test/fakes` and a canned server), `npx tsc --noEmit -p .`.
