// T8 test helper (Lydia): a tiny RFB client over a WebSocket (Node's global WebSocket) to the bridge, enough to
// handshake with security type None, request one full frame (Raw, the server's own 32 bpp format) and read it.
export interface Frame {
  width: number;
  height: number;
  name: string;
  /** The distinct pixel values (4 bytes each as sent) in the frame. */
  distinct: number;
  /** The raw bytes of the whole rectangle. */
  pixels: Uint8Array;
}

export function openWs(url: string): Promise<{ ws: WebSocket; read: (n: number, ms?: number) => Promise<Uint8Array>; closed: Promise<void> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    let buf = new Uint8Array(0);
    const waiters: (() => void)[] = [];
    let onClosed: () => void = () => {};
    const closed = new Promise<void>((r) => (onClosed = r));
    ws.onmessage = (e) => {
      const d = new Uint8Array(e.data as ArrayBuffer);
      const next = new Uint8Array(buf.length + d.length);
      next.set(buf);
      next.set(d, buf.length);
      buf = next;
      for (const w of waiters.splice(0)) w();
    };
    ws.onclose = () => {
      onClosed();
      for (const w of waiters.splice(0)) w();
    };
    ws.onerror = () => reject(new Error("WebSocket error"));
    ws.onopen = () =>
      resolve({
        ws,
        closed,
        read: (n, ms = 5000) =>
          new Promise<Uint8Array>((res, rej) => {
            const t = setTimeout(() => rej(new Error(`timeout waiting for ${n} bytes (have ${buf.length})`)), ms);
            const check = () => {
              if (buf.length >= n) {
                clearTimeout(t);
                const out = buf.slice(0, n);
                buf = buf.slice(n);
                res(out);
              } else if (ws.readyState > 1) {
                clearTimeout(t);
                rej(new Error("closed"));
              } else waiters.push(check);
            };
            check();
          }),
      });
  });
}

/** Handshake RFB 3.8 with security None, then request and read one full frame. */
export async function rfbFrame(url: string): Promise<Frame> {
  const { ws, read } = await openWs(url);
  try {
    const banner = new TextDecoder().decode(await read(12));
    if (!/^RFB 003\.00\d\n$/.test(banner)) throw new Error(`not an RFB banner: ${JSON.stringify(banner)}`);
    ws.send(new TextEncoder().encode("RFB 003.008\n"));
    const sec = await read(2); // [count, type...] (the fake and x11vnc -nopw offer None)
    if (sec[0] === 0) throw new Error("server refused");
    if (sec[0] > 1) throw new Error("more than one security type");
    ws.send(new Uint8Array([1])); // None
    const result = await read(4);
    if (result.some((b) => b !== 0)) throw new Error("security failed");
    ws.send(new Uint8Array([1])); // shared
    const head = await read(24);
    const dv = new DataView(head.buffer);
    const width = dv.getUint16(0);
    const height = dv.getUint16(2);
    const name = new TextDecoder().decode(await read(dv.getUint32(20)));
    // SetPixelFormat: 32 bpp, depth 24, little-endian, true colour, r16 g8 b0.
    const spf = new Uint8Array(20);
    spf.set([0, 0, 0, 0, 32, 24, 0, 1], 0);
    new DataView(spf.buffer).setUint16(8, 255);
    new DataView(spf.buffer).setUint16(10, 255);
    new DataView(spf.buffer).setUint16(12, 255);
    spf.set([16, 8, 0], 14);
    ws.send(spf);
    const enc = new Uint8Array(8);
    enc[0] = 2;
    new DataView(enc.buffer).setUint16(2, 1);
    ws.send(enc); // one encoding: Raw (0)
    const req = new Uint8Array(10);
    req[0] = 3;
    const rv = new DataView(req.buffer);
    rv.setUint16(6, width);
    rv.setUint16(8, height);
    ws.send(req);
    const fbu = await read(16);
    if (fbu[0] !== 0) throw new Error(`expected FramebufferUpdate, got message ${fbu[0]}`);
    const fv = new DataView(fbu.buffer);
    const rw = fv.getUint16(8);
    const rh = fv.getUint16(10);
    if (fv.getInt32(12) !== 0) throw new Error("not Raw");
    const pixels = await read(rw * rh * 4, 15000);
    const seen = new Set<number>();
    const pv = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);
    for (let i = 0; i + 3 < pixels.length; i += 4) seen.add(pv.getUint32(i));
    return { width: rw, height: rh, name, distinct: seen.size, pixels };
  } finally {
    ws.close();
  }
}
