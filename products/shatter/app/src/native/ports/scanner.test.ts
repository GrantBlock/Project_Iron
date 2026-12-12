// @vitest-environment node
// T9 acceptance (Lydia, written before the code): the port scanner (R8: only on request, only on Grant's tailnet nodes).
// A fake socket stands in for `net` (no real connection), with fake timers.
//
// What the app must provide, module `src/native/ports/scanner.ts`:
//   type TailnetNode = { name: string; address: string; online: boolean }          (T3's node, shared)
//   type PortState = "open" | "closed" | "timeout"
//   type ScanResult = { node: string; address: string; results: { port: number; state: PortState }[]; open: number[] }
//     results follow the scanned port order; `open` is the open ports ascending.
//   class ScanRefusedError extends Error { code: "not-tailnet" | "offline" | "bad-port" }
//   createScanner(deps: {
//     net: { createConnection(opts: { host: string; port: number }): FakeLikeSocket };
//     nodes(): TailnetNode[];                       the nodes the mesh VPN shows now (T3)
//     timeoutMs?: number;                           per port, default 800 (A)
//     concurrency?: number;                         sockets at once, default 4 (A)
//     ports?: readonly number[];                    default COMMON_PORTS
//   }): { scan(node: string, opts?: { ports?: readonly number[] }): Promise<ScanResult> }
//   FakeLikeSocket = an EventEmitter with `destroy()`: 'connect' = open; 'error' with code ECONNREFUSED (or ECONNRESET) =
//     closed; any other error code (EHOSTUNREACH, ETIMEDOUT, ...) or no event within timeoutMs = "timeout" (A). The scanner
//     destroys every socket it opened (once the answer is known, and at the timeout).
//   Rules (R8):
//     - Nothing is connected, and no timer or interval runs, until scan() is called: only on request, never on a schedule.
//     - scan(name) accepts only a node of nodes() (name matched ignoring case, or its address). Anything else rejects with
//       ScanRefusedError "not-tailnet" and opens no socket. A node that is offline rejects with "offline", no socket.
//     - The address connected to is the node's own tailnet address (100.64.0.0/10, or fd7a:115c:a1e0::/48); a node whose
//       address is anything else (e.g. 8.8.8.8, 192.168.1.5, 127.0.0.1, or a name) rejects "not-tailnet" even if listed.
//     - Ports must be integers 1–65535, else ScanRefusedError "bad-port", no socket.
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMMON_PORTS } from "./parse";
import { ScanRefusedError, createScanner, type TailnetNode } from "./scanner";

class FakeSocket extends EventEmitter {
  destroyed = false;
  destroy() {
    this.destroyed = true;
    return this;
  }
}
type Plan = "open" | "refused" | "reset" | "unreachable" | "silent";

function rig(plan: (host: string, port: number) => Plan, nodes: TailnetNode[], extra: { timeoutMs?: number; concurrency?: number } = {}) {
  const sockets: { host: string; port: number; sock: FakeSocket }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const net = {
    createConnection({ host, port }: { host: string; port: number }) {
      const sock = new FakeSocket();
      sockets.push({ host, port, sock });
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const done = () => void (inFlight = Math.max(0, inFlight - 1));
      sock.once("close", done);
      const orig = sock.destroy.bind(sock);
      sock.destroy = () => {
        if (!sock.destroyed) done();
        return orig();
      };
      const p = plan(host, port);
      if (p === "silent") return sock;
      queueMicrotask(() => {
        if (sock.destroyed) return;
        if (p === "open") sock.emit("connect");
        else sock.emit("error", Object.assign(new Error(p), { code: p === "refused" ? "ECONNREFUSED" : p === "reset" ? "ECONNRESET" : "EHOSTUNREACH" }));
      });
      return sock;
    },
  };
  const scanner = createScanner({ net, nodes: () => nodes, ...extra });
  return { scanner, sockets, max: () => maxInFlight };
}
const NODES: TailnetNode[] = [
  { name: "pc-1", address: "100.64.0.1", online: true },
  { name: "pc-2", address: "100.64.0.2", online: true },
  { name: "pc-3", address: "100.64.0.3", online: false },
];

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function run<T>(p: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(5000);
  return p;
}

