// SPDX-License-Identifier: AGPL-3.0-only
import { createServer, type Server } from "node:http";
import { AGENT_PORT, CONTROL_PORT, CORE_PORT } from "./fakes-control";

// T2 (Lydia): Playwright globalSetup for the browser e2e. Starts the fake core (:17810), the fake Agent (:17811, pointed at
// the core) and a control server (:17812: POST /core/stop, POST /core/start, GET /health). If the fakes do not exist yet
// (before T2 is built) it only warns, so the T1 specs keep running; the T2 specs then fail on their own.
export default async function globalSetup(): Promise<(() => Promise<void>) | undefined> {
  let core: { stop(): Promise<void>; start(): Promise<void> };
  let agent: { stop(): Promise<void> };
  try {
    const { start: startCore } = await import("../test/fakes/fakeCore");
    const { start: startAgent } = await import("../test/fakes/fakeAgent");
    core = await startCore({ port: CORE_PORT });
    agent = await startAgent({ port: AGENT_PORT, coreUrl: `http://127.0.0.1:${CORE_PORT}` });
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
