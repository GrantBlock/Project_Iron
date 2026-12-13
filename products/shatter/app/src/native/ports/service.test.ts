// @vitest-environment node
// T9 (Hrongar): main's Open port service: the scan follows the mesh as it is now (and the test door's addresses), every
// opened node:port is a node of the mesh, vnc PortConnections are found by id, and `shatter open-port` answers 409 / 404.
import { EventEmitter } from "node:events";
import { request } from "node:http";
import * as http from "node:http";
import { describe, expect, it } from "vitest";
import { createLocalServer, LocalRequestError } from "../local/index";
import type { VpnSnapshot } from "../vpnWatcher";
import { createPortsService, readScanEnv } from "./service";

const VPN: VpnSnapshot = {
  state: "connected",
  self: { name: "pc-1", address: "100.64.0.1", online: true, os: "linux", self: true },
  nodes: [
    { name: "pc-1", address: "100.64.0.1", online: true, os: "linux", self: true },
    { name: "pc-2", address: "100.64.0.2", online: true, os: "windows", self: false },
  ],
};

function rig(vpn: () => VpnSnapshot = () => VPN, extra: { scanHosts?: Record<string, string>; scanPorts?: number[] } = {}) {
  const dialled: string[] = [];
  const opened: unknown[] = [];
  const svc = createPortsService({
    vpn,
    net: {
      createConnection: ({ host, port }) => {
        dialled.push(`${host}:${port}`);
        const s = Object.assign(new EventEmitter(), { destroy: () => undefined });
        queueMicrotask(() => (port === 80 ? s.emit("connect") : s.emit("error", Object.assign(new Error("x"), { code: "ECONNREFUSED" }))));
        return s;
      },
    },
    onOpen: (e) => void opened.push(e),
    ...extra,
  });
  return { svc, dialled, opened };
}

describe("T9 ports service", () => {
  it("scans a node of the mesh at the test door's address, with the test door's ports", async () => {
    const r = rig(undefined, { scanHosts: { "pc-2": "127.0.0.2" }, scanPorts: [80, 81] });
    const res = await r.svc.scan("PC-2");
    expect(res).toMatchObject({ node: "pc-2", address: "100.64.0.2", open: [80] });
    expect(r.dialled).toEqual(["127.0.0.2:80", "127.0.0.2:81"]);
  });

  it("refuses to scan while the mesh is off, and anything that is not a node", async () => {
    const off = rig(() => ({ ...VPN, state: "off" }));
    await expect(off.svc.scan("pc-2")).rejects.toThrow(/tailnet/);
    const r = rig();
    await expect(r.svc.scan("example.com")).rejects.toThrow(/tailnet/);
    expect(off.dialled.concat(r.dialled)).toEqual([]);
  });

  it("connect checks the node, keeps vnc ones per session by id, and names the node by its mesh name", () => {
    const r = rig();
    expect(r.svc.connect("s1", "100.64.0.2", 5901)).toEqual({ node: "pc-2", port: 5901 });
    r.svc.connect("s1", "pc-2", 5901);
    expect(r.svc.shortcuts("s1")).toEqual([{ id: "port-pc-2-5901", label: "pc-2:5901", type: "vnc", target: "pc-2:5901", opensIn: "vnc-embedded" }]);
    expect(r.svc.shortcuts("s2")).toEqual([]);
    expect(() => r.svc.connect("s1", "8.8.8.8", 80)).toThrow(/not a node of your tailnet/);
    expect(() => r.svc.connect("s1", "pc-2", 0)).toThrow(/port/);
  });

  it("openPort: 409 without a session in front, 404 for a host that is not a node, else the window is told", () => {
    const r = rig();
    const status = (f: () => void) => {
      try {
        f();
        return 0;
      } catch (e) {
        return e instanceof LocalRequestError ? e.status : -1;
      }
    };
    expect(status(() => r.svc.openPort({ node: "pc-2", port: 8080 }))).toBe(409);
    r.svc.setActive("s1");
    expect(status(() => r.svc.openPort({ node: "example-host", port: 8080 }))).toBe(404);
    expect(status(() => r.svc.openPort({ node: "pc-2", port: 8080 }))).toBe(0);
    expect(r.opened).toEqual([{ sessionId: "s1", node: "pc-2", port: 8080 }]);
  });

  it("reads the test doors' env, ignoring bad values", () => {
    expect(readScanEnv({ SHATTER_SCAN_HOSTS: '{"pc-1":"127.0.0.1","x":3}', SHATTER_SCAN_PORTS: "[4000,4001]" })).toEqual({ scanHosts: { "pc-1": "127.0.0.1" }, scanPorts: [4000, 4001] });
    expect(readScanEnv({ SHATTER_SCAN_HOSTS: "nope", SHATTER_SCAN_PORTS: "[0]" })).toEqual({});
    expect(readScanEnv({})).toEqual({});
  });

  it("the local port answers a LocalRequestError with its status", async () => {
    const srv = createLocalServer({
      http,
      sessions: () => [],
      openPort: () => {
        throw new LocalRequestError(409, "No session is in front.");
      },
    });
    const port = await srv.listen(0);
    try {
      const status = await new Promise<{ code: number; body: string }>((resolve, reject) => {
        const body = JSON.stringify({ node: "pc-2", port: 80 });
        const req = request({ host: "127.0.0.1", port, path: "/open-port", method: "POST", headers: { "content-type": "application/json" } }, (res) => {
          let t = "";
          res.on("data", (d) => (t += String(d)));
          res.on("end", () => resolve({ code: res.statusCode ?? 0, body: t }));
        });
        req.on("error", reject);
        req.end(body);
      });
      expect(status.code).toBe(409);
      expect(JSON.parse(status.body)).toEqual({ error: "No session is in front." });
    } finally {
      await srv.close();
    }
  });
});
