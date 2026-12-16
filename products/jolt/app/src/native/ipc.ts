// SPDX-License-Identifier: AGPL-3.0-only
// T1: the main-process side of `window.jolt` (Collide's IPC table, renamed). `registerBridge` wires every channel of the
// preload bridge; Electron's modules are passed in, so the whole table is unit-tested with a fake `ipcMain`.

import { runSharedCall, type SharedApi } from "../explorer/api";
import type { ConflictView } from "../explorer/resolve";
import type { AgentClient, NettingState } from "./agentClient";
import type { ClipChange } from "../clipboard/strip";
import { CLIPBOARD_CHANNEL_PREFIX, EVENT_CHANNELS, INVOKE_CHANNELS, type InvokeMethod, type IpcReply } from "./bridge";
import type { ClipboardMain } from "./clipboard";
import type { ExplorerStore } from "./explorerStore";
import type { FilesBridge } from "./files";
import type { JoltSettings } from "./settings";
import type { AgentSettingsMain } from "./settingsMain";
import type { PickerHost } from "./picker";
import type { HostAppsSource } from "../picker/hostApps";
import { runLocalCall, type LocalApi } from "../explorer/local";
import type { KeyfileLog } from "./keyfileLog";
import type { PinsMain } from "./pins";
import type { CoreControl } from "../shell/offlineSwitch";

export interface IpcEventLike {
  senderFrame?: { url: string } | null;
  /** T8: the sending webContents (a picker window is told apart by its id). */
  sender?: { id: number } | null;
}

export interface IpcMainLike {
  handle(channel: string, listener: (event: IpcEventLike, ...args: unknown[]) => unknown): void;
}

export interface BridgeDeps {
  ipcMain: IpcMainLike;
  /** True when the frame at `url` is one of Jolt's own pages; any other sender is refused. */
  isTrusted: (url: string) => boolean;
  /** settings.json in the user-data folder (settings.ts; T9: settingsMain.ts, which also applies a save). */
  settings: { get(): JoltSettings; save(value: unknown): JoltSettings | Promise<JoltSettings> };
  /** T9: Settings' view of the Agent (settingsMain.ts). */
  agent?: AgentSettingsMain;
  /** T2: the Agent client (agentClient.ts); its status() answers window.jolt.netting.status(). */
  netting: Pick<AgentClient, "status">;
  /** T3: Shared through the Agent (src/explorer/api.ts createHttpApi on the main process's Agent address). */
  shared: SharedApi;
  /** T3: explorer.json. */
  explorer: ExplorerStore;
  /** T3: files on disk (files.ts). */
  files: Pick<FilesBridge, "upload" | "pick" | "save"> & Partial<Pick<FilesBridge, "pickImages">>;
  /** T3: the answer side of resolveConflict's window (conflict.ts createConflictAsker). */
  conflict: { answer(id: unknown, choice: unknown): Promise<string | undefined> };
  /** T6: the clip history (clipboard.ts createClipboardMain). */
  clipboard: Pick<ClipboardMain, "list" | "content" | "write" | "delete" | "clear">;
  /** T8: the picker windows (picker.ts createPickerHost). A picker window may use jolt:picker-call only. */
  picker?: Pick<PickerHost, "call" | "isPickerSender"> & Partial<Pick<PickerHost, "requests" | "answerPick">>;
  /** T8: host apps' registrations (src/picker/hostApps.ts over the main process's Agent address). */
  hostApps?: Pick<HostAppsSource, "registrations" | "decide">;
  /** T4: This PC through the Agent (src/explorer/local.ts createHttpLocalApi on the main process's Agent address). */
  local?: LocalApi;
  /** T4: the key-file log (keyfileLog.ts). */
  keyfile?: Pick<KeyfileLog, "report">;
  /** T7: pins and other PCs' clips (pins.ts createPinsMain). */
  pins?: PinsMain;
  /** R2-7: the "Netting offline" demo switch's control; only while the fakes run (main.cjs). Without it both channels refuse. */
  demo?: CoreControl;
  /** T6, JOLT_E2E only: called with every reply of a jolt:clipboard-* channel, exactly as it crosses. */
  ipcLog?: (channel: string, value: unknown) => void;
}

