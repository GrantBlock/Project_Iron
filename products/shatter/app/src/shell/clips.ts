// T4: where the window's communal clips come from.
//   - desktop app: window.shatter.clips (the main process: the host's clips, its clip-added pushes; the window tells
//     main which session is in front, so new items from the watched folders go to it);
//   - dev build only, with ?fake and no window.shatter: a test-only door (clipsFake.ts) delivering clips as the host's
//     clip-added event would. Loaded with a dynamic import inside an import.meta.env.DEV branch, so a production build
//     drops it;
//   - any other browser: no clips (the browser build has no host).
// T5: the same backend carries this PC's Copies (the local clip history in main), Pin / Unpin, Copy / Open of a pinned
// clip, the other PCs' previews (Pull) and the clip limits.
import type { Clip, ClipLimitsPrefs, PeerClip, ShatterBridge } from "../native/bridge";
import { ClipSchema, newestFirst } from "../native/clip";
import type { LocalClip } from "../native/clipboard/types";

export type { PeerClip } from "../native/bridge";

export interface ClipsBackend {
  readonly kind: "desktop" | "fake" | "none";
  list(sessionId: string): Promise<Clip[]>;
  setActive(sessionId: string | null): void;
  subscribe(listener: (clip: Clip) => void): () => void;
  close(): void;
  /** T5: the host's clip-removed (an Unpin on any PC). */
  onRemoved(listener: (e: { id: string; sessionId: string }) => void): () => void;
  /** T5: this PC's Copies of the session, newest first (pinned ones left out). */
  copies(sessionId: string): Promise<LocalClip[]>;
  /** T5: the Copies changed (a copy, a pull, a pin, the limits); list them again. */
  onCopiesChanged(listener: () => void): () => void;
  pin(clipId: string): Promise<Clip>;
  unpin(sessionId: string, clipId: string): Promise<void>;
  /** The text of a pinned clip (text and Markdown), or null. */
  clipText(clip: Clip): Promise<string | null>;
  open(clip: Clip): Promise<void>;
  /** The other PCs' recent clips of the session (previews; masked ones never). */
  peerClips(sessionId: string): Promise<PeerClip[]>;
  pull(sessionId: string, pc: string, clipId: string): Promise<LocalClip>;
  setLimits(l: ClipLimitsPrefs): Promise<void>;
}

const noDesktop = () => Promise.reject(new Error("Pin, Pull and Open work in the Shatter desktop app."));
const none: ClipsBackend = {
  kind: "none",
  list: async () => [],
  setActive: () => undefined,
  subscribe: () => () => undefined,
  close: () => undefined,
  onRemoved: () => () => undefined,
  copies: async () => [],
  onCopiesChanged: () => () => undefined,
  pin: noDesktop,
  unpin: noDesktop,
  clipText: async () => null,
  open: noDesktop,
  peerClips: async () => [],
  pull: noDesktop,
  setLimits: async () => undefined,
};

export function desktopClips(b: ShatterBridge["clips"], c?: ShatterBridge["clipboard"]): ClipsBackend {
  return {
    kind: "desktop",
    list: (id) => b.list(id),
    setActive: (id) => void b.setActive(id).catch(() => undefined),
    subscribe: (l) => b.onAdded(l),
    close: () => undefined,
    onRemoved: (l) => b.onRemoved?.(l) ?? (() => undefined),
    copies: (id) => c?.copies(id) ?? Promise.resolve([]),
    onCopiesChanged: (l) => c?.onChanged(l) ?? (() => undefined),
    pin: (id) => c?.pin(id) ?? noDesktop(),
    unpin: (sid, id) => c?.unpin(sid, id) ?? noDesktop(),
    clipText: (clip) => c?.clipText(clip.sessionId, clip.id) ?? Promise.resolve(null),
    open: (clip) => c?.open(clip.sessionId, clip.id) ?? noDesktop(),
    peerClips: (id) => c?.peerClips(id) ?? Promise.resolve([]),
    pull: (sid, pc, id) => c?.pull(sid, pc, id) ?? noDesktop(),
    setLimits: async (l) => void (await c?.setLimits(l)),
  };
}

/** The test-only door is wanted: dev build, not Electron, ?fake in the URL. */
export const wantsFakeClips = (search: string, dev: boolean, bridge: unknown) => dev && !bridge && new URLSearchParams(search).has("fake");

export async function loadClipsBackend(search: string, bridge: ShatterBridge | undefined): Promise<ClipsBackend> {
  if (bridge?.clips) return desktopClips(bridge.clips, bridge.clipboard);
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

/** Remove a clip by id. */
export const dropClip = (list: readonly Clip[], id: string): Clip[] => list.filter((c) => c.id !== id);

/** The hook's row of a clip (reference/HOOK.md, T5). */
export const hookRow = (c: { id: string; name: string; type: string; origin: string; sourcePC: string; flagged: boolean }) => ({ id: c.id, name: c.name, type: c.type, origin: c.origin, sourcePC: c.sourcePC, flagged: c.flagged });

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
