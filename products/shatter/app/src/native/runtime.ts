// T2: what the desktop app's main process runs for sessions, by the settings (settings.json):
//   - Shatter host: the sessions live in the save location (storage.ts, through one hub); the host server
//     (server.ts, port from the settings, address from host.json: default 127.0.0.1, never a wildcard) starts only
//     once an access password is set (A), so a fresh install opens no port. The window uses the hub in process; Connected PCs use the server.
//   - Connected PC: the sessions come from the host through the client (client/index.ts), with its /events stream
//     forwarded to the window. The access password for the host is kept encrypted by the OS (Electron safeStorage)
//     in the user-data folder (A); without OS encryption it is not stored.
// Node and Electron pieces are passed in, so this is tested with temp folders and real HTTP on 127.0.0.1.
import { createAccessStore, type AccessFileDeps } from "./host/access";
import { createHub, type SessionHub } from "./host/hub";
import { createHostServer, type HostServer, type HostServerDeps } from "./host/server";
import { createStorage, type StorageFs } from "./host/storage";
import { createClient, ShatterHttpError, type HostEvent, type PulledClip, type ShatterClient } from "./client";
import { readBindAddress } from "./hostConfig";
import { PC_NAME, type Clip, type ClipPreview, type NewClip, type PeerReply, type PeerRequest } from "./clip";
import { fromBase64 } from "./host/clips";
import type { NewSession, Session, SessionEvent, SessionPatch } from "./session";
import type { NewSummary, Summary } from "./summary";
import { ShortcutsSchema, type Shortcut } from "./shortcut";
import { chatNodeProblem, SavedChatsSchema, type SavedChat } from "./savedChat";
import { check } from "./session";
import type { SettingsStore, ShatterSettings } from "./settings";

/** The OS's encryption for the Connected PC's password (Electron safeStorage). */
export interface SecretBox {
  isAvailable(): boolean;
  encrypt(text: string): Uint8Array;
  decrypt(data: Uint8Array): string;
}

export interface RuntimeDeps {
  fs: StorageFs & AccessFileDeps["fs"] & { readFileSync(p: string): Uint8Array; writeFileSync(p: string, data: Uint8Array): void };
  path: Parameters<typeof createStorage>[0]["path"] & { join(...parts: string[]): string };
  http: HostServerDeps["http"];
  crypto: AccessFileDeps["crypto"] & HostServerDeps["crypto"];
  fetch?: typeof fetch;
  /** The user's home folder (app.getPath("home")): the default save location is <home>/Shatter/sessions (A). */
  home: () => string;
  userData: () => string;
  settings: SettingsStore;
  secrets?: SecretBox;
  /** Every session change, for the window ("resync": the connection to the host came back; list again). */
  onEvent: (e: RuntimeEvent) => void;
  /** T4: every communal clip stored on the host (this PC's or another's), for the window. */
  onClip?: (clip: Clip) => void;
  /** T5: every communal clip unpinned on the host, for the window. */
  onClipRemoved?: (e: { id: string; sessionId: string }) => void;
  /** T6: every summary stored on the host (this PC's or another's), for the window. */
  onSummary?: (summary: Summary) => void;
  /** T10 review: this PC's own names besides the mesh's (os.hostname()): a saved chat to one of them is refused on
   *  read, on save and on open, like loopback (savedChat.ts). */
  localNames?: () => string[];
  /** T5: this PC's node name (peer pull); without it this PC is not offered to the others. */
  pcName?: () => string;
  /** T5: this PC's answer to a peer request (its local clip history). */
  answerPeer?: (r: PeerRequest) => Promise<PeerReply>;
  /** The address the host server binds; default host.json's bindAddress, else 127.0.0.1 (hostConfig.ts). Never a wildcard. */
  bindAddress?: string;
  /** Wait before reconnecting a dropped /events stream (default 5 s). */
  retryMs?: number;
  /** T8: the host server's VNC bridge rule (vnc/service.ts bridgeAllow); without it the server has no /vnc. */
  vncAllow?: (host: string, port: number) => Promise<boolean>;
  /** T8: the address the bridge dials for an allowed host (a mesh node's address for its name). */
  vncResolve?: (host: string) => string;
}

/** What the window hears: a session change, or "resync" after the Connected PC's event stream reconnected
 *  (changes may have been missed while it was down). */
export type RuntimeEvent = SessionEvent | { type: "resync" };

export type ServerState = "off" | "no-password" | "listening" | "error";

