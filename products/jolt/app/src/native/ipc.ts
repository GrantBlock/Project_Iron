// SPDX-License-Identifier: AGPL-3.0-only
// T1: the main-process side of `window.jolt` (Collide's IPC table, renamed). `registerBridge` wires every channel of the
// preload bridge; Electron's modules are passed in, so the whole table is unit-tested with a fake `ipcMain`.

import type { AgentClient, NettingState } from "./agentClient";
import { EVENT_CHANNELS, INVOKE_CHANNELS, type InvokeMethod, type IpcReply } from "./bridge";
import type { SettingsStore } from "./settings";

export interface IpcEventLike {
  senderFrame?: { url: string } | null;
}

export interface IpcMainLike {
  handle(channel: string, listener: (event: IpcEventLike, ...args: unknown[]) => unknown): void;
}

export interface BridgeDeps {
  ipcMain: IpcMainLike;
  /** True when the frame at `url` is one of Jolt's own pages; any other sender is refused. */
  isTrusted: (url: string) => boolean;
  /** settings.json in the user-data folder (settings.ts). */
  settings: SettingsStore;
  /** T2: the Agent client (agentClient.ts); its status() answers window.jolt.netting.status(). */
  netting: Pick<AgentClient, "status">;
}

export const UNTRUSTED_SENDER = "This page may not use Jolt's desktop features. Restart Jolt.";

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
  handle("settings.save", (value) => deps.settings.save(value));
  handle("netting.status", () => deps.netting.status());
  return registered;
}

/** The part of a BrowserWindow's webContents that `forwardNetting` uses. */
export interface WebContentsLike {
  isDestroyed(): boolean;
  getURL(): string;
  send(channel: string, ...args: unknown[]): void;
}

/**
 * T2: every change of the Agent client's state goes to the window (window.jolt.netting.onStatus), only while the window
 * shows one of Jolt's own pages. `target` gives the current window's webContents (or null). Returns the unsubscribe.
 */
export function forwardNetting(client: Pick<AgentClient, "onStatus">, target: () => WebContentsLike | null, isTrusted: (url: string) => boolean): () => void {
  return client.onStatus((s: NettingState) => {
    const wc = target();
    if (!wc || wc.isDestroyed() || !isTrusted(wc.getURL())) return;
    wc.send(EVENT_CHANNELS["netting.status"], { state: s.state, coreReachable: s.coreReachable });
  });
}
