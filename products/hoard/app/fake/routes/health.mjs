// GET /api/v1/health — Netting's health (SPEC "Netting core APIs Hoard needs").

/** @type {import("../router.mjs").Route[]} */
export const healthRoutes = [
  {
    method: "GET",
    path: "/api/v1/health",
    handle: ({ state, json }) => {
      const h = state.health;
      json(200, {
        ok: true,
        version: h.version,
        uptimeS: Math.floor((Date.now() - state.startedAt) / 1000),
        diskFreeBytes: h.diskFreeBytes,
        relay: h.relay,
        path: state.rt.connection === "relayed" ? "relayed" : h.path,
      });
    },
  },
];
