// @vitest-environment node
// T8 acceptance (Lydia, written before the code): the WebSocket-to-VNC bridge in the host's main process.
//
// What the app must provide, module `src/native/vnc/bridge.ts` (Node `net` + a WebSocket server: `ws` or Node's own
// upgrade handling (A); a new dependency needs a line in PLAN.md first, src/t8-deps.test.ts checks that):
//   createVncBridge(options: { allow(host: string, port: number): boolean }): { attach(server: http.Server): void; close(): void }
//   - attach() handles the server's "upgrade" event for the path `/vnc` with the query `target=<host>:<port>` (A: the
//     same path in the browser dev stand-in and on the Shatter host's port). Any other path is not touched (left to
//     other upgrade handlers; the connection is not closed by the bridge).
//   - For an allowed target it opens one TCP connection (Node `net`) to host:port and copies bytes both ways, binary,
//     unchanged, no framing of its own (what noVNC's WebSocket expects of a websockify bridge).
//   - A target that is malformed (no port, port 0 or > 65535, empty host, a host with characters outside letters, digits,
//     `.`, `-`, `:`, `[`, `]`) or for which allow() returns false is refused at the upgrade (HTTP 403, no WebSocket,
//     and no TCP connection is attempted).
//   - Either side closing closes the other (the TCP socket ends when the WebSocket closes; the WebSocket closes when
//     the TCP socket ends or cannot be opened). close() closes every connection and stops handling upgrades.
//   - The bridge never looks at, stores or logs the bytes (VNC passwords pass through it: a bridge that wrote the
//     stream anywhere would break "never in Shatter files").
// The tests run it against the fake RFB server (always) and against a real x11vnc on a private Xvfb when both are
// installed in the container (x11vnc installed in the cloud box, so this runs there).
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { connect, createServer as createTcp } from "node:net";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFakeRfb, type FakeRfb } from "../../../tests/fixtures/fake-rfb.mjs";
import { openWs, rfbFrame } from "../../../tests/fixtures/rfbWsClient";
import { createVncBridge } from "./bridge";

let http: Server;
let base = "";
let fake: FakeRfb;
let fakePort = 0;
let bridge: ReturnType<typeof createVncBridge>;
const allowed: [string, number][] = [];
let allowAll = true;

beforeEach(async () => {
  fake = createFakeRfb({ width: 64, height: 48 });
  fakePort = await fake.listen(0, "127.0.0.1");
  bridge = createVncBridge({
    allow: (host, port) => {
      allowed.push([host, port]);
      return allowAll;
    },
  });
  http = createServer((_req, res) => res.writeHead(404).end());
  bridge.attach(http);
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  base = `ws://127.0.0.1:${(http.address() as AddressInfo).port}`;
  allowed.length = 0;
  allowAll = true;
});
afterEach(async () => {
  bridge.close();
  await new Promise<void>((r) => http.close(() => r()));
  await fake.close();
});

