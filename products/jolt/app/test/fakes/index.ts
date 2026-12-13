// SPDX-License-Identifier: AGPL-3.0-only
// T2: both fakes together, for the Electron app with JOLT_FAKES=1 (unpackaged only): `pnpm build:electron` bundles this
// file to dist-electron/fakes.cjs, which electron/main.cjs requires only when src/native/shell.ts fakesEnabled() says so;
// package.json's build.files leaves it out of every packaged app.
import { start as startAgent, type FakeAgent } from "./fakeAgent";
import { start as startCore, type FakeCore } from "./fakeCore";

export type { FakeAgent, FakeCore };

/** The fake core and the fake Agent (pointed at the core), each on a free port of 127.0.0.1. T9 (A): the Electron app's
 *  fakes start with no seed pin, so the Clipboard panel holds only what a test captures (e2e-electron/t9-settings counts
 *  rows; the other Electron specs delete pin-seed-1 or clear the pins first). */
export async function startFakes(): Promise<{ core: FakeCore; agent: FakeAgent }> {
  const core = await startCore({ seedPin: false });
  const agent = await startAgent({ coreUrl: core.url });
  return { core, agent };
}
