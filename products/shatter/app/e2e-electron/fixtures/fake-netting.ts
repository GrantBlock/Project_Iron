// A fake Netting core for the S6 e2e (Lydia): a small Node HTTP server. No real Netting core is ever contacted.
// It answers what packages/frag/engine.ts uses: GET /v1/health (200) and POST /v1/ai/run (body { action: "frag.ask", input: { prompt, images }, stream: true }),
// replying with newline-delimited JSON chunks { "text": "..." } whose joined text is the answer as { answer, seen, assumed }.
// Every request is recorded. Placeholders only: this repository is public.
import { createServer, type Server } from "node:http";

export const NETTING_ANSWER = "Fake Netting: the request reached the fake Netting core.";

export interface FakeNetting {
  /** "127.0.0.1:<port>": what Settings -> Frag -> Netting host is typed as. */
  host: string;
  port: number;
  requests: { method: string; url: string; body: string }[];
  /** Stops listening (a later start() on the same port brings it back). */
  stop(): Promise<void>;
  start(): Promise<void>;
}

export async function startFakeNetting(port = 0): Promise<FakeNetting> {
  const requests: FakeNetting["requests"] = [];
  let server: Server | null = null;
  const make = () =>
    createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        requests.push({ method: req.method ?? "", url: req.url ?? "", body });
        if (req.method === "GET" && req.url === "/v1/health") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        } else if (req.method === "POST" && req.url === "/v1/ai/run") {
          const answer = JSON.stringify({ answer: NETTING_ANSWER, seen: ["a fake Netting request"], assumed: ["this is a test run"] });
          res.writeHead(200, { "content-type": "application/x-ndjson" });
          res.write(`${JSON.stringify({ text: answer.slice(0, 20) })}\n`);
          res.end(`${JSON.stringify({ text: answer.slice(20) })}\n`);
        } else {
          res.writeHead(404);
          res.end();
        }
      });
    });
  const listen = async (p: number) => {
    server = make();
    await new Promise<void>((r) => server!.listen(p, "127.0.0.1", r));
    return (server!.address() as { port: number }).port;
  };
  const bound = await listen(port);
  const api: FakeNetting = {
    host: `127.0.0.1:${bound}`,
    port: bound,
    requests,
    stop: async () => {
      const s = server;
      server = null;
      if (!s) return;
      s.closeAllConnections?.();
      await new Promise<void>((r) => s.close(() => r()));
    },
    start: async () => {
      if (!server) await listen(bound);
    },
  };
  return api;
}
