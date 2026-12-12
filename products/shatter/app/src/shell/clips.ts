// T4: where the window's communal clips come from.
//   - desktop app: window.shatter.clips (the main process: the host's clips, its clip-added pushes; the window tells
//     main which session is in front, so new items from the watched folders go to it);
//   - dev build only, with ?fake and no window.shatter: a test-only door (clipsFake.ts) delivering clips as the host's
//     clip-added event would. Loaded with a dynamic import inside an import.meta.env.DEV branch, so a production build
//     drops it;
//   - any other browser: no clips (the browser build has no host).
import type { Clip, ShatterBridge } from "../native/bridge";
import { ClipSchema, newestFirst } from "../native/clip";

export interface ClipsBackend {
  readonly kind: "desktop" | "fake" | "none";
  list(sessionId: string): Promise<Clip[]>;
  setActive(sessionId: string | null): void;
  subscribe(listener: (clip: Clip) => void): () => void;
  close(): void;
}

const none: ClipsBackend = { kind: "none", list: async () => [], setActive: () => undefined, subscribe: () => () => undefined, close: () => undefined };

export function desktopClips(b: ShatterBridge["clips"]): ClipsBackend {
  return {
    kind: "desktop",
    list: (id) => b.list(id),
    setActive: (id) => void b.setActive(id).catch(() => undefined),
    subscribe: (l) => b.onAdded(l),
    close: () => undefined,
  };
}

/** The test-only door is wanted: dev build, not Electron, ?fake in the URL. */
export const wantsFakeClips = (search: string, dev: boolean, bridge: unknown) => dev && !bridge && new URLSearchParams(search).has("fake");

export async function loadClipsBackend(search: string, bridge: ShatterBridge | undefined): Promise<ClipsBackend> {
  if (bridge?.clips) return desktopClips(bridge.clips);
  if (import.meta.env.DEV) {
    if (wantsFakeClips(search, true, bridge)) {
      const { createFakeClips } = await import("./clipsFake");
      return createFakeClips(window);
    }
  }
  return none;
}

/** Add clips to a list (by id; a clip already there is kept), checked with zod. */
export function mergeClips(list: readonly Clip[], more: readonly unknown[]): Clip[] {
  const out = [...list];
  for (const m of more) {
    const r = ClipSchema.safeParse(m);
    if (r.success && !out.some((c) => c.id === r.data.id)) out.push(r.data);
  }
  return out;
}

/** The session's communal clips, newest first (the Clipboard list). */
export const sessionClips = (all: readonly Clip[], sessionId: string | null): Clip[] => (sessionId ? all.filter((c) => c.sessionId === sessionId && c.scope === "communal").sort(newestFirst) : []);

/** The hook's transfers (reference/HOOK.md, T4): the last 20 clips from Collide, any session, newest first. */
export const TRANSFERS_KEPT = 20;
export function transfersOf(all: readonly Clip[]) {
  return all
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.origin === "collide" && (c.type === "snip" || c.type === "markdown"))
    .sort((a, b) => newestFirst(a.c, b.c) || b.i - a.i)
    .slice(0, TRANSFERS_KEPT)
    .map(({ c }) => ({ id: c.id, kind: c.type as "snip" | "markdown", name: c.name, from: c.sourcePC, at: c.createdAt }));
}
