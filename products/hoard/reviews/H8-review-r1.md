# H8 review r1 (Farengar, Reviewer Team A)

Branch `hoard/H8-markdown` against `hoard/run` (H7 ignored). Checked: ticket, SPEC (Markdown view and edit, S2b, criterion 5, Offline conflicts), design, TEST-CONTRACT H8, ISSUES 12 and 30, build report. Run here: lint pass, unit tests pass, build pass, `e2e/h8-markdown.spec.ts` 28/28 (`HOARD_FAKE_PORT=4328`).

**Verdict: CHANGES.** The 412 path, If-Match, out-of-date banner, toolbar and XSS handling are sound, but two ways to lose or duplicate an edit remain.

## Must-fix
1. **A second save while the first is queued makes a conflict copy of the phone's own edit (ISSUES 30 (2); Planner wants coalescing).** `save()` calls `saveText(file, body, base.current, ...)`, and `base.current` is not advanced when a save is queued. Save, edit, save again offline: two `md-save` items with the same etag. The first lands, the second gets 412 and becomes `x (phone conflict).md`, so the phone conflicts with itself. Required: the second save replaces the queued `md-save` for the same `fileId` (new body, **original base etag kept**; add an outbox `replace`/update call, same item id and key) and does not enqueue. Also: if an `md-save` for the file is queued, never send a direct PUT (online again but not yet flushed, a direct PUT with the old base races the queue and the queued item then 412s). When the file is reopened with a save queued, show the queued body, not the stale cached text. Update ISSUES 30 (2) to say coalesce (Planner's rule).
2. **Unsaved text is lost on tab close, reload and Back.** There is no draft. SPEC data model lists `MdDraft fileId | newPath, baseEtag, body, savedAt`; grep finds no implementation. `md-back` calls `closeEditor` with dirty text and no prompt, and a reload or tab close drops the textarea. Required: persist a draft (debounced, in the client storage) keyed by file with the base etag; restore it on reopen (and for a New .md); clear it only after a 2xx or conflict copy or on an explicit discard; confirm before Back or Reload (out-of-date) discards dirty text. A queued save is already durable in the outbox; the draft covers the unsaved part.
3. **Test strength.** The tests do not cover the cases above, nor a conflict copy colliding with an existing `notes (phone conflict).md` (the app relies on the server's `(2)` rename and shows the returned name; correct, but unproven), nor two saves while offline, nor a draft surviving reload. Add them in a new spec or unit file (do not edit Lydia's `h8-markdown.spec.ts` without Grant's approval). The unit test `h8-outbox.test.ts` also needs a two-queued-saves case once coalescing exists.

## Nits
1. `newMdName`: `/` and `\` become `_` silently (fine), but `.`, `..`, `.md` alone (a dotfile with no name), trailing dots or spaces and Windows reserved names (`CON`, `NUL`) pass through. Block them with a message. Duplicate names are handled by the server's ` (2)` (fine).
2. Back from a New .md leaves an empty file in the folder; say so in the UI or delete-free alternative (create on first Save).
3. `conflictCopyName("a (phone conflict).md")` gives `a (phone conflict) (phone conflict).md`; strip an existing suffix.
4. Toolbar list/checkbox/heading prefix only the first line of a multi-line selection and do not toggle off.
5. The fake's id counter now starts at 1000 and is shared with pairing codes (`PAIR-...`); harmless, but ISSUES 30 (5) is a fake-only change, so mark it as such. Seeds `file-1`, `file-2` no longer collide.
6. Out-of-date Reload overwrites unsaved text, which the banner text ("kept until you reload") does say; a confirm would be kinder (see Must-fix 2).

## Checked and fine
If-Match is always sent (direct PUT and outbox). 412 goes to `POST /jolt/files` with key `<key>:conflict`, original untouched, editor moves to the copy so no second copy. Outbox maps 412 only with folder and name, otherwise rejected-with-conflict (ISSUES 12 kept). Preview renders unsaved text with H5's escaping renderer; XSS fixture passes. Banner ignores the phone's own etags and defers events while a save is in flight. No "callout" text. Lane respected; no secrets; no acceptance test edited (H5 test edits are Lydia's, noted).
