#!/usr/bin/env node
// T8 test fixture (Lydia): a minimal RFB 3.8 server, no security (type 1 None), one Raw rectangle per full update.
//
// As a module: createFakeRfb({ width, height }) -> { listen(port, host), close(), events, stats }.
//   events: every client message the server received, in order:
//     { type: "key", down: boolean, key: number }        (keysym)
//     { type: "pointer", mask: number, x: number, y: number }
//     { type: "update-request", incremental: boolean }
//     { type: "set-pixel-format" } | { type: "set-encodings", encodings: number[] } | { type: "cut-text", length: number }
//   stats: { connections: number (accepted), open: number (now open), closed: number }
//   The frame: the left half of the framebuffer is red (200, 40, 40), the right half blue (40, 60, 200), so a drawn
//   canvas is not blank; width × height default 320 × 240. Only a non-incremental request is answered with a frame
//   (the whole screen as one Raw rect, in the pixel format the client set with SetPixelFormat, default 32 bpp BGRX).
//
// As a program (the stand-in for the UltraVNC server the Shatter helper starts, env SHATTER_VNC_BIN):
//   node fake-rfb.mjs --bind <address> --port <port>
//   env SHATTER_VNC_PASSWORD (the helper's generated password; never written anywhere by this fake: only whether it was
//   set), SHATTER_FAKE_VNC_LOG (a file; one JSON object per line is appended), SHATTER_FAKE_VNC_LISTEN (the address it
//   really listens on; default = --bind; the tests set 127.0.0.1 because the mesh address does not exist here).
//   Log lines: { type: "start", bind, port, listen, hasPassword, pid }, every event above, { type: "exit" } on SIGTERM/SIGINT.
import { Buffer } from "node:buffer";
import { appendFileSync } from "node:fs";
import { createServer } from "node:net";
import process from "node:process";
import { fileURLToPath } from "node:url";

