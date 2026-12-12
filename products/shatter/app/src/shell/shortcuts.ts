// T7: how the window opens shortcuts (the pattern of clips.ts / summaries.ts).
//   - desktop app: window.shatter.shortcuts (main reads the saved target, checks it, opens folder / app / claude-code
//     with shell.openPath); web sources show in an Electron <webview>;
//   - dev build only, with ?fake and no window.shatter: a test-only door (shortcutsFake.ts): an <iframe> stands in for
//     the <webview>, external opens are recorded; loaded with a dynamic import inside an import.meta.env.DEV branch, so
//     a production build drops it;
//   - any other browser: nothing opens outside the app, and a web source is not embedded (the desktop app does that).
import type { ShatterBridge } from "../native/bridge";
import type { Shortcut } from "../native/shortcut";

export interface ShortcutOpener {
  readonly kind: "desktop" | "fake" | "none";
  /** What shows a web source: Electron's <webview>, the dev-only <iframe> stand-in, or nothing. */
  readonly embed: "webview" | "iframe" | "none";
  /** Open a folder, app or claude-code shortcut outside the app; resolves with a message for the toast (or null). */
  openExternal(sessionId: string, shortcut: Shortcut): Promise<string | null>;
  /** The page stopped (true) or started (false) answering (the fake's door; the desktop web view reports its own). */
  onStalled(listener: (stalled: boolean) => void): () => void;
  /** A web source in a window of its own (the fallback when the viewing area cannot embed it). */
  openWindow(sessionId: string, shortcut: Shortcut): Promise<void>;
  /** The keyboard for a desktop <webview> guest: Control or View only (main drops its keys while View only). */
  setInput(webContentsId: number, control: boolean): void;
  close(): void;
}

const none: ShortcutOpener = {
  kind: "none",
  embed: "none",
  openExternal: () => Promise.reject(new Error("Folders, apps and Claude Code projects open from the Shatter desktop app.")),
  onStalled: () => () => undefined,
  openWindow: () => Promise.reject(new Error("Web sources open in the Shatter desktop app.")),
  setInput: () => undefined,
  close: () => undefined,
};

export function desktopOpener(b: ShatterBridge["shortcuts"]): ShortcutOpener {
  return {
    kind: "desktop",
    embed: "webview",
    async openExternal(sessionId, sc) {
      await b.open(sessionId, sc.id);
      return `Opened ${sc.label}`;
    },
    onStalled: () => () => undefined,
    openWindow: (sessionId, sc) => b.openWindow(sessionId, sc.id),
    setInput: (id, control) => void b.setInput(id, control).catch(() => undefined),
    close: () => undefined,
  };
}

export async function loadOpener(search: string, bridge: Partial<ShatterBridge> | undefined): Promise<ShortcutOpener> {
  if (bridge?.shortcuts) return desktopOpener(bridge.shortcuts);
  if (import.meta.env.DEV) {
    if (!bridge && new URLSearchParams(search).has("fake")) {
      const { createFakeOpener } = await import("./shortcutsFake");
      return createFakeOpener(window);
    }
  }
  return none;
}

/** "HH:MM" in local time (24 h) for the stale banner. */
export function clockTime(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
