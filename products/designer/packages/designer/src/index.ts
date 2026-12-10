// Public API of @iron/designer. Styles: import "@iron/designer/tokens.css" (or the host's own
// tokens), "@iron/designer/designer.css" and "@iron/designer/mesh.css". Server helpers and the
// mesh providers (they hold keys): "@iron/designer/server".
export { Designer, type DesignerProps } from "./Designer";
export {
  isDemo,
  type ChatClient,
  type DesignerHost,
  type DesignerUser,
  type GenerateMeshInput,
  type LoadedModel,
  type MeshProvider,
  type MeshTaskState,
  type MeshTaskStatus,
  type ModelVersion,
  type RefineMeshInput,
  type SaveModelInput,
} from "./host";
export { isMeshTaskId, MAX_PROMPT_LENGTH, MeshProviderError, type MeshErrorCode } from "./mesh/errors";
export { GlbError, parseGlb, type GltfJson, type ParsedGlb } from "./mesh/glb";
export { MeshJobStatus, type MeshJobStatusProps } from "./mesh/MeshJobStatus";
export { useMeshJob, type MeshJob, type UseMeshJobOptions } from "./mesh/useMeshJob";
export {
  emptyDesignerState,
  installDesignerTestHook,
  normalizeDesignerState,
  useDesignerTestHook,
  type DesignerDisplay,
  type DesignerState,
  type DesignerStateMessage,
  type DesignerStatePart,
  type DesignerTab,
  type DesignerTestHook,
  type DesignerView,
} from "./test-hook";
