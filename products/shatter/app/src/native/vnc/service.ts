// T8: embedded VNC in the main process (D3, D18). The window asks by ids only (session, shortcut) plus the port for a
// shortcut without one; main reads the shortcut from shortcuts.json, checks it, starts the Shatter helper when the
// target is this PC and nothing answers yet, and pipes the bytes between the window (IPC) and the VNC server:
//   - target on this PC: a TCP connection here (a server the helper started listens on the mesh address only);
//   - target on another mesh node: on the Shatter host a TCP connection from here (the host is the bridge); on a
//     Connected PC through the host's bridge (`/vnc` on the host's port, with the access password, D18);
//   - anything else (not this PC, not a node of the mesh VPN) is refused: no open proxy.
// The same rule answers the host server's bridge for Connected PCs (bridgeAllow): only a configured vnc shortcut of a
// session, on a node of the mesh or this host's own mesh name/address (never loopback or the computer name), on a VNC
// port 5900–5999 (A). A node is matched by its mesh name or address and always dialled by its mesh address
// (bridgeResolve), so no name is resolved by DNS. At most MAX_LINKS views at once; a TCP connection that does not
// connect within 10 s, or carries nothing for 30 min, is closed (A).
// The bytes are never looked at, stored or logged; the helper's password reaches only the server and, once per view
// when that server asks for it, the window's noVNC (password()).
import type { Shortcut } from "../shortcut";
import type { VpnSnapshot } from "../vpnWatcher";
import type { CredentialStore } from "../adapters/credentials";
import { VNC_CREDENTIAL, type VncHelper } from "../helper";
import { formatVncTarget, hasPort, parseVncTarget, portlessPortOk, type VncTarget } from "./target";
import type { WsConnection } from "./ws";

/** A byte pipe to a VNC server: a TCP socket, or a WebSocket to the host's bridge. */
export interface Upstream {
  /** Writes; a peer that stops reading while MAX_PENDING bytes wait is cut off (A: the window cannot be paused). */
  write(data: Uint8Array): void;
  destroy(): void;
  onData(cb: (data: Uint8Array) => void): void;
  /** Once; `error` when it never connected or failed. */
  onClose(cb: (error: string | null) => void): void;
}

export interface SocketLike {
  write(data: Uint8Array): boolean;
  destroy(): unknown;
  setNoDelay?(on: boolean): unknown;
  /** Node's idle timer: "timeout" after this long without a byte either way. */
  setTimeout?(ms: number): unknown;
  readonly writableLength?: number;
  on(event: "data", cb: (d: Uint8Array) => void): unknown;
  on(event: "connect" | "close" | "end" | "timeout", cb: () => void): unknown;
  on(event: "error", cb: (e: Error) => void): unknown;
}

export interface VncServiceDeps {
  /** A session's saved shortcuts (runtime.shortcuts.list). */
  shortcuts(sessionId: string): Promise<Shortcut[]>;
  /** Every session's shortcuts (the host's bridge rule). */
  allShortcuts(): Promise<Shortcut[]>;
  vpn(): VpnSnapshot;
  /** This PC's own names besides the mesh's (the computer name). */
  localNames(): string[];
  mode(): "host" | "connected";
  helper: VncHelper;
  credentials: CredentialStore;
  /** TCP to host:port (net.connect). */
  dial(port: number, host: string): SocketLike;
  /** Whether host:port answers now (a short TCP probe). */
  probe(host: string, port: number): Promise<boolean>;
  /** Connected PC: a WebSocket to the host's bridge for this target (with the access password). */
  viaHost?(target: string): Promise<WsConnection>;
  maxLinks?: number;
  connectTimeoutMs?: number;
  idleTimeoutMs?: number;
}

/** What the window adds to an open (its own Settings, kept in the window). */
export interface VncOpenOptions {
  /** Settings → UltraVNC settings file (Windows; Grant's ultravnc.ini): without it the helper does not start UltraVNC. */
  ultravncSettings?: string;
}

export interface VncSink {
  data(id: string, data: Uint8Array): void;
  closed(id: string, reason: string | null): void;
}

export interface VncOpened {
  id: string;
  target: string;
  /** The helper started this PC's server for this view (Disconnect stops it). */
  helper: boolean;
}

export interface VncService {
  open(sessionId: string, shortcutId: string, port: number, sink: VncSink, options?: VncOpenOptions): Promise<VncOpened>;
  send(id: string, data: Uint8Array): void;
  close(id: string): Promise<void>;
  /** The helper's password, only for a view of a server the helper started, and only once per view; else null. */
  password(id: string): Promise<string | null>;
  closeAll(): Promise<void>;
  bridgeAllow(host: string, port: number): Promise<boolean>;
  /** The address the host's bridge dials for an allowed host: the mesh address of that node (or of this host). */
  bridgeResolve(host: string): string;
  /** Open views now. */
  count(): number;
}

