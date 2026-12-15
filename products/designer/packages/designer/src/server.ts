// Server-side entry of @iron/designer ("@iron/designer/server"): helpers for the host's route
// handlers. Import it from server code only; nothing here renders UI. The mesh providers live here
// because MeshyProvider holds the key; the Claude chat client (D07) for the same reason.
export { isPlaceholderKey } from "./keys";
export {
  AnthropicChatClient,
  buildChatParams,
  CHAT_MAX_TOKENS,
  CHAT_MODEL,
  parseClaudeResponse,
  type AnthropicChatClientOptions,
  type AnthropicMessagesClient,
} from "./chat/anthropic";
export { answerChat, selectChatClient, type ChatAnswer, type SelectChatClientOptions } from "./chat/server";
export { RecordedChatClient, recordedReply } from "./chat/recorded";
export { CHAT_SYSTEM_PROMPT, CHAT_TOOLS } from "./chat/tools";
export { chatErrorHttpStatus, ChatClientError, type ChatErrorCode, type ChatRequest, type ChatResult } from "./chat/types";
export { validateChatRequest, validateChatResult } from "./chat/validate";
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
export type { ChatClient, GenerateMeshInput, MeshProvider, MeshTaskState, MeshTaskStatus, RefineMeshInput } from "./host";
