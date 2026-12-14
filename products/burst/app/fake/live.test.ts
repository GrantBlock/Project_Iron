// SPDX-License-Identifier: AGPL-3.0-only
// B08 review r1 (Hrongar): the fake's live channel with raw sockets (refusals, protocol errors, hang-ups).
import { connect, type Socket } from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import { startFake } from "./server.ts";

let fake: { url: string; close(): Promise<void> };
let port = 0;
beforeAll(async () => {
  fake = await startFake();
  port = Number(new URL(fake.url).port);
});
afterAll(async () => {
  await fake.close();
});

const KEY = "dGhlIHNhbXBsZSBub25jZQ==";
const request = (path: string, version: string | null = "13") =>
  `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${KEY}\r\n` +
  (version === null ? "" : `Sec-WebSocket-Version: ${version}\r\n`) +
  "\r\n";

/** Opens a raw socket, sends `req`, resolves with the socket and everything read once `done(buf)` holds or it ends. */
function raw(req: string, done: (b: Buffer) => boolean, after?: (s: Socket, b: Buffer) => void) {
  return new Promise<{ sock: Socket; data: Buffer }>((resolve) => {
    const sock = connect(port, "127.0.0.1");
    let data = Buffer.alloc(0);
    let sentAfter = false;
    const finish = () => resolve({ sock, data });
    sock.on("error", finish);
    sock.on("close", finish);
    sock.on("data", (c: Buffer) => {
      data = Buffer.concat([data, c]);
      if (after && !sentAfter && data.includes("\r\n\r\n")) {
        sentAfter = true;
        after(sock, data);
      }
      if (done(data)) finish();
    });
    sock.write(req);
  });
}

/** A client frame: masked unless `mask` is false; `b0` is the first byte (FIN, RSV, opcode). */
function clientFrame(b0: number, payload: Buffer, mask = true, declaredLen?: bigint): Buffer {
  const m = Buffer.from([1, 2, 3, 4]);
  let head: Buffer;
  if (declaredLen !== undefined) {
    head = Buffer.alloc(10);
    head[0] = b0;
    head[1] = (mask ? 0x80 : 0) | 127;
    head.writeBigUInt64BE(declaredLen, 2);
  } else head = Buffer.from([b0, (mask ? 0x80 : 0) | payload.length]);
  if (!mask) return Buffer.concat([head, payload]);
  const p = Buffer.from(payload);
  for (let i = 0; i < p.length; i++) p[i] ^= m[i % 4];
  return Buffer.concat([head, m, p]);
}

/** The close code in the first close frame (opcode 8) after the 101 header and the hello frame, or null. */
function closeCode(data: Buffer): number | null {
  let off = data.indexOf("\r\n\r\n") + 4;
  while (off > 3 && off + 2 <= data.length) {
    const op = data[off] & 0x0f;
    let len = data[off + 1] & 0x7f;
    let start = off + 2;
    if (len === 126) {
      len = data.readUInt16BE(off + 2);
      start = off + 4;
    }
    if (start + len > data.length) return null;
    if (op === 0x8) return len >= 2 ? data.readUInt16BE(start) : null;
    off = start + len;
  }
  return null;
}

const alive = async () => (await fetch(`${fake.url}/api/runs`, { headers: { Authorization: "Bearer test-token" } })).ok;

test("a client that hangs up mid-refusal does not crash the fake", async () => {
  for (let i = 0; i < 30; i++) {
    await new Promise<void>((resolve) => {
      const sock = connect(port, "127.0.0.1", () => {
        sock.write(request(i % 2 ? "/api/live?token=wrong" : "/nope"));
        sock.resetAndDestroy(); // RST: the fake's refusal write hits ECONNRESET/EPIPE
        resolve();
      });
      sock.on("error", () => resolve());
    });
  }
  await new Promise((r) => setTimeout(r, 100));
  expect(await alive()).toBe(true);
});

test("a missing or unsupported Sec-WebSocket-Version gets 426", async () => {
  for (const v of [null, "8"]) {
    const { data } = await raw(request("/api/live?token=test-token", v), (b) => b.includes("\r\n\r\n"));
    expect(data.toString("latin1")).toMatch(/^HTTP\/1\.1 426 .*\r\n[\s\S]*sec-websocket-version: 13\r\n/i);
  }
  expect((await raw(request("/api/live?token=test-token"), (b) => b.includes("\r\n\r\n"))).data.toString("latin1")).toMatch(/^HTTP\/1\.1 101 /);
});

test.each([
  ["an unmasked frame", clientFrame(0x81, Buffer.from("hi"), false), 1002],
  ["reserved bits", clientFrame(0x81 | 0x40, Buffer.from("hi")), 1002],
  ["a fragmented frame", clientFrame(0x01, Buffer.from("hi")), 1002],
  ["a declared length over 1 MiB", clientFrame(0x81, Buffer.alloc(0), true, 2n ** 40n), 1009],
])("%s closes the socket with %i", async (_name, f, code) => {
  const { sock, data } = await raw(request("/api/live?token=test-token"), (b) => closeCode(b) !== null, (s) => s.write(f));
  sock.destroy();
  expect(closeCode(data)).toBe(code);
  expect(await alive()).toBe(true);
});

test("a client close frame is answered with the same code", async () => {
  const p = Buffer.alloc(2);
  p.writeUInt16BE(4001, 0);
  const { sock, data } = await raw(request("/api/live?token=test-token"), (b) => closeCode(b) !== null, (s) => s.write(clientFrame(0x88, p)));
  sock.destroy();
  expect(closeCode(data)).toBe(4001);
});
