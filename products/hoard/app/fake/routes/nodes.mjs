// Computers: GET /nodes, GET /nodes/{id} (Netting Agent heartbeat).
import { httpError } from "../http.mjs";
import { sendPage } from "./lists.mjs";

/** @type {import("../router.mjs").Route[]} */
export const nodeRoutes = [
  { method: "GET", path: "/api/v1/nodes", handle: (a) => sendPage(a, a.state.nodes) },
  {
    method: "GET",
    path: "/api/v1/nodes/:id",
    handle: ({ state, params, json }) => {
      const node = state.nodes.find((n) => n.id === params.id);
      if (!node) throw httpError(404, "not_found", "no such computer");
      json(200, node);
    },
  },
];