export function createFakeRfb({ width = 320, height = 240 } = {}) {
  const events = [];
  const stats = { connections: 0, open: 0, closed: 0 };
  const sockets = new Set();
  let onEvent = () => {};
  const server = createServer((sock) => {
    stats.connections += 1;
    stats.open += 1;
    sockets.add(sock);
    let fmt = { bpp: 32, big: false, rs: 16, gs: 8, bs: 0, rmax: 255, gmax: 255, bmax: 255 };
    let buf = Buffer.alloc(0);
    let stage = "version";
    sock.on("close", () => {
      stats.open -= 1;
      stats.closed += 1;
      sockets.delete(sock);
    });
    sock.on("error", () => {});
    sock.write("RFB 003.008\n");
    const record = (e) => {
      events.push(e);
      onEvent(e);
    };
    const frame = () => {
      const bytes = fmt.bpp / 8;
      const out = Buffer.alloc(16 + width * height * bytes);
      out.writeUInt8(0, 0);
      out.writeUInt16BE(1, 2);
      out.writeUInt16BE(0, 4);
      out.writeUInt16BE(0, 6);
      out.writeUInt16BE(width, 8);
      out.writeUInt16BE(height, 10);
      out.writeInt32BE(0, 12);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const [r, g, b] = x < width / 2 ? [200, 40, 40] : [40, 60, 200];
          const v = (Math.round((r / 255) * fmt.rmax) << fmt.rs) | (Math.round((g / 255) * fmt.gmax) << fmt.gs) | (Math.round((b / 255) * fmt.bmax) << fmt.bs);
          const at = 16 + (y * width + x) * bytes;
          if (bytes === 4) {
            if (fmt.big) out.writeUInt32BE(v >>> 0, at);
            else out.writeUInt32LE(v >>> 0, at);
          } else if (bytes === 2) {
            if (fmt.big) out.writeUInt16BE(v & 0xffff, at);
            else out.writeUInt16LE(v & 0xffff, at);
          } else out.writeUInt8(v & 0xff, at);
        }
      }
      return out;
    };
    const step = () => {
      for (;;) {
        if (stage === "version") {
          if (buf.length < 12) return;
          buf = buf.subarray(12);
          sock.write(Buffer.from([1, 1])); // one security type: 1 (None)
          stage = "security";
        } else if (stage === "security") {
          if (buf.length < 1) return;
          buf = buf.subarray(1);
          sock.write(Buffer.from([0, 0, 0, 0])); // SecurityResult OK
          stage = "init";
        } else if (stage === "init") {
          if (buf.length < 1) return;
          buf = buf.subarray(1);
          const name = Buffer.from("Shatter fake");
          const init = Buffer.alloc(24 + name.length);
          init.writeUInt16BE(width, 0);
          init.writeUInt16BE(height, 2);
          init.set([32, 24, 0, 1], 4); // bpp, depth, big-endian, true colour
          init.writeUInt16BE(255, 8);
          init.writeUInt16BE(255, 10);
          init.writeUInt16BE(255, 12);
          init.set([16, 8, 0], 14); // shifts
          init.writeUInt32BE(name.length, 20);
          init.set(name, 24);
          sock.write(init);
          stage = "run";
        } else {
          if (buf.length < 1) return;
          const t = buf[0];
          let need;
          if (t === 0) need = 20;
          else if (t === 2) {
            if (buf.length < 4) return;
            need = 4 + 4 * buf.readUInt16BE(2);
          } else if (t === 3) need = 10;
          else if (t === 4) need = 8;
          else if (t === 5) need = 6;
          else if (t === 6) {
            if (buf.length < 8) return;
            need = 8 + buf.readUInt32BE(4);
          } else {
            sock.destroy();
            return;
          }
          if (buf.length < need) return;
          const m = buf.subarray(0, need);
          buf = buf.subarray(need);
          if (t === 0) {
            fmt = { bpp: m[4], big: m[6] !== 0, rmax: m.readUInt16BE(8), gmax: m.readUInt16BE(10), bmax: m.readUInt16BE(12), rs: m[14], gs: m[15], bs: m[16] };
            record({ type: "set-pixel-format" });
          } else if (t === 2) {
            const encodings = [];
            for (let i = 0; i < m.readUInt16BE(2); i++) encodings.push(m.readInt32BE(4 + 4 * i));
            record({ type: "set-encodings", encodings });
          } else if (t === 3) {
            record({ type: "update-request", incremental: m[1] !== 0 });
            if (m[1] === 0) sock.write(frame());
          } else if (t === 4) record({ type: "key", down: m[1] !== 0, key: m.readUInt32BE(4) });
          else if (t === 5) record({ type: "pointer", mask: m[1], x: m.readUInt16BE(2), y: m.readUInt16BE(4) });
          else record({ type: "cut-text", length: m.readUInt32BE(4) });
        }
      }
    };
    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      step();
    });
  });
  return {
    events,
    stats,
    width,
    height,
    onEvent: (fn) => {
      onEvent = fn;
    },
    listen: (port = 0, host = "127.0.0.1") =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve(server.address().port));
      }),
    close: () =>
      new Promise((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}

// Program mode.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const bind = arg("--bind") ?? "127.0.0.1";
  const port = Number(arg("--port") ?? 5900);
  const listen = process.env.SHATTER_FAKE_VNC_LISTEN || bind;
  const log = (o) => {
    if (process.env.SHATTER_FAKE_VNC_LOG) appendFileSync(process.env.SHATTER_FAKE_VNC_LOG, `${JSON.stringify(o)}\n`);
  };
  const fake = createFakeRfb();
  fake.onEvent((e) => {
    if (e.type === "key" || e.type === "pointer") log(e);
  });
  await fake.listen(port, listen);
  log({ type: "start", bind, port, listen, hasPassword: Boolean(process.env.SHATTER_VNC_PASSWORD), pid: process.pid });
  const quit = () => {
    log({ type: "exit" });
    process.exit(0);
  };
  process.on("SIGTERM", quit);
  process.on("SIGINT", quit);
}
