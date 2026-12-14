<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T3 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T3.md`) is the source; where it is silent the choice is marked **(A)**, the smallest that fits. If an (A) looks wrong, put a row in `ISSUES.md`; do not edit the tests. Paths are relative to `products/distill/app/`. Invented names only (`Shared/Plant`, `[pc-2]`).

## Tests (`pnpm test`, Node environment; e2e under Electron)
| File | Covers |
| --- | --- |
| `test/t3-store.test.ts` | store CRUD, move/rename with `.assets/`, delete to trash, restore, stale write = conflict, hidden `.obsidian/` `.distill/`, protected, bad-path; run on Local and on Shared (fake server); Local atomic write |
| `test/t3-libraries.test.ts` | libraries add/remove/list/persist, vault detection, `.obsidian/` byte-identical on the T2 vault copy, no-host mode, offline and back |
| `test/t3-watch.test.ts` | Local watcher within 1 s, no echo of own writes, hidden folders, close; Shared change feed within 5 s, resume after offline |
| `test/t3-fake-netting.test.ts` | the fake server over raw HTTP |
| `test/t3-no-secrets.test.ts` | no token, real host or IP in fixtures, `libraries.json`, `.distill/library.json` |
| `e2e-electron/t3-store.spec.ts` | app starts with host absent, no console errors |
| helpers (not tests) | `test/t3-helpers.ts` (temp dirs, vault copy, `treeHash`, `makeHarness`) |

## Dependencies
None new. `zod` is in. Fake server uses `node:http` only (A: no express). Watcher: `fs.watch` + debounce (chokidar only if on Collide's list).

## `src/native/libraries.ts` (main process; Node `fs` module passed in)
```ts
export interface Library { id: string; name: string; root: string; scope: "local" | "shared"; isObsidianVault: boolean }
export interface LibrariesDeps { fs: typeof import("node:fs"); settingsDir: string; makeId?: () => string }   // settingsDir = app.getPath("userData") (ISSUES 7)
export interface LibrariesApi {
  add(input: { name: string; root: string; scope: "local" | "shared" }): Promise<Library>
  remove(id: string): Promise<void>           // forgets the library; never touches files
  list(): Promise<Library[]>                  // insertion order
}
export function createLibraries(deps: LibrariesDeps): LibrariesApi
```
- Stored in `<settingsDir>/libraries.json` as `{ "version": 1, "libraries": Library[] }` (A). Checked with zod; a missing or corrupt file lists `[]`, never throws. No token, host, URL or password field.
- Shared `root` is a path on the host, no check on add (A). Local `root` must exist, else rejects `{ code: "not-found" }`; the same root twice rejects `{ code: "duplicate" }` (A).
- `isObsidianVault` = Local root contains a `.obsidian/` directory; Shared: `false` unless told by host (A). Add never writes `.obsidian/`. Adding a Local library creates `.distill/library.json` (`{ id, name }`, A) only.

## `src/store/index.ts` (exports `createLocalStore`, `createSharedStore`, `Store`, `StoreError`, `WatchEvent`, types)
```ts
export type StoreErrorCode = "not-found" | "exists" | "protected" | "bad-path" | "offline" | "no-host" | "unauthorized" | "invalid"
export class StoreError extends Error { code: StoreErrorCode }

export interface Entry { name: string; path: string; kind: "file" | "dir"; rev?: string }        // path library-relative, "/" separators
export type WriteResult = { ok: true; rev: string } | { ok: false; conflict: true; serverRev: string }   // a stale write is a result, not a throw (A)
export interface TrashEntry { trashPath: string; originalPath: string; deletedAt: string }
export type WatchEvent = { type: "create" | "change" | "delete"; path: string }                    // library-relative

