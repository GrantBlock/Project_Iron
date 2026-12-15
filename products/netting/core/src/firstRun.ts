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
 * NR2 r2: POST /setup/complete (same gating) ends first-run through `onComplete`.
 */
export function createFirstRun(opts: {
  enabled: boolean; markerPath?: string;
  /** NR2 r2: POST /setup/complete. True when an admin user exists (else 409, nothing written). */
  hasAdmin?: () => boolean;
  /** NR2 r2: the core's completeSetup (speech token, then marker). Without it POST /setup/complete is not registered. */
  onComplete?: () => Promise<void>;
}): FirstRun {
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
      // NR2 r2 (A): the production completion route, until the wizard exists. Loopback peers only, registered only with
      // --first-run, needs an admin user, idempotent (a repeat while done is 200 and writes nothing). JSON only, so a
      // cross-site HTML form cannot trigger it. Error bodies never carry paths or the token.
      const onComplete = opts.onComplete;
      if (!onComplete) return;
      app.post("/setup/complete", async (req, reply) => {
        if (!isLoopbackPeer(req)) return reply.code(404).send({ code: "not_found", message: "Not found" });
        if (isDone()) return reply.header("cache-control", "no-store").send({ ok: true });
        if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
          return reply.code(415).send({ code: "unsupported_media_type", message: "Send application/json" });
        }
        if (!(opts.hasAdmin?.() ?? false)) return reply.code(409).send({ code: "no_admin", message: "Create the admin user first" });
        try { await onComplete(); } catch (e) {
          req.log.error({ code: (e as NodeJS.ErrnoException).code }, "first-run completion failed");
          return reply.code(500).send({ code: "setup_failed", message: "Setup could not complete" });
        }
        return reply.header("cache-control", "no-store").send({ ok: true });
      });
    },
    async complete() {
      // NR6-9: latch only after the marker is on disk, so a failed write leaves /setup open for a retry.
      mkdirSync(dirname(marker), { recursive: true });
      try { writeFileSync(marker, "", { flag: "wx", mode: 0o644 }); } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
      done = true;
    },
  };
}
