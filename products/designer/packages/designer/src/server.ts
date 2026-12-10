// Server-side entry of @iron/designer ("@iron/designer/server"): helpers for the host's route
// handlers. Import it from server code only; nothing here renders UI. The mesh providers live here
// because MeshyProvider holds the key; D07 adds the Claude calls.
export { isPlaceholderKey } from "./keys";
export {
  checkPrompt,
  checkTaskId,
  isMeshTaskId,
  MAX_PROMPT_LENGTH,
  meshErrorHttpStatus,
  MeshProviderError,
  type MeshErrorCode,
} from "./mesh/errors";
export { FAKE_MESH_DELAY_MS, FakeMeshProvider, type FakeMeshProviderOptions } from "./mesh/fake";
export { GlbError, hasGlbMagic, parseGlb } from "./mesh/glb";
export {
  allowedGlbUrl,
  MESHY_BASE_URL,
  MESHY_GLB_HOSTS,
  MESHY_MAX_GLB_BYTES,
  MeshyProvider,
  redactSecrets,
  type MeshyProviderOptions,
} from "./mesh/meshy";
export { SAMPLE_GENERATOR } from "./mesh/samples";
export {
  providerDemoFlags,
  selectMeshProvider,
  type ProviderEnv,
  type SelectMeshProviderOptions,
} from "./mesh/select";
export type { GenerateMeshInput, MeshProvider, MeshTaskState, MeshTaskStatus, RefineMeshInput } from "./host";
