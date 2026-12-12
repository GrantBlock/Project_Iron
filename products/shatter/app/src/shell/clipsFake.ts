// T4, test only: the browser e2e's door for clips (e2e/t4-collide-transfer.spec.ts). Loaded only by clips.ts in a dev
// build with ?fake and no window.shatter; never in a production or Electron build. window.__shatterFake.clipAdded(clip)
// delivers a Clip exactly as the host's clip-added event would.
import type { Clip } from "../native/clip";
import type { ClipsBackend } from "./clips";

export function createFakeClips(win: Window): ClipsBackend {
  const listeners = new Set<(c: Clip) => void>();
  const clipAdded = (clip: Clip) => listeners.forEach((l) => l(clip));
  const w = win as unknown as { __shatterFake?: Record<string, unknown> };
  return {
    kind: "fake",
    list: async () => [],
    setActive: () => undefined,
    // Exposed by the backend the shell keeps (it subscribes), so React's double effect in dev never leaves a dead door.
    subscribe(l) {
      w.__shatterFake = { ...(w.__shatterFake ?? {}), clipAdded };
      listeners.add(l);
      return () => listeners.delete(l);
    },
    close() {
      listeners.clear();
      if (w.__shatterFake?.clipAdded === clipAdded) {
        const { clipAdded: _gone, ...rest } = w.__shatterFake;
        void _gone;
        if (Object.keys(rest).length) w.__shatterFake = rest;
        else delete w.__shatterFake;
      }
    },
  };
}
