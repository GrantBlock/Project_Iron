# T6 review, round 1

Reviewer: Farengar (Reviewer, Team A). Branch `jolt/T6-clipboard` at 640e231 (tests 0f46184 by Lydia; build 1900c0d, 640e231 by Hrongar), diffed against `origin/jolt/run`: 46 files under `products/jolt`.

## Results (run by me in `products/jolt/app`)

| Command | Result |
| --- | --- |
| `pnpm test` | 22 files, 311 tests passed |
| `pnpm lint` | clean |
| `pnpm build` | passed |
| `pnpm e2e --trace off` | 66 passed (22 of them `t6-clipboard`) |
| `xvfb-run -a pnpm e2e:electron` | 19 passed (5 of them `t6-clipboard`) |
| `pnpm ref --trace off` | 54 passed, 2 failed, both on the prototype project: ISSUES 5 (theme) and ISSUES 13 (History marker). Exactly the two known failures; the app project passes every T6 reference spec |

Screenshot (1440 x 900, deviceScaleFactor 1, app on the fakes vs `design/prototype/index.html`; not committed): the Clipboard column matches the prototype's layout: header with Clear and collapse, sync switch, All/Text/Images/Code pills, Pinned then Recent, cards with preview or thumbnail, PC . app . time. Differences, all by design or contract: Device and App selects row (SPEC screen 3), a type label on each card, no pin marker or status dot (T7), Pinned empty, the sync text is cut with an ellipsis instead of wrapping (nit 4). No servers left running.

## Checked and fine

- **Ticket and contract:** items 1-7 are present; every test id, channel and hook of `test/T6-CONTRACT.md` exists; `__jolt.state().clips` is exactly `{ count, filter }`; collapse to the 44 px strip works; History limits are not applied by Jolt (J5).
- **Lydia's files unchanged:** `git diff 0f46184 HEAD` over her specs, helpers, `fakes-control.ts`, `global-setup.ts`, the four `src/clipboard/*.test.ts`, `T6-CONTRACT.md`, the shim-additions file, `SPECS.md` is empty. The Coder changed only `native.test.ts` (one extra `clipboard` stub and the new BRIDGE_KEYS entry) and `refState.test.ts` (the `clips` field), both Coder-owned T1/T2 tests needing the T6 field, plus its own `native/clipboard.test.ts`. The shim-additions merged into `proto-shim.js` match the `.txt` Lydia wrote. No test weakened.
- **Lane, SPDX, deps, tokens, secrets:** only `products/jolt/app/**` and `products/jolt/ISSUES.md` (row 17). Every new `.ts/.tsx/.cjs/.css` file has `AGPL-3.0-only`. `package.json` and the lockfile are unchanged. The only literal pixel values are new tokens in `shell.css`; `clipboard.css` uses `var(--...)` only. No secret-shaped values, real names, IPs or addresses (only 127.0.0.1 and synthetic seeds).
- **Stub never leaks:** `strip.ts` builds a stub from an allow-list of fields (the raw object's `content`, `blobRef`, `preview` and rule id are never read), fails closed on an unknown status, and runs in three places: the main process (`list`, `noteChange`, the SSE `clipChangeOf` in `agentClient.ts` before any schema or listener), the bridge source in the page (`stripClipList`, `stripChange`) and the browser build's source. Error paths carry fixed texts only (`The Agent answered 404.`, schema failures are dropped silently, no logging of clip data). Toasts name only the action, an error cause or a clean clip's save name. The `ipcLog` hook exists only when `testHookEnabled` (JOLT_E2E and unpackaged); `clipboardIpcLog` sits in the same `if (testHook)`.
- **`content(id)` refuses stubs:** main keeps `known` (stripped clips with their status); `content` refuses an id the list never gave and any stub before a request is made. Text comes from the held clip, PNG from `/v1/clips/:id/blob` of a clean image or snip only.
- **No request but Delete names a stub id:** `imageOf`, `copy`, `save`, `refuseStub` in both sources all refuse stubs before any request; the thumbnail effect skips stubs; Delete sends `DELETE /v1/clips/:id` only. Copy and Save buttons are not rendered on a stub row, and `copy`/`save` check again.
- **IPC:** the five new channels go through `registerBridge`'s `handle` (sender check on `senderFrame.url`); `jolt:clipboard-changed` is sent only while the window shows Jolt's own page. Arguments: ids are non-empty strings of at most 200 characters; `write` accepts exactly `{kind,text}` or `{kind,mime:"image/png",base64}` (keys compared), text and image capped at 64 MiB, strict base64, PNG signature, `nativeImage.isEmpty()` check. preload and BRIDGE_KEYS tests keep `preload.cjs` in step.
- **XSS:** clip previews, names, devices and apps render as React text; no `dangerouslySetInnerHTML`, `innerHTML` or Markdown renderer. Thumbnails: `<img src>` is only a `blob:` URL the page built from the Agent blob bytes with type `image/png`, revoked when the clip leaves; no clip field is ever a URL.
- **Save to Shared naming:** `/Inbox/` plus a name with `\ / : * ? " < > |`, control characters, leading/trailing space and dots removed, 60 characters, Windows reserved names (also before an extension) falling back to `clip-<UTC time>`, `(n)` suffix against the folder's names and a 409 retry. No path separator can survive.
- **Latency, no polling:** a capture arrives on the Agent's event stream (main process forwards it, or the browser build's client); the list is read at start, on stream reopen and when Netting returns. The only timer is a 30 s redraw of relative times. e2e shows rows within 1 s.
- **T3 address-bar fix:** CSS only, inside the existing narrow-window media query (`min-width`, `overflow: hidden` on `.addr`); the desktop rules are untouched and every T3 e2e, Electron and reference spec still passes. The `Modal` export and `api`/`refreshDevices` in `useExplorer` are additive.

## Required changes

None.

## Nits (no change needed to merge)

1. **Hash and size of a stub reach the page.** `strip.ts` keeps `size` and `sha256` of a masked or blocked clip (the schema requires them), while SPEC Security says only type, time, device, app and rule id are kept. Neither is rendered or logged. The `sha256` of a blocked secret is a content derivative; for a low-entropy secret it can be brute-forced by anyone who can read the page's memory. Suggest the Planner decide with ISSUES 16: either the Agent sends a placeholder for non-clean clips (schema refine with the `preview` one), or Jolt overwrites `sha256`/`size` with placeholders in `strip.ts`.
2. **Save name:** zero-width and bidirectional-control characters (U+200B-U+200F, U+202A-U+202E, U+2066-U+2069) are not removed, so a clip line can spoof an extension in the Inbox. Add them to `FORBIDDEN`. Reserved names `CONIN$`, `CONOUT$` and superscript `COM¹` are not in the list either (Windows treats them as devices).
3. **No direct unit test for `strip.ts`** (covered through `native/clipboard.test.ts` and the e2e leak tests). A small table test (every status, unknown status, extra fields, non-objects) would pin the allow-list.
4. **Stale image cache:** if a clean image id is later re-sent as a stub, `images`/`thumbUrls` keep the old bytes until the id leaves the list (never shown: the row checks `isStub`). Drop them when a clip turns into a stub. The sync switch text is cut with an ellipsis at three or more PCs; the prototype wraps.
5. **ISSUES 17 (1):** the `preview: ""` refine is left to the Planner, as it says; the page and main process are safe either way. No action for the Coder.

## Verdict

**Approved.** 0 required changes, 5 nits. Ready for the tester's pass and Grant's merge.

Farengar (Reviewer, Team A)
