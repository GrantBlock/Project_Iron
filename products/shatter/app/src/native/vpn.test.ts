// @vitest-environment node
// T3 (Hrongar): the main-process VPN service keeps the Shatter host's bind address in step with the mesh VPN:
// this PC's tailnet IPv4 (Tailscale Self) while connected, 127.0.0.1 otherwise, written through host.json, and the
// runtime restarts the host server when the address changed (T2 review: a bind change used to be ignored).
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TailscaleReading, VpnNode } from "./adapters/tailscale";
import { DEFAULT_BIND_ADDRESS, HOST_FILE, readBindAddress, tailnetBindAddress, writeBindAddress } from "./hostConfig";
import { createRuntime } from "./runtime";
import { createSettings, DEFAULT_SETTINGS } from "./settings";
import { createVpnService } from "./vpn";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const c of cleanups.splice(0).reverse()) await c();
});

const tmp = () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-vpn-")));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/** node:http whose servers record the address they listen on, and how many closed. */
function recordingHttp(hosts: unknown[], closed: { n: number }): Pick<typeof http, "createServer"> {
  return {
    createServer: ((...args: Parameters<typeof http.createServer>) => {
      const srv = http.createServer(...args);
      const listen = srv.listen.bind(srv) as (...a: unknown[]) => http.Server;
      (srv as unknown as { listen: (...a: unknown[]) => http.Server }).listen = (...a: unknown[]) => {
        hosts.push(a[1]);
        // The tailnet address does not exist in the test box: listen on 127.0.0.1, record the asked address.
        return listen(a[0], "127.0.0.1", ...a.slice(2));
      };
      srv.on("close", () => closed.n++);
      return srv;
    }) as typeof http.createServer,
  };
}

const node = (name: string, address: string, online: boolean, self = false): VpnNode => ({ name, address, online, os: "windows", self });

function fakeAdapter() {
  const f = {
    reading: "off" as TailscaleReading["state"],
    selfAddress: "100.64.0.1",
    adapter: {
      status: async (): Promise<TailscaleReading> => {
        const self = node("pc-1", f.selfAddress, f.reading === "connected", true);
        const backend = { connected: "Running", connecting: "Starting", off: "Stopped", "not-installed": null }[f.reading];
        if (f.reading === "not-installed") return { state: "not-installed", backend: null, self: null, nodes: [] };
        return { state: f.reading, backend, self, nodes: f.reading === "connected" ? [self, node("pc-2", "100.64.0.2", true)] : [self] };
      },
      up: async () => {
        f.reading = "connected";
      },
      down: async () => {
        f.reading = "off";
      },
    },
  };
  return f;
}

describe("tailnetBindAddress and writeBindAddress", () => {
  it("connected with an IPv4 Self → that address; anything else → 127.0.0.1", () => {
    expect(tailnetBindAddress({ state: "connected", self: { address: "100.64.0.1" } })).toBe("100.64.0.1");
    expect(tailnetBindAddress({ state: "connected", self: { address: "fd7a:115c:a1e0::1" } })).toBe(DEFAULT_BIND_ADDRESS);
    expect(tailnetBindAddress({ state: "connected", self: { address: "" } })).toBe(DEFAULT_BIND_ADDRESS);
    expect(tailnetBindAddress({ state: "connected", self: { address: "0.0.0.0" } })).toBe(DEFAULT_BIND_ADDRESS);
    expect(tailnetBindAddress({ state: "connected", self: null })).toBe(DEFAULT_BIND_ADDRESS);
    for (const state of ["off", "connecting", "dropped", "not-installed"]) expect(tailnetBindAddress({ state, self: { address: "100.64.0.1" } })).toBe(DEFAULT_BIND_ADDRESS);
  });

  it("writes host.json and refuses a wildcard", () => {
    const dir = tmp();
    const deps = { fs, path, userData: () => dir };
    writeBindAddress(deps, "100.64.0.9");
    expect(JSON.parse(readFileSync(path.join(dir, HOST_FILE), "utf8"))).toEqual({ bindAddress: "100.64.0.9" });
    expect(readBindAddress(deps)).toBe("100.64.0.9");
    expect(() => writeBindAddress(deps, "0.0.0.0")).toThrow();
    expect(readBindAddress(deps)).toBe("100.64.0.9");
  });
});

