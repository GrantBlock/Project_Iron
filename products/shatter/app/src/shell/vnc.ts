// T8: how the window reaches a VNC server for noVNC (the pattern of shortcuts.ts / clips.ts).
//   - desktop app: window.shatter.vnc. Main checks the shortcut, starts the Shatter helper when needed and pipes the
//     bytes; noVNC gets an IPC channel object (noVNC accepts any WebSocket-like channel), so no port is opened for the
//     window and the host's access password never reaches the page;
//   - dev build only, with ?fake and no window.shatter: noVNC's own WebSocket to `ws://<page host>/vnc?target=…`
//     (the e2e answers it with page.routeWebSocket and a fake RFB server); never in a production build;
//   - any other browser: nothing (the desktop app shows VNC).
import type { ShatterBridge } from "../native/bridge";
import type { Shortcut } from "../native/shortcut";

/** What noVNC is given: a WebSocket URL, or a WebSocket-like channel. */
export type RfbChannel = string | IpcChannel;

export interface VncLink {
  channel: RfbChannel;
  /** host:port as connected. */
  target: string;
  /** The helper's password when the server asks for one (only for a server the helper started); else null. */
  password(): Promise<string | null>;
  close(): void;
}

export interface VncBackend {
  readonly kind: "desktop" | "fake" | "none";
  /** `target` already has its port (the shortcut's own, else Settings → VNC ports, else 5900). */
  connect(sessionId: string, shortcut: Shortcut, target: string, port: number): Promise<VncLink>;
}

type VncApi = ShatterBridge["vnc"];

/**
 * The raw-channel shape noVNC's Websock.attach() checks (send, close, binaryType, onerror, onmessage, onopen, protocol,
 * readyState) over window.shatter.vnc. It is open from the start (main connected before open() resolved); bytes that
 * arrive before noVNC sets onmessage wait in order.
 */
export class IpcChannel {
  binaryType = "arraybuffer";
  protocol = "";
  readyState: number = 1;
  onopen: ((e: Event) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  onclose: ((e: { code: number; reason: string; wasClean: boolean }) => void) | null = null;
  private handler: ((e: { data: ArrayBuffer }) => void) | null = null;
  private readonly waiting: ArrayBuffer[] = [];
  private readonly api: VncApi;
  private readonly id: string;
  private readonly stop: () => void;

  constructor(api: VncApi, id: string, feed: VncFeed) {
    this.api = api;
    this.id = id;
    this.stop = feed.take(id, {
      data: (data) => {
        if (this.readyState !== 1) return;
        const copy = new Uint8Array(data.byteLength);
        copy.set(data);
        if (this.handler && !this.waiting.length) this.handler({ data: copy.buffer });
        else this.waiting.push(copy.buffer);
      },
      closed: (reason) => this.ended(reason ? 1006 : 1000, reason ?? ""),
    });
  }

  get onmessage(): ((e: { data: ArrayBuffer }) => void) | null {
    return this.handler;
  }
  set onmessage(fn: ((e: { data: ArrayBuffer }) => void) | null) {
    this.handler = fn;
    if (fn && this.waiting.length) queueMicrotask(() => this.flush());
  }

  private flush() {
    while (this.handler && this.waiting.length && this.readyState === 1) this.handler({ data: this.waiting.shift()! });
  }

  send(data: ArrayBuffer | ArrayBufferView): void {
    if (this.readyState !== 1) return;
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data.slice(0)) : new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    void this.api.send(this.id, bytes).catch(() => undefined);
  }

  close(): void {
    if (this.readyState >= 2) return;
    void this.api.close(this.id).catch(() => undefined);
    this.ended(1000, "");
  }

  private ended(code: number, reason: string) {
    if (this.readyState === 3) return;
    this.flush();
    this.readyState = 3;
    this.stop();
    this.onclose?.({ code, reason, wasClean: code === 1000 });
  }
}

type FeedTarget = { data(d: Uint8Array): void; closed(reason: string | null): void };

/** One listener for all views: what main sends for a view id before its channel exists is kept until it takes it. */
export class VncFeed {
  private readonly targets = new Map<string, FeedTarget>();
  private readonly early = new Map<string, { data: Uint8Array[]; closed?: string | null }>();
  private stops: (() => void)[] = [];

  constructor(api: VncApi) {
    this.stops.push(
      api.onData((id, d) => {
        const t = this.targets.get(id);
        if (t) t.data(d);
        else {
          const e = this.early.get(id) ?? { data: [] };
          e.data.push(d);
          this.early.set(id, e);
        }
      }),
      api.onClosed((id, reason) => {
        const t = this.targets.get(id);
        if (t) t.closed(reason);
        else this.early.set(id, { ...(this.early.get(id) ?? { data: [] }), closed: reason });
      }),
    );
  }

  take(id: string, t: FeedTarget): () => void {
    this.targets.set(id, t);
    const e = this.early.get(id);
    this.early.delete(id);
    if (e) {
      for (const d of e.data) t.data(d);
      if (e.closed !== undefined) t.closed(e.closed);
    }
    return () => this.targets.delete(id);
  }

  /** Forget the bytes of a view nobody took (its open failed or was abandoned). */
  drop(id: string): void {
    this.early.delete(id);
  }

  close(): void {
    for (const s of this.stops.splice(0)) s();
  }
}

export function desktopVnc(api: VncApi): VncBackend {
  let feed: VncFeed | null = null;
  return {
    kind: "desktop",
    async connect(sessionId, shortcut, _target, port) {
      feed ??= new VncFeed(api);
      const opened = await api.open(sessionId, shortcut.id, port);
      const channel = new IpcChannel(api, opened.id, feed);
      return { channel, target: opened.target, password: () => api.password(opened.id), close: () => channel.close() };
    },
  };
}

const none: VncBackend = {
  kind: "none",
  connect: () => Promise.reject(new Error("VNC views open in the Shatter desktop app.")),
};

export function pickVnc(search: string, bridge: Partial<ShatterBridge> | undefined): VncBackend {
  if (bridge?.vnc) return desktopVnc(bridge.vnc);
  if (import.meta.env.DEV) {
    if (!bridge && new URLSearchParams(search).has("fake")) {
      return {
        kind: "fake",
        async connect(_sessionId, _shortcut, target) {
          const scheme = window.location.protocol === "https:" ? "wss" : "ws";
          return { channel: `${scheme}://${window.location.host}/vnc?target=${encodeURIComponent(target)}`, target, password: async () => null, close: () => undefined };
        },
      };
    }
  }
  return none;
}
