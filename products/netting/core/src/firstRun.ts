// SPDX-License-Identifier: AGPL-3.0-only
import type { FastifyInstance, FastifyRequest } from "fastify";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Marker written when first-run completes; while it exists /setup is 404 for everyone (NT14 r2). */
export const DEFAULT_SETUP_MARKER = "/var/lib/netting/setup-done";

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

export interface FirstRun {
  register(app: FastifyInstance): void;
  /** Writes the marker (idempotent). The latch never reopens in this process. */
  complete(): Promise<void>;
}

/**
 * D5 first-run page. GET /setup is registered only when enabled, answers loopback peers only, and
 * only while the marker is absent. Non-loopback peers, non-GET and a completed setup get 404.
 */
export function createFirstRun(opts: { enabled: boolean; markerPath?: string }): FirstRun {
  const marker = opts.markerPath ?? DEFAULT_SETUP_MARKER;
  let done = false;
  const isDone = () => done || (done = existsSync(marker));
  return {
    register(app) {
      if (!opts.enabled) return;
      app.get("/setup", async (req, reply) => {
        if (isDone() || !isLoopbackPeer(req)) return reply.code(404).send({ code: "not_found", message: "Not found" });
        return reply.type("text/html; charset=utf-8").header("cache-control", "no-store").send(PAGE);
      });
    },
    async complete() {
      done = true;
      mkdirSync(dirname(marker), { recursive: true });
      try { writeFileSync(marker, "", { flag: "wx", mode: 0o644 }); } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
    },
  };
}
