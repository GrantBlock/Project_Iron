// Chooses the mesh provider from the server's environment (server only: it reads the key).
// MESHY_API_KEY missing, blank or still the "[Meshy API key]" placeholder -> the fake provider
// (Demo mode, no network); a real key -> Meshy.
import type { MeshProvider } from "../host";
import { isPlaceholderKey } from "../keys";
import { FakeMeshProvider, type FakeMeshProviderOptions } from "./fake";
import { MeshyProvider, type MeshyProviderOptions } from "./meshy";

export interface ProviderEnv {
  MESHY_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  [name: string]: string | undefined;
}

export interface SelectMeshProviderOptions {
  /** Options of the fake provider (delay, clock). */
  fake?: FakeMeshProviderOptions;
  /** Options of the Meshy provider other than the key (fetch, timeouts). */
  meshy?: Omit<MeshyProviderOptions, "apiKey">;
}

/** Which providers run without a real key. Only these flags may reach the browser. */
export function providerDemoFlags(env: ProviderEnv): { meshDemo: boolean; chatDemo: boolean } {
  return { meshDemo: isPlaceholderKey(env.MESHY_API_KEY), chatDemo: isPlaceholderKey(env.ANTHROPIC_API_KEY) };
}

/** The fake provider without a real MESHY_API_KEY, else Meshy with that key. */
export function selectMeshProvider(env: ProviderEnv, options: SelectMeshProviderOptions = {}): MeshProvider {
  const key = env.MESHY_API_KEY;
  if (isPlaceholderKey(key)) return new FakeMeshProvider(options.fake);
  return new MeshyProvider({ ...options.meshy, apiKey: key as string });
}
