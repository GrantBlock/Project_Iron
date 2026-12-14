// SPDX-License-Identifier: AGPL-3.0-only
import type { FastifyInstance, FastifyRequest } from "fastify";

/** D5: loopback addresses the first-run page answers. Only the socket address counts, never headers. */
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

export function isLoopbackPeer(req: FastifyRequest): boolean {
  return LOOPBACK.has(req.socket.remoteAddress ?? "");
}

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Netting setup</title></head>
<body><main><h1>Netting setup</h1>
<p>First-run setup. This page is served on the host's loopback address only.</p>
<ol><li>Create the admin user</li><li>Generate the CA</li><li>Confirm the data disk</li>
<li>Set the AI service</li><li>Download the speech models</li><li>Turn on the fail2ban jail</li></ol>
</main></body></html>`;

/** Registers GET /setup (D5). Non-loopback peers get 404 with no page; non-GET methods are 404 too. */
export function registerFirstRun(app: FastifyInstance): void {
  app.get("/setup", async (req, reply) => {
    if (!isLoopbackPeer(req)) return reply.code(404).send({ code: "not_found", message: "Not found" });
    return reply.type("text/html; charset=utf-8").header("cache-control", "no-store").send(PAGE);
  });
}
