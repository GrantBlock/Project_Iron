// T4, test only: the browser e2e's door for clips (e2e/t4-collide-transfer.spec.ts, e2e/t5-clipboard.spec.ts). Loaded
// only by clips.ts in a dev build with ?fake and no window.shatter; never in a production or Electron build.
//   window.__shatterFake.clipAdded(clip)      a Clip exactly as the host's clip-added event would deliver it
//   T5: copy(localClip)                       a capture on this PC (it joins Copies; the clip count applies)
//       clipRemoved({ id, sessionId })        the host's clip-removed event
//       peerClips(pc, previews)               what PC `pc` answers to Pull (all its clips, any session)
// Pin and Unpin act on a simulated host: a pin becomes a communal clip with the same name, type, origin and sourcePC
// (and the copy's time, so the injected clips' times decide the order).
import type { Clip, ClipPreview } from "../native/clip";
import { createClipHistory } from "../native/clipboard/history";
import type { LocalClip } from "../native/clipboard/types";
import type { ClipsBackend, PeerClip } from "./clips";
import { loadClipPrefs } from "./prefs";

type FakePreview = ClipPreview & { text?: string | null; flagged?: boolean };
type FakeDoor = { clipAdded(c: Clip): void; copy(c: LocalClip): void; clipRemoved(e: { id: string; sessionId: string }): void; peerClips(pc: string, clips: FakePreview[]): void };

const MB = 1024 * 1024;

export function createFakeClips(win: Window): ClipsBackend {
  const added = new Set<(c: Clip) => void>();
  const removed = new Set<(e: { id: string; sessionId: string }) => void>();
  const changed = new Set<() => void>();
  const prefs = loadClipPrefs();
  const history = createClipHistory({ limits: { count: prefs.clipCount, storageBytes: prefs.storageLimitMB * MB } });
  const pinned = new Set<string>();
  const texts = new Map<string, string | null>();
  const peers = new Map<string, FakePreview[]>();
  let seq = 0;
  const copiesChanged = () => changed.forEach((l) => l());
  const emitAdded = (c: Clip) => added.forEach((l) => l(c));
  const emitRemoved = (e: { id: string; sessionId: string }) => removed.forEach((l) => l(e));
  const keep = (clip: LocalClip) => {
    const text = typeof clip.text === "string" ? clip.text : null;
    history.add({ clip, data: text === null ? null : new TextEncoder().encode(text), path: null });
    copiesChanged();
  };

  const door: FakeDoor = {
    clipAdded: emitAdded,
    copy: (c) => keep({ ...c, files: (c.files ?? []).map((f) => ({ ...f })), reasons: [...(c.reasons ?? [])] }),
    clipRemoved: emitRemoved,
    peerClips: (pc, clips) => void peers.set(pc, [...clips]),
  };
  const w = win as unknown as { __shatterFake?: Record<string, unknown> };

  return {
    kind: "fake",
    list: async () => [],
    setActive: () => undefined,
    // Exposed by the backend the shell keeps (it subscribes), so React's double effect in dev never leaves a dead door.
    subscribe(l) {
      w.__shatterFake = { ...(w.__shatterFake ?? {}), ...door };
      added.add(l);
      return () => added.delete(l);
    },
    close() {
      added.clear();
      removed.clear();
      changed.clear();
      if (w.__shatterFake?.clipAdded === door.clipAdded) {
        const rest = Object.fromEntries(Object.entries(w.__shatterFake).filter(([k]) => !(k in door)));
        if (Object.keys(rest).length) w.__shatterFake = rest;
        else delete w.__shatterFake;
      }
    },
    onRemoved(l) {
      removed.add(l);
      return () => removed.delete(l);
    },
    async copies(sessionId) {
      return history.list(sessionId).filter((c) => !pinned.has(c.id));
    },
    onCopiesChanged(l) {
      changed.add(l);
      return () => changed.delete(l);
    },
    async pin(clipId) {
      const e = history.get(clipId);
      if (!e || pinned.has(clipId)) throw new Error("This copy is no longer in this PC's history.");
      if (e.clip.flagged) throw new Error("This copy was masked because it holds a password, key or token, so Shatter does not share it.");
      const c = e.clip;
      const clip: Clip = { id: `pin-${++seq}`, sessionId: c.sessionId, type: c.type, origin: c.origin, name: c.name, sourcePC: c.sourcePC, createdAt: c.createdAt, scope: "communal", pullOnly: false, flagged: false, files: c.files.map((f) => ({ ...f })) };
      texts.set(clip.id, c.text);
      pinned.add(clipId);
      copiesChanged();
      emitAdded(clip);
      return clip;
    },
    async unpin(sessionId, clipId) {
      emitRemoved({ id: clipId, sessionId });
    },
    clipText: async (clip) => texts.get(clip.id) ?? null,
    open: async () => {
      throw new Error("Open works in the Shatter desktop app.");
    },
    async peerClips(sessionId) {
      const out: PeerClip[] = [];
      for (const [pc, list] of peers) {
        for (const p of list) {
          if (p.sessionId !== sessionId || p.flagged) continue;
          out.push({ pc, clip: { id: p.id, sessionId: p.sessionId, type: p.type, origin: p.origin, name: p.name, preview: p.preview, sourcePC: p.sourcePC, createdAt: p.createdAt, size: p.size, files: p.files } });
        }
      }
      return out;
    },
    async pull(sessionId, pc, clipId) {
      const p = peers.get(pc)?.find((x) => x.id === clipId && x.sessionId === sessionId && !x.flagged);
      if (!p) throw new Error(`${pc} no longer has that clip.`);
      const clip: LocalClip = {
        id: `pulled-${++seq}`,
        sessionId,
        type: p.type,
        origin: p.origin === "collide" ? "other-app" : p.origin,
        name: p.name,
        preview: p.preview,
        text: p.text ?? null,
        files: p.files.map((f) => ({ ...f })),
        size: p.size,
        sourcePC: p.sourcePC || pc,
        createdAt: new Date().toISOString(),
        scope: "local",
        flagged: false,
        reasons: [],
      };
      keep(clip);
      return clip;
    },
    async setLimits(l) {
      history.setLimits({ count: l.clipCount, storageBytes: l.storageLimitMB * MB });
      copiesChanged();
    },
  };
}
