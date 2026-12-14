// The fake's route table, one module per area (H3–H9 extend these or add one module and one line here).
import { distillControlRoutes } from "../distill.mjs";
import { controlRoutes as baseControlRoutes } from "./control.mjs";
import { deviceRoutes } from "./devices.mjs";
import { eventRoutes } from "./events.mjs";
import { fragRoutes } from "./frag.mjs";
import { healthRoutes } from "./health.mjs";
import { joltRoutes } from "./jolt.mjs";
import { joltFakeRoutes } from "./joltFake.mjs";
import { nodeRoutes } from "./nodes.mjs";
import { portRoutes } from "./ports.mjs";
import { transcribeControlRoutes, transcribeRoutes } from "./transcribe.mjs";
import { uploadRoutes } from "./uploads.mjs";
import { voiceControlRoutes, voiceRoutes } from "./voice.mjs";

/** /api/v1 routes: they go through the API pipeline (log, faults, auth, idempotency; see ../api.mjs). */
export const apiRoutes = [
  ...healthRoutes,
  ...deviceRoutes,
  ...nodeRoutes,
  ...eventRoutes,
  ...joltRoutes,
  ...fragRoutes,
  ...uploadRoutes,
  ...portRoutes,
  ...voiceRoutes,
  ...transcribeRoutes,
];

/** /__fake/* test controls (not logged, never part of the contract). */
export const controlRoutes = [...baseControlRoutes, ...joltFakeRoutes, ...voiceControlRoutes, ...distillControlRoutes, ...transcribeControlRoutes];
export const routes = [...apiRoutes, ...controlRoutes];
