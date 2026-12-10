/**
 * The contract between the Designer feature and whatever hosts it.
 *
 * The package never signs in, stores files or charges a wallet itself. The host passes those
 * services in as a `DesignerHost`: the standalone shell (`products/designer/app`) gives local
 * versions; the website will give Vault, Clerk and the wallet. Keys never reach this object:
 * provider calls that need a key run on the host's server.
 */

import type { ChatRequest, ChatResult, ChatSendOptions } from "./chat/types";

/** The person using the Designer, as the host knows them. */
export interface DesignerUser {
  /** Stable id from the host (the shell uses "local"). */
  id: string;
  /** Name to show in the UI. */
  name: string;
}

/** One saved version of a model ("Original", "Alternative A", ...). */
export interface ModelVersion {
  /** Id of the version, unique within its model. */
  id: string;
  /** Id of the model (design) the version belongs to. */
  modelId: string;
  /** Label shown in the version strip, e.g. "Original" or "Alternative A". */
  label: string;
  /** When it was saved, ISO 8601. */
  createdAt: string;
}

/** What the Designer hands the host to save a new version. */
export interface SaveModelInput {
  modelId: string;
  label: string;
  /** The model as binary glTF (GLB). */
  glb: Uint8Array;
}

/** A version together with its GLB bytes, as loaded from the host. */
export interface LoadedModel {
  version: ModelVersion;
  glb: Uint8Array;
}

/** Where a mesh task is. Mirrors Meshy's PENDING / IN_PROGRESS / SUCCEEDED / FAILED / CANCELED. */
export type MeshTaskState = "pending" | "in_progress" | "succeeded" | "failed" | "canceled";

/** A mesh task's status, as `MeshProvider.status` reports it. */
export interface MeshTaskStatus {
  /** The task id from `generate` or `refine`. */
  id: string;
  state: MeshTaskState;
  /** 0 to 100; 100 once the task succeeded. */
  progress: number;
  /** Why the task failed or was canceled, when the provider says. */
  error?: string;
}

/** Input of `MeshProvider.generate`: a text prompt describing the part. */
export interface GenerateMeshInput {
  /** What to make, e.g. "a 2.4 m roller conveyor with a drive motor"; 1 to 600 characters (A). */
  prompt: string;
}

/** Input of `MeshProvider.refine`. */
export interface RefineMeshInput {
  /**
   * The task whose mesh to refine (a succeeded `generate` task). The chat editor keeps which task
   * made which version (A: D07), so a version is refined through its task id.
   */
  taskId: string;
  /** Optional guidance for the refine pass (Meshy: the texture prompt, A). */
  prompt?: string;
}

/**
 * Generates and refines meshes from text: Meshy on the server, the fake one in Demo mode, or (in
 * the browser) a client of the host's route handlers, which run one of those two. Every call is
 * async and none takes a key. Errors are `MeshProviderError`s.
 */
export interface MeshProvider {
  /** Short provider name, e.g. "fake" or "meshy". */
  readonly name: string;
  /** True when the provider is the fake one (no key, or still the placeholder). */
  readonly demo: boolean;
  /** Starts generating a mesh from text; returns the task id. */
  generate(input: GenerateMeshInput): Promise<string>;
  /** Starts refining the mesh of a succeeded task; returns the new task id. */
  refine(input: RefineMeshInput): Promise<string>;
  /** The task's state and progress. */
  status(taskId: string): Promise<MeshTaskStatus>;
  /** The finished task's model as binary glTF (GLB). Fails with `not_ready` before it succeeded. */
  downloadGlb(taskId: string): Promise<Uint8Array>;
}

/**
 * Talks to Claude for the chat editor (recorded replies in Demo mode): sends the design context,
 * the thread and the new message, and gets the reply text and the edit operations (Claude's tool
 * calls: generate_mesh, refine_mesh, transform, set_material, set_visibility, ask_user). Errors are
 * `ChatClientError`s. In the browser it is a client of the host's chat route, which runs Claude
 * (`AnthropicChatClient`) or the recorded replies (`RecordedChatClient`) on the server.
 */
export interface ChatClient {
  /** Short client name, e.g. "recorded" or "claude". */
  readonly name: string;
  /** True when replies are recorded ones (no key, or still the placeholder). */
  readonly demo: boolean;
  /** Sends one message with its context; resolves to the reply and its operations. */
  send(request: ChatRequest, options?: ChatSendOptions): Promise<ChatResult>;
}

/** Services the host gives the Designer. Every storage call is async; none takes a key. */
export interface DesignerHost {
  /** Saves `input` as a new version of its model and returns that version. */
  saveModel(input: SaveModelInput): Promise<ModelVersion>;
  /** Loads one version of a model, or its latest when `versionId` is left out; null if none. */
  loadModel(modelId: string, versionId?: string): Promise<LoadedModel | null>;
  /** Lists a model's versions, oldest first (the order of the version strip). */
  listVersions(modelId: string): Promise<ModelVersion[]>;
  /** The signed-in person, or null if nobody is signed in. */
  currentUser(): Promise<DesignerUser | null>;
  /** The mesh provider to use (fake in Demo mode). */
  getMeshProvider(): MeshProvider;
  /** The chat client to use (recorded replies in Demo mode). */
  getChatClient(): ChatClient;
}

/** True when either provider runs without a real key, so the UI shows the Demo mode note. */
export function isDemo(host: Pick<DesignerHost, "getMeshProvider" | "getChatClient">): boolean {
  return host.getMeshProvider().demo || host.getChatClient().demo;
}
