// T7, test only: the browser e2e's door for the web view and the external openers (e2e/t7-shortcuts.spec.ts). Loaded
// only by shortcuts.ts in a dev build with ?fake and no window.shatter; never in a production or Electron build.
//   window.__shatterFake.webStalled(stalled)   the web view's page stops (true) or starts (false) answering
//   window.__shatterFake.externalOpens         what folder, claude-code and app shortcuts asked to open ({ type, target })
import type { Shortcut } from "../native/shortcut";
import type { ShortcutOpener } from "./shortcuts";

type Door = { webStalled: (stalled: boolean) => void; externalOpens: { type: Shortcut["type"]; target: string }[] };
/** The open instances' doors, newest last: React's dev double effect can close an older load after a newer one. */
const open: Door[] = [];

export function createFakeOpener(win: Window): ShortcutOpener {
  const stalledListeners = new Set<(stalled: boolean) => void>();
  // One array, changed in place: the other fakes copy __shatterFake's keys when they install, and keep this reference.
  const externalOpens: { type: Shortcut["type"]; target: string }[] = [];
  const door: Door = { webStalled: (stalled: boolean) => stalledListeners.forEach((l) => l(!!stalled)), externalOpens };
  const w = win as unknown as { __shatterFake?: Record<string, unknown> };
  const install = (d: Door) => void (w.__shatterFake = { ...(w.__shatterFake ?? {}), ...d });
  open.push(door);
  install(door);
  return {
    kind: "fake",
    embed: "iframe",
    async openExternal(_sessionId, sc) {
      externalOpens.push({ type: sc.type, target: sc.target });
      return `${sc.label} would open outside the app (test build).`;
    },
    onStalled(l) {
      stalledListeners.add(l);
      return () => stalledListeners.delete(l);
    },
    setInput: () => undefined,
    async openWindow() {
      throw new Error("A web source opens in a window of its own in the Shatter desktop app.");
    },
    close() {
      stalledListeners.clear();
      const i = open.indexOf(door);
      if (i >= 0) open.splice(i, 1);
      if (w.__shatterFake?.webStalled !== door.webStalled) return;
      if (open.length) return install(open[open.length - 1]);
      const rest = Object.fromEntries(Object.entries(w.__shatterFake).filter(([k]) => !(k in door)));
      if (Object.keys(rest).length) w.__shatterFake = rest;
      else delete w.__shatterFake;
    },
  };
}
