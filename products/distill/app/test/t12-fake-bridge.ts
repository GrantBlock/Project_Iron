// SPDX-License-Identifier: AGPL-3.0-only
// The T12 members of the browser tests' fake bridge (Lydia): `window.distill.ink = { version: 1 }`, installed on top of the T4 multi-library bridge, and the page-side
// records the review r1 tests need (blob URLs of SVG previews made and revoked, long tasks, a held drawing create). Contract: test/T12-CONTRACT.md "Platform and bridge".
// Self-contained: it is serialised by `page.addInitScript(installT12)`. `t12(page)` is the test's handle.
import type { Page } from "@playwright/test";

export function installT12(): void {
  const w = window as unknown as { distill: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  w.distill.ink = { version: 1 };
  const created: string[] = [];
  const revoked: string[] = [];
  const longTasks: number[] = [];
  const holds: (() => void)[] = [];
  let hold = false;
  const origCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (o: Blob | MediaSource) => {
    const u = origCreate(o);
    if (o instanceof Blob && o.type === "image/svg+xml") created.push(u);
    return u;
  };
  const origRevoke = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = (u: string) => {
    revoked.push(u);
    origRevoke(u);
  };
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => longTasks.push(e.duration))).observe({ entryTypes: ["longtask"] });
  } catch {
    /* no long task support: the responsiveness test then has nothing to read and fails loudly */
  }
  const store = w.distill.store;
  const origStoreCreate = store.create.bind(store);
  store.create = async (...a: unknown[]) => {
    if (hold && String(a[1]).endsWith(".excalidraw.md")) await new Promise<void>((r) => holds.push(r));
    return origStoreCreate(...a);
  };
  const api = {
    blobs: () => ({ created: [...created], revoked: [...revoked] }),
    longTasks: () => [...longTasks],
    clearLongTasks: () => void longTasks.splice(0),
    holdCreate: () => void (hold = true),
    releaseCreate: () => {
      hold = false;
      for (const r of holds.splice(0)) r();
    },
  };
  Object.defineProperty(window, "__t12", { value: Object.freeze(api), configurable: true });
}

type Api = {
  blobs(): { created: string[]; revoked: string[] };
  longTasks(): number[];
  clearLongTasks(): void;
  holdCreate(): void;
  releaseCreate(): void;
};
type Handle = { __t12: Api };
export function t12(page: Page) {
  return {
    blobs: () => page.evaluate(() => (window as unknown as Handle).__t12.blobs()),
    longTasks: () => page.evaluate(() => (window as unknown as Handle).__t12.longTasks()),
    clearLongTasks: () => page.evaluate(() => (window as unknown as Handle).__t12.clearLongTasks()),
    holdCreate: () => page.evaluate(() => (window as unknown as Handle).__t12.holdCreate()),
    releaseCreate: () => page.evaluate(() => (window as unknown as Handle).__t12.releaseCreate()),
  };
}
