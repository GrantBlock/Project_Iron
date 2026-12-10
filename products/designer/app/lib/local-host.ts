// The standalone shell's DesignerHost (browser side). Storage goes through the shell's route
// handlers (app/api/models/...) to the local file store; mesh jobs go through app/api/mesh/...,
// where the server runs the fake provider or Meshy (the key never reaches the browser); the user
// is a fixed local one; the chat client is a placeholder until D07.
import { MeshProviderError, type DesignerHost, type MeshErrorCode, type MeshProvider, type MeshTaskStatus, type ModelVersion } from "@iron/designer";
import type { DemoFlags } from "./server-config";

export const LOCAL_USER = { id: "local", name: "Local user" } as const;

const versionsUrl = (modelId: string) => `/api/models/${encodeURIComponent(modelId)}/versions`;
const taskUrl = (taskId: string) => `/api/mesh/tasks/${encodeURIComponent(taskId)}`;

async function ok(response: Response): Promise<Response> {
  if (!response.ok) throw new Error(`Local store: ${response.status} ${await response.text()}`);
  return response;
}

/** The route's answer, or a MeshProviderError with the server's message and code. */
async function meshOk(response: Response): Promise<Response> {
  if (response.ok) return response;
  let body: { error?: unknown; code?: unknown } = {};
  try {
    body = (await response.json()) as typeof body;
  } catch {
    // not JSON
  }
  const message = typeof body.error === "string" ? body.error : `Mesh request failed (${response.status})`;
  const code = (typeof body.code === "string" ? body.code : response.status === 404 ? "not_found" : "upstream") as MeshErrorCode;
  throw new MeshProviderError(message, code);
}

/** A MeshProvider that calls the shell's mesh route handlers. */
export function createLocalMeshProvider(flags: Pick<DemoFlags, "meshDemo">, fetcher: typeof fetch = fetch): MeshProvider {
  const post = async (url: string, body: unknown): Promise<string> => {
    const response = await meshOk(
      await fetcher(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    );
    return ((await response.json()) as { taskId: string }).taskId;
  };
  return {
    name: flags.meshDemo ? "fake" : "meshy",
    demo: flags.meshDemo,
    generate: ({ prompt }) => post("/api/mesh/generate", { prompt }),
    refine: ({ taskId, prompt }) => post("/api/mesh/refine", prompt === undefined ? { taskId } : { taskId, prompt }),
    status: async (taskId) => (await (await meshOk(await fetcher(taskUrl(taskId)))).json()) as MeshTaskStatus,
    downloadGlb: async (taskId) => new Uint8Array(await (await meshOk(await fetcher(`${taskUrl(taskId)}/glb`))).arrayBuffer()),
  };
}

export function createLocalHost(flags: DemoFlags, fetcher: typeof fetch = fetch): DesignerHost {
  const listVersions = async (modelId: string): Promise<ModelVersion[]> =>
    (await (await ok(await fetcher(versionsUrl(modelId)))).json()) as ModelVersion[];
  // One provider per host, so hooks that poll it (useMeshJob) see a stable object.
  const mesh = createLocalMeshProvider(flags, fetcher);

  return {
    async saveModel({ modelId, label, glb }) {
      const response = await fetcher(`${versionsUrl(modelId)}?label=${encodeURIComponent(label)}`, {
        method: "POST",
        headers: { "content-type": "model/gltf-binary" },
        body: glb as Uint8Array<ArrayBuffer>,
      });
      return (await (await ok(response)).json()) as ModelVersion;
    },

    async loadModel(modelId, versionId) {
      const versions = await listVersions(modelId);
      const version = versionId ? versions.find((v) => v.id === versionId) : versions.at(-1);
      if (!version) return null;
      const response = await ok(await fetcher(`${versionsUrl(modelId)}/${encodeURIComponent(version.id)}`));
      return { version, glb: new Uint8Array(await response.arrayBuffer()) };
    },

    listVersions,

    currentUser: async () => ({ ...LOCAL_USER }),

    getMeshProvider: () => mesh,

    getChatClient: () => ({ name: flags.chatDemo ? "recorded" : "claude", demo: flags.chatDemo }),
  };
}
