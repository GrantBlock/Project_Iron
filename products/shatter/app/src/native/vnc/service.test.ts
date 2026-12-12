// @vitest-environment node
// T8 (Coder): the main-process VNC service: which targets it connects to, when the helper starts and stops, the
// host bridge's rule for Connected PCs, the view limit, and the helper's password only for the helper's own server.
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import type { Shortcut } from "../shortcut";
import type { VpnSnapshot } from "../vpnWatcher";
import { createVncService, type SocketLike } from "./service";

const sc = (id: string, target: string, type: Shortcut["type"] = "vnc"): Shortcut => ({ id, label: id, type, target, opensIn: type === "vnc" ? "vnc-embedded" : "viewing-area" }) as Shortcut;

class FakeSocket extends EventEmitter {
  written: Uint8Array[] = [];
  destroyed = false;
  constructor(readonly host: string, readonly port: number) {
    super();
  }
  write(d: Uint8Array) {
    this.written.push(d);
    return true;
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.emit("close");
  }
}

function setup(o: { vpn?: Partial<VpnSnapshot>; answers?: boolean; mode?: "host" | "connected"; shortcuts?: Shortcut[]; helperOk?: boolean } = {}) {
  const vpn: VpnSnapshot = { state: "connected", self: { name: "pc-1", address: "100.64.0.1", online: true, os: "linux", self: true }, nodes: [{ name: "pc-2", address: "100.64.0.2", online: true, os: "windows", self: false }], ...o.vpn } as VpnSnapshot;
  const list = o.shortcuts ?? [sc("local", "127.0.0.1:5901"), sc("node", "pc-2"), sc("named", "pc-2:5905"), sc("far", "8.8.8.8:5900"), sc("web", "http://pc-2", "web")];
  const sockets: FakeSocket[] = [];
  let running: { address: string; port: number } | null = null;
  const helper = {
    start: vi.fn(async ({ port }: { port: number }) => {
      if (o.helperOk === false) return { ok: false as const, error: "The mesh VPN is not connected" };
      running = { address: "100.64.0.1", port };
      return { ok: true as const, address: "100.64.0.1", port };
    }),
    stop: vi.fn(async () => void (running = null)),
    status: () => (running ? { running: true, address: running.address, port: running.port } : { running: false, address: null, port: null }),
  };
  const credentials = { get: vi.fn(async () => "secret-123456"), set: vi.fn(), delete: vi.fn() };
  const ws = { send: vi.fn(), close: vi.fn(), onMessage: vi.fn(), onClose: vi.fn(), closed: false };
  const viaHost = vi.fn(async () => ws);
  const service = createVncService({
    shortcuts: async () => list,
    allShortcuts: async () => list,
    vpn: () => vpn,
    localNames: () => ["MY-PC"],
    mode: () => o.mode ?? "host",
    helper,
    credentials,
    dial: (port, host) => {
      const s = new FakeSocket(host, port);
      sockets.push(s);
      return s as unknown as SocketLike;
    },
    probe: async () => o.answers ?? false,
    viaHost,
  });
  const sink = { data: vi.fn(), closed: vi.fn() };
  return { service, helper, credentials, sockets, sink, viaHost, ws };
}

describe("VNC service", () => {
  it("starts the helper for this PC when nothing answers, and Disconnect stops it", async () => {
    const t = setup();
    const r = await t.service.open("s", "local", 5900, t.sink);
    expect(r).toMatchObject({ target: "127.0.0.1:5901", helper: true });
    expect(t.helper.start).toHaveBeenCalledWith({ port: 5901 });
    expect(t.sockets.map((s) => [s.host, s.port])).toEqual([["127.0.0.1", 5901]]);
    expect(await t.service.password(r.id)).toBe("secret-123456");
    await t.service.close(r.id);
    expect(t.helper.stop).toHaveBeenCalledTimes(1);
    expect(t.sockets[0].destroyed).toBe(true);
  });

  it("a server that already answers is only connected to: no helper, never stopped, no password", async () => {
    const t = setup({ answers: true });
    const r = await t.service.open("s", "local", 5900, t.sink);
    expect(r.helper).toBe(false);
    expect(t.helper.start).not.toHaveBeenCalled();
    expect(await t.service.password(r.id)).toBeNull();
    await t.service.close(r.id);
    expect(t.helper.stop).not.toHaveBeenCalled();
  });

  it("the helper's refusal (no mesh VPN) is the error, and nothing is connected", async () => {
    const t = setup({ helperOk: false });
    await expect(t.service.open("s", "local", 5900, t.sink)).rejects.toThrow(/VPN/);
    expect(t.sockets).toEqual([]);
  });

  it("a mesh node: the window's port for a shortcut without one, the shortcut's own otherwise; never another host", async () => {
    const t = setup();
    expect((await t.service.open("s", "node", 5907, t.sink)).target).toBe("pc-2:5907");
    expect((await t.service.open("s", "named", 5907, t.sink)).target).toBe("pc-2:5905");
    expect(t.helper.start).not.toHaveBeenCalled();
    await expect(t.service.open("s", "far", 5900, t.sink)).rejects.toThrow(/mesh VPN/);
    await expect(t.service.open("s", "web", 5900, t.sink)).rejects.toThrow(/not a VNC address/);
    await expect(t.service.open("s", "missing", 5900, t.sink)).rejects.toThrow(/not in the session/);
    await expect(t.service.open("s", "node", 0, t.sink)).rejects.toThrow(/port/);
  });

  it("on a Connected PC another node goes through the host's bridge", async () => {
    const t = setup({ mode: "connected" });
    await t.service.open("s", "named", 5900, t.sink);
    expect(t.viaHost).toHaveBeenCalledWith("pc-2:5905");
    expect(t.sockets).toEqual([]);
  });

  it("passes bytes both ways and tells the window when the server closes", async () => {
    const t = setup({ answers: true });
    const r = await t.service.open("s", "node", 5900, t.sink);
    t.service.send(r.id, new Uint8Array([1, 2]));
    expect(t.sockets[0].written).toEqual([new Uint8Array([1, 2])]);
    t.sockets[0].emit("connect");
    t.sockets[0].emit("data", new Uint8Array([3]));
    expect(t.sink.data).toHaveBeenCalledWith(r.id, new Uint8Array([3]));
    t.sockets[0].emit("end");
    expect(t.sink.closed).toHaveBeenCalledWith(r.id, null);
    expect(t.service.count()).toBe(0);
  });

  it("at most 4 views at once", async () => {
    const t = setup({ answers: true });
    for (let i = 0; i < 4; i++) await t.service.open("s", "node", 5900, t.sink);
    await expect(t.service.open("s", "node", 5900, t.sink)).rejects.toThrow(/4 VNC views/);
  });

  it("the host bridge (Connected PCs) allows only configured vnc shortcuts on mesh nodes, never loopback", async () => {
    const t = setup();
    expect(await t.service.bridgeAllow("pc-2", 5905)).toBe(true);
    expect(await t.service.bridgeAllow("100.64.0.2", 5905)).toBe(false); // the shortcut names pc-2, not its address
    expect(await t.service.bridgeAllow("pc-2", 5906)).toBe(true); // "pc-2" without a port: the VNC range
    expect(await t.service.bridgeAllow("pc-2", 22)).toBe(false);
    expect(await t.service.bridgeAllow("127.0.0.1", 5901)).toBe(false);
    expect(await t.service.bridgeAllow("8.8.8.8", 5900)).toBe(false);
    expect(await t.service.bridgeAllow("pc-9", 5900)).toBe(false);
  });
});
