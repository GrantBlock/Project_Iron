<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T8 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T8.md`) is the source; where it is silent the choice is marked **(A)**, the smallest that fits. If an (A) looks wrong, put a row in `ISSUES.md`; do not edit the tests. Paths are relative to `products/distill/app/`. Invented names only (`Shared/Plant`, `pc-1`, `pc-2`, `pc-3`). No existing T3 to T6 test changes: where T8 changes behaviour it does so only for **Shared** libraries on a bridge that has the new `sync` member, and every other case keeps its old behaviour (A, rule 9).

## Tests
| File | Runs | Covers |
| --- | --- | --- |
| `test/t8-queue.test.ts` | `pnpm test` | the write queue: durable add, order, coalescing, restart, damaged files |
| `test/t8-merge.test.ts` | `pnpm test` | three-way merge (non-overlapping pre-filled, overlaps asked, picks, CRLF, no base, front matter `updated`) and the names of a copy and of a trash path |
| `test/t8-ifmatch.test.ts` | `pnpm test` | ticket: no code path writes a Shared note without `If-Match` (the adapter, a source scan) |
| `test/t8-fake-jolt.test.ts` | `pnpm test` | the fake Jolt |
| `test/t8-platform.test.ts` | `pnpm test` | `platform.jolt.resolveConflict` and `platform.sync` over the bridge, web stub |
| `test/t8-sync-ipc.test.ts` | `pnpm test` | the main process's sync layer through `registerIpc` on the fake host: cache, offline queue and drain, 409 -> conflict, copy / merge / overwrite on the host, a crash in the middle of a drain, every PUT has If-Match |
| `test/t8-fake-netting.test.ts` | `pnpm test` | the additions to the fake host (green from the start: test support) |
| `e2e/t8-conflict-window.spec.ts` | `pnpm e2e` | the in-app window, tab badge, banner, pill and notice on the fake bridge (`test/t8-fake-bridge.ts`); the bridge's own `jolt.resolveConflict` replacing the window |
| `e2e-electron/t8-sync.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the real app with the fake host and two instances `pc-1` / `pc-2`, separate `userData`: propagation within 5 s (measured), offline queue and drain, cache offline, Merge / Copy / Overwrite on the host's bytes, closing the window, a dirty tab under a remote change, kill mid-drain (two phases) |
| `reference/specs/t8-conflict.spec.ts` | `pnpm ref` | layout of the conflict window and its chrome on `Conflict.dc.html`, then on the app (`reference/SPECS-T8.md`) |
| helpers, not tests | | `test/t8-fixtures.ts` (invented notes, `until`, names), `test/t8-fake-bridge.ts` (`installT8Sync`), `reference/t8-fixture.ts`, `reference/t8-design-shim.ts` |

The ticket's acceptance bullets: three-instance propagation `[T8-1]`; offline `[T8-2]`; Merge `[T8-4]`; Copy `[T8-5]`; Overwrite `[T8-6]`; kill mid-drain `[T8-9]` (and `t8-sync-ipc.test.ts`); no write without If-Match `t8-ifmatch.test.ts` plus an assertion over the host's write log in every Electron e2e and every sync-ipc test. Also: Shared cache offline `[T8-3]`, the badge until resolved `[T8-4..7]`, closing writes nothing `[T8-7]`, a remote change on a clean tab `[T8-1]`, a dirty tab under a remote change `[T8-8]`, `state().sync` `[T8-0]`, `[T8-2]`.

## Dependencies
One of `diff-match-patch` or `node-diff3` (PLAN.md; the Coder picks and records it). The tests only use `src/sync/merge.ts`, so either passes. Nothing else new (`zod`, `ulid` are in).

## New modules (Vitest imports them by these paths and names)

