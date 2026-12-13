// SPDX-License-Identifier: AGPL-3.0-only
// T2: where the shell gets the Netting state from (test/CONTRACT-TESTS.md part 4).
//   Electron: window.jolt.netting (the main process's Agent client, src/native/agentClient.ts, over the preload bridge).
//   Browser build (no window.jolt.netting): the page runs the same Agent client itself, against the address in the query
//   parameter `agent` (?agent=http%3A%2F%2F127.0.0.1%3A17811), else VITE_JOLT_AGENT, else the default (A, ISSUES 2).
import { agentAddress, createAgentClient, DEFAULT_AGENT_URL, type FetchLike, type NettingState } from "../native/agentClient";

export type { NettingState } from "../native/agentClient";

export interface NettingSource {
  status(): Promise<NettingState>;
  onStatus(cb: (s: NettingState) => void): () => void;
}

export const CONNECTING: NettingState = { state: "connecting", coreReachable: false };

/** The Agent address for the browser build: `?agent=`, then VITE_JOLT_AGENT, then the default. Only loopback http. */
export function browserAgentUrl(search: string, env: string | undefined): string {
  const fromQuery = agentAddress(new URLSearchParams(search).get("agent"));
  return fromQuery ?? agentAddress(env) ?? DEFAULT_AGENT_URL;
}

type WithBridge = { jolt?: { netting?: NettingSource } };

/** The Electron bridge when there is one, else a browser Agent client (started here). */
export function defaultNettingSource(win: Window = window): NettingSource {
  const bridge = (win as unknown as WithBridge).jolt?.netting;
  if (bridge) return bridge;
  const client = createAgentClient({
    fetch: ((url, init) => win.fetch(url, init)) as FetchLike,
    agentUrl: browserAgentUrl(win.location.search, import.meta.env.VITE_JOLT_AGENT as string | undefined),
  });
  client.start();
  return { status: async () => client.status(), onStatus: (cb) => client.onStatus(cb) };
}
