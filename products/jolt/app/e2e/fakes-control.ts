// SPDX-License-Identifier: AGPL-3.0-only
// T2 (Lydia): where the browser e2e's fakes live and how a test controls them. Test-only; see test/CONTRACT-TESTS.md.
// Playwright's globalSetup (e2e/global-setup.ts) starts the fake core, the fake Agent (pointed at the core) and a tiny
// control server, all on 127.0.0.1 at these fixed ports, once per `pnpm e2e` run. Tests run in other processes, so they
// reach the fakes over HTTP.
export const CORE_PORT = 17810;
export const AGENT_PORT = 17811;
export const CONTROL_PORT = 17812;
export const AGENT_URL = `http://127.0.0.1:${AGENT_PORT}`;
export const CONTROL_URL = `http://127.0.0.1:${CONTROL_PORT}`;

/** The page address that points the browser build at the fake Agent (the contract: query parameter `agent`). */
export const APP_PATH = `/?agent=${encodeURIComponent(AGENT_URL)}`;

/** POST /core/stop or /core/start on the control server (the fake core's stop() / start()). */
export async function control(action: "core/stop" | "core/start"): Promise<void> {
  const res = await fetch(`${CONTROL_URL}/${action}`, { method: "POST" });
  if (!res.ok) throw new Error(`control ${action}: ${res.status}`);
}
