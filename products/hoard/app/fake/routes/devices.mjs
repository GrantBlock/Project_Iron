// Devices: POST /devices/pair, GET /me, PATCH /me { name } (Draft, ISSUES 14), GET /devices, DELETE /devices/{id}. Pairing codes are single use: the fixed
// PAIR-0001 (H2 tests) and codes minted by POST /__fake/pairing-code (H3: 10 min TTL by default).
import { FAKE_PAIRING_CODE, FAKE_TOKEN, PHONE, SERVER_URL, seedDevices } from "../fixtures.mjs";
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
      if (!takeCode(state, b.code)) throw httpError(400, "invalid_code", "pairing code is wrong, used or expired");
      let device = state.devices.find((d) => d.id === "dev-phone-1");
      if (!device) {
        // Revoked from the dashboard earlier (DELETE /devices/{id}): pairing again gives the phone a fresh record.
        device = { ...seedDevices()[0], pairedAt: new Date().toISOString(), serverUrl: SERVER_URL };
        state.devices.unshift(device);
      }
      device.name = b.name || PHONE;
      state.rt.revoked = false;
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
  {
    method: "PATCH",
    path: "/api/v1/me",
    handle: async ({ state, json, body, device, effect }) => {
      const b = (await body()) ?? {};
      const name = typeof b.name === "string" ? b.name.trim() : "";
      if (name.length < 1 || name.length > 40) throw httpError(400, "bad_request", "name must be 1 to 40 characters");
      const d = state.devices.find((x) => x.id === device);
      if (d.name !== name) {
        d.name = name;
        effect("rename", d.id, name);
      }
      json(200, d);
    },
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

/** Use up a pairing code: true when it was live (known, unused, not expired). */
function takeCode(state, code) {
  if (code === FAKE_PAIRING_CODE) {
    if (state.pairingUsed) return false;
    state.pairingUsed = true;
    return true;
  }
  const c = state.rt.codes.get(code);
  if (!c || c.used || c.expiresAt <= Date.now()) return false;
  c.used = true;
  return true;
}
