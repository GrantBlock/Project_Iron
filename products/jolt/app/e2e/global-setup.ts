// SPDX-License-Identifier: AGPL-3.0-only
import { createServer, type Server } from "node:http";
import { AGENT_PORT, CONTROL_PORT, CORE_PORT } from "./fakes-control";

// T2 (Lydia): Playwright globalSetup for the browser e2e. Starts the fake core (:17810), the fake Agent (:17811, pointed at
// the core) and a control server (:17812: POST /core/stop, POST /core/start, GET /health). If the fakes do not exist yet
// (before T2 is built) it only warns, so the T1 specs keep running; the T2 specs then fail on their own.
// T4 (Lydia) adds POST /core/online {deviceId, online}: the fake core's setOnline(deviceId, online).
// T6 (Lydia) adds POST /agent/capture {clip, blobBase64?} to the control server: it calls the fake Agent's capture(clip, blob?)
// and answers {ok:true,clip}, or 400 {ok:false,error} when the fake refuses the clip (e.g. content on a masked clip).
export default async function globalSetup(): Promise<(() => Promise<void>) | undefined> {
  let core: { stop(): Promise<void>; start(): Promise<void>; setOnline(deviceId: string, online: boolean): void | Promise<void> };
  let agent: { stop(): Promise<void>; capture(clip: unknown, blob?: Uint8Array): unknown };
  try {
    const { start: startCore } = await import("../test/fakes/fakeCore");
    const { start: startAgent } = await import("../test/fakes/fakeAgent");
    core = await startCore({ port: CORE_PORT });
    agent = await startAgent({ port: AGENT_PORT, coreUrl: `http://127.0.0.1:${CORE_PORT}` });
    // T7 (Lydia): the fake core seeds one pin (pin-seed-1). From T7 on Pinned lists core pins, and the T6 specs expect `Pinned · 0`, so the
    // e2e run starts without it (T7-CONTRACT.md section 8). The contract tests use their own fake instances and keep it.
    await fetch(`http://127.0.0.1:${CORE_PORT}/v1/pins/pin-seed-1`, { method: "DELETE" }).catch(() => undefined);
  } catch (e) {
    console.warn("[e2e global-setup] fakes not available, T2 specs will fail:", e instanceof Error ? e.message : e);
    return undefined;
  }
  const server: Server = createServer((req, res) => {
    const done = (code: number) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: code === 200 }));
    };
    const run = async () => {
      if (req.method === "GET" && req.url === "/health") return done(200);
      if (req.method === "POST" && req.url === "/agent/capture") {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { clip: unknown; blobBase64?: string };
          const clip = await agent.capture(body.clip, body.blobBase64 === undefined ? undefined : new Uint8Array(Buffer.from(body.blobBase64, "base64")));
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: true, clip }));
        } catch (e) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }));
        }
        return;
      }
      if (req.method === "POST" && req.url === "/core/online") {
        // T4 (Lydia): POST /core/online {deviceId, online} -> the fake core's setOnline (a device goes offline or comes back).
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { deviceId: string; online: boolean };
        await core.setOnline(body.deviceId, body.online);
        return done(200);
      }
      if (req.method === "POST" && req.url === "/core/stop") await core.stop();
      else if (req.method === "POST" && req.url === "/core/start") await core.start();
      else return done(404);
      done(200);
    };
    run().catch(() => done(500));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(CONTROL_PORT, "127.0.0.1", resolve);
  });
  return async () => {
    await new Promise<void>((r) => server.close(() => r()));
    await agent.stop();
    await core.stop().catch(() => undefined);
  };
}