export const MAX_LINKS = 4;
export const CONNECT_TIMEOUT_MS = 10_000;
export const IDLE_TIMEOUT_MS = 30 * 60_000;
/** Bytes waiting for a VNC server that stopped reading before the view is cut off (A: 8 MB). */
export const MAX_PENDING = 8 * 1024 * 1024;
const vncPort = (p: number) => p >= 5900 && p <= 5999;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);

export function socketUpstream(s: SocketLike, o: { connectTimeoutMs?: number; idleTimeoutMs?: number } = {}): Upstream {
  let done = false;
  let connected = false;
  let error: string | null = null;
  const closeCbs: ((e: string | null) => void)[] = [];
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(connectTimer);
    for (const cb of closeCbs.splice(0)) cb(error ?? (connected ? null : "closed"));
  };
  const cut = (why: string) => {
    error = why;
    s.destroy();
    finish();
  };
  const connectTimer = setTimeout(() => cut("The VNC server did not answer within 10 seconds."), o.connectTimeoutMs ?? CONNECT_TIMEOUT_MS);
  s.setNoDelay?.(true);
  s.on("connect", () => {
    connected = true;
    clearTimeout(connectTimer);
    s.setTimeout?.(o.idleTimeoutMs ?? IDLE_TIMEOUT_MS);
  });
  s.on("timeout", () => cut("Nothing came from the VNC server for 30 minutes."));
  s.on("error", (e) => cut(e.message));
  s.on("end", finish);
  s.on("close", finish);
  return {
    write: (d) => {
      if (done) return;
      if (!s.write(d) && (s.writableLength ?? 0) > MAX_PENDING) cut("The VNC server stopped reading.");
    },
    destroy: () => {
      s.destroy();
      finish();
    },
    onData: (cb) => void s.on("data", cb),
    onClose: (cb) => void (done ? queueMicrotask(() => cb(null)) : closeCbs.push(cb)),
  };
}

export function wsUpstream(ws: WsConnection): Upstream {
  return {
    write: (d) => ws.send(d),
    destroy: () => ws.close(),
    onData: (cb) => ws.onMessage(cb),
    onClose: (cb) => ws.onClose(() => cb(null)),
  };
}

const lower = (s: string) => s.trim().toLowerCase();

/** The host's bridge rule on shortcuts: a configured vnc shortcut to host (with this port, or portless on a VNC port). */
export function shortcutAllows(all: readonly Shortcut[], host: string, port: number): boolean {
  return all.some((sc) => {
    if (sc.type !== "vnc") return false;
    const raw = sc.target.trim();
    const t = parseVncTarget(raw, port);
    if (!t || lower(t.host) !== lower(host)) return false;
    return hasPort(raw) ? t.port === port : portlessPortOk(port);
  });
}

/** T9 review (Planner): the bridge stays strict, so a Connected PC refuses up front what the host would refuse. */
export const notOnHost = (target: string) => `${target} isn't a saved VNC shortcut on the host, so the host will not carry it. Add it as a VNC shortcut first.`;