### `src/sync/types.ts` (zod schemas and their types; shared by main, preload checks, platform and window)
```ts
export type SyncStateName = "no-host" | "online" | "syncing" | "offline" | "conflict"
export interface ConflictInfo { library: string; path: string; mineRev: string; theirsRev: string; theirsPC: string; detectedAt: string /* ISO */ }
export interface SyncSnapshot { state: SyncStateName; queued: number /* >= 0 */; conflicts: ConflictInfo[] }
export interface QueuedWrite { id: string; path: string /* HOST path, "Shared/Plant/A.md" (A) */; baseRev: string; body: string /* the note's full text, UTF-8, exact */; queuedAt: string /* ISO */; attempts: number }
export interface ConflictRequest {                    // what `jolt.resolveConflict` and `sync.conflict` carry
  path: string; mine: string; theirs: string; baseRev: string                     // the spec's four, `path` library-relative
  base: string | null            // (A) the text at baseRev, null when unknown: the merge is then two-way (every difference is asked)
  theirsRev: string; theirsPC: string; thisPC: string
  library: string; libraryName: string
  suggestedCopyPath: string      // (A) Distill's choice of copy name, already unique on the host
}
export type ConflictResolution = { choice: "copy"; copyPath: string } | { choice: "merge"; text: string } | { choice: "overwrite" }
export type ResolveResult = { ok: true; rev: string; copyPath?: string } | { ok: false; conflict: true; serverRev: string }
```
`state` rules (A): `no-host` = no Shared library or no host; else `offline` = the host cannot be reached; else `conflict` = at least one open conflict; else `syncing` = a drain is under way; else `online`. `queued` = queued writes still waiting to be sent (an entry held by a conflict is not counted).

### `src/sync/queue.ts`
```ts
export interface WriteQueue {
  add(input: { path: string; baseRev: string; body: string }): Promise<QueuedWrite>   // durable: when it resolves the file is on disk (write to a temp name, fsync, rename)
  list(): Promise<QueuedWrite[]>             // ascending id: the order the notes were first queued
  get(path: string): Promise<QueuedWrite | null>
  remove(id: string): Promise<void>          // idempotent
  bumpAttempts(id: string): Promise<void>
}
export function createQueue(deps: { fs: typeof import("node:fs"); dir: string; now?: () => Date; makeId?: () => string /* default: monotonic ULID */ }): WriteQueue
```
One JSON file per entry, `<dir>/<id>.json`, exactly the `QueuedWrite`; the folder is made on the first add; `add` for a path already queued replaces `body` only (same id, `baseRev`, `queuedAt`, place in line, A: autosave would otherwise queue a note once per pause); a torn, foreign or temp file is skipped by `list`, never thrown on, never deleted.

### `src/sync/merge.ts`
```ts
export type MergePick = "mine" | "theirs" | "both"
export type MergeSegment = { kind: "text"; text: string } | { kind: "overlap"; index: number; base: string; mine: string; theirs: string }
export interface MergeResult {
  segments: MergeSegment[]           // concatenated (every overlap taking "theirs") = text()
  overlaps: number
  nonOverlapping: number             // hunks of either side that touch no hunk of the other (the window's "n changes don't overlap")
  text(picks?: MergePick[]): string  // picks[i] for overlap i; missing = "theirs"; "both" = mine's lines, then theirs'
}
export function merge3(base: string | null, mine: string, theirs: string): MergeResult
```
Line-level; segments keep their own line endings (all-CRLF in, all-CRLF out; a missing final newline stays as the winning side had it). Two hunks overlap when they touch the same base lines or insert at the same point (A, the usual diff3 rule); both sides making the identical change is no overlap. `base === null`: equal texts are clean, otherwise everything that differs is asked, and picking one side everywhere gives exactly that side. **Front matter `updated` (A):** a note's save stamps `updated`, so two PCs that both saved always differ on that line; `merge3` never counts it as a change or an overlap and gives the later value (ISO strings compare as text); every other front-matter line is an ordinary line.