export const UNTRUSTED_SENDER = "This page may not use Jolt's desktop features. Restart Jolt.";
/** T8: what a picker window gets for any channel but its own. */
export const PICKER_ONLY = "A picker window can only answer its own request.";

/** The text the page gets for a failure: the error's own cause-and-fix message. */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Register every bridge channel. Returns the channels registered (for the tests). */
export function registerBridge(deps: BridgeDeps): string[] {
  const trusted = (event: IpcEventLike) => deps.isTrusted(event?.senderFrame?.url ?? "");
  const registered: string[] = [];
  const pickerSender = (event: IpcEventLike) => !!deps.picker?.isPickerSender(event?.sender?.id);
  const handle = (method: InvokeMethod, run: (...args: unknown[]) => unknown, opts: { picker?: boolean; sender?: (event: IpcEventLike) => unknown } = {}) => {
    registered.push(INVOKE_CHANNELS[method]);
    deps.ipcMain.handle(INVOKE_CHANNELS[method], async (event, ...args): Promise<IpcReply> => {
      const reply = await answer(event, args);
      if (deps.ipcLog && INVOKE_CHANNELS[method].startsWith(CLIPBOARD_CHANNEL_PREFIX)) deps.ipcLog(INVOKE_CHANNELS[method], reply);
      return reply;
    });
    async function answer(event: IpcEventLike, args: unknown[]): Promise<IpcReply> {
      if (!trusted(event)) return { ok: false, error: UNTRUSTED_SENDER };
      // T8: a picker window reaches its own request and nothing else; only a picker window reaches jolt:picker-call.
      if (pickerSender(event) !== !!opts.picker) return { ok: false, error: opts.picker ? UNTRUSTED_SENDER : PICKER_ONLY };
      try {
        return { ok: true, value: await (opts.sender ? run(opts.sender(event), ...args) : run(...args)) };
      } catch (e) {
        return { ok: false, error: errorText(e) };
      }
    }
  };

  handle("settings.get", () => deps.settings.get());
  // The value comes from the page: settings.ts checks every field.
  handle("settings.save", (value) => deps.settings.save(value));
  handle("netting.status", () => deps.netting.status());
  // T3: every argument is checked here (checkSharedCall, files.ts, explorerStore.ts parseMemory, conflict.ts).
  handle("shared.call", (op, args) => runSharedCall(deps.shared, op, args));
  handle("explorer.load", () => deps.explorer.load());
  handle("explorer.save", (value) => deps.explorer.save(value));
  handle("files.upload", (args) => deps.files.upload(args));
  handle("files.pick", () => deps.files.pick());
  handle("files.pickImages", (args) => {
    if (!deps.files.pickImages) throw new Error("Add photos is not available.");
    return deps.files.pickImages(args);
  });
  handle("files.save", (args) => deps.files.save(args));
  handle("conflict.answer", (id, choice) => deps.conflict.answer(id, choice));
  // T6: clipboard.ts checks every argument; list and content never carry a stub's content.
  handle("clipboard.list", () => deps.clipboard.list());
  handle("clipboard.content", (id) => deps.clipboard.content(id));
  handle("clipboard.write", (p) => deps.clipboard.write(p));
  handle("clipboard.delete", (id) => deps.clipboard.delete(id));
  handle("clipboard.clear", () => deps.clipboard.clear());
  // T8: picker.ts checks the method and every argument; the request is the sending window's own.
  handle(
    "picker.call",
    (senderId, method, args) => {
      if (!deps.picker) throw new Error("Jolt's picker is not running.");
      return deps.picker.call(senderId as number | undefined, method, Array.isArray(args) ? args : []);
    },
    { picker: true, sender: (event) => event?.sender?.id },
  );
  // R2-2: the main window's request tabs; picker.ts checks the id and the references and looks the choice up itself.
  handle("requests.list", () => deps.picker?.requests?.() ?? []);
  handle("requests.answer", (id, refs) => {
    if (!deps.picker?.answerPick) throw new Error("Jolt's requests are not running.");
    return deps.picker.answerPick(id, refs);
  });
  handle("hostApps.registrations", () => {
    if (!deps.hostApps) throw new Error("Jolt cannot reach the Agent's registrations.");
    return deps.hostApps.registrations();
  });
  handle("hostApps.decide", (id, allow) => {
    if (!deps.hostApps) throw new Error("Jolt cannot reach the Agent's registrations.");
    if (typeof id !== "string" || id === "" || id.length > 200 || typeof allow !== "boolean") throw new Error("decide needs a registration id and true or false.");
    return deps.hostApps.decide(id, allow);
  });
  // T4: paths below the Local root only, never an OS path or a protected folder (checkLocalCall); the Agent does the disk work.
  handle("local.call", (op, args) => {
    if (!deps.local) throw new Error("Jolt cannot reach this PC's Agent.");
    return runLocalCall(deps.local, op, args);
  });
  handle("keyfile.report", (entry) => {
    if (!deps.keyfile) throw new Error("Jolt's key-file log is not running.");
    return deps.keyfile.report(entry);
  });
  // T7: pins.ts checks every argument; peer clips cross without content, Pull only for a listed clip.
  const pins = (): PinsMain => {
    if (!deps.pins) throw new Error("Jolt cannot reach Netting's pins.");
    return deps.pins;
  };
  handle("pins.list", () => pins().list());
  handle("pins.peers", (deviceId) => pins().peers(deviceId));
  handle("pins.pin", (clipId, label) => pins().pin(clipId, label));
  handle("pins.unpin", (pinId) => pins().unpin(pinId));
  handle("pins.blob", (pinId) => pins().blob(pinId));
  handle("pins.pull", (deviceId, clipId) => pins().pull(deviceId, clipId));
  // T9: the page's denylist is checked in settingsMain.ts (agentApi.ts checkDenylist); nothing else takes an argument.
  const agent = (): AgentSettingsMain => {
    if (!deps.agent) throw new Error("Jolt cannot reach the Agent's settings.");
    return deps.agent;
  };
  handle("agent.info", () => agent().info());
  handle("agent.enrolCode", () => agent().enrolCode());
  handle("agent.newEnrolCode", () => agent().newEnrolCode());
  handle("agent.denylist", () => agent().denylist());
  handle("agent.saveDenylist", (list) => agent().saveDenylist(list));
  handle("agent.clipLimits", () => {
    const a = agent();
    if (!a.clipLimits) throw new Error("Jolt cannot read the Agent's clip limits.");
    return a.clipLimits();
  });
  // R2-7: the demo switch; main window only (a picker window is refused above), and only while the fakes run.
  const demo = (): CoreControl => {
    if (!deps.demo) throw new Error("The Netting offline switch exists only in Jolt's demo runs.");
    return deps.demo;
  };
  handle("demo.coreOnline", () => demo().online());
  handle("demo.setCoreOnline", (online) => {
    if (typeof online !== "boolean") throw new Error("setCoreOnline needs true or false.");
    return demo().setOnline(online);
  });
  return registered;
}

