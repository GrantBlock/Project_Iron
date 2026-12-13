# T9b — .jolt and .zip open as folders; add photos/snips to a session; Update / Merge

**Level:** Stretch · **Branch:** `jolt/T9b-jolt-format` · **Depends on:** T3 · **Covers:** SPEC ".jolt files", Netting OPEN 3 (A), README ".jolt format".

## Goal
Jolt opens `.jolt` and `.zip` files like folders, can add photos and snips to an app-session .jolt, and resolves .jolt conflicts with Update / Merge.

## Files in scope
`products/jolt/format/**` (new package `@netting/jolt-format`, Apache-2.0; location is Netting OPEN 5, A), `products/jolt/app/**`. Read only everywhere in this run: `products/collide/`, `products/shatter/`, `products/frag/`, `products/netting/`, `products/jolt/design/`, `design/app-icons/Jolt/`. SPDX header on every source file: `AGPL-3.0-only` in `app/`, `Apache-2.0` in `client/`, `clip-filter/`, `format/`. Design tokens only. Synthetic data only (no real device names, tailnet names, IPs or secrets). The .jolt spec rev 3 is not in the repo; use `products/netting/README.md` ".jolt file format" (read only) and mark gaps (A).

## Build
1. `@netting/jolt-format`: `readJolt(bytes)` → `{ manifest, entries }`, `writeJolt(...)`, manifest zod schema (`kind`: generic | app-session, `ownerApp?`: collide | frag, title, created, modified, entries), layout `manifest.json`, `content/`, `assets/`, `preview/thumb.png`; a plain `.zip` reads as generic with a synthesised manifest. `export(itemId, target, purpose)` stub (J-F3). Zip library: Collide's list if it has one, else `fflate` (PLAN.md pre-approval, record it).
2. App: a .jolt/.zip row opens like a folder (address bar shows `…/name.jolt/content`), lists `content/` and `assets/`; read-only for generic zip (A), editable for app sessions.
3. Add to a session: in an app-session .jolt, **Add photos** / **Add snip** (file input; snip = image file in Run 1, A) writes into `assets/` and updates the manifest, then saves the .jolt back through the Agent/core with `ifVersion`.
4. On 409 for a .jolt: **Update** (newest wins, replaced version kept in history/Trash, A) or **Merge** (file lists combined; a file changed on both sides kept twice as `name (pc-2).ext`).
5. Item `format: "jolt"`, MIME `application/vnd.netting.jolt+zip`.

## Acceptance (Lydia writes these first)
- A fixture .jolt (generated in the test) opens, lists `content/` and `assets/`.
- A photo added in Jolt is in the zip after save (re-read the bytes from the fake core).
- A plain .zip opens as a generic folder.
- Update and Merge each produce the expected entries on a forced 409.
- Format package has Apache-2.0 SPDX and no imports from `app/`.

## Out of scope
Export renderers (stubs), Collide/Frag reading .jolt (their next runs).
