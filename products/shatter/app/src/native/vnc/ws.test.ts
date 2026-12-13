// @vitest-environment node
// T8 (Coder): the small WebSocket layer: the client (a Connected PC's main process) against the server side, large
// and fragmented messages, the access header on the upgrade, and refusals.
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { acceptUpgrade, connectWs, encodeFrame, isWsRequest, refuseUpgrade, wsConnection, type WsConnection } from "./ws";

let server: Server | null = null;
afterEach(async () => {
  const s = server;
  server = null;
  if (s) await new Promise<void>((r) => s.close(() => r()));
});

async function echoServer(check: (key: string | undefined) => boolean = () => true) {
  const conns: WsConnection[] = [];
  server = createServer((_q, res) => res.writeHead(404).end());
  server.on("upgrade", (req, socket, head) => {
    if (!check(req.headers["x-shatter-key"] as string | undefined)) return refuseUpgrade(socket, 401, "Unauthorized");
    if (!isWsRequest(req)) return refuseUpgrade(socket, 400, "Bad Request");
    const ws = acceptUpgrade(req, socket, head);
    conns.push(ws);
    ws.onMessage((d) => ws.send(d));
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  return { port: (server.address() as AddressInfo).port, conns };
}

describe("WebSocket layer", () => {
  it("client and server exchange binary messages, small and large, unchanged", async () => {
    const { port } = await echoServer();
    const ws = await connectWs({ request, host: "127.0.0.1", port, path: "/vnc?target=x:1" });
    const got: Buffer[] = [];
    ws.onMessage((d) => got.push(d));
    const big = new Uint8Array(200_000).map((_, i) => i % 251);
    ws.send(new Uint8Array([1, 2, 3]));
    ws.send(new Uint8Array(300).fill(7));
    ws.send(big);
    await expect.poll(() => got.length).toBe(3);
    expect([...got[0]]).toEqual([1, 2, 3]);
    expect(got[1].length).toBe(300);
    expect(Buffer.compare(got[2], Buffer.from(big))).toBe(0);
    ws.close();
  });

  it("sends the access header on the upgrade and reports a refusal", async () => {
    const { port } = await echoServer((k) => k === "right");
    await expect(connectWs({ request, host: "127.0.0.1", port, path: "/vnc", headers: { "x-shatter-key": "wrong" } })).rejects.toThrow(/access password/);
    const ok = await connectWs({ request, host: "127.0.0.1", port, path: "/vnc", headers: { "x-shatter-key": "right" } });
    ok.close();
  });

  it("a close from the client is seen by the server", async () => {
    const { port, conns } = await echoServer();
    const ws = await connectWs({ request, host: "127.0.0.1", port, path: "/" });
    await expect.poll(() => conns.length).toBe(1);
    const closed = new Promise<void>((r) => conns[0].onClose(r));
    ws.close();
    await closed;
    expect(conns[0].closed).toBe(true);
  });

  it("joins a fragmented message (masked, from a client) and answers a ping in between", () => {
    const sock = new PassThrough();
    const out: Buffer[] = [];
    const written: Buffer[] = [];
    sock.write = ((d: Buffer) => (written.push(Buffer.from(d)), true)) as typeof sock.write;
    const ws = wsConnection(sock, "server");
    ws.onMessage((d) => out.push(d));
    const first = encodeFrame(2, new Uint8Array([1, 2]), true);
    first[0] &= 0x7f; // no FIN
    const ping = encodeFrame(9, new Uint8Array([9]), true);
    const cont = encodeFrame(0, new Uint8Array([3]), true);
    sock.emit("data", Buffer.concat([first, ping, cont]));
    expect(out.map((b) => [...b])).toEqual([[1, 2, 3]]);
    expect(written[0][0]).toBe(0x8a); // pong
  });

  it("a large frame that arrives in many small chunks is joined once and comes out whole", () => {
    const sock = new PassThrough();
    const out: Buffer[] = [];
    const ws = wsConnection(sock, "server");
    ws.onMessage((d) => out.push(d));
    const payload = new Uint8Array(300_000).map((_, i) => i % 199);
    const frame = encodeFrame(2, payload, true);
    for (let at = 0; at < frame.length; at += 1000) sock.emit("data", frame.subarray(at, at + 1000));
    expect(out.length).toBe(1);
    expect(Buffer.compare(out[0], Buffer.from(payload))).toBe(0);
  });
});
