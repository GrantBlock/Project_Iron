// T1: the main-process side of `window.frag` (the snip tool's IPC table, renamed). `registerBridge` wires every
// channel of the preload bridge; Electron's modules are passed in, so the whole table is unit-tested with a fake `ipcMain`.

import { INVOKE_CHANNELS, type InvokeMethod, type IpcReply, type SettingsPaths } from "./bridge";
import type { Engine } from "./engine";
import type { SettingsStore } from "./settings";
import type { Snapshot } from "./snap";
import type { Thread, ThreadStore } from "./threads";
import type { HostSync } from "./hostSync";

export interface IpcEventLike {
  senderFrame?: { url: string } | null;
}

export interface IpcMainLike {
  handle(channel: string, listener: (event: IpcEventLike, ...args: unknown[]) => unknown): void;
}

export interface BridgeDeps {
  ipcMain: IpcMainLike;
  /** True when the frame at `url` is one of Frag's own pages; any other sender is refused. */
  isTrusted: (url: string) => boolean;
  /** settings.json in the user-data folder (settings.ts). */
  settings: SettingsStore;
  /** T11: the user data folder and the captures folder (main.cjs: app.getPath("userData") and <userData>/Local/captures). */
  paths?: () => SettingsPaths;
  /** The Frag circle's snapshot (main.cjs: takeSnapshot, then bring Frag back and tell its page). */
  snap: () => Promise<Snapshot>;
  /** T4: the Engine adapter (engine.ts). */
  engine: Engine;
  /** T6: thread.json files (threads.ts). */
  threads: ThreadStore;
  /** T7: the viewing area's capture (view.ts createViewCapture). Without it the channel answers that it is missing. */
  view?: { capture(req: unknown): Promise<unknown> };
  /** T7: the Shared threads' sync (hostSync.ts). Without it the channels answer that it is missing. */
  sync?: Pick<HostSync, "status" | "list" | "saved" | "setPassword" | "apply">;
}

export const NO_VIEW = "Frag's viewing area capture is not available. Restart Frag.";
export const NO_PATHS = "Frag could not tell where it keeps its files. Restart Frag.";
export const NO_SYNC = "Frag's Shared sync is not available. Restart Frag.";

export const UNTRUSTED_SENDER = "This page may not use Frag's desktop features. Restart Frag.";

/** The text the page gets for a failure: the error's own cause-and-fix message. */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Register every bridge channel. Returns the channels registered (for the tests). */
export function registerBridge(deps: BridgeDeps): string[] {
  const trusted = (event: IpcEventLike) => deps.isTrusted(event?.senderFrame?.url ?? "");
  const registered: string[] = [];
  const handle = (method: InvokeMethod, run: (...args: unknown[]) => unknown) => {
    registered.push(INVOKE_CHANNELS[method]);
    deps.ipcMain.handle(INVOKE_CHANNELS[method], async (event, ...args): Promise<IpcReply> => {
      if (!trusted(event)) return { ok: false, error: UNTRUSTED_SENDER };
      try {
        return { ok: true, value: await run(...args) };
      } catch (e) {
        return { ok: false, error: errorText(e) };
      }
    });
  };

  handle("settings.get", () => deps.settings.get());
  // The value comes from the page: settings.ts checks every field.
  handle("settings.save", (value) => {
    const saved = deps.settings.save(value);
    // T7: the mode, port or host may have changed: the host server or the client starts again.
    void deps.sync?.apply().catch(() => undefined);
    return saved;
  });
  handle("settings.paths", () => {
    if (!deps.paths) throw new Error(NO_PATHS);
    return deps.paths();
  });
  handle("snap.take", () => deps.snap());
  // The request comes from the page: engine.ts checks the prompt and that the image is inside the captures folder.
  handle("engine.status", () => deps.engine.status());
  handle("engine.ask", (req) => deps.engine.ask(req as Parameters<Engine["ask"]>[0]));
  // The thread comes from the page: threads.ts checks the id and every field.
  handle("threads.save", (value) => {
    const written = deps.threads.save(value);
    // T7: a Shared thread is queued for the host; a Local or closed one leaves the queue.
    try {
      deps.sync?.saved(written as Thread);
    } catch {
      /* the thread is saved on this PC either way */
    }
    return written;
  });
  handle("threads.list", () => deps.threads.list());
  // The request comes from the page: view.ts checks every key (no screen, display or window source exists).
  handle("view.capture", (req) => {
    if (!deps.view) throw new Error(NO_VIEW);
    return deps.view.capture(req);
  });
  handle("sync.status", () => {
    if (!deps.sync) throw new Error(NO_SYNC);
    return deps.sync.status();
  });
  handle("sync.list", () => {
    if (!deps.sync) throw new Error(NO_SYNC);
    return deps.sync.list();
  });
  handle("sync.setPassword", (password) => {
    if (!deps.sync) throw new Error(NO_SYNC);
    return deps.sync.setPassword(password);
  });
  return registered;
}
