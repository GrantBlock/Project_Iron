<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# R2-5 contract the tests demand (Lydia): Clipboard sections per prototype v2

The Coder implements exactly this; the tests are the definition of done and are never edited by the Coder. (A) marks a choice the tests made where RUN2.md and the prototype are silent. Sources: `../../RUN2.md` (R2-5), the prototype `../../design/prototype/index.html` (`clipHtml()`, read only, 2026-12-15), `T6-CONTRACT.md`, `T7-CONTRACT.md`, `src/clipboard/ui.tsx`. Where this file and T6/T7 differ, this file wins (names and Clear placement only; every behaviour of T6/T7 stays).

| File | Runs | What it checks |
| --- | --- | --- |
| `e2e/r2-5-clip-sections.spec.ts` | `pnpm e2e` | headers and order, ` · offline`, empty texts, Clear placement and scope, filters and the PC select, striped stub, footer note and its limits |
| `e2e-electron/r2-5-clip-sections.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the same headers, texts, Clear, stub and footer through the main process |
| `reference/specs/t6-clipboard.spec.ts` (added tests; header regexes tightened) | `pnpm ref` (prototype and app) | v2 headers, Clear in This PC's header line, `All PCs` select, empty texts, footer note, blocked stub Delete only |
| `reference/specs/t7-pins.spec.ts` (regex tightened) | `pnpm ref` | `Pinned · on Netting · N` |
| T6/T7 e2e and Electron specs | `pnpm e2e`, `e2e:electron` | renamed only: `Pinned · on Netting · N`, `This PC · N`, `No pinned clips.`, `Nothing copied on this PC.`, `Nothing from other PCs.`, select name `Filter by PC`; behaviour checks unchanged |

## 1. Sections (inside `col-clipboard`)

| Where | What |
| --- | --- |
| Ids (decision) | **`data-section` values stay `pinned`, `recent`, `peers`.** `recent` is now the id of "This PC" (no churn: HOOK.md, state, `data-section` of rows, the shim and every test keep working). Only the visible text changes. |
| Pinned | `clip-section` `data-section="pinned"`, text exactly `Pinned · on Netting · N`; N = pinned rows after the filters. Offline (below): `Pinned · on Netting · N · offline`. |
| This PC | `clip-section` `data-section="recent"`, text exactly `This PC · N` (T6's N, without pinned clips); **never** an offline suffix (this PC's clips are always live). The text of the `clip-section` element is the title only: Clear is a sibling in the same header row, not inside it. |
| Other PCs | `clip-section` `data-section="peers"`, text exactly `Other PCs · N`; offline: `Other PCs · N · offline`. Always present (T7). |
| ` · offline` | While Netting is unreachable (the pill `unreachable`, J2, the same condition that sets `data-offline="true"` on pinned rows): the suffix is on Pinned and Other PCs; the last-known rows stay (T7). It goes within 10 s of Netting coming back. A single offline device does **not** add the suffix (A: v2's `S.off` is Netting only). |
| Empty texts | In the section, under its header, exactly `No pinned clips.`, `Nothing copied on this PC.`, `Nothing from other PCs.` (each when its section has 0 rows, with or without a filter); never shown when the section has rows. The old texts (`No pinned items.`, `Nothing recent.`, `No clips on other PCs.`) and the word `Recent` as a section name are gone. |
| Order | Pinned, This PC, Other PCs, then the footer note; DOM and vertical order. |

## 2. Clear

- One `Clear` button (`clip-clear`, name exactly **Clear**) in the column, **in This PC's header row**: on the same line as the `This PC · N` title, to its right, below the filters. **No Clear in the column header** (the row with the collapse button) and none on the other sections.
- It is `disabled` while This PC holds no clips (T6 (A), kept).
- It clears **this PC's history only**: the T6 dialog (`Clear clipboard history`, text naming this PC, Clear all / Cancel / Escape) is kept; **Clear all** sends one `DELETE {agent}/v1/clips` and nothing else (no pin or core request); pins and Other PCs rows stay. Toast (`role="status"`, the prototype's text): `Cleared this PC's clip history · pins kept`.

## 3. Filters

- Type filters unchanged: `clip-filters` holds exactly the four buttons All, Text, Images, Code.
- **PC select**: `data-testid="clip-device-filter"` (unchanged), accessible name now **Filter by PC** (v2's label; was `Device`), first option text **All PCs** (value `""`), then one option per PC with a clip in the list (T6). It narrows Pinned (by `sourceDevice`), This PC and Other PCs rows (T7 (A), now tested).
- **App filter kept (A)**: `clip-app-filter`, name `App`, first option `All apps`, beside the PC select. v2 has none; it is an app-only extra that T6 specified and tested, and nothing in R2-5 forbids it. Grant may drop it later; no reference spec uses it.

## 4. Stubs

- A blocked or masked row keeps its `clip-stub` text and gets a **striped band** `data-testid="clip-stub-stripe"` above it: an empty element, height at least 10 px, computed `background-image` containing `repeating-linear-gradient` (v2's `.ci .stub`). Clean rows have none.
- A selected stub has **Delete only** (no Copy, Pin, Save to Shared button at all): exactly one `<button>` named Delete. (Behaviour unchanged since T6; the checks are new on the reference side.)

## 5. Footer note

- `data-testid="clip-footnote"`, one element at the bottom of the column (below Other PCs), text exactly
  `Each PC keeps its last N clips (5–15, up to M MB). Pinned clips never expire. Blocked clips keep only a stub.`
- **N and M come from the Agent's current limits**: `GET {agent}/v1/settings/clips` → `historyMax` and `maxBytes / 1 048 576` (whole MB; the Agent only holds whole MB). Read when the page starts, when the event stream (re)opens, and again after Settings saves the limits (the footer shows the new numbers within 2 s of the Save, no reload). Defaults of a fresh fake Agent: 10 and 250. The `5–15` range is fixed text.
- While the Agent does not answer the note shows the last known numbers, or 10 and 250 before the first answer (A, not tested).
- Electron: the same numbers through the main process (default 10 / 250 is tested).

## 6. Reference harness

- `reference/proto-shim.js` is **not changed**: its v2 mapping already tags the This PC title span as `clip-section` / `recent`, and the reference specs find Clear by role and name (`Clear`) and by geometry, never by test id.
- `reference/t6-helpers.ts` `APP_SEED` gains one blocked stub (`ref-stub`, `os-private`, no content) so the app, like v2's This PC, holds a stub to check "Delete only" on.
- Known differences the reference specs tolerate: the prototype's Clear has no dialog and its select is named `Filter by PC` already; stripes, the App filter and the footer's live numbers are checked only in e2e.

## 7. Expected state before the Coder

New tests fail only for missing features: the headers `Pinned · on Netting · N` and `This PC · N`, the empty texts, ` · offline`, Clear moved, `Filter by PC`, `clip-stub-stripe`, `clip-footnote`. The reference specs pass on the prototype (v2) and fail on the app only for the first four.
