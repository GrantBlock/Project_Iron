// Server-only: reads the provider keys from the environment and turns them into demo flags.
// Only the flags reach the browser; the keys never do. The same check picks the mesh provider
// (lib/mesh.ts, selectMeshProvider).
import "server-only";
import { providerDemoFlags } from "@iron/designer/server";

export interface DemoFlags {
  /** MESHY_API_KEY missing or placeholder: the fake mesh provider is used. */
  meshDemo: boolean;
  /** ANTHROPIC_API_KEY missing or placeholder: recorded Claude replies are used. */
  chatDemo: boolean;
}

export function demoFlags(env: Record<string, string | undefined> = process.env): DemoFlags {
  return providerDemoFlags(env);
}
