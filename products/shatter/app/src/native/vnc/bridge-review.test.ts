// @vitest-environment node
// T8 review round 1 (Coder): the bridge's connect and idle timeouts, backpressure both ways, and dialling the
// resolved (mesh) address instead of the name it was asked for.
import { EventEmitter } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import type { Duplex } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { createFakeRfb } from "../../../tests/fixtures/fake-rfb.mjs";
import { openWs } from "../../../tests/fixtures/rfbWsClient";
import { createVncBridge, type VncBridgeOptions } from "./bridge";

class FakeTcp extends EventEmitter {
  writes = 0;
  full = false;
  paused = false;
  destroyed = false;
  dialled: [number, string] | null = null;
  write() {
    this.writes += 1;
    return !this.full;
  }
  pause() {
    this.paused = true;
    return this;
  }
  resume() {
    this.paused = false;
    return this;
  }
  setNoDelay() {
    return this;
  }
  setTimeout() {
    return this;
  }
  destroy() {
    if (!this.destroyed) {
      this.destroyed = true;
      this.emit("close");
    }
    return this;
  }
}

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function serve(options: Partial<VncBridgeOptions>) {
  const bridge = createVncBridge({ allow: () => true, ...options });
  const http: Server = createServer((_q, r) => r.writeHead(404).end());
  const sockets: Duplex[] = [];
  http.prependListener("upgrade", (_req, socket) => sockets.push(socket));
  bridge.attach(http);
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  cleanups.push(() => new Promise<void>((r) => http.close(() => r())));
  cleanups.push(() => bridge.close());
  return { base: `ws://127.0.0.1:${(http.address() as AddressInfo).port}`, sockets };
}

describe("bridge review fixes", () => {
  it("a target that does not connect in time closes the WebSocket", async () => {
    const tcp = new FakeTcp();
    const { base } = await serve({ connect: () => tcp as unknown as Socket, connectTimeoutMs: 50 });
    const c = await openWs(`${base}/vnc?target=pc-2:5900`);
    await c.closed;
    expect(tcp.destroyed).toBe(true);
  });

  it("a connection that carries nothing for the idle time is closed", async () => {
    const fake = createFakeRfb({ width: 8, height: 8 });
    const port = await fake.listen(0, "127.0.0.1");
    cleanups.push(() => fake.close());
    const { base } = await serve({ idleTimeoutMs: 150 });
    const c = await openWs(`${base}/vnc?target=127.0.0.1:${port}`);
    await c.read(12);
    await c.closed;
    await expect.poll(() => fake.stats.open).toBe(0);
  });

  it("dials the resolved address, not the name it was asked for", async () => {
    let dialled: [number, string] | null = null;
    const tcp = new FakeTcp();
    const { base } = await serve({
      resolve: (h) => (h === "pc-2" ? "100.64.0.2" : h),
      connect: (port, host) => ((dialled = [port, host]), tcp as unknown as Socket),
    });
    const c = await openWs(`${base}/vnc?target=pc-2:5901`);
    await expect.poll(() => dialled).toEqual([5901, "100.64.0.2"]);
    c.ws.close();
  });

  it("backpressure: a full TCP side pauses the WebSocket, a full WebSocket side pauses the TCP socket", async () => {
    const tcp = new FakeTcp();
    const { base, sockets } = await serve({ connect: () => tcp as unknown as Socket });
    const c = await openWs(`${base}/vnc?target=pc-2:5900`);
    tcp.emit("connect");
    tcp.full = true;
    c.ws.send(new Uint8Array([1, 2, 3]));
    await expect.poll(() => tcp.writes).toBe(1);
    expect(sockets[0].isPaused()).toBe(true);
    tcp.full = false;
    tcp.emit("drain");
    expect(sockets[0].isPaused()).toBe(false);

    // The WebSocket's socket buffer fills (more than its high-water mark in one go): the TCP side is paused.
    tcp.emit("data", Buffer.alloc(4 * 1024 * 1024));
    expect(tcp.paused).toBe(true);
    await expect.poll(() => tcp.paused, { timeout: 5000 }).toBe(false); // resumed on drain
    c.ws.close();
  });
});
