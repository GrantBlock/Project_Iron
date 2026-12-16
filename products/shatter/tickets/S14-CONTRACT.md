# S14 contract (what the acceptance tests check)

Written by Lydia (Tester) before the code, from `S14.md`. Hrongar builds to the names below; the tests are the definition of done. A wrong test goes to `ISSUES.md`, never edited by the Coder. Placeholders only: this repository is public. Lines marked (A) are assumptions the tests rely on.

Tests: `src/shell/frames.test.ts` (units), `src/shell/ViewingArea.s14.test.tsx` (component), `e2e/s14-device-frame.spec.ts` (browser, `?fake`, iframe stand-in), `e2e-electron/s14-device-frame.spec.ts` (real `<webview>`).

## 1. Units: `src/shell/frames.ts`

```ts
export type DeviceFrame = "phone" | "tablet" | "fit";
export const FRAMES_KEY = "shatter.frames";
export const FRAME_SIZES: { phone: { width: 412; height: 915 }; tablet: { width: 834; height: 1194 } };
export function appKey(url: string): string | null;
export function loadFrames(storage?: Pick<Storage, "getItem">): Record<string, DeviceFrame>;
export function saveFrames(frames: Record<string, DeviceFrame>, storage?: Pick<Storage, "setItem">): void;
export function frameFor(frames: Record<string, DeviceFrame>, key: string | null): DeviceFrame;
export function setFrame(frames: Record<string, DeviceFrame>, key: string, frame: DeviceFrame): Record<string, DeviceFrame>;
export function frameLayout(area: { width: number; height: number }, frame: DeviceFrame): null | { width: number; height: number; scale: number; left: number; top: number };
```

- `appKey(url)`: origin + first path segment, no trailing slash, query and hash dropped, host lowercased, default port dropped (the `URL` origin). `http://localhost:4318/hoard/x?a=1#b` gives `http://localhost:4318/hoard`; `http://localhost:4318/` and `http://localhost:4318` give `http://localhost:4318`. A string that is not an http(s) URL gives `null`.
- `loadFrames`: reads `localStorage["shatter.frames"]` (default storage = `window.localStorage`), a JSON object `{ [appKey]: "phone" | "tablet" | "fit" }`. Bad JSON, a non-object (array, string, null), a storage that throws or is missing: `{}`. Entries whose value is not one of the three are dropped, the rest kept.
- `saveFrames`: writes the JSON under that key; never throws (a storage that throws is ignored).
- `frameFor(frames, key)`: the stored frame, else `"fit"` (also for a `null` key).
- `setFrame`: returns a new object, never mutates its argument.
- `frameLayout(area, frame)`: `null` for `"fit"`. Else `width`/`height` = the device size (layout size in CSS px: what the page sees), `scale = min(1, area.width / width, area.height / height)` (never upscales; the whole frame fits inside the area), `left`/`top` = the offset of the scaled box centred in the area: `(area.width - width * scale) / 2`, `(area.height - height * scale) / 2`. An empty area (a side <= 0) gives `scale: 0`, no NaN.

## 2. The control and the DOM (`ViewingArea.tsx`)

Props added to `ViewingArea`: `frame: DeviceFrame`, `onFrame: (f: DeviceFrame) => void`. The Shell reads `frameFor(loadFrames(), appKey(url))` when a web view opens, and saves on each change (so another tab and back, closing and reopening, a reload and a different shortcut to the same app all keep it).

- In the session bar (`role="toolbar"` named `Session bar`), web view only: a group (`role="group"`) named exactly `Device frame` with buttons exactly `Phone`, `Tablet`, `Fit`, each `aria-pressed` (exactly one `true`). Default `Fit`. Real buttons, so Tab / Enter / Space work. A VNC view's bar has no such group.
- `.webwrap` (the area, the ground) gets `data-testid="web-ground"`.
- A new element inside it, `data-testid="web-frame"`, holds the web view (`data-testid="web-view"`), and carries `data-frame="phone|tablet|fit"` and `data-frag-capture="web"` (moved from `.webwrap`; there is exactly one `[data-frag-capture]` in the document, so the rect Frag captures is the frame's on-screen rect: `captureRect()` in `src/frag/FragAdapter.tsx` is unchanged).
  - Fit: `web-frame` fills the ground, `web-view` fills `web-frame` (today's layout, T7 unchanged).
  - Phone / Tablet: `web-frame` is the device size in layout (`offsetWidth` x `offsetHeight` = 412 x 915 / 834 x 1194, so the page's `innerWidth` / `innerHeight` are those), centred in the ground, scaled down as a whole with a CSS `transform: scale(s)` (`frameLayout`) when the ground is smaller; never scaled up. Its on-screen rect (`getBoundingClientRect`) is the scaled box. A thin rounded border from tokens (A: the border is outside the 412 x 915, it does not shrink the page). `web-view` fills `web-frame`.
  - The View-only overlay (`view-only-overlay`) and the Control frame (`control-frame`) cover the framed box, not the empty ground (the overlay still takes every click on the page).
- Hook (`reference/HOOK.md`, version 1): `viewer.frame: "phone" | "tablet" | "fit"` of the active session's view; `"fit"` when `viewer.mode` is `"none"` and for VNC.
- Storage (browser and Electron renderer, per PC): `localStorage["shatter.frames"]`, e.g. `{"http://localhost:4318/hoard":"phone"}`. Fit may be stored or removed (A: the tests accept both for Fit).
- Out of scope (S14.md): user agent, touch, DPR, rotation.