/**
 * T7: pin.added, pin.removed and peer.clips.changed of the Agent go to Jolt's own main page (window.jolt.pins.onChanged),
 * checked again; every (re)open of the main process's event stream sends {type:"reopen"} so the page lists everything
 * again (ISSUES 22). Returns the unsubscribe.
 */
export function forwardPins(
  client: Pick<AgentClient, "onPinEvent" | "onStreamOpen">,
  pins: Pick<PinsMain, "noteEvent">,
  target: () => WebContentsLike | null,
  isTrusted: (url: string) => boolean,
): () => void {
  const send = (msg: unknown) => {
    const wc = target();
    if (!wc || wc.isDestroyed() || !isTrusted(wc.getURL())) return;
    wc.send(EVENT_CHANNELS["pins.changed"], msg);
  };
  const a = client.onPinEvent((e) => {
    const msg = pins.noteEvent(e);
    if (msg) send(msg);
  });
  const b = client.onStreamOpen(() => send({ type: "reopen" }));
  return () => {
    a();
    b();
  };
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

/** T3: every item.changed of the Agent goes to the window (window.jolt.shared.onChanged), only while it shows Jolt's own page. */
export function forwardItemChanged(client: Pick<AgentClient, "onItemChanged">, target: () => WebContentsLike | null, isTrusted: (url: string) => boolean): () => void {
  return client.onItemChanged((path) => {
    const wc = target();
    if (!wc || wc.isDestroyed() || !isTrusted(wc.getURL())) return;
    wc.send(EVENT_CHANNELS["shared.changed"], path ?? null);
  });
}

/** T3: shows resolveConflict's window in Jolt's own page; false when there is no such page to show it in. */
export function sendConflictRequest(target: () => WebContentsLike | null, isTrusted: (url: string) => boolean, id: string, view: ConflictView): boolean {
  const wc = target();
  if (!wc || wc.isDestroyed() || !isTrusted(wc.getURL())) return false;
  wc.send(EVENT_CHANNELS["conflict.request"], id, view);
  return true;
}

/**
 * T6: every clip.captured / clip.deleted of the Agent goes through `clipboard.noteChange` (which strips the clip again and
 * keeps the main process's view of each clip's status), then to the window (window.jolt.clipboard.onChanged), only while
 * it shows Jolt's own page. `log` (JOLT_E2E) gets exactly what was sent.
 */
export function forwardClipChanges(
  client: Pick<AgentClient, "onClipChanged">,
  clipboard: Pick<ClipboardMain, "noteChange">,
  target: () => WebContentsLike | null,
  isTrusted: (url: string) => boolean,
  log?: (channel: string, value: unknown) => void,
): () => void {
  return client.onClipChanged((change: ClipChange) => {
    const msg = clipboard.noteChange(change);
    if (!msg) return;
    const wc = target();
    if (!wc || wc.isDestroyed() || !isTrusted(wc.getURL())) return;
    wc.send(EVENT_CHANNELS["clipboard.changed"], msg);
    log?.(EVENT_CHANNELS["clipboard.changed"], msg);
  });
}

/**
 * T8: host apps' registrations and `open` requests go to the main window only (window.jolt.hostApps), while it shows Jolt's
 * own page; `onOpen` also brings the main window to the front. Returns the unsubscribe.
 */
export function forwardHostApps(
  source: Pick<HostAppsSource, "onChanged" | "onOpen">,
  target: () => WebContentsLike | null,
  isTrusted: (url: string) => boolean,
  onOpen?: () => void,
): () => void {
  const send = (channel: string, ...args: unknown[]) => {
    const wc = target();
    if (!wc || wc.isDestroyed() || !isTrusted(wc.getURL())) return;
    wc.send(channel, ...args);
  };
  const a = source.onChanged(() => send(EVENT_CHANNELS["hostApps.changed"]));
  const b = source.onOpen((item) => {
    onOpen?.();
    send(EVENT_CHANNELS["hostApps.open"], item);
  });
  return () => {
    a();
    b();
  };
}

/** R2-2: the open pick requests changed: the main window reads them again (Jolt's own page only). */
export function sendRequestsChanged(target: () => WebContentsLike | null, isTrusted: (url: string) => boolean): void {
  const wc = target();
  if (!wc || wc.isDestroyed() || !isTrusted(wc.getURL())) return;
  wc.send(EVENT_CHANNELS["requests.changed"]);
}
