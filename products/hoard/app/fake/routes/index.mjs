// The fake's route table. Each later task adds one module under routes/ and one line here.
import { controlRoutes } from "./control.mjs";
import { healthRoutes } from "./health.mjs";

export const routes = [...healthRoutes, ...controlRoutes];
