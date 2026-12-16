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

// NR8: the page carries no secret and no inline script (the script is GET /setup/setup.js, same gate), so the CSP below
// allows only same-origin script and fetch. The pairing code is shown once in the page and never stored by it.
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Netting setup</title><script src="/setup/setup.js" defer></script></head>
<body><main><h1>Netting setup</h1>
<p>First-run setup. This page is served on the host's loopback address only.</p>
<section id="admin-step" data-endpoint="/setup/admin" data-type="application/json">
<h2>1. Create the admin user</h2>
<p>Name only, no password. You sign in by pairing your PC with the code shown below.</p>
<form id="admin-form"><label for="admin-name">Admin name</label>
<input id="admin-name" name="name" type="text" required maxlength="100" autocomplete="off">
<button id="admin-create" type="submit">Create the admin</button></form>
<div id="pair-step" hidden><p>Pairing code for your PC (shown once, valid 10 minutes, until <span id="expiresAt"></span>):</p>
<p><strong id="pairingCode"></strong></p>
<p>Pair your PC with this code now (the Netting app, or <code>POST /api/v1/devices/pair</code>), then finish.</p>
<p>Code expired or lost? <button id="new-code" type="button" data-endpoint="/setup/admin/code">New code</button> (the earlier code stops working).</p></div>
</section>
<section id="finish-step" data-endpoint="/setup/complete" data-type="application/json">
<h2>2. Finish</h2>
<p>Writes the speech token and closes this page for good.</p>
<button id="finish" type="button" disabled>Finish setup</button>
</section>
<p id="status" role="status"></p>
<h2>Later in the hub</h2>
<ol><li>Generate the CA</li><li>Confirm the data disk</li>
<li>Set the AI service</li><li>Download the speech models</li><li>Turn on the fail2ban jail</li></ol>
</main></body></html>`;

const SCRIPT = `"use strict";
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var say = function (t) { $("status").textContent = t; };
  function post(section) {
    var s = $(section);
    return function (body) {
      return fetch(s.dataset.endpoint, { method: "POST", headers: { "content-type": s.dataset.type }, body: JSON.stringify(body), credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); });
    };
  }
  var createAdmin = post("admin-step"), complete = post("finish-step");
  function showCode(b) { $("pairingCode").textContent = b.pairingCode; $("expiresAt").textContent = b.expiresAt; $("pair-step").hidden = false; }
  $("admin-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("admin-name").value.trim();
    if (!name) { say("Enter a name."); return; }
    $("admin-create").disabled = true;
    createAdmin({ name: name }).then(function (r) {
      if (r.status === 201) {
        showCode(r.body); $("admin-form").hidden = true; $("finish").disabled = false;
        say("Admin created. Pair your PC with the code, then press Finish setup.");
      } else if (r.status === 409) {
        $("admin-form").hidden = true; $("finish").disabled = false;
        $("pair-step").hidden = false; $("pairingCode").textContent = "";
        say("An admin already exists (admin_exists). Press New code if you still need to pair your PC, then Finish setup.");
      } else { $("admin-create").disabled = false; say("Could not create the admin (" + r.status + "). Check the name."); }
    }).catch(function () { $("admin-create").disabled = false; say("Network error."); });
  });
  $("new-code").addEventListener("click", function () {
    var b = $("new-code"); b.disabled = true;
    fetch(b.dataset.endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: "{}", credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); })
      .then(function (r) {
        b.disabled = false;
        if (r.status === 201) { showCode(r.body); say("New pairing code shown. The earlier code no longer works."); }
        else say(r.status === 409 ? "Create the admin user first." : "Could not get a new code (" + r.status + ").");
      }).catch(function () { b.disabled = false; say("Network error."); });
  });
  $("finish").addEventListener("click", function () {
    $("finish").disabled = true;
    complete({}).then(function (r) {
      if (r.status === 200) { $("pairingCode").textContent = ""; say("Setup is done. This page is now closed."); }
      else { $("finish").disabled = false; say(r.status === 409 ? "Create the admin user first." : "Setup could not complete (" + r.status + ")."); }
    }).catch(function () { $("finish").disabled = false; say("Network error."); });
  });
})();
`;

const PAGE_CSP = "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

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
  /**
   * NR8: POST /setup/admin. Creates the one admin from the request body and returns it with a one-time pairing code,
   * or undefined when an admin exists (409). Throws an HttpError 400 on a bad body. Without it the route is not registered.
   */
  createAdmin?: (body: unknown) => { user: { id: string; name: string; role: "admin" }; pairingCode: string; expiresAt: string } | undefined;
  /**
   * NR8 (A): POST /setup/admin/code. A fresh one-time pairing code for the existing admin (earlier unused codes revoked),
   * or undefined when no admin exists (409 no_admin). Without it the route is not registered.
   */
  reissueAdminCode?: () => { pairingCode: string; expiresAt: string } | undefined;
}): FirstRun {
  const marker = opts.markerPath ?? DEFAULT_SETUP_MARKER;
  let done = false;
  const isDone = () => done || (done = existsSync(marker));
  return {
    register(app) {
      if (!opts.enabled) return;
      app.get("/setup", async (req, reply) => {
        if (isDone() || !isLoopbackPeer(req)) return reply.code(404).send({ code: "not_found", message: "Not found" });
        return reply.type("text/html; charset=utf-8").header("cache-control", "no-store")
          .header("content-security-policy", PAGE_CSP).header("x-content-type-options", "nosniff").send(PAGE);
      });
      app.get("/setup/setup.js", async (req, reply) => {
        if (isDone() || !isLoopbackPeer(req)) return reply.code(404).send({ code: "not_found", message: "Not found" });
        return reply.type("text/javascript; charset=utf-8").header("cache-control", "no-store").header("x-content-type-options", "nosniff").send(SCRIPT);
      });
      // NR8: the first admin. Same gate as /setup/complete, checked in onRequest so a tailnet peer or a finished setup
      // gets 404 before the body is read. JSON only. The response carries the pairing code once; it is never logged.
      const createAdmin = opts.createAdmin;
      if (createAdmin) {
        app.post("/setup/admin", {
          onRequest: async (req, reply) => {
            if (isDone() || !isLoopbackPeer(req)) return reply.code(404).send({ code: "not_found", message: "Not found" });
          },
        }, async (req, reply) => {
          if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
            return reply.code(415).send({ code: "unsupported_media_type", message: "Send application/json" });
          }
          const made = createAdmin(req.body);
          if (!made) return reply.code(409).send({ code: "admin_exists", message: "The admin user already exists" });
          req.log.info({ userId: made.user.id }, "first admin created");
          return reply.code(201).header("cache-control", "no-store").send(made);
        });
      }
      // NR8 (A): a new pairing code for the admin when the first one expired or was lost. Same gate and JSON rule as
      // /setup/admin. The code is in the response only, never logged.
      const reissue = opts.reissueAdminCode;
      if (reissue) {
        app.post("/setup/admin/code", {
          onRequest: async (req, reply) => {
            if (isDone() || !isLoopbackPeer(req)) return reply.code(404).send({ code: "not_found", message: "Not found" });
          },
        }, async (req, reply) => {
          if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
            return reply.code(415).send({ code: "unsupported_media_type", message: "Send application/json" });
          }
          const made = reissue();
          if (!made) return reply.code(409).send({ code: "no_admin", message: "Create the admin user first" });
          req.log.info("first admin pairing code reissued");
          return reply.code(201).header("cache-control", "no-store").send({ pairingCode: made.pairingCode, expiresAt: made.expiresAt });
        });
      }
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