describe("T9 scanner: open, closed and timeout (fake socket)", () => {
  it("reports each common port as open, closed or timeout, in order, with the open list ascending", async () => {
    const r = rig((_h, port) => (port === 8080 || port === 5900 ? "open" : port === 443 ? "silent" : port === 3000 ? "reset" : port === 80 ? "unreachable" : "refused"), NODES);
    const res = await run(r.scanner.scan("pc-2"));
    expect(res.node).toBe("pc-2");
    expect(res.address).toBe("100.64.0.2");
    expect(res.results.map((x) => x.port)).toEqual([...COMMON_PORTS]);
    const by = Object.fromEntries(res.results.map((x) => [x.port, x.state]));
    expect(by).toEqual({ 5900: "open", 5901: "closed", 5902: "closed", 5903: "closed", 80: "timeout", 443: "timeout", 3000: "closed", 5173: "closed", 8080: "open", 8088: "closed" });
    expect(res.open).toEqual([5900, 8080]);
    expect(r.sockets.every((s) => s.host === "100.64.0.2")).toBe(true);
    expect(r.sockets).toHaveLength(COMMON_PORTS.length);
    expect(r.sockets.every((s) => s.sock.destroyed)).toBe(true);
  });

  it("a silent port is a timeout after timeoutMs (default 800 ms), not before, and its socket is destroyed", async () => {
    const r = rig(() => "silent", NODES, { concurrency: 20 });
    let done = false;
    const p = r.scanner.scan("pc-1", { ports: [80] }).then((x) => ((done = true), x));
    await vi.advanceTimersByTimeAsync(799);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    const res = await p;
    expect(res.results).toEqual([{ port: 80, state: "timeout" }]);
    expect(res.open).toEqual([]);
    expect(r.sockets[0].sock.destroyed).toBe(true);
  });

  it("timeoutMs is configurable", async () => {
    const r = rig(() => "silent", NODES, { timeoutMs: 100 });
    const p = r.scanner.scan("pc-1", { ports: [80] });
    await vi.advanceTimersByTimeAsync(101);
    expect((await p).results[0].state).toBe("timeout");
  });

  it("opens at most `concurrency` sockets at once (default 4)", async () => {
    const r = rig(() => "silent", NODES);
    const p = r.scanner.scan("pc-1");
    await vi.advanceTimersByTimeAsync(10_000);
    await p;
    expect(r.max()).toBeLessThanOrEqual(4);
    expect(r.max()).toBeGreaterThan(1);
    const r2 = rig(() => "silent", NODES, { concurrency: 2 });
    const p2 = r2.scanner.scan("pc-1");
    await vi.advanceTimersByTimeAsync(10_000);
    await p2;
    expect(r2.max()).toBeLessThanOrEqual(2);
  });

  it("scans the ports it is given instead of the common list", async () => {
    const r = rig(() => "open", NODES);
    const res = await run(r.scanner.scan("pc-2", { ports: [9000, 9001] }));
    expect(res.results).toEqual([{ port: 9000, state: "open" }, { port: 9001, state: "open" }]);
    expect(res.open).toEqual([9000, 9001]);
  });

  it("finds a node by name ignoring case, or by its address", async () => {
    const r = rig(() => "refused", NODES);
    expect((await run(r.scanner.scan("PC-2", { ports: [80] }))).node).toBe("pc-2");
    expect((await run(r.scanner.scan("100.64.0.1", { ports: [80] }))).node).toBe("pc-1");
  });
});