export interface Store {
  list(folder: string): Promise<Entry[]>                  // "" = root; one level; hides `.obsidian` and `.distill` everywhere; `<note>.assets` dirs are listed (A); sorted by name
  read(path: string): Promise<{ bytes: Uint8Array; rev: string }>            // `.distill/...` readable by explicit path (A)
  create(path: string, bytes: Uint8Array): Promise<{ rev: string }>         // makes parent folders (A); existing path => StoreError "exists"
  write(path: string, bytes: Uint8Array, opts: { baseRev: string }): Promise<WriteResult>   // stale baseRev => { ok:false, conflict:true, serverRev }, nothing changed
  mkdir(path: string): Promise<void>
  move(path: string, to: string): Promise<{ path: string }>                  // `to` = full new path; a note moves with `<note minus .md>.assets/`; target exists => "exists"
  rename(path: string, newName: string): Promise<{ path: string }>           // same folder, newName with `.md`
  delete(path: string): Promise<{ trashPath: string }>                       // to `.distill/trash/<YYYY-MM-DD>/<path>` (date from `now`), with `.assets/` as sibling `<trashPath minus .md>.assets/`
  restore(trashPath: string): Promise<{ path: string }>                      // both back to the original path; taken => "exists", nothing lost
  listTrash(): Promise<TrashEntry[]>                                          // one entry per deleted note, `originalPath` library-relative
  purge(trashPath: string): Promise<void>                                     // not tested in T3 (UI asks first in T4)
  status(): Promise<"local" | "online" | "offline" | "no-host">
  watch(cb: (e: WatchEvent) => void): { ready: Promise<void>; close(): void }
  close(): Promise<void>
}
export function createLocalStore(deps: { library: { id: string; root: string }; fs: typeof import("node:fs"); now?: () => Date; debounceMs?: number /* default 100 (A) */ }): Store
export function createSharedStore(deps: { library: { id: string; root: string }; baseUrl: string | null; credentials: { get(): Promise<string | null> }; fetch?: typeof fetch; now?: () => Date }): Store
```
- Every path: relative, no `..`, no leading `/` or drive letter, else `StoreError "bad-path"`. Any write, create, delete or move into or out of `.obsidian/` => `"protected"`; `.obsidian/` is never written (also not by `mkdir`/trash).
- `rev` is opaque. Local: a content hash (A); writing identical bytes gives the same rev. `baseRev` is checked for Local too (A).
- Local writes: temp file in the same folder + `rename`; no temp file left. Bytes exact (no encoding changes).
- Local watcher: own writes (create/write/move/delete/restore, incl. `.distill/`) are never reported; external changes (create, change, delete) within 1 s; `.obsidian/` and `.distill/` paths never reported. Shared watcher: SSE `GET /changes?paths=<root>&since=<cursor>`; own writes not echoed; remembers its last cursor and resumes after reconnect (A: retry every 1 s). `watch` on a no-host Shared store: `ready` resolves, no events.
- Shared with `baseUrl: null` => every call rejects `StoreError "no-host"`, `status()` is `"no-host"`. Connection failure => `"offline"`; `status()` probes (A). HTTP 401 => `"unauthorized"`. Token read from `credentials.get()` on each call (the OS credential store through `platform`), sent `Authorization: Bearer <token>`; never stored.
- Base path and stale status code live in `src/netting/contract.ts` as constants (`BASE_PATH = "/v1"`, `STALE_STATUS = 409`; ISSUES 2).

## `src/netting/contract.ts`
zod schemas for every JSON body below plus the two constants; exports `listResponse`, `putResponse`, `conflictResponse`, `changeEvent`.

## Fake Netting server: `test/fake-netting/index.ts` (the Coder writes it; the tests only use this API)
```ts
export interface FakeNetting {
  url: string                      // "http://127.0.0.1:<port>/v1"; free port, localhost only
  port: number
  token: string                    // generated per start; the only accepted `Authorization: Bearer <token>` (else 401)
  stop(): Promise<void>            // closes server and open SSE streams; the port is free afterwards
  setOffline(offline: boolean): void   // true: every new and open connection is destroyed (client sees a network error); data and cursor kept; false: serves again
  seed(path: string, content: string | Uint8Array): string       // host-root path ("Shared/Plant/A.md"); returns rev; makes folders; emits a change event
  externalWrite(path: string, content: string | Uint8Array): string   // as another PC: new rev, change event (same as seed, named for intent)
  externalDelete(path: string): void
  read(path: string): Uint8Array | null
  rev(path: string): string | null
  list(prefix: string): string[]   // every stored file path starting with prefix, incl. `.distill/trash/...`, sorted
  cursor(): number                 // number of change events so far
}
export function startFakeNetting(opts?: { token?: string }): Promise<FakeNetting>
```
Revisions are unique per write (A: a counter or hash). HTTP (A, behind the one adapter; paths are host-root, the store prefixes the library root):
- `GET /v1/files?scope=shared&path=<dir>` -> `{ entries: Entry[] }` (one level; includes hidden names, the store filters).
- `GET /v1/files/<path>` -> 200 bytes, header `ETag: "<rev>"` (the tests use `toContain(rev)`); 404.
- `PUT /v1/files/<path>` with `If-Match: <rev>` -> 200 `{ rev }`; stale -> 409 `{ rev: <serverRev> }`, file unchanged; `If-None-Match: *` creates, 409 if it exists (A); makes parent folders.
- `POST /v1/files/move` `{ from, to }` moves the note and its `<note minus .md>.assets/`; 409 if `to` exists. `POST /v1/files/mkdir` `{ path }`. `DELETE /v1/files/<path>` -> `.distill/trash/<date>/...` under the library root, with `.assets/`; `POST /v1/files/restore`, `GET /v1/trash?root=` (A).
- `GET /v1/changes?paths=<root>&since=<cursor>` -> `text/event-stream`; replays events after `since`, then live; each `data:` line is JSON `{ cursor, type, path, rev? }` with a host-root `path`; `id:` = cursor. Events caused by a client's own PUT/POST/DELETE are sent too, tagged with the request header `X-Distill-Client` (A) so the store can skip its own; the tests only require "own writes are not reported by `watch`".

## `__distill.state()` (version stays 1; two fields added/changed in `src/shell/refState.ts`)
```ts
libraries: { id: string; name: string; scope: "local" | "shared"; isObsidianVault: boolean; reachable: boolean }[]   // `reachable`: Local = root readable; Shared = host answered
// T14 (ISSUES 67 (3), Farengar's ruling): `status` ("online" | "offline" | "unauthorized") appears ONLY on a Shared library with a host configured; it is absent on Local libraries and on Shared libraries with no host ("no-host"). T3's exact comparison of the list stays valid.
syncState: "no-host" | "online" | "offline"      // T1 had the literal "no-host"; now: no Shared library or no host configured => "no-host"
```
No host configured: `syncState "no-host"`, Shared libraries `reachable: false`, Local `reachable: true`.

## Minimal UI for the e2e (T4 replaces it, keeps the ids)
In `col-left`: `data-testid="library-list"`; per library `library-<id>` containing one `note-row` per `.md` file of a Local library (text = file name without `.md`, top level plus nested; hidden folders never); a Shared library without host shows `library-<id>-status` with exactly "No Netting host". The main process reads `<userData>/libraries.json` at start and exposes the store through `platform` (adds to `src/platform/types.ts`; web stub throws "not available on web"). Nothing writes to the console as an error.

## Not covered (left to T4, T8 or the Coder)
Sidebar UI beyond the ids above (T4); offline queue and conflict window (T8); `purge`; trash expiry after 30 days (A); symlinks; case-only renames on Windows; very large files; the real OS credential store (fake in tests).
