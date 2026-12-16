// S2: where a Collide tab's files come from and go to.
//   - desktop app: window.shatter.collide (main checks every path: the session folder or a Collide folder);
//   - dev build only, with ?fake and no window.shatter: the test door (collideFake.ts), loaded with a dynamic import inside
//     an import.meta.env.DEV branch, so a production build drops it;
//   - any other browser: none (no Collide tab).
import type { ShatterBridge } from "../native/bridge";
import type { CollideOpened, CollideRef } from "../native/collide/files";

export type { CollideOpened, CollideRef } from "../native/collide/files";

export interface CollideBackend {
  readonly kind: "desktop" | "fake";
  open(ref: CollideRef): Promise<CollideOpened>;
  save(ref: { sessionId: string; file: string }, bytes: Uint8Array): Promise<{ file: string }>;
  /** The path (desktop) or file id (fake) of a file dropped on the viewing area; main still checks it on open. */
  dropped(file: File): Promise<string>;
}

export function desktopCollide(b: ShatterBridge["collide"]): CollideBackend {
  return {
    kind: "desktop",
    open: (ref) => b.open(ref),
    save: (ref, bytes) => b.save(ref, bytes),
    dropped: async (file) => {
      const p = b.pathOf?.(file) ?? "";
      if (!p) throw new Error(`Shatter could not tell where ${file.name} is on this PC. Open it from the session's Clipboard list instead.`);
      return p;
    },
  };
}

/** The test-only door is wanted: dev build, not Electron, ?fake in the URL. */
export const wantsFakeCollide = (search: string, dev: boolean, bridge: unknown) => dev && !bridge && new URLSearchParams(search).has("fake");

export async function loadCollideBackend(search: string, bridge: ShatterBridge | undefined): Promise<CollideBackend | null> {
  if (bridge?.collide?.open) return desktopCollide(bridge.collide);
  if (import.meta.env.DEV) {
    if (wantsFakeCollide(search, true, bridge)) {
      // The editor's module first (its packages are large in a dev build), so the door is there only once a tab can open fast.
      await import("./CollideTab");
      const { createFakeCollide } = await import("./collideFake");
      return createFakeCollide(window);
    }
  }
  return null;
}