### `src/sync/names.ts`
```ts
export function copyPathFor(path: string, pc: string, date: Date | string /* YYYY-MM-DD or a Date (UTC day) */, taken: Iterable<string>): string
export function trashPathFor(path: string, date: Date | string, taken: Iterable<string>): string
```
`copyPathFor("Projects/Note.md", "pc-2", "2026-12-12", [])` = `Projects/Note (copy from pc-2 2026-12-12).md`. **(A) no brackets around the device name**: the spec's `[pc-2]` is the repository's placeholder notation, and design screen 7 shows `Conveyor retrofit (copy from pc-1 2026-12-12).md` (Grant to confirm, question 1). A taken name (case-insensitive) gets ` 2`, ` 3` after the date: `… 2026-12-12 2).md`. A device name loses `\ / : * ? " < > |` (replaced by `-`). `trashPathFor` = `.distill/trash/<date>/<path>`, a taken one numbered ` 2` as T4's trash (`Note 2.md`).

## Main process: the sync layer (`registerIpc`, `src/native/ipc.ts`, new code under `src/sync/`)
`registerIpc(deps)` gets optional deps (the tests pass them): `pcName?: string` (this PC's name; default the OS host name; sent on every request as the header `X-Distill-PC`, next to `X-Distill-Client`), `syncIntervalMs?: number` (probe and drain period, default 2000, A), `onDrainStep?(step: { phase: "before-send" | "after-accept"; index: number; path: string }): void | Promise<void>` (test hook, below). Queue folder `<settingsDir>/queue/`, cache folder `<settingsDir>/cache/` (ISSUES 7). The sync layer reaches the host only through the Shared `Store` (no `fetch` of its own: `t8-ifmatch.test.ts`).

**1. Cache.** Every `.md` note of every Shared library (and, on first read, its `.assets/` files, A) is cached while the host is reachable: byte for byte at `<cache>/<libraryId>/<library-relative path>` (A), its revision kept beside it in an index file of the cache's own shape. It is filled from the first `libraries()` call on, kept current by the change feed (its own subscription, independent of the page's: an edit by another PC reaches the cache within 5 s, with the tab open or not) and by this PC's own accepted writes. While the host is unreachable `store.read` answers from the cache (bytes and the cached `rev`) and `libraries()` lists the cached notes of an offline Shared library (`status: "offline"`, `reachable: false`; a library with `no-host` still lists none). A note with a queued write reads as the queued text, with the revision its write returned. The cache also keeps the **base** of a note (the text at the revision this PC last read or wrote) for as long as the note has a queued write, an unresolved conflict, or was read and not yet written, so a change from the feed does not erase it (`base` of a `ConflictRequest`).

**2. Write.** `store.write` on a Shared library: with the host reachable it is one PUT with `If-Match: <baseRev>` through the adapter; accepted = `{ ok: true, rev }`, cache updated; stale (409) = `{ ok: false, conflict: true, serverRev }`, nothing changed on the host, a **conflict** recorded (below). With the host unreachable it is **queued**: the entry is on disk (fsynced) *before* the reply, the reply is `{ ok: true, rev }` where `rev` is the note's current base revision (a provisional one, A: opaque to the page), and the sync state becomes `offline`. A later write to the same note while its entry is queued replaces the queued body. **The provisional revision stays valid:** after the drain accepted the entry, a write that still carries it is mapped to the note's new revision as long as nobody else changed the note, so the page's next save is not a conflict. `store.create` and the other store members do not queue (offline they reject `offline`, as T3/T4). `write` with an empty or missing `baseRev` is refused `invalid` by the adapter before any request. No other path writes a Shared note: `PUT` is named only in `src/store/shared.ts`.

**3. Drain.** When the host is reachable again (probed every `syncIntervalMs`, and at once on a successful call) the queue is sent **in the order it was queued**, one write at a time, each with `If-Match: <entry.baseRev>` through the adapter, `attempts` bumped before the send. An accepted write: cache updated, then the entry removed (only after the host accepted it). A 409: the entry **stays** (it is the conflict's `mine`), a conflict is recorded, and the drain goes on with the next entry (A). A network error stops the drain until the next probe. An entry whose 409 comes from its own earlier, accepted send (a crash between accept and removal) is recognised by content: when the host's current bytes equal the entry's body the entry is simply dropped, no conflict (A; a read of the host's version decides it). Crash rule: never remove an entry before the host accepted it; never send an entry that was already removed.

