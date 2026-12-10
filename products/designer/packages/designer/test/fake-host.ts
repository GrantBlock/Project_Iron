// A DesignerHost for component tests: nothing is stored and no request leaves the test.
import { RecordedChatClient } from "../src/chat/recorded";
import type { ChatClient, DesignerHost, MeshProvider } from "../src/host";

/** A mesh provider stub: only name and demo matter in component tests (D06 tests the real ones). */
export const meshStub = (demo: boolean): MeshProvider => ({
  name: demo ? "fake" : "meshy",
  demo,
  generate: async () => "task",
  refine: async () => "task",
  status: async (id) => ({ id, state: "pending", progress: 0 }),
  downloadGlb: async () => new Uint8Array(),
});

export interface FakeHostOptions {
  demo?: boolean;
  user?: string | null;
  /** The chat client (default: recorded replies, 700 ms). */
  chat?: ChatClient;
  /** The mesh provider (default: a stub that never finishes). */
  mesh?: MeshProvider;
}

export function fakeHost(options: FakeHostOptions = {}): DesignerHost {
  const demo = options.demo ?? true;
  const user = options.user === undefined ? "Test user" : options.user;
  // One object each per host, as real hosts do (hooks poll a stable provider).
  const mesh = options.mesh ?? meshStub(demo);
  const chat: ChatClient = options.chat ?? (demo ? new RecordedChatClient() : { name: "claude", demo: false, send: async () => ({ reply: "OK", operations: [] }) });
  return {
    saveModel: async (input) => ({ id: "v1", modelId: input.modelId, label: input.label, createdAt: "2026-12-10T00:00:00.000Z" }),
    loadModel: async () => null,
    listVersions: async () => [],
    currentUser: async () => (user === null ? null : { id: "u1", name: user }),
    getMeshProvider: () => mesh,
    getChatClient: () => chat,
  };
}
