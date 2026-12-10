// A DesignerHost for component tests: nothing is stored and no request leaves the test.
import type { DesignerHost, MeshProvider } from "../src/host";

/** A mesh provider stub: only name and demo matter in component tests (D06 tests the real ones). */
export const meshStub = (demo: boolean): MeshProvider => ({
  name: demo ? "fake" : "meshy",
  demo,
  generate: async () => "task",
  refine: async () => "task",
  status: async (id) => ({ id, state: "pending", progress: 0 }),
  downloadGlb: async () => new Uint8Array(),
});

export function fakeHost(options: { demo?: boolean; user?: string | null } = {}): DesignerHost {
  const demo = options.demo ?? true;
  const user = options.user === undefined ? "Test user" : options.user;
  return {
    saveModel: async (input) => ({ id: "v1", modelId: input.modelId, label: input.label, createdAt: "2026-12-10T00:00:00.000Z" }),
    loadModel: async () => null,
    listVersions: async () => [],
    currentUser: async () => (user === null ? null : { id: "u1", name: user }),
    getMeshProvider: () => meshStub(demo),
    getChatClient: () => ({ name: demo ? "recorded" : "claude", demo }),
  };
}
