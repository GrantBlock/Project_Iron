// @vitest-environment node
// T9 review round 1 (Hrongar): node names are user text (no prototype keys), web PortConnections are never
// VNC-openable by id, and a Connected PC refuses up front a VNC view the host's bridge would refuse.
import { describe, expect, it, vi } from "vitest";
import { addSavedPort, parseSavedPorts, readSavedPorts } from "./parse";
import { createPortsService } from "./service";
import { createVncService, notOnHost, type SocketLike } from "../vnc/service";
import type { Shortcut } from "../shortcut";
import type { VpnSnapshot } from "../vpnWatcher";

const VPN: VpnSnapshot = {
  state: "connected",
  self: { name: "pc-1", address: "100.64.0.1", online: true, os: "linux", self: true },
  nodes: [
    { name: "pc-1", address: "100.64.0.1", online: true, os: "linux", self: true },
    { name: "pc-2", address: "100.64.0.2", online: true, os: "windows", self: false },
  ],
};

describe("saved ports with node names like Object.prototype's keys", () => {
  it("parse, read and add never meet inherited keys", () => {
    for (const n of ["constructor", "toString", "valueOf", "hasOwnProperty"]) {
      expect(parseSavedPorts(`${n}:80 ${n}:81, ${n}:80`), n).toEqual({ [n]: [80, 81] });
      expect(readSavedPorts(JSON.parse(`{"${n}":[5900]}`)), n).toEqual({ [n]: [5900] });
      expect(addSavedPort({}, n, 8080), n).toEqual({ [n]: [8080] });
      expect(addSavedPort(addSavedPort({}, n, 8080), n, 8080), n).toEqual({ [n]: [8080] });
    }
    expect(readSavedPorts({})).toEqual({});
  });
});

describe("PortConnections by kind", () => {
  it("only vnc ones are listed for T8's VNC service; the CLI's default kind is 5900–5903 = vnc", () => {
    const svc = createPortsService({ vpn: () => VPN, net: { createConnection: () => ({ on: () => undefined, destroy: () => undefined }) }, onOpen: () => undefined });
    svc.connect("s", "pc-2", 8080, "web");
    svc.connect("s", "pc-2", 5950, "vnc");
    svc.connect("s", "pc-2", 5901);
    svc.connect("s", "pc-2", 3000);
    expect(svc.shortcuts("s").map((x) => x.target)).toEqual(["pc-2:5950", "pc-2:5901"]);
    svc.connect("s", "pc-2", 5950, "web");
    expect(svc.shortcuts("s").map((x) => x.target)).toEqual(["pc-2:5901"]);
  });
});

describe("Connected PC: the host's bridge stays strict (Planner)", () => {
  const rig = (all: Shortcut[]) => {
    const viaHost = vi.fn(async () => ({ send: () => true, close: () => undefined, onMessage: () => undefined, onClose: () => undefined }) as never);
    const port: Shortcut = { id: "port-pc-2-5901", label: "pc-2:5901", type: "vnc", target: "pc-2:5901", opensIn: "vnc-embedded" };
    const svc = createVncService({
      shortcuts: async () => [port],
      allShortcuts: async () => all,
      vpn: () => VPN,
      localNames: () => [],
      mode: () => "connected",
      helper: { start: vi.fn(), stop: vi.fn(async () => undefined), status: () => ({ running: false, address: null, port: null }) } as never,
      credentials: { get: vi.fn(), set: vi.fn(), delete: vi.fn() } as never,
      dial: () => ({}) as SocketLike,
      probe: async () => false,
      viaHost,
    });
    return { svc, viaHost };
  };
  const sink = { data: () => undefined, closed: () => undefined };
  it("a typed vnc port that is not a saved shortcut on the host is refused before the bridge is asked", async () => {
    const r = rig([]);
    await expect(r.svc.open("s", "port-pc-2-5901", 5900, sink)).rejects.toThrow(notOnHost("pc-2:5901"));
    expect(r.viaHost).not.toHaveBeenCalled();
  });
  it("one the host has as a vnc shortcut goes through the bridge", async () => {
    const r = rig([{ id: "x", label: "PC 2", type: "vnc", target: "pc-2:5901", opensIn: "vnc-embedded" }]);
    await r.svc.open("s", "port-pc-2-5901", 5900, sink);
    expect(r.viaHost).toHaveBeenCalledWith("pc-2:5901");
  });
});
