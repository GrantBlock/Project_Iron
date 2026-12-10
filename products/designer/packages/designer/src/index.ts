// Public API of @iron/designer. Styles: import "@iron/designer/tokens.css" (or the host's own
// tokens), "@iron/designer/fonts.css" (Overpass, served with the package; skip it if the host loads
// the fonts), "@iron/designer/designer.css" and "@iron/designer/mesh.css". Server helpers and the
// mesh providers (they hold keys): "@iron/designer/server".
export { DEMO_REPLY_MS, Designer, type DesignerProps } from "./Designer";
export {
  detailsFor,
  formatBodies,
  formatMm,
  formatSize,
  freshAlternativeName,
  nextAlternativeName,
  SIZE_LABEL,
  type Design,
  type DesignMessage,
  type DesignPart,
  type DesignVersion,
  type VersionModel,
  type SizeMm,
} from "./design";
export { DEMO_RECENTS, demoDesign } from "./demo/frame";
export {
  canSend,
  currentVersion,
  designerReducer,
  hookState,
  initialUiState,
  VIEW_ANGLES,
  type DesignerAction,
  type DesignerUiState,
} from "./state";
export { ModelView, type ModelViewHandle, type ModelViewProps } from "./viewer/ModelView";
export { createViewer, webglAvailable, type Viewer, type ViewerCallbacks, type ViewerOptions } from "./viewer/engine";
export { buildFrameModel, disposeModel, loadGlbModel, modelFromScene, type GridSpec, type ViewerModel } from "./viewer/model";
export { partLabel } from "./viewer/parts";
export { PHONE_QUERY } from "./layout/usePhoneLayout";
// D07: the chat editor's contract, the recorded replies (browser-safe) and the validators.
export {
  CHAT_ERROR_CODES,
  CHAT_LIMITS,
  chatErrorHttpStatus,
  ChatClientError,
  isChatErrorCode,
  type ChatDesignContext,
  type ChatErrorCode,
  type ChatHistoryMessage,
  type ChatOperation,
  type ChatOperationType,
  type ChatPartContext,
  type ChatRequest,
  type ChatResult,
  type ChatSendOptions,
  type Vec3,
} from "./chat/types";
export { OPERATION_TYPES, parseToolOperation, validateChatRequest, validateChatResult, validateOperation } from "./chat/validate";
export { RECORDED_REPLY_MS, RecordedChatClient, recordedReply, type RecordedChatClientOptions } from "./chat/recorded";
export {
  applyChatResult,
  buildChatRequest,
  chatContext,
  fitDesignContext,
  MAX_CHAT_DESIGN_BYTES,
  MAX_CHAT_REQUEST_BYTES,
  type AppliedReply,
  type MeshJobRequest,
} from "./chat/apply";
export { partsFromGlb } from "./chat/glb-parts";
// D08: versions — export (GLB, STL), download file names, saved versions back from the host.
export {
  downloadBytes,
  downloadFileName,
  EXPORT_TYPES,
  exportGlb,
  exportScene,
  exportStl,
  versionDetails,
  versionViewerModel,
  type ExportFormat,
  type ExportOptions,
  type SavedVersionDetails,
} from "./versions/export";
export { latestPerLabel, mergeSaved, readVersionDetails, savedId, savedVersion, versionLabel, type VersionDetails } from "./versions/saved";
export { useVersions, versionsStatusText, type Versions, type VersionsStatus, type VersionsTask } from "./versions/useVersions";
export { VersionActions, type VersionActionsProps } from "./layout/VersionActions";
export type { ChatAction, ChatMeshJob, ChatOutbox } from "./chat/reduce";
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
export { encodeGlb, GlbError, parseGlb, type GltfJson, type ParsedGlb } from "./mesh/glb";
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
