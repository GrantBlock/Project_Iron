// T1: the main-process side of `window.shatter` (the snip tool's IPC table, renamed). `registerBridge` wires every
// channel of the preload bridge; Electron's modules are passed in, so the whole table is unit-tested with a fake `ipcMain`.
// T2: sessions (runtime.ts), the access password and the folder picker.
import { EVENT_CHANNELS, INVOKE_CHANNELS, type InvokeMethod, type IpcReply } from "./bridge";
import type { Runtime } from "./runtime";
import type { SettingsStore, ShatterSettings } from "./settings";
import type { VpnSnapshot } from "./vpnWatcher";
import type { CollideService } from "./collide/service";
import type { CollideTabFiles } from "./collide/files";
import type { ClipboardService } from "./clipboard/service";
import type { HandoffService } from "./handoff/service";
import type { Shortcut } from "./shortcut";
import type { OpenResult } from "./shortcuts/opener";
import { checkTarget, isWebUrl, type TargetPlatform } from "./shortcuts/paths";
import { needsConfirm, stampSave, type TrustRecord } from "./shortcuts/trust";
import type { VncService } from "./vnc/service";
import type { PortsService } from "./ports/service";
import { createChatOpener, type ChatWindowAdapter } from "./helper/chat";
import { isLoopbackNode } from "./savedChat";
import type { BuildsService } from "./builds/service";
import type { FragSettingsStore } from "../frag/settings";

export interface IpcEventLike {
  senderFrame?: { url: string } | null;
  /** T8: the window that asked (a VNC view's bytes go back to it). */
  sender?: { send(channel: string, ...args: unknown[]): void; isDestroyed?(): boolean } | null;
}

export interface IpcMainLike {
  handle(channel: string, listener: (event: IpcEventLike, ...args: unknown[]) => unknown): void;
}

export interface BridgeDeps {
  ipcMain: IpcMainLike;
  /** True when the frame at `url` is one of Shatter's own pages; any other sender is refused. */
  isTrusted: (url: string) => boolean;
  /** settings.json in the user-data folder (settings.ts). */
  settings: SettingsStore;
  /** T2: sessions, host server and access password (runtime.ts). Re-applied after every settings save. */
  runtime?: Runtime;
  /** T2: the OS folder picker (dialog.showOpenDialog). */
  chooseFolder?: (current: string) => Promise<string | null>;
  /** T2: asks where to save a file (dialog.showSaveDialog) and writes it; the path or null when cancelled. */
  saveFile?: (suggestedName: string, data: Uint8Array) => Promise<string | null>;
  /** T3: the mesh VPN (vpn.ts). */
  vpn?: { current(): VpnSnapshot; connect(): Promise<VpnSnapshot>; disconnect(): Promise<VpnSnapshot> };
  /** T4: the watched folders and the active session for the transfer (collide/service.ts). */
  collide?: Pick<CollideService, "folders" | "setFolders" | "setActive">;
  /** S2: a Collide tab's files (collide/files.ts): open and save inside the session folder or a Collide folder. */
  collideTabs?: CollideTabFiles;
  /** T5: clipboard capture, Copies, Pin, Pull and the clip limits (clipboard/service.ts). */
  clipboard?: Omit<ClipboardService, "start" | "stop" | "history" | "answer" | "pinLatest">;
  /** T6: the inbox (handoff/service.ts). */
  handoff?: Pick<HandoffService, "unsorted" | "setActive">;
  /** T7: the openers (shortcuts/opener.ts with fs.stat and shell.openPath). */
  openShortcut?: (shortcut: Shortcut) => Promise<OpenResult>;
  /** T7: a checked http(s) URL in a window of its own. */
  openWebWindow?: (url: string) => void | Promise<void>;
  /** T7 review: this PC's record of the shortcuts it made (shortcuts/trust.ts), its name, its platform, and the
   *  Open / Cancel question for any other shortcut's external open (true = Open). Without them nothing opens outside. */
  trust?: { read(): TrustRecord; write(record: TrustRecord): void };
  pcName?: () => string;
  platform?: TargetPlatform;
  confirmOpen?: (shortcut: Shortcut) => Promise<boolean>;
  /** Review: let a <webview> guest of Shatter's window have the keyboard (Control) or not (View only). */
  setGuestInput?: (webContentsId: number, control: boolean) => void;
  /** T8: embedded VNC (vnc/service.ts: target checks, the Shatter helper, the byte pipe). */
  vnc?: VncService;
  /** T9: Open port (ports/service.ts: the scan, the mesh check, the session's PortConnections). */
  ports?: Pick<PortsService, "scan" | "connect" | "setActive">;
  /** T10: the Shatter helper that brings a chat to the front on a node (null: no helper there, R9). */
  chatHelper?: (node: string) => ChatWindowAdapter | null;
  /** S13: main's client to this PC's demo launcher (builds/service.ts). Names only. */
  builds?: Pick<BuildsService, "status" | "start" | "stop">;
  /** S6: Settings → Frag (src/frag/settings.ts): frag.json, read and checked in main. */
  fragSettings?: FragSettingsStore;
}