**4. Conflicts.** Recorded on a 409 of a page write or of a drain, and (renderer side, rule 6) for a tab with unsaved edits under a remote change. A conflict is `{ library, path, mineRev: the entry's base revision, theirsRev: the host's revision, theirsPC: the last writer's device name from the host (header `X-Distill-PC` of the GET, `pc` of the 409 body and of change events; "unknown" if none), detectedAt }`; the writer's text is held durably in the queue (a page write that gets a 409 is queued as the conflict's `mine`). It lists in `SyncSnapshot.conflicts` until resolved, across restarts (the next drain finds the entry stale again). A second 409 for a note already in conflict replaces `theirsRev`/`theirsPC` and keeps the first `mineRev`.

**5. Resolution** (`distill:sync:resolve`; the window only chooses, Distill writes). Every write below is a `Store` call with a revision precondition; any 409 on the way becomes a new conflict against the newest version and the result `{ ok: false, conflict: true, serverRev }`, nothing overwritten.
- **copy `{ choice: "copy", copyPath }`**: `create(copyPath, mine)` (`If-None-Match: *`; a taken path rejects `exists`, nothing changes, the conflict stays). The host's version of the note stays untouched (same bytes, same revision); this PC's cache and tab for the note become theirs. Result `{ ok: true, rev: theirsRev, copyPath }`. The copy of a note's new `.assets/` files is not tested (A).
- **merge `{ choice: "merge", text }`**: one PUT of `text` (UTF-8 exact) with `If-Match: <current revision = theirsRev>`. Result `{ ok: true, rev }`.
- **overwrite `{ choice: "overwrite" }`**: first the host's current version is written to `.distill/trash/<date>/<library-relative path>` under the library root (`trashPathFor`, created with `If-None-Match: *`, bytes identical), then this PC's text is PUT with `If-Match: <current revision>`. Trash first: a crash between the two loses nothing. Result `{ ok: true, rev }`. (A: the Trash dialog does not list it yet; recoverable by file.)
After an `ok` result: the conflict and the queue entry are gone, the cache holds the resulting text and rev (`read` returns it), the sync state is `online` again. `resolve` for a note with no open conflict rejects `not-found`; a malformed resolution rejects `invalid` before anything happens.

**6. Remote change under a tab** (renderer). A change event for the open note: clean tab => reload, no banner, no write (T5, unchanged). Tab with unsaved edits, **Shared** library, bridge with `sync` => the tab is flushed through the normal write (its old base revision), so the host's 409 makes the conflict; the T5 banner `changed-on-disk` is **not** shown for such a tab. Local libraries, and bridges with no `sync` member, keep T5's banner and buttons exactly.

**7. IPC channels** (all check the sender like the T5 ones; replies `{ ok, value | error }`): `distill:sync:state` () -> `SyncSnapshot`; `distill:sync:subscribe` (subId) / `distill:sync:unsubscribe` (subId) (events `distill:sync-event` (subId, `SyncSnapshot`) on every change of the snapshot); `distill:sync:conflict` (library, path) -> `ConflictRequest | null`; `distill:sync:resolve` (library, path, `ConflictResolution`) -> `ResolveResult`.

**8. Test hook** (main process, not packaged and `DISTILL_E2E=1` only): `globalThis.__distillMain.sync.killDrain({ after: n, phase })` arms a kill: at the `n`-th (1-based, counted from process start) drain step's `phase` the process ends at once with SIGKILL (no cleanup, no flush). `phase` `"before-send"`: before the step's PUT is sent; `"after-accept"`: after the host accepted it and before its queue entry is removed. `main.cjs` implements it through `onDrainStep`. `onDrainStep` is awaited by the drain and never caught: a throw or a promise that never settles is a crash (Vitest simulates the kill with the second).

