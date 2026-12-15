// SPDX-License-Identifier: AGPL-3.0-only
// T13: the mount API (test/T13-CONTRACT.md): `mountDistill(element, options)` and `clearDistillCache()`, the build's `mount.js`. The options are
// checked first: a bad option throws an Error whose message is the reason (never the token) before anything is drawn or any request made. One
// Distill at a time per page (review r1: they would share the one IndexedDB `distill`). The app itself is loaded on demand (its own chunk and
// styles), so this module stays small. `unmount()` saves every tab first, then stops everything, aborts requests in flight and closes IndexedDB;
// it returns a promise that settles when that is done.
import { DB_NAME } from "./memfs";
import { parseMountOptions } from "./options";

export type { MountOptions } from "./options";

type Win = Window & { __distillAssetBase?: string };
/** The mount on this page that has not finished unmounting, if any. */
let mounted: Promise<void> | null = null;
let live = false;

export function mountDistill(element: HTMLElement, options: unknown): { unmount(): Promise<void> } {
  if (!(element instanceof HTMLElement)) throw new Error("Distill mount: element must be a DOM element");
  if (live || mounted) throw new Error("Distill is already mounted on this page: unmount it first (one at a time)");
  const r = parseMountOptions(options);
  if (!r.ok) throw new Error(r.reason);
  const o = r.options;
  live = true;
  // Excalidraw's fonts are served beside mount.js (test/T12-CONTRACT.md: no CDN).
  (window as Win).__distillAssetBase = new URL(/* @vite-ignore */ "./", import.meta.url).href;
  let gone = false;
  let app: { flush(): Promise<boolean>; stop(): Promise<void> } | null = null;
  const loading = import("./mountApp").then(async ({ mountApp }) => {
    if (gone) return;
    const m = await mountApp(element, o);
    if (gone) await m.stop();
    else app = m;
  });
  let done: Promise<void> | null = null;
  const unmount = (): Promise<void> => {
    if (done) return done;
    gone = true;
    done = (async () => {
      await loading.catch(() => undefined);
      const a = app;
      app = null;
      // Every tab's text goes to the host before the app goes (review r1 must-fix 1).
      if (a) await a.flush().catch(() => false);
      await a?.stop();
      element.replaceChildren();
      delete (window as Win).__distillAssetBase;
    })().finally(() => {
      live = false;
      mounted = null;
    });
    mounted = done;
    return done;
  };
  return { unmount };
}

/**
 * Review r1 should-fix 3: deletes Distill's IndexedDB `distill` (the Shared cache, the offline queue, the last library listing), and nothing else,
 * for a host page to call when its user signs out. Refused while a Distill is mounted on the page.
 */
export function clearDistillCache(): Promise<void> {
  if (live || mounted) return Promise.reject(new Error("Distill is mounted: unmount it before clearing its cache"));
  return new Promise((resolve, reject) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(new Error("Distill's cache could not be cleared"));
    // Blocked: another connection is still open; the delete goes on when it closes, and onsuccess follows.
  });
}