export const UNTRUSTED_SENDER = "This page may not use Shatter's desktop features. Restart Shatter.";
export const NOT_READY = "Shatter's sessions are not ready. Restart Shatter.";

/** The text the page gets for a failure: the error's own cause-and-fix message. */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const text = (v: unknown, what: string): string => {
  if (typeof v !== "string") throw new Error(`Shatter could not read the ${what}. Try again.`);
  return v;
};

/** Register every bridge channel. Returns the channels registered (for the tests). */
export function registerBridge(deps: BridgeDeps): string[] {
  const trusted = (event: IpcEventLike) => deps.isTrusted(event?.senderFrame?.url ?? "");
  const registered: string[] = [];
  const handleFrom = (method: InvokeMethod, run: (event: IpcEventLike, ...args: unknown[]) => unknown) => {
    registered.push(INVOKE_CHANNELS[method]);
    deps.ipcMain.handle(INVOKE_CHANNELS[method], async (event, ...args): Promise<IpcReply> => {
      if (!trusted(event)) return { ok: false, error: UNTRUSTED_SENDER };
      try {
        return { ok: true, value: await run(event, ...args) };
      } catch (e) {
        return { ok: false, error: errorText(e) };
      }
    });
  };
  const handle = (method: InvokeMethod, run: (...args: unknown[]) => unknown) => handleFrom(method, (_event, ...args) => run(...args));
  const runtime = () => {
    if (!deps.runtime) throw new Error(NOT_READY);
    return deps.runtime;
  };

  handle("settings.get", () => deps.settings.get());
  // The value comes from the page: settings.ts checks every field.
  handle("settings.save", async (value) => {
    const saved: ShatterSettings = deps.settings.save(value);
    await deps.runtime?.apply();
    return saved;
  });
  // Every value below comes from the page too: runtime.ts / storage.ts check them with zod.
  handle("sessions.list", () => runtime().sessions.list());
  handle("sessions.create", (input) => runtime().sessions.create(input as never));
  handle("sessions.update", (id, patch) => runtime().sessions.update(text(id, "session"), patch as never));
  handle("sessions.remove", (id) => runtime().sessions.remove(text(id, "session")));
  handle("sessions.exportZip", async (id) => {
    const sid = text(id, "session");
    const list = await runtime().sessions.list();
    const s = list.find((x) => x.id === sid);
    const zip = await runtime().sessions.exportZip(sid);
    if (!deps.saveFile) throw new Error(NOT_READY);
    return deps.saveFile(`${s?.slug ?? "session"}.zip`, zip);
  });
  handle("host.status", () => runtime().status());
  handle("host.setPassword", (pw) => runtime().setPassword(text(pw, "access password")));
  handle("dialog.chooseFolder", (current) => {
    if (!deps.chooseFolder) throw new Error(NOT_READY);
    return deps.chooseFolder(typeof current === "string" ? current : "");
  });
  const vpn = () => {
    if (!deps.vpn) throw new Error(NOT_READY);
    return deps.vpn;
  };
  handle("vpn.status", () => vpn().current());
  handle("vpn.connect", () => vpn().connect());
  handle("vpn.disconnect", () => vpn().disconnect());
  const collide = () => {
    if (!deps.collide) throw new Error(NOT_READY);
    return deps.collide;
  };
  handle("clips.list", (id) => runtime().clips.list(text(id, "session")));
  handle("clips.setActive", (id) => {
    const sid = typeof id === "string" && id ? id : null;
    deps.clipboard?.setActive(sid);
    deps.handoff?.setActive(sid);
    deps.ports?.setActive(sid);
    collide().setActive(sid);
  });
  const clipboard = () => {
    if (!deps.clipboard) throw new Error(NOT_READY);
    return deps.clipboard;
  };
  // T5: every value comes from the page; ids are checked as text, the limits by clipboard/service.ts.
  handle("clipboard.copies", (id) => clipboard().copies(text(id, "session")));
  handle("clipboard.pin", (id) => clipboard().pin(text(id, "copy")));
  handle("clipboard.unpin", (sid, id) => clipboard().unpin(text(sid, "session"), text(id, "clip")));
  handle("clipboard.clipText", (sid, id) => clipboard().clipText(text(sid, "session"), text(id, "clip")));
  handle("clipboard.open", (sid, id) => clipboard().open(text(sid, "session"), text(id, "clip")));
  handle("clipboard.peerClips", (sid) => clipboard().peerClips(text(sid, "session")));
  handle("clipboard.pull", (sid, pc, id) => clipboard().pull(text(sid, "session"), text(pc, "PC"), text(id, "clip")));
  handle("clipboard.limits", () => clipboard().limits());
  handle("clipboard.setLimits", (v) => clipboard().setLimits(v));
  handle("collide.folders", () => collide().folders());
  // From the page: folders.ts checks the list.
  handle("collide.saveFolders", (list) => collide().setFolders(list));
  // S2: the page sends a session id and a clip id or a path; collide/files.ts resolves and checks every path.
  const collideTabs = () => {
    if (!deps.collideTabs) throw new Error(NOT_READY);
    return deps.collideTabs;
  };
  handle("collide.open", (ref) => collideTabs().open(ref));
  handle("collide.save", (ref, bytes) => collideTabs().save(ref, bytes));
  // T6: summaries (the values come from the page: summary.ts checks them with zod on the host).
  handle("summaries.list", (sid) => runtime().summaries.list(text(sid, "session")));
  handle("summaries.body", (sid, id) => runtime().summaries.body(text(sid, "session"), text(id, "summary")));
  handle("summaries.add", (sid, value) => runtime().summaries.add(text(sid, "session"), value as never));
  handle("inbox.unsorted", () => deps.handoff?.unsorted() ?? []);
  // T7: the page sends ids only for opening: main reads the target from shortcuts.json and checks it again.
  const savedShortcut = async (sid: unknown, id: unknown): Promise<Shortcut> => {
    const sc = (await runtime().shortcuts.list(text(sid, "session"))).find((x) => x.id === text(id, "shortcut"));
    if (!sc) throw new Error("That shortcut is not in the session any more.");
    return sc;
  };
  handle("shortcuts.list", (sid) => runtime().shortcuts.list(text(sid, "session")));
  // A save from this window: new or retargeted shortcuts are this PC's (trust.ts); the page's createdBy is ignored.
  handle("shortcuts.save", async (sid, list) => {
    const id = text(sid, "session");
    if (!Array.isArray(list)) return runtime().shortcuts.save(id, list);
    const prev = await runtime()
      .shortcuts.list(id)
      .catch(() => [] as Shortcut[]);
    const stamped = stampSave(prev, list as Shortcut[], deps.pcName?.() ?? "this PC", deps.trust?.read() ?? {});
    const saved = await runtime().shortcuts.save(id, stamped.list);
    deps.trust?.write(stamped.record);
    return saved;
  });
  handle("shortcuts.open", async (sid, id) => {
    if (!deps.openShortcut) throw new Error(NOT_READY);
    const sc = await savedShortcut(sid, id);
    // A shortcut this PC did not make asks first (Resume included); a target the checks refuse is refused unasked.
    if (checkTarget(sc.type, sc.target, deps.platform ?? "linux").ok && needsConfirm(sc, deps.trust?.read() ?? {})) {
      if (!deps.confirmOpen || !(await deps.confirmOpen(sc))) throw new Error(`Shatter did not open ${sc.label}.`);
    }
    const r = await deps.openShortcut(sc);
    if (!r.ok) throw new Error(r.error);
    return r;
  });
  handle("shortcuts.setInput", (id, control) => {
    if (typeof id !== "number" || !Number.isInteger(id)) throw new Error("Shatter could not read the web view. Close it and open it again.");
    deps.setGuestInput?.(id, control === true);
  });
  // T8: embedded VNC. Ids and a port only: main reads the shortcut and checks its target (vnc/service.ts).
  const vnc = () => {
    if (!deps.vnc) throw new Error(NOT_READY);
    return deps.vnc;
  };
  handleFrom("vnc.open", (event, sid, id, port, options) => {
    const sender = event.sender;
    if (!sender) throw new Error(NOT_READY);
    const live = () => !sender.isDestroyed?.();
    const file = options && typeof options === "object" ? (options as { ultravncSettings?: unknown }).ultravncSettings : undefined;
    return vnc().open(
      text(sid, "session"),
      text(id, "shortcut"),
      typeof port === "number" ? port : Number.NaN,
      {
        data: (lid, data) => void (live() && sender.send(EVENT_CHANNELS.vncData, lid, data)),
        closed: (lid, reason) => void (live() && sender.send(EVENT_CHANNELS.vncClosed, lid, reason)),
      },
      { ultravncSettings: typeof file === "string" && file ? file : undefined },
    );
  });
  handle("vnc.send", (id, data) => {
    if (!ArrayBuffer.isView(data)) throw new Error("Shatter could not read the VNC data. Disconnect and open the view again.");
    vnc().send(text(id, "VNC view"), new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  });
  handle("vnc.close", (id) => vnc().close(text(id, "VNC view")));
  handle("vnc.password", (id) => vnc().password(text(id, "VNC view")));
  handle("shortcuts.openWindow", async (sid, id) => {
    const sc = await savedShortcut(sid, id);
    if (sc.type !== "web" || !isWebUrl(sc.target)) throw new Error("Only http:// and https:// shortcuts open in a window of their own.");
    if (!deps.openWebWindow) throw new Error(NOT_READY);
    await deps.openWebWindow(sc.target.trim());
  });
  // T9: the page sends a node name (and a port); main checks it against the mesh as it is now.
  const ports = () => {
    if (!deps.ports) throw new Error(NOT_READY);
    return deps.ports;
  };
  handle("ports.scan", (node) => ports().scan(text(node, "node")));
  handle("ports.connect", (sid, node, port, kind) => ports().connect(text(sid, "session"), text(node, "node"), typeof port === "number" ? port : Number.NaN, kind === "vnc" || kind === "web" ? kind : undefined));
  // T10: saved chats. Opening sends ids only: main reads the chat from saved-chats.json (checked there, chatRef
  // included) and the helper request checks the chatRef once more.
  handle("chats.list", (sid) => runtime().savedChats.list(text(sid, "session")));
  handle("chats.save", (sid, list) => runtime().savedChats.save(text(sid, "session"), list));
  handle("chats.open", async (sid, id) => {
    const chatId = text(id, "saved chat");
    const chat = (await runtime().savedChats.list(text(sid, "session"))).find((c) => c.id === chatId);
    if (!chat) throw new Error("That chat is not in the session any more.");
    // T10 review: never loopback (runtime.ts also refuses this PC's computer name on read).
    if (isLoopbackNode(chat.node)) throw new Error(`${chat.node} is not a node of your tailnet: a saved chat reaches only the mesh's nodes.`);
    return createChatOpener({ adapter: deps.chatHelper?.(chat.node) ?? null }).open(chat);
  });
  // S13: the Project Iron builds section. The page sends a name only (extra arguments are dropped); the service
  // accepts only a name of the launcher's last answer and builds the URL from its own base.
  const builds = () => {
    if (!deps.builds) throw new Error(NOT_READY);
    return deps.builds;
  };
  const appName = (v: unknown) => {
    if (typeof v !== "string") throw new Error("Shatter could not read the app name. Try again.");
    return v;
  };
  handle("builds.status", () => builds().status());
  handle("builds.start", (name) => builds().start(appName(name)));
  handle("builds.stop", (name) => builds().stop(appName(name)));
  // S6: Settings → Frag. save() checks both fields and throws the field's message (never the typed value).
  const fragSettings = () => {
    if (!deps.fragSettings) throw new Error(NOT_READY);
    return deps.fragSettings;
  };
  handle("frag.settings", () => fragSettings().read());
  handle("frag.saveSettings", (v) => fragSettings().save(v));
  return registered;
}