describe("T9 scanner: R8, only on request and only on tailnet nodes", () => {
  it("does nothing until scan() is called: no socket, no timer", async () => {
    const r = rig(() => "open", NODES);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.sockets).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no timer behind after a scan", async () => {
    const r = rig((_h, p) => (p === 80 ? "silent" : "open"), NODES);
    await run(r.scanner.scan("pc-1"));
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.sockets).toHaveLength(COMMON_PORTS.length);
  });

  it("refuses a host that is not a node, without opening a socket", async () => {
    const r = rig(() => "open", NODES);
    for (const host of ["example.com", "8.8.8.8", "192.168.1.5", "127.0.0.1", "localhost", "pc-9", "", "pc-2.evil.com", "100.64.0.9"]) {
      const e = await r.scanner.scan(host).catch((x: unknown) => x);
      expect(e, host).toBeInstanceOf(ScanRefusedError);
      expect((e as ScanRefusedError).code, host).toBe("not-tailnet");
    }
    expect(r.sockets).toHaveLength(0);
  });

  it("refuses an offline node, without opening a socket", async () => {
    const r = rig(() => "open", NODES);
    const e = await r.scanner.scan("pc-3").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ScanRefusedError);
    expect((e as ScanRefusedError).code).toBe("offline");
    expect(r.sockets).toHaveLength(0);
  });

  it("refuses a listed node whose address is not a tailnet address", async () => {
    const odd: TailnetNode[] = [
      { name: "lan", address: "192.168.1.5", online: true },
      { name: "loop", address: "127.0.0.1", online: true },
      { name: "pub", address: "8.8.8.8", online: true },
      { name: "edge", address: "100.128.0.1", online: true },
      { name: "named", address: "pc-9", online: true },
      { name: "empty", address: "", online: true },
    ];
    const r = rig(() => "open", odd);
    for (const n of odd) {
      const e = await r.scanner.scan(n.name).catch((x: unknown) => x);
      expect(e, n.name).toBeInstanceOf(ScanRefusedError);
      expect((e as ScanRefusedError).code, n.name).toBe("not-tailnet");
    }
    expect(r.sockets).toHaveLength(0);
  });

  it("accepts the whole 100.64.0.0/10 range and the fd7a:115c:a1e0::/48 range", async () => {
    const ok: TailnetNode[] = [
      { name: "a", address: "100.64.0.1", online: true },
      { name: "b", address: "100.127.255.254", online: true },
      { name: "c", address: "fd7a:115c:a1e0::1", online: true },
    ];
    const r = rig(() => "refused", ok);
    for (const n of ok) expect((await run(r.scanner.scan(n.name, { ports: [80] }))).address).toBe(n.address);
  });

  it("refuses a bad port, without opening a socket", async () => {
    const r = rig(() => "open", NODES);
    for (const ports of [[0], [65536], [1.5], [-1], [80, NaN]]) {
      const e = await r.scanner.scan("pc-1", { ports }).catch((x: unknown) => x);
      expect(e, JSON.stringify(ports)).toBeInstanceOf(ScanRefusedError);
      expect((e as ScanRefusedError).code).toBe("bad-port");
    }
    expect(r.sockets).toHaveLength(0);
  });

  it("follows the node list as it is now, not as it was when the scanner was made", async () => {
    const list: TailnetNode[] = [{ name: "pc-1", address: "100.64.0.1", online: true }];
    const sockets: string[] = [];
    const scanner = createScanner({
      net: { createConnection: ({ host }) => {
        sockets.push(host);
        const s = new FakeSocket();
        queueMicrotask(() => s.emit("connect"));
        return s;
      } },
      nodes: () => list,
    });
    const e = await scanner.scan("pc-2").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ScanRefusedError);
    list.push({ name: "pc-2", address: "100.64.0.2", online: true });
    expect((await run(scanner.scan("pc-2", { ports: [80] }))).open).toEqual([80]);
    list[1].online = false;
    const e2 = await scanner.scan("pc-2").catch((x: unknown) => x);
    expect((e2 as ScanRefusedError).code).toBe("offline");
    expect(sockets).toEqual(["100.64.0.2"]);
  });
});