export function createVncService(deps: VncServiceDeps): VncService {
  const max = deps.maxLinks ?? MAX_LINKS;
  const links = new Map<string, { up: Upstream; helper: boolean; sink: VncSink; passwordGiven: boolean }>();
  let opening = 0;
  let helperUsers = 0;
  let n = 0;

  /** This PC on the mesh: its mesh name and address only. */
  const meshSelf = (host: string) => {
    const me = deps.vpn().self;
    const h = lower(host);
    return !!me && ((!!me.name && lower(me.name) === h) || (!!me.address && lower(me.address) === h));
  };
  /** This PC for its own window: loopback, the computer name, or its mesh name/address. */
  const isSelf = (host: string) => LOOPBACK.has(lower(host)) || deps.localNames().some((n) => lower(n) === lower(host)) || meshSelf(host);
  /** Another node of the mesh, by its exact mesh name or address (A: MagicDNS names are not matched: the VPN snapshot
   *  carries no DNS names, and a first-label match would let any <name>.*.ts.net through). */
  const nodeOf = (host: string) => {
    const h = lower(host);
    return deps.vpn().nodes.find((nd) => !nd.self && !!nd.address && (lower(nd.address) === h || lower(nd.name) === h)) ?? null;
  };
  const isNode = (host: string) => nodeOf(host) !== null;

  /** The shortcut's target with its port (its own, else the window's default); null when it is not a vnc target. */
  const targetOf = (sc: Shortcut, port: number): VncTarget | null => (sc.type === "vnc" ? parseVncTarget(sc.target.trim(), port) : null);

  const releaseHelper = async () => {
    helperUsers = Math.max(0, helperUsers - 1);
    if (helperUsers === 0) await deps.helper.stop();
  };

  const connectTo = async (host: string, port: number): Promise<Upstream> => socketUpstream(deps.dial(port, host), { connectTimeoutMs: deps.connectTimeoutMs, idleTimeoutMs: deps.idleTimeoutMs });

  /** TCP to a server on this PC: the target as given, then the helper's mesh address when that refuses. */
  const connectLocal = async (t: VncTarget, helperAddress: string | null): Promise<Upstream> => {
    if (helperAddress && lower(helperAddress) !== lower(t.host) && !(await deps.probe(t.host, t.port)) && (await deps.probe(helperAddress, t.port))) {
      return connectTo(helperAddress, t.port);
    }
    return connectTo(t.host, t.port);
  };

  const service: VncService = {
    async open(sessionId, shortcutId, port, sink, options = {}) {
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("The VNC port must be a whole number from 1 to 65535.");
      const sc = (await deps.shortcuts(sessionId)).find((x) => x.id === shortcutId);
      if (!sc) throw new Error("That shortcut is not in the session any more.");
      const t = targetOf(sc, port);
      if (!t) throw new Error(`${sc.label} is not a VNC address (host or host:port).`);
      const target = formatVncTarget(t);
      const here = isSelf(t.host);
      if (!here && !isNode(t.host)) throw new Error(`Shatter connects only to this PC or a computer on the mesh VPN, and ${t.host} is neither. Connect the VPN, or check the shortcut.`);
      // T9 review: on a Connected PC, a view to another node goes through the host's bridge, which carries only the
      // host's saved vnc shortcuts (a typed PortConnection is not one): say so now rather than meet the bridge's 403.
      if (!here && deps.mode() === "connected" && !shortcutAllows(await deps.allShortcuts().catch(() => [] as Shortcut[]), t.host, t.port)) throw new Error(notOnHost(target));
      if (links.size + opening >= max) throw new Error(`${max} VNC views are open already. Disconnect one first.`);
      opening += 1;
      let usedHelper = false;
      try {
        let up: Upstream;
        if (here) {
          let helperAddress: string | null = null;
          // The helper starts a server only when nothing answers on this PC's port yet (a running server is used as is).
          const answers = (await deps.probe(t.host, t.port)) || (deps.helper.status().running && deps.helper.status().port === t.port);
          if (!answers) {
            const r = await deps.helper.start({ port: t.port, settingsFile: options.ultravncSettings });
            if (!r.ok) throw new Error(r.error);
            usedHelper = true;
            helperUsers += 1;
            helperAddress = r.address;
          } else if (deps.helper.status().running && deps.helper.status().port === t.port) {
            usedHelper = true;
            helperUsers += 1;
            helperAddress = deps.helper.status().address;
          }
          up = await connectLocal(t, helperAddress);
        } else if (deps.mode() === "connected") {
          if (!deps.viaHost) throw new Error("This PC is not connected to a Shatter host. Check Settings → This computer.");
          up = wsUpstream(await deps.viaHost(target));
        } else up = await connectTo(nodeOf(t.host)!.address, t.port); // the node's mesh address, never a DNS lookup
        const id = `vnc-${++n}-${Date.now().toString(36)}`;
        links.set(id, { up, helper: usedHelper, sink, passwordGiven: false });
        up.onData((d) => sink.data(id, d));
        up.onClose((error) => {
          const l = links.get(id);
          if (!l) return;
          links.delete(id);
          sink.closed(id, error);
          if (l.helper) void releaseHelper();
        });
        return { id, target, helper: usedHelper };
      } catch (e) {
        if (usedHelper) await releaseHelper();
        throw e;
      } finally {
        opening -= 1;
      }
    },
    send(id, data) {
      links.get(id)?.up.write(data);
    },
    async close(id) {
      const l = links.get(id);
      if (!l) return;
      links.delete(id);
      l.up.destroy();
      // Disconnect stops only a server the helper started (a server that was already running is left alone).
      if (l.helper) await releaseHelper();
    },
    async password(id) {
      const l = links.get(id);
      if (!l || !l.helper || l.passwordGiven) return null;
      l.passwordGiven = true;
      return deps.credentials.get(VNC_CREDENTIAL);
    },
    async closeAll() {
      await Promise.all([...links.keys()].map((id) => service.close(id)));
      await deps.helper.stop();
      helperUsers = 0;
    },
    async bridgeAllow(host, port) {
      // Only a node of the mesh or this host's own mesh name/address (never loopback or the computer name), on a VNC port.
      if (!vncPort(port) || !(isNode(host) || meshSelf(host))) return false;
      return shortcutAllows(await deps.allShortcuts().catch(() => [] as Shortcut[]), host, port);
    },
    bridgeResolve(host) {
      const nd = nodeOf(host);
      if (nd) return nd.address;
      const me = deps.vpn().self;
      return meshSelf(host) && me?.address ? me.address : host;
    },
    count: () => links.size,
  };
  return service;
}
