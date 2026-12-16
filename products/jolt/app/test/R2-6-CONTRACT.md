# R2-6 contract: the conflict window per prototype v2

Run 2, task R2-6 (`../../RUN2.md`). Tests (Lydia) are written first; the Coder (Hrongar) implements exactly this and never edits them. Builds on `T3-CONTRACT.md` sections 7 and 8 and `T9b-CONTRACT.md` (conflict part); everything not named here is unchanged (dialog name **Conflict**, `Escape` = Cancel, panels `conflict-mine` / `conflict-theirs` with their T3 `data-field` elements, diff, Merge reason, and every resolution). Source of the wording: the prototype's `renderDlg` (`design/prototype/index.html`, 2026-12-15). Anything marked (A) is a choice the tests made where the prototype is silent.

## Tests

| File | Command | Covers |
| --- | --- | --- |
| `e2e/r2-6-conflict.spec.ts` | `pnpm e2e` | v2 wording, column headers, button order and primary, notes, for a plain file and a `.jolt`; behaviour smoke (Cancel, Overwrite, Update) |
| `reference/specs/r2-6-conflict.spec.ts` (+ `reference/proto-shim-r26.js`, `reference/r26-helpers.ts`) | `pnpm ref` | plain file window on the prototype (`#conflict`) and on the app (a forced 409); the `.jolt` variant is in the e2e spec only (the reference harness has no `.jolt` fixtures) |

## 1. Text (exact)

| Element | Test id | Plain file | `.jolt` |
| --- | --- | --- | --- |
| Title | `conflict-title` | `<name> changed on two PCs` | same |
| Line | `conflict-line` | `Both versions were saved since this PC last synced. Choose how to keep them.` | same |
| Note | `conflict-note` | `Overwrite sends the other version to Trash.` | `Update keeps the replaced version in history. Merge combines the file lists; a file changed on both is kept twice as name (pc-2).ext.` |

`<name>` is the file's name (the T3 `name` field). The old title ("Conflict: <name> changed on another PC") and the old hint texts are gone. The note is a visible element inside the dialog (`role="dialog"`, name **Conflict**), as are title and line; the note is also the dialog's `aria-describedby` target (A, not tested).

## 2. Version columns

- Two columns, `conflict-mine` first in the DOM and on screen (left), then `conflict-theirs`. Each keeps its T3 fields.
- Each column starts with a header `data-field="head"` (new). Mine: `This PC · <pc> · <time>`; theirs: `<pc> · <time>`. `<pc>` is the device name of that version's `from` (the part before ` · ` in `data-field="from"`; synthetic fakes: `pc-1`, `pc-2`, `pc-3`; mine is always the Agent's PC, `pc-1`). `<time>` is the same text as the column's `modified` field. The header has `data-pc="<pc>"` (A).
- Plain file: the diff and the Merge reason stay as in T3 (below the columns). `.jolt`: no diff (T9b).

## 3. Buttons (exact names, order, primary)

The dialog's buttons in DOM order (the visual order is the same):

- Plain file: `Cancel` (kept from T3: Escape and the tests use it; it comes first and is the only one allowed besides the three), then `Save as a copy`, `Merge`, `Overwrite`. **Overwrite** is the primary button (class `primary`; no other button has it).
- `.jolt`: `Cancel`, `Merge`, `Update`, nothing else. **Update** is the primary button.
- Merge is disabled with a reason for a binary plain file, as T3.

## 4. Behaviour

Unchanged from T3 section 8 and T9b: Cancel writes nothing; Save as a copy writes `name (pc-1).ext`; Merge as before; Overwrite writes mine and puts the other version in Trash; Update keeps the replaced version (Trash, restorable). The e2e spec repeats one check each as a smoke test; the full checks stay in `t3-conflict.spec.ts` and `t9b-jolt.spec.ts`.

## 5. Reference spec and shim

`proto-shim-r26.js` (prototype only, loaded by `reference/r26-helpers.ts`; `proto-shim.js` and `proto-shim-t8.js` are not touched) gives the prototype's conflict window the same test ids: `conflict-title` (`.dlg h2`), `conflict-line` (`.dlg > p`), `conflict-mine` / `conflict-theirs` (first / second `.vers2 > div`), `data-field="head"` (`.vh`), `conflict-note` (`.dlgb .g`). The spec opens the prototype at `#conflict`; the app project forces a 409 on the harness's fake core. Specs read only these ids, roles and button names. The prototype has no Cancel in the plain window; the spec allows an optional first `Cancel`.
