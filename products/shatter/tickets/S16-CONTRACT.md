# S16 contract (what the acceptance tests check)

Written by Lydia (Tester) before the code, from `S16.md`. Hrongar builds to the names below; the tests are the definition of done. A wrong test goes to `ISSUES.md`, never edited by the Coder. Placeholders only: this repository is public. Lines marked (A) are assumptions the tests rely on.

Tests: `app/src/frag/threads.test.ts` (units), `app/src/frag/FragAdapter.s16.test.tsx` (hook, keeper, sidebar parts), `app/e2e-electron/s16-frag-demo.spec.ts` (real Electron, S13's fake launcher, Frag's fake claude). No browser e2e: the Frag sidebar exists only with `window.fragHost` (desktop), and `e2e/t5-clipboard.spec.ts` requires the browser sidebar to have no Frag.

Frag T9 keys a thread by the document shown (file name + size, page URL), but `packages/frag` has no Host API for it: the thread is picked by Shatter (A, S16.md default 4). The Coder writes an `ISSUES.md` row for Frag's next run; `packages/frag` is not edited. Existing tests (`FragAdapter-review`, `FragSidebarParts`, `host`, `frag.spec.ts`) stay green and unedited.

## 1. Units: `src/frag/threads.ts` (new) and `host.ts`

```ts
export function threadKeyOf(view: { kind: "web" | "vnc"; url: string } | null, sessionId: string): string;
export function demoAppName(url: string, rows: readonly { name: string; port: number }[]): string | null;
```
- `threadKeyOf`: web view = S14 `appKey(url)` (`http://localhost:4401/hoard/items/7?x=1` gives `http://localhost:4401/hoard`; `http://localhost:4402/` gives `http://localhost:4402`); the session plays no part, so all Hoard pages in any session are one thread and Hoard and Frag are two. VNC view, no view, or a web url `appKey` cannot read (null): the session id (today's key).
- `demoAppName`: the row's `name` when the url is an http(s) URL with host exactly `localhost`, an explicit port, and a row with that port; else `null` (another host, `127.0.0.1`, no port, no rows, bad url).
- `ShatterView` gains `app?: string`. `viewLabel(view)`: `Shatter · <app>` when `app` is set; else as today (`Shatter · <node>:<port>`, so a localhost view without a row is `Shatter · localhost:<port>`, a `127.0.0.1` page keeps `Shatter · 127.0.0.1:<port>`, a view with no port is `Shatter · <session>`). The capture's `label`, `listViewingAreas`, `getContext().area` all use it.

## 2. `src/frag/FragAdapter.tsx`

- `FragShellState.builds?: readonly { name: string; port: number }[]` (Shell passes the launcher's last `/status` rows, the `builds` state S13 keeps). `useFragAdapter` sets `ShatterView.app = demoAppName(url, builds)` for a web view.
- `FragAdapter.threadKey: string | null`: `threadKeyOf(view, session.id)` for the session in front, `null` with no session.
- `FragKeeper`: keyed by a thread key (any string). `KeptPanel` gains `key: string`; `sessionId` stays as an alias with the same value, so existing tests need no edit. `get(key)` is one panel per key. `keepOnly(ids)` drops only panels whose key is not an app key (A: a key that starts with `http://` or `https://` is an app thread and is never dropped when a session is deleted; threads are in memory, so they end with the window).
- `FragSidebarParts` gains `threadKey?: string | null` (default `sessionId`, so every existing test is unchanged). The thread, header and composer shown are the panel of `threadKey`; `sessionId` still decides "Open a session to ask Frag." (null) and is what `onPin(sessionId, text)` receives: the session in front at the click, not the key (Pin to Clipboard files the clip in that session).
- Capture: unchanged code path (`captureRect()` = the one `[data-frag-capture]`, S14's `web-frame`), rounded outward. In a Phone or Tablet frame the captured rect is `web-frame`'s on-screen rect, not `web-ground`. Stale view: no capture, `noPictureReason` says stale (unchanged).

## 3. Shell wiring and the hook

- Shell passes `builds` to `useFragAdapter` and `threadKey={frag.threadKey}` to `FragSidebarParts`.
- Hook (`reference/HOOK.md`, version 1): `window.__shatter.state().frag?: { threadKey: string | null; label: string | null; threads: string[] }`, present only when `window.fragHost` exists (desktop; absent in the browser build and jsdom, so `Shell.test.tsx`'s exact state stays). `threadKey` = `FragAdapter.threadKey`; `label` = `viewLabel` of the view in front (`null` when none); `threads` = the keys of all kept panels (any order).
- Thread keys for the demo apps in the e2e: `http://localhost:<port>/hoard` (Open of a row with `path: "/hoard/"`) and `http://localhost:<port>` (`path: "/"`). Labels `Shatter · hoard`, `Shatter · frag` (the fake launcher's row names).

## 4. Flows the e2e pins (S13 Open, Builds rows started)

1. Two session tabs (New session, Open hoard; New session, Open frag): a question in each lands in its own thread (thumbnail label `Shatter · hoard` / `Shatter · frag`, one PNG each in `Frag/Local/captures`); the tab bar switches the thread and `frag.threadKey` both ways; a second question in Hoard's tab goes to Hoard's thread (3 PNGs in all).
2. One session: Open hoard, ask; Open frag (replaces the view, S13 (A)): empty thread, ask; Open hoard again: Hoard's history is back; `frag.threads` has exactly the two keys. Key by app, not by session.
3. No session in front: Open creates `Project Iron demos`; key and label as above.
4. Phone frame on Hoard: the PNG is `web-frame`'s rect rounded outward (within 2 device px), narrower than `web-ground`, aspect 412:915; the thread is still Hoard's.
- Not in the e2e (A): a stale demo view (the launcher's Stop does not stall a loaded page); it is covered by `FragAdapter.s16.test.tsx` and `frag.spec.ts`.