export interface RuntimeStatus {
  mode: ShatterSettings["mode"];
  /** The save location in use (host mode). */
  saveLocation: string | null;
  server: ServerState;
  port: number | null;
  /** A password is stored: the host's hash (host mode) or the Connected PC's key (connected mode). */
  hasPassword: boolean;
  /** Why the server or the connection is not working, with the fix. */
  error: string | null;
}

export interface SessionsApi {
  list(): Promise<Session[]>;
  create(input: NewSession): Promise<Session>;
  update(id: string, patch: SessionPatch): Promise<Session>;
  remove(id: string): Promise<void>;
  exportZip(id: string): Promise<Uint8Array>;
}

/** T4: communal clips on the host (in process on the host, over HTTP on a Connected PC). */
export interface ClipsApi {
  add(sessionId: string, clip: NewClip): Promise<Clip>;
  list(sessionId: string): Promise<Clip[]>;
  /** The id of the session named "Unsorted", made when missing (A: where clips go with no session open). */
  unsorted(): Promise<string>;
  /** T5 (Unpin). */
  remove(sessionId: string, clipId: string): Promise<void>;
  /** T5: one file of a communal clip. */
  file(sessionId: string, clipId: string, name: string): Promise<Uint8Array>;
  /** T5: the other connected PCs (this one left out). */
  peers(): Promise<string[]>;
  peerClips(sessionId: string, pc: string): Promise<ClipPreview[]>;
  pull(sessionId: string, pc: string, clipId: string): Promise<PulledClip>;
}

/** T6: summaries on the host (in process on the host, over HTTP on a Connected PC). */
export interface SummariesApi {
  add(sessionId: string, summary: NewSummary): Promise<Summary>;
  list(sessionId: string): Promise<Summary[]>;
  body(sessionId: string, summaryId: string): Promise<string>;
}

/** T7: shortcuts.json on the host (in process on the host, over HTTP on a Connected PC). */
export interface ShortcutsApi {
  list(sessionId: string): Promise<Shortcut[]>;
  save(sessionId: string, list: unknown): Promise<Shortcut[]>;
}

/** T10: saved-chats.json on the host (in process on the host, over HTTP on a Connected PC). */
export interface SavedChatsApi {
  list(sessionId: string): Promise<SavedChat[]>;
  save(sessionId: string, list: unknown): Promise<SavedChat[]>;
}

export const UNSORTED = "Unsorted";

export interface Runtime {
  sessions: SessionsApi;
  clips: ClipsApi;
  /** T6 */
  summaries: SummariesApi;
  /** T7 */
  shortcuts: ShortcutsApi;
  /** T10 */
  savedChats: SavedChatsApi;
  status(): RuntimeStatus;
  /** Re-read the settings and restart what they change (server, save location, connection). */
  apply(): Promise<RuntimeStatus>;
  /** Set (or with "" clear) the access password for this PC's mode, then apply. */
  setPassword(password: string): Promise<RuntimeStatus>;
  /** T8, Connected PC: where the host's VNC bridge is and the key for it (main process only; never to the window). */
  bridgeAccess(): { host: string; port: number; key: string } | null;
  /** S2: the session's folder on this PC (host mode: <save location>/<slug>); null for an unknown session or a Connected PC. */
  sessionFolder?(sessionId: string): string | null;
  close(): Promise<void>;
}

export const CONNECT_KEY_FILE = "connect-key.bin";

/** The save location from the settings: "" = <home>/Shatter/sessions (A); a relative one is under home (A). */
export function saveLocationOf(settings: ShatterSettings, home: string, path: { resolve(...p: string[]): string; join(...p: string[]): string }): string {
  return settings.saveLocation ? path.resolve(home, settings.saveLocation) : path.join(home, "Shatter", "sessions");
}