describe("the host server follows the mesh VPN", () => {
  async function setup(hostJson?: string) {
    const dir = tmp();
    if (hostJson) writeFileSync(path.join(dir, HOST_FILE), hostJson, "utf8");
    const settings = createSettings({ fs, path, userData: () => dir });
    settings.save({ ...DEFAULT_SETTINGS, port: 40000 + Math.floor(Math.random() * 20000) });
    const hosts: unknown[] = [];
    const closed = { n: 0 };
    const rt = createRuntime({ fs, path, http: recordingHttp(hosts, closed), crypto, home: () => dir, userData: () => dir, settings, onEvent: () => undefined });
    cleanups.push(() => rt.close());
    await rt.setPassword("pw");
    const f = fakeAdapter();
    const seen: string[] = [];
    const svc = createVpnService({ adapter: f.adapter, onChange: (s) => seen.push(s.state), hostConfig: { fs, path, userData: () => dir }, applyBind: () => rt.apply() });
    cleanups.push(() => svc.stop());
    const bind = () => readBindAddress({ fs, path, userData: () => dir });
    return { dir, rt, svc, f, hosts, closed, seen, bind };
  }

  it("off → 127.0.0.1; Connect → the tailnet IPv4 and the server restarts there; Disconnect → back to 127.0.0.1", async () => {
    const t = await setup();
    expect(t.hosts).toEqual(["127.0.0.1"]);
    t.svc.start();
    await vi.waitFor(() => expect(t.seen).toContain("off"));
    await t.svc.settled();
    expect(t.bind()).toBe("127.0.0.1");
    expect(t.hosts).toEqual(["127.0.0.1"]); // nothing changed: no restart

    await t.svc.connect();
    await t.svc.settled();
    expect(t.bind()).toBe("100.64.0.1");
    expect(t.hosts).toEqual(["127.0.0.1", "100.64.0.1"]);
    expect(t.closed.n).toBe(1);
    expect(t.rt.status().server).toBe("listening");

    await t.svc.disconnect();
    await t.svc.settled();
    expect(t.bind()).toBe("127.0.0.1");
    expect(t.hosts).toEqual(["127.0.0.1", "100.64.0.1", "127.0.0.1"]);
  });

  it("a node-list change while connected does not restart the server", async () => {
    const t = await setup();
    t.svc.start();
    await t.svc.connect();
    await t.svc.settled();
    const n = t.hosts.length;
    t.f.reading = "connected";
    await t.rt.apply();
    expect(t.hosts.length).toBe(n);
  });

  it("a tailnet address left in host.json from the last run is reset to 127.0.0.1 while not connected", async () => {
    const t = await setup('{"bindAddress":"100.64.0.5"}');
    expect(t.hosts).toEqual(["100.64.0.5"]);
    t.svc.start();
    await t.svc.settled();
    expect(t.bind()).toBe("127.0.0.1");
    expect(t.hosts).toEqual(["100.64.0.5", "127.0.0.1"]);
  });

  it("runtime.apply restarts the server when only host.json's address changed (T2 review nit)", async () => {
    const t = await setup();
    writeBindAddress({ fs, path, userData: () => t.dir }, "100.64.0.7");
    await t.rt.apply();
    expect(t.hosts).toEqual(["127.0.0.1", "100.64.0.7"]);
    await t.rt.apply();
    expect(t.hosts).toEqual(["127.0.0.1", "100.64.0.7"]);
  });

  it("two applies at once start one server, not two", async () => {
    const t = await setup();
    writeBindAddress({ fs, path, userData: () => t.dir }, "100.64.0.8");
    await Promise.all([t.rt.apply(), t.rt.apply(), t.rt.apply()]);
    expect(t.hosts).toEqual(["127.0.0.1", "100.64.0.8"]);
  });
});
