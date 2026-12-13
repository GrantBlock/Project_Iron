// SPDX-License-Identifier: AGPL-3.0-only
// T3 (Hrongar): the reference harness's app project needs Shared data (the specs drill into folders and read rows). This
// starts the T2 fakes (core and Agent) on their own fixed ports, apart from `pnpm e2e`'s (17810–17812), and the app project
// opens the app with `?agent=` pointing at that Agent. The prototype project needs none (REF_TARGET=prototype skips it).
import { REF_AGENT_PORT, REF_CORE_PORT } from "./targets-t3";
import { startRefControl } from "./t4-control";

export default async function globalSetup(): Promise<(() => Promise<void>) | undefined> {
  if (process.env.REF_TARGET === "prototype") return undefined;
  const { start: startCore } = await import("../test/fakes/fakeCore");
  const { start: startAgent } = await import("../test/fakes/fakeAgent");
  const core = await startCore({ port: REF_CORE_PORT });
  const agent = await startAgent({ port: REF_AGENT_PORT, coreUrl: `http://127.0.0.1:${REF_CORE_PORT}` });
  // T4 (Lydia): POST /core/online {deviceId, online} on REF_CONTROL_PORT (reference/t4-control.ts).
  const stopControl = await startRefControl(core);
  return async () => {
    await stopControl();
    await agent.stop();
    await core.stop();
  };
}