describe("bridge to the fake RFB server", () => {
  it("passes the RFB handshake and a raw frame through, unchanged: a non-blank frame arrives", async () => {
    const f = await rfbFrame(`${base}/vnc?target=127.0.0.1:${fakePort}`);
    expect([f.width, f.height, f.name]).toEqual([64, 48, "Shatter fake"]);
    expect(f.distinct).toBeGreaterThanOrEqual(2); // left red, right blue
    expect(allowed).toEqual([["127.0.0.1", fakePort]]);
  });

  it("client messages reach the server in order (keys and pointer pass through the bridge)", async () => {
    const { ws, read } = await openWs(`${base}/vnc?target=127.0.0.1:${fakePort}`);
    await read(12);
    ws.send(new TextEncoder().encode("RFB 003.008\n"));
    await read(2);
    ws.send(new Uint8Array([1]));
    await read(4);
    ws.send(new Uint8Array([1]));
    await read(24 + 12);
    ws.send(new Uint8Array([4, 1, 0, 0, 0, 0, 0, 0x61])); // key down 'a'
    ws.send(new Uint8Array([5, 1, 0, 10, 0, 20])); // pointer: button 1 at 10,20
    await expect.poll(() => fake.events.filter((e) => e.type === "key" || e.type === "pointer")).toEqual([
      { type: "key", down: true, key: 0x61 },
      { type: "pointer", mask: 1, x: 10, y: 20 },
    ]);
    ws.close();
  });

  it("closing the WebSocket closes the TCP connection, and the server closing closes the WebSocket", async () => {
    const a = await openWs(`${base}/vnc?target=127.0.0.1:${fakePort}`);
    await a.read(12);
    await expect.poll(() => fake.stats.open).toBe(1);
    a.ws.close();
    await expect.poll(() => fake.stats.open).toBe(0);

    const b = await openWs(`${base}/vnc?target=127.0.0.1:${fakePort}`);
    await b.read(12);
    await fake.close();
    await b.closed;
    expect(b.ws.readyState).toBe(3);
  });

  it("an unreachable target closes the WebSocket without a crash", async () => {
    const probe = createTcp();
    await new Promise<void>((r) => probe.listen(0, "127.0.0.1", r));
    const dead = (probe.address() as AddressInfo).port;
    await new Promise<void>((r) => probe.close(() => r()));
    const c = await openWs(`${base}/vnc?target=127.0.0.1:${dead}`);
    await c.closed;
  });

  it("refuses a disallowed or malformed target at the upgrade, and never opens a TCP connection for it", async () => {
    allowAll = false;
    await expect(openWs(`${base}/vnc?target=127.0.0.1:${fakePort}`)).rejects.toThrow();
    allowAll = true;
    for (const t of ["127.0.0.1", "127.0.0.1:0", "127.0.0.1:70000", ":5900", "a b:5900", "x;y:5900", ""]) {
      await expect(openWs(`${base}/vnc?target=${encodeURIComponent(t)}`), t).rejects.toThrow();
    }
    await expect(openWs(`${base}/vnc`)).rejects.toThrow();
    expect(fake.stats.connections).toBe(0);
    // The upgrade is answered 403, not left hanging.
    const status = await new Promise<number>((resolve) => {
      const s = connect((http.address() as AddressInfo).port, "127.0.0.1", () =>
        s.write(`GET /vnc?target=127.0.0.1:70000 HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`),
      );
      s.once("data", (d) => {
        resolve(Number(/HTTP\/1\.1 (\d+)/.exec(d.toString())?.[1]));
        s.destroy();
      });
    });
    expect(status).toBe(403);
  });

  it("leaves other paths alone: no WebSocket on /other, and plain HTTP still works", async () => {
    await expect(openWs(`${base}/other`)).rejects.toThrow();
    const r = await fetch(base.replace("ws:", "http:") + "/anything");
    expect(r.status).toBe(404);
  });

  it("close() ends the open connections", async () => {
    const a = await openWs(`${base}/vnc?target=127.0.0.1:${fakePort}`);
    await a.read(12);
    bridge.close();
    await a.closed;
    await expect.poll(() => fake.stats.open).toBe(0);
  });
});

// A real VNC server: x11vnc on a private Xvfb (installed in the container with `apt-get install -y x11vnc`).
const have = (bin: string) => spawnSync("which", [bin]).status === 0;
describe.skipIf(!(have("x11vnc") && have("Xvfb")))("bridge to a real x11vnc (D3, ticket Acceptance: integration)", () => {
  const procs: ChildProcess[] = [];
  afterEach(async () => {
    for (const p of procs.splice(0)) p.kill("SIGKILL");
  });
  const listening = (port: number) =>
    new Promise<boolean>((resolve) => {
      const s = connect(port, "127.0.0.1", () => {
        s.destroy();
        resolve(true);
      });
      s.on("error", () => resolve(false));
    });

  it("a non-blank frame of the real X screen arrives through the bridge", async () => {
    const display = `:${200 + Math.floor(Math.random() * 700)}`;
    const xvfb = spawn("Xvfb", [display, "-screen", "0", "640x480x24", "-nolisten", "tcp"], { stdio: "ignore" });
    procs.push(xvfb);
    await new Promise((r) => setTimeout(r, 1500)); // Xvfb's root window is the classic black and white stipple
    const port = 20000 + Math.floor(Math.random() * 20000);
    const vnc = spawn("x11vnc", ["-display", display, "-rfbport", String(port), "-localhost", "-nopw", "-forever", "-shared", "-noxdamage", "-cursor", "arrow"], { stdio: "ignore" });
    procs.push(vnc);
    await expect.poll(() => listening(port), { timeout: 20_000, intervals: [300] }).toBe(true);
    const f = await rfbFrame(`${base}/vnc?target=127.0.0.1:${port}`);
    expect([f.width, f.height]).toEqual([640, 480]);
    expect(f.pixels.length).toBe(640 * 480 * 4);
    // x11vnc's own pointer cursor and the X root window make at least 2 distinct pixel values on an otherwise empty screen.
    expect(f.distinct).toBeGreaterThanOrEqual(2);
  }, 60_000);
});
