// SPDX-License-Identifier: AGPL-3.0-only
// T13: the mount API (test/T13-CONTRACT.md): `mountDistill(element, options)`, the build's `mount.js`. The options are checked first: a bad
// option throws an Error whose message is the reason (never the token) before anything is drawn or any request made. The app itself is loaded
// on demand (its own chunk and styles), so this module stays small.
import { parseMountOptions } from "./options";

export type { MountOptions } from "./options";

export function mountDistill(element: HTMLElement, options: unknown): { unmount(): void } {
  if (!(element instanceof HTMLElement)) throw new Error("Distill mount: element must be a DOM element");
  const r = parseMountOptions(options);
  if (!r.ok) throw new Error(r.reason);
  const o = r.options;
  // Excalidraw's fonts are served beside mount.js (test/T12-CONTRACT.md: no CDN).
  (window as unknown as { __distillAssetBase?: string }).__distillAssetBase = new URL(/* @vite-ignore */ "./", import.meta.url).href;
  let gone = false;
  let stop: (() => void) | null = null;
  void import("./mountApp").then(async ({ mountApp }) => {
    if (gone) return;
    const m = await mountApp(element, o);
    if (gone) m();
    else stop = m;
  });
  return {
    unmount() {
      if (gone) return;
      gone = true;
      stop?.();
      stop = null;
      element.replaceChildren();
    },
  };
}
