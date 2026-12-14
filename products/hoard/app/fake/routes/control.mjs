// /__fake/* — test control, only in the fake (never part of the Netting contract). Tests change the fake's state here.
//   GET  /__fake/state   -> the whole in-memory state
//   POST /__fake/state   -> merge a patch per slice, e.g. { "health": { "path": "relayed" } }
//   POST /__fake/reset   -> back to the fresh fixtures
import { freshState, patchState } from "../state.mjs";

/** @type {import("../router.mjs").Route[]} */
export const controlRoutes = [
  { method: "GET", path: "/__fake/state", handle: ({ state, json }) => json(200, state) },
  {
    method: "POST",
    path: "/__fake/state",
    handle: async ({ state, json, body }) => json(200, patchState(state, await body())),
  },
  {
    method: "POST",
    path: "/__fake/reset",
    handle: ({ ctx, json }) => {
      ctx.state = freshState();
      json(200, { ok: true });
    },
  },
];
