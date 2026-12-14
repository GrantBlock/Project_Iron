// Mobile ports: GET /ports?mobile=true, POST /ports/{id}/open (a short-lived per-device proxy cookie). Shatter creates
// ports (POST /ports), not Hoard, so that route is not here; tests add ports as Shatter with POST /__fake/ports.
// H7: a cookie set by localhost:<p> cannot reach <id>.ports.localhost, so open also records a server-side grant for
// the port id that expires with the cookie; the port proxy (../portproxy.mjs) serves only granted ports.
import { randomBytes } from "node:crypto";
import { httpError } from "../http.mjs";
import { sendPage } from "./lists.mjs";

const GRANT_MS = 10 * 60_000;

/** @type {import("../router.mjs").Route[]} */
export const portRoutes = [
  {
    method: "GET",
    path: "/api/v1/ports",
    handle: (a) => {
      const mobile = a.url.searchParams.get("mobile") === "true";
      sendPage(a, a.state.ports.filter((p) => !mobile || p.showOnPhones));
    },
  },
  {
    method: "POST",
    path: "/api/v1/ports/:id/open",
    handle: ({ state, params, json }) => {
      const port = state.ports.find((p) => p.id === params.id && p.showOnPhones);
      if (!port) throw httpError(404, "not_found", "no such mobile port");
      const until = Date.now() + GRANT_MS;
      const expiresAt = new Date(until).toISOString();
      state.rt.portGrants.set(port.id, until);
      // An invented, random cookie value; the app under test never sees the device token.
      const cookie = `netting_port=${randomBytes(12).toString("hex")}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600`;
      json(200, { proxyUrl: port.proxyUrl, expiresAt }, { "set-cookie": cookie });
    },
  },
];
