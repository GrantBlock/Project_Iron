// SPDX-License-Identifier: AGPL-3.0-only
// `pnpm fake`: start the fake Netting server (Node 22 type stripping, no build step). Port: BURST_FAKE_PORT, default 0.
import { startFake } from "./server.ts";

const { url, close } = await startFake();
console.log(`Burst fake Netting server on ${url} (token: Bearer test-token)`);
const stop = () => {
  void Promise.resolve(close()).then(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
