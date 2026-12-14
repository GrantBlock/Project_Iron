// Devices: POST /devices/pair, GET /me, GET /devices, DELETE /devices/{id}. Pairing is single use (H3 builds on it).
import { FAKE_PAIRING_CODE, FAKE_TOKEN, PHONE } from "../fixtures.mjs";
import { httpError } from "../http.mjs";
import { sendPage } from "./lists.mjs";

/** @type {import("../router.mjs").Route[]} */
export const deviceRoutes = [
  {
    method: "POST",
    path: "/api/v1/devices/pair",
    handle: async ({ state, json, body, effect }) => {
      const b = (await body()) ?? {};
      if (typeof b.code !== "string" || typeof b.name !== "string") throw httpError(400, "bad_request", "code and name are required");
      // A wrong or used code is a 400, not a 401 (A): only bearer-token failures count for fail2ban.
      if (b.code !== FAKE_PAIRING_CODE || state.pairingUsed) throw httpError(400, "invalid_code", "pairing code is wrong, used or expired");
      state.pairingUsed = true;
      const device = state.devices.find((d) => d.id === "dev-phone-1");
      device.name = b.name || PHONE;
      state.tokens[FAKE_TOKEN] = device.id;
      effect("pair", device.id);
      json(201, { device, token: FAKE_TOKEN });
    },
  },
  {
    method: "GET",
    path: "/api/v1/me",
    handle: ({ state, json, device }) => json(200, state.devices.find((d) => d.id === device)),
  },
  { method: "GET", path: "/api/v1/devices", handle: (a) => sendPage(a, a.state.devices) },
  {
    method: "DELETE",
    path: "/api/v1/devices/:id",
    handle: ({ state, params, json, effect }) => {
      const i = state.devices.findIndex((d) => d.id === params.id);
      if (i < 0) throw httpError(404, "not_found", "no such device");
      state.devices.splice(i, 1);
      effect("revoke", params.id);
      json(204, undefined);
    },
  },
];