**9. Where nothing changes (A).** `store.*` on Local libraries; the browser tests' fake bridges (no `sync`, no `jolt` member): behaviour, `changed-on-disk` banner and `syncState` as before.

## Platform and bridge (`src/platform/`, `electron/preload.cjs`)
```ts
Platform.sync: {
  state(): Promise<SyncSnapshot | null>                   // null when the bridge has no `sync` member (web build, browser fake bridges)
  onChange(cb: (s: SyncSnapshot) => void): () => void     // returns the unsubscribe
  conflict(library: string, path: string): Promise<ConflictRequest | null>
  resolve(library: string, path: string, r: ConflictResolution): Promise<ResolveResult>   // a malformed r throws before the bridge is called
}
Platform.jolt: { resolveConflict(req: ConflictRequest): Promise<ConflictResolution | null> }   // null = the window was closed with no choice (A)
```
`window.distill.sync = { state, onChange, conflict, resolve }` (preload, over the channels above; replies checked with zod in `desktop.ts`). `window.distill.jolt` is **optional**: when the bridge has it (the real Jolt through the Netting Agent later, or the browser tests' fake) `platform.jolt.resolveConflict` calls it and checks its answer (the three shapes or null); when it has not, the desktop platform asks **the in-app window** (below), which is the fake Jolt of ISSUES 8. `web.ts`: `sync.state()` resolves `null`, every other member throws "… is not available on web". The renderer's conflict controller opens the window (or calls the bridge) once for each new conflict in a snapshot, for any note, open in a tab or not; then calls `platform.sync.resolve` with the answer; a `null` answer resolves nothing.

## The conflict window (in-app, design screen 7; `src/sync/ConflictWindow.tsx`)
A modal `role="dialog"` over the page (A: not a second OS window; Jolt's real one is, later). Escape and `conflict-close` close it with no choice. **Steps** (one window): the **pick** step; **Merge…** shows the **merge** step (`Back` returns to pick); the three buttons and `Save merged version` answer and close the window. There is no result step (A, differs from the design's prototype): the app applies the choice at once and shows `conflict-notice`.

| Test id | Contract |
| --- | --- |
| `conflict-window` | the dialog; present only while open |
| `conflict-titlebar`, `conflict-title`, `conflict-path`, `conflict-revs` | "Jolt · Conflict"; `<libraryName>/<path>` (e.g. `Plant/Conveyor retrofit.md`); "base rev <baseRev> · server rev <theirsRev>" in mono |
| `conflict-close` | the close button (`aria-label="Close"`) |
| `conflict-mine`, `conflict-theirs` | column headers: "This PC · pc-1 · …", "Netting · from pc-2 · …" |
| `conflict-mine-text`, `conflict-theirs-text` | each version's text (`pre`); changed lines inside are `conflict-change` blocks (lines that differ from `base`; all lines when `base` is null) |
| `conflict-summary` | "N changes don't overlap · M does" (`merge3`'s `nonOverlapping`, `overlaps`) |
| `conflict-copy`, `conflict-merge`, `conflict-overwrite` | buttons named "Save as a copy", "Merge…", "Overwrite" |
| `conflict-merge-view`, `conflict-merge-intro`, `conflict-merged-text` | the merge step; "Changes that don't overlap are already in. Choose for the one that does:"; the merged text with every non-overlapping change in and the overlap shown by the current pick |
| `merge-overlap` (one per overlap, in order; `data-index`), `keep-mine`, `keep-theirs`, `keep-both`, `merge-overlap-preview` | inside each overlap box: three buttons "Keep mine (pc-1)", "Keep theirs (pc-2)", "Keep both" with `aria-pressed` (default `keep-theirs`, as the design); the preview shows what the pick gives. No overlap => no `merge-overlap` |
| `conflict-back`, `conflict-save-merged` | "Back", "Save merged version" (answers `{ choice: "merge", text: merge3(...).text(picks) }`) |
| `conflict-notice` | `role="status"`, in the page after a choice was applied: copy -> names the copy file (without `.md`); overwrite -> says the replaced version is in the trash (/trash/i); merge -> says merged |

The answers: copy `{ choice: "copy", copyPath: request.suggestedCopyPath }`, overwrite `{ choice: "overwrite" }`, merge `{ choice: "merge", text }`.

## Tab, pill, banner, state
- `tab-conflict`: inside the `tab` of a note that has an open conflict (the T5 contract's slot); text "Conflict" (capitals by text or CSS); clicking it opens the window again for that conflict; removed when the conflict is resolved; absent for every other tab.
- `sync-pill` (T1 id) text: `no-host` "No Netting host", `online` "Synced", `syncing` "Syncing", `offline` "Offline" or "Offline, n queued" (n >= 1), `conflict` "Conflict · n" (n = open conflicts; design). With a bridge that has no `sync`, the T4 texts as now.
- `conflict-banner`: above the editor while the **active** tab has an open conflict (design: a 36 px strip, "**Conflict** · this page changed on pc-2 while pc-1 was …. Nothing is lost until you choose."); text starts with "Conflict" and contains "Nothing is lost until you choose".
- `state()` (version stays 1; extras allowed as before): `sync: SyncSnapshot` exactly `{ state, queued, conflicts }` (the ticket's shape; each conflict is a `ConflictInfo`); `tabs[i].conflict?: boolean` true while that tab's note has an open conflict. `syncState` keeps its T3/T4 values (`"no-host" | "online" | "offline"`). Without a `sync` member in the bridge: `sync = { state: <syncState>, queued: 0, conflicts: [] }`.

## Environment and hooks
- `DISTILL_PC_NAME` (main process; unpackaged with `DISTILL_E2E=1` only, like `DISTILL_NETTING_URL`): this PC's name for the run; otherwise the OS host name.
- `globalThis.__distillMain.sync.killDrain` (above). `reference/HOOK.md` gets the new fields and variables (the Coder updates it).
- Headers (A, extend ISSUES 2's adapter): the adapter sends `X-Distill-PC: <pcName>` on every request. The fake host stores the last writer's name per file and answers it as the `X-Distill-PC` header of `GET`, as `pc` in the 409 body and in change events.

## Fake Jolt (`test/fake-jolt/index.ts`; the Coder writes it, `t8-fake-jolt.test.ts` is its definition)
```ts
export type Answer = "copy" | "overwrite" | "close" | { choice: "merge"; picks?: MergePick[] } | ((req: ConflictRequest) => Answer)
export interface FakeJolt {
  resolveConflict(req: ConflictRequest): Promise<ConflictResolution | null>   // the platform's `jolt.resolveConflict`
  answer(...next: Answer[]): void        // answers used once each, in order
  readonly calls: ConflictRequest[]      // copies, in order, also of a call that had no answer
}
export function createFakeJolt(): FakeJolt
```
`"copy"` -> `{ choice: "copy", copyPath: req.suggestedCopyPath }`; `"overwrite"` -> `{ choice: "overwrite" }`; `"close"` -> `null`; merge -> `{ choice: "merge", text: merge3(req.base, req.mine, req.theirs).text(picks) }`; no answer left -> rejects "no answer scripted". Assign it to `window.distill.jolt` and the app uses it instead of the in-app window; the in-app window is the same behaviour with a UI (ISSUES 8).

## Fake host additions (done, `test/fake-netting/index.ts`; Lydia, additive, `t8-fake-netting.test.ts`)
`seed` / `externalWrite(path, content, { pc? })` name the writer; `lastPC(path)`; `writes(): HostWrite[]` (every PUT, DELETE and POST with `seq`, `at` (Date.now()), `method`, `path`, `ifMatch`, `ifNoneMatch`, `pc`, `status`) and `clearWrites()`; header `X-Distill-PC` read on every request and answered as above; the 409 body carries `pc`. The fake host stays on loopback.

## Choices (A) and questions for Grant
1. **The device name in a copy name has no brackets** (`Note (copy from pc-1 2026-12-14).md`): the spec's `[pc-2]` reads as the repository's placeholder marker; design screen 7 shows no brackets. Grant to confirm.
2. The date in a copy name and a trash path is the UTC day, as T3's trash.
3. `queued` does not count entries held by a conflict; the pill shows "Conflict · n" then.
4. Merge: same-point inserts by both sides are an overlap (diff3); `updated` is never asked (later value wins).
5. A page write that gets a 409 is stored in the queue as the conflict's `mine` (durable across a restart); `base` comes from the cache's kept base version; unknown base => two-way merge.
6. Overwrite writes the trash copy first; the Trash dialog does not list it (no host API); recoverable by file.
7. After a close with no choice the conflict stays open and nothing is written; the window opens by itself once per conflict, then only from the badge.
8. The window is in-app, one dialog with three steps; no result step.
9. Local libraries and bridges without `sync` keep the T5 banner (so no T3 to T6 test changes). Grant may want Local conflicts in the window too (SPEC "External edits" says so): a later change, with a test change.

## Planner-approved test change (ISSUES 56)
`e2e-electron/t1-electron.spec.ts`, "main-process hook exists and has only ...": `Object.keys(__distillMain).sort()` was `["windowIcon"]`, now `["sync", "windowIcon"]` (no other hooks exposed). `sync` must be an ordinary enumerable key of `__distillMain` (not hidden as non-enumerable). Lydia, Planner-approved; Grant to confirm. The test is red until the app does this.

## Not covered (left to later tasks or the Coder)
The copy of a note's new `.assets/` files on "Save as a copy"; the real Jolt call and its Agent; the Trash dialog listing the overwritten version; creating a new Shared note while offline; renaming, moving or deleting a Shared note offline; live co-editing; more than two PCs at once beyond `pc-3` as a named writer; `fsync` and re-hash of the Local write (ISSUES 24, a Local-store change); the status bar's T14 wording.

## Round 2 (Lydia, tests for review r1, `../../reviews/T8-review-r1.md`; Planner-approved)
Written before the code. The round 1 tests are untouched. Planner choices (A) until Grant answers questions 1 and 2 of the review: **(a)** a queued write the host refuses with something other than 409 is a conflict whose host side is missing; **(b)** changes that touch are asked. Everything below marked **(A)** is my smallest reading; if it looks wrong, put a row in `ISSUES.md`, do not edit the tests.

| File | Runs | Covers |
| --- | --- | --- |
| `test/t8-r2-engine.test.ts` | `pnpm test` | `createSyncEngine` over an in-memory host (held requests, scripted refusals): must-fix 1, 2, 3, should-fix 1, 2 (move, rename, delete) |
| `test/t8-r2-ipc.test.ts` | `pnpm test` | `registerIpc` over the fake host: should-fix 2 (transfer too), 3, 4 (a hung host, real 10 s), 5 |
| `test/t8-r2-timeout.test.ts` | `pnpm test` | should-fix 4 at the adapter, fake timers |
| `test/t8-r2-merge.test.ts` | `pnpm test` | choice (b), `merge3` |
| `e2e/t8-round2.spec.ts` | `pnpm e2e` | a conflict whose host side is missing: pill, badge, window |
| `test/fake-netting/index.ts` | | additive: `setHang(boolean)` (requests are accepted and never answered; off drops them) |

**Must-fix 1, a page write is never lost by a drain.** After a drain's PUT (or its content-match read, or a resolution's host call) an entry is removed only if its body is still the one that was sent / decided on; otherwise it stays queued with the newer body and its `baseRev` is the revision the host accepted (the cache and `aliases` know it). Right before each send the entry is re-read from the queue. Tests: host and page end with the newest text, no conflict, no 409 in the host log; the revision the page's last write returned is still good for the next write. After a copy / merge / overwrite resolution a page write that landed meanwhile is on the host or still in the queue (A: as a new entry or a conflict; it must not overwrite the resolution's text silently, so the tests only require "not gone").

**Must-fix 2, BOM.** The queue body and every text of a `ConflictRequest` (`mine`, `theirs`, `base`) are decoded with `ignoreBOM: true`, so a leading U+FEFF stays in the string; encoding it gives `EF BB BF` again. An offline write, its queued read, the drain, Save as a copy, Overwrite (and its trash copy) and a merge text keep the bytes.

**Must-fix 3, a refused queued write (A, choice a).** In the drain a `StoreError` that is not `offline` (the tests use `not-found` and `bad-path`) is not skipped: the entry is held as an open conflict whose host side is missing, once (the drain does not ask again at each tick; `attempts` does not climb). Shapes: `ConflictInfo` gets the optional `hostMissing?: true` (present only then; `theirsRev` is `""`, `theirsPC` `"unknown"`); `ConflictRequest.theirs` becomes `string | null` (`null` then; `theirsRev` `""`; `mine`, `suggestedCopyPath` as always); `base` as known. The snapshot is `state: "conflict"`, `queued` 0 (an entry held by a conflict is not counted), so the pill reads "Conflict · n", never "Synced" and never "online" while it waits. `resolve` with **copy** creates the copy with `If-None-Match: *`, never reads or writes the missing note, clears the conflict and the entry. **merge** and **overwrite** reject with a `StoreError` and write nothing; the conflict and the text stay. Window: `conflict-copy` enabled, `conflict-merge` and `conflict-overwrite` disabled, `conflict-host-missing` (new test id) explains it, text containing "moved or deleted"; the platform schema accepts `theirs: null`. Not decided (question for the Planner): a transient host error (HTTP 500, `invalid`) is not tested; a page write to a note the host lost while the host is up still rejects `not-found` to the page, which keeps its text.

**Should-fix 1, the merge base.** A host read for the index must not replace the base a tab or a queue entry was based on: the base is kept per revision (A) for as long as an entry or conflict uses it. Test: tab read r1, index read r2, the save on r1 gets 409: `base` is the r1 text, `merge3` finds no overlap for edits on distant lines.

**Should-fix 2, move / rename / delete / transfer (A: refused, not carried along).** A note with an open conflict is refused with a notice, message matching /resolve the conflict first/i; a note with a queued entry still waiting or being sent matching /still saving/i. The host is not asked, entry and conflict stay; other notes move as before; after resolution or the drain the operation works. The error code is the Coder's (`StoreError`, any code); `transfer` is refused the same way (it uses the raw stores today).

**Should-fix 3, Overwrite.** It writes over the revision the window showed (`conflict.theirsRev`, the one `sync.conflict` last returned). If the host has a newer one, the answer is `{ ok: false, conflict: true, serverRev: <newest> }` before any request that writes (A: no trash copy either), the conflict is re-recorded against the newest version, and the next window shows it.

**Should-fix 4, timeouts.** Each request of the Shared adapter except the change feed (`watch`) is aborted after 10 s, including a reply whose body stalls, and reads as `StoreError("offline")` (`status()` gives `"offline"`). The tests need it unfinished at 4 s and finished by 11 s. Over the fake host (`setHang`): a page write during a hung host reports `{ ok: true }` within 16 s, the state is `offline`, 1 queued, and the text lands when the host answers again.

**Should-fix 5.** `ConflictResolution` copy `copyPath` must end in `.md` (case-insensitive), refused as `bad-path` (or `invalid` by the schema) before anything happens.

**Choice (b), adjacent changes.** Two hunks that touch (one ends at the line where the other starts: edits on neighbouring lines, an insert or delete at the edge of the other's change) form one overlap; one unchanged base line between keeps them apart; the same change on both sides is still applied once. Checked against every existing merge expectation (`t8-merge.test.ts`, the window and Electron specs' fixtures) with a patched `touches` (`a.b0 <= b.b1 && b.b0 <= a.b1`): all stay green, so no existing expectation changes.

**Not covered.** An Electron end-to-end for the held-PUT race (the fake host has no held-request hook; the in-memory host in `t8-r2-engine.test.ts` is the proof); Nits 1 to 6 of the review.