export function createRuntime(deps: RuntimeDeps): Runtime {
  const access = createAccessStore({ fs: deps.fs, path: deps.path, crypto: deps.crypto, userData: deps.userData });
  const keyFile = () => deps.path.join(deps.userData(), CONNECT_KEY_FILE);
  let settings = deps.settings.get();
  let hub: SessionHub | null = null;
  let hubRoot = "";
  let stopHub: (() => void) | null = null;
  let server: HostServer | null = null;
  let serverKey = "";
  let client: ShatterClient | null = null;
  let stopEvents: (() => void) | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let state: RuntimeStatus = { mode: settings.mode, saveLocation: null, server: "off", port: null, hasPassword: false, error: null };
  let closed = false;

  const connectKey = (): string | null => {
    try {
      if (!deps.secrets?.isAvailable() || !deps.fs.existsSync(keyFile())) return null;
      return deps.secrets.decrypt(deps.fs.readFileSync(keyFile())) || null;
    } catch {
      return null;
    }
  };

  const stopServer = async () => {
    const s = server;
    server = null;
    serverKey = "";
    if (s) await s.close();
  };
  const stopClient = () => {
    if (retry) clearTimeout(retry);
    retry = null;
    stopEvents?.();
    stopEvents = null;
    client = null;
  };
  const ensureHub = (root: string): SessionHub => {
    if (hub && hubRoot === root) return hub;
    stopHub?.();
    hub = createHub(createStorage({ fs: deps.fs, path: deps.path, root }));
    hubRoot = root;
    stopHub = hub.subscribe((e) => route(e));
    return hub;
  };

  const pcName = (): string | null => {
    try {
      const n = deps.pcName?.();
      return n && PC_NAME.test(n) ? n : null;
    } catch {
      return null;
    }
  };
  const route = (e: HostEvent, from?: ShatterClient) => {
    if (e.type === "clip-added") deps.onClip?.(e.clip);
    else if (e.type === "summary-added") deps.onSummary?.(e.summary);
    else if (e.type === "clip-removed") deps.onClipRemoved?.({ id: e.id, sessionId: e.sessionId });
    else if (e.type === "peer-request") {
      const r = e.request;
      const answer = deps.answerPeer ? deps.answerPeer(r).catch((): PeerReply => ({ ok: false, status: 404 })) : Promise.resolve<PeerReply>({ ok: false, status: 404 });
      void answer.then((reply) => from?.peerReply(r.requestId, reply)).catch(() => undefined);
    } else deps.onEvent(e);
  };

  const listenEvents = (c: ShatterClient, again = false) => {
    c.subscribe((e) => route(e, c), () => {
      // The stream ended (the host restarted or the network dropped): try again later.
      if (client === c && !closed) retry = setTimeout(() => listenEvents(c, true), deps.retryMs ?? 5000);
    })
      .then((stop) => {
        if (client === c) {
          stopEvents = stop;
          state = { ...state, error: null };
          // Back after a drop: changes may have been missed, so the window lists again.
          if (again) deps.onEvent({ type: "resync" });
        } else stop();
      })
      .catch((e: unknown) => {
        if (client !== c || closed) return;
        state = { ...state, error: e instanceof Error ? e.message : String(e) };
        retry = setTimeout(() => listenEvents(c, true), deps.retryMs ?? 5000);
      });
  };

  // One apply at a time (a settings save and a VPN bind change can come together): never two servers at once.
  let queue: Promise<unknown> = Promise.resolve();
  const apply = (): Promise<RuntimeStatus> => {
    const p = queue.then(applyNow, applyNow);
    queue = p.catch(() => undefined);
    return p;
  };

  const applyNow = async (): Promise<RuntimeStatus> => {
    settings = deps.settings.get();
    if (settings.mode === "host") {
      stopClient();
      const root = saveLocationOf(settings, deps.home(), deps.path);
      const h = ensureHub(root);
      const hash = access.hash();
      // T3: the bind address is part of the key, so a new address (the VPN came up or went down) restarts the server.
      const bind = deps.bindAddress ?? readBindAddress({ fs: deps.fs, path: deps.path, userData: deps.userData });
      const key = `${root}|${settings.port}|${hash}|${bind}`;
      if (!hash) {
        await stopServer();
        state = { mode: "host", saveLocation: root, server: "no-password", port: null, hasPassword: false, error: null };
        return state;
      }
      if (server && serverKey === key) return state;
      await stopServer();
      const answerPeer = deps.answerPeer;
      const localPeer = answerPeer && deps.pcName ? { name: () => pcName() ?? "", answer: answerPeer } : undefined;
      const vnc = deps.vncAllow ? { allow: deps.vncAllow, resolve: deps.vncResolve } : undefined;
      const s = createHostServer({ http: deps.http, crypto: deps.crypto, storage: h.storage, hub: h, accessHash: hash, localPeer, vnc });
      try {
        const port = await s.listen(settings.port, bind);
        server = s;
        serverKey = key;
        state = { mode: "host", saveLocation: root, server: "listening", port, hasPassword: true, error: null };
      } catch (e) {
        await s.close();
        const why = e instanceof Error ? e.message : String(e);
        state = { mode: "host", saveLocation: root, server: "error", port: null, hasPassword: true, error: `The Shatter host could not open port ${settings.port} (${why}). Close what uses it or pick another port in Settings.` };
      }
      return state;
    }
    // Connected PC.
    await stopServer();
    stopHub?.();
    stopHub = null;
    hub = null;
    stopClient();
    const key = connectKey();
    state = { mode: "connected", saveLocation: null, server: "off", port: null, hasPassword: !!key, error: null };
    if (!settings.host) state.error = "Type the Shatter host's address in Settings → This computer.";
    else if (!key) state.error = "Type the Shatter host's access password in Settings → This computer.";
    else {
      client = createClient({ baseUrl: `http://${settings.host.includes(":") && !settings.host.startsWith("[") ? `[${settings.host}]` : settings.host}:${settings.port}`, password: key, pc: pcName() ?? undefined, fetch: deps.fetch });
      listenEvents(client);
    }
    return state;
  };

  const needClient = (): ShatterClient => {
    if (!client) throw new Error(state.error ?? "This PC is not connected to a Shatter host. Check Settings → This computer.");
    return client;
  };
  const needHub = (): SessionHub => hub ?? ensureHub(saveLocationOf(settings, deps.home(), deps.path));
  const noSession = () => new Error("That session is not on the Shatter host any more. It may have been removed on another PC.");

  const sessions: SessionsApi = {
    async list() {
      return settings.mode === "host" ? needHub().list() : needClient().list();
    },
    async create(input) {
      return settings.mode === "host" ? needHub().create(input) : needClient().create(input);
    },
    async update(id, patch) {
      if (settings.mode !== "host") return needClient().update(id, patch);
      const s = needHub().update(id, patch);
      if (!s) throw noSession();
      return s;
    },
    async remove(id) {
      if (settings.mode !== "host") return needClient().remove(id);
      if (!needHub().remove(id)) throw noSession();
    },
    async exportZip(id) {
      if (settings.mode !== "host") return needClient().exportZip(id);
      const z = needHub().exportZip(id);
      if (!z) throw noSession();
      return z;
    },
  };

  /** T5, host mode: ask a connected PC through the server (in process). */
  const askHost = async (pc: string, request: Parameters<HostServer["ask"]>[1]) => {
    if (!server) throw new Error("The Shatter host server is off until an access password is set, so no other PC is connected.");
    if (!needHub().get(request.sessionId)) throw noSession();
    const { reply, status } = await server.ask(pc, request);
    if (!reply) throw new ShatterHttpError(status, status === 504 ? `${pc} did not answer in time.` : `${pc} is not connected.`);
    if (!reply.ok) throw new ShatterHttpError(reply.status, reply.status === 422 ? "That clip was masked, so it cannot be pulled." : reply.status === 413 ? "That clip is larger than 100 MB, so it cannot be pulled." : `${pc} no longer has that clip.`);
    return reply;
  };

  const clips: ClipsApi = {
    async add(sessionId, clip) {
      if (settings.mode !== "host") return needClient().addClip(sessionId, clip);
      // A refused clip throws ClipError: its message is the cause and fix.
      const c: Clip | null = needHub().addClip(sessionId, clip);
      if (!c) throw noSession();
      return c;
    },
    async list(sessionId) {
      if (settings.mode !== "host") return needClient().listClips(sessionId);
      const l = needHub().listClips(sessionId);
      if (!l) throw noSession();
      return l;
    },
    async remove(sessionId, clipId) {
      if (settings.mode !== "host") return needClient().removeClip(sessionId, clipId);
      if (!needHub().removeClip(sessionId, clipId)) throw new Error("That clip is not on the Shatter host any more. It may have been unpinned on another PC.");
    },
    async file(sessionId, clipId, name) {
      if (settings.mode !== "host") return needClient().clipFile(sessionId, clipId, name);
      const f = needHub().clipFile(sessionId, clipId, name);
      if (!f) throw new Error("That clip's file is not on the Shatter host any more.");
      return f;
    },
    async peers() {
      const self = pcName();
      const all = settings.mode === "host" ? (server?.peers() ?? []) : await needClient().peers();
      return all.filter((p) => p !== self);
    },
    async peerClips(sessionId, pc) {
      if (settings.mode !== "host") return needClient().peerClips(sessionId, pc);
      const r = await askHost(pc, { kind: "list", sessionId });
      return "clips" in r ? r.clips : [];
    },
    async pull(sessionId, pc, clipId) {
      if (settings.mode !== "host") return needClient().pull(sessionId, pc, clipId);
      const r = await askHost(pc, { kind: "pull", sessionId, clipId });
      if (!("clip" in r)) throw new ShatterHttpError(502, `${pc} answered the wrong request.`);
      return { clip: r.clip, text: r.text, files: r.files.map((f) => ({ name: f.name, data: fromBase64(f.data) })) };
    },
    async unsorted() {
      const all = await sessions.list();
      const found = all.find((s) => s.name === UNSORTED);
      return found ? found.id : (await sessions.create({ name: UNSORTED })).id;
    },
  };

  const summaries: SummariesApi = {
    async add(sessionId, summary) {
      if (settings.mode !== "host") return needClient().addSummary(sessionId, summary);
      // A refused summary throws SummaryError: its message is the cause and fix.
      const s = needHub().addSummary(sessionId, summary);
      if (!s) throw noSession();
      return s;
    },
    async list(sessionId) {
      if (settings.mode !== "host") return needClient().listSummaries(sessionId);
      const l = needHub().listSummaries(sessionId);
      if (!l) throw noSession();
      return l;
    },
    async body(sessionId, summaryId) {
      if (settings.mode !== "host") return needClient().summaryBody(sessionId, summaryId);
      const b = needHub().summaryBody(sessionId, summaryId);
      if (b === null) throw new Error("That summary is not on the Shatter host any more.");
      return b;
    },
  };

  const shortcuts: ShortcutsApi = {
    async list(sessionId) {
      if (settings.mode !== "host") return needClient().getShortcuts(sessionId);
      const l = needHub().getShortcuts(sessionId);
      if (!l) throw noSession();
      return l;
    },
    async save(sessionId, list) {
      if (settings.mode !== "host") return needClient().saveShortcuts(sessionId, check(ShortcutsSchema, list, "The shortcuts"));
      const l = needHub().saveShortcuts(sessionId, list);
      if (!l) throw noSession();
      return l;
    },
  };

  /** The model refuses loopback; this PC's computer name is refused here (it differs per PC). */
  const localChecked = (list: SavedChat[], where: string): SavedChat[] => {
    const names = deps.localNames?.() ?? [];
    for (const c of list) {
      const why = chatNodeProblem(c.node, names);
      if (why) throw new Error(`${where} is not valid: ${c.label}: ${why}`);
    }
    return list;
  };
  const savedChats: SavedChatsApi = {
    async list(sessionId) {
      if (settings.mode !== "host") return localChecked(await needClient().getSavedChats(sessionId), "saved-chats.json");
      const l = needHub().getSavedChats(sessionId);
      if (!l) throw noSession();
      return localChecked(l, "saved-chats.json");
    },
    async save(sessionId, list) {
      const checked = localChecked(check(SavedChatsSchema, list, "saved-chats.json"), "saved-chats.json");
      if (settings.mode !== "host") return needClient().saveSavedChats(sessionId, checked);
      const l = needHub().saveSavedChats(sessionId, checked);
      if (!l) throw noSession();
      return l;
    },
  };

  return {
    sessions,
    clips,
    summaries,
    shortcuts,
    savedChats,
    status: () => ({ ...state, hasPassword: settings.mode === "host" ? access.hash() !== null : connectKey() !== null }),
    apply,
    async setPassword(password) {
      if (typeof password !== "string") throw new Error("The access password was not readable. Type it again.");
      settings = deps.settings.get();
      if (settings.mode === "host") access.set(password);
      else if (password === "") deps.fs.rmSync(keyFile(), { force: true });
      else {
        if (!deps.secrets?.isAvailable()) throw new Error("This computer cannot encrypt the access password, so Shatter does not store it. Sign in to the computer's keyring, then save again.");
        deps.fs.mkdirSync(deps.userData(), { recursive: true });
        deps.fs.writeFileSync(keyFile(), deps.secrets.encrypt(password));
      }
      return apply();
    },
    sessionFolder(sessionId) {
      if (settings.mode !== "host" || !hub || typeof sessionId !== "string") return null;
      return hub.storage.dirOf(sessionId);
    },
    bridgeAccess() {
      if (settings.mode !== "connected" || !settings.host) return null;
      const key = connectKey();
      if (!key) return null;
      const host = settings.host.startsWith("[") && settings.host.endsWith("]") ? settings.host.slice(1, -1) : settings.host;
      return { host, port: settings.port, key };
    },
    async close() {
      closed = true;
      stopClient();
      stopHub?.();
      await stopServer();
    },
  };
}
