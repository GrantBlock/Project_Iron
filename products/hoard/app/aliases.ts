// Module aliases shared by vitest.config.ts (Lydia, H2) and, once the Coder wires the app, vite.config.ts and
// tsconfig.json `paths`. The packages live outside app/ and have no node_modules of their own, so `zod` is
// resolved from app/node_modules. See TEST-CONTRACT.md "H2 test contract".
import { fileURLToPath } from "node:url";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export const aliases = [
  { find: /^zod(\/.*)?$/, replacement: here("./node_modules/zod") + "$1" },
  { find: "@hoard/netting-api", replacement: here("../packages/netting-api/src/index.ts") },
  { find: "@hoard/netting-client", replacement: here("../packages/netting-client/src/index.ts") },
];
