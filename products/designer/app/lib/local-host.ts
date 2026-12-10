// The standalone shell's DesignerHost (browser side). Storage goes through the shell's route
// handlers (app/api/models/...) to the local file store; the user is a fixed local one; the
// providers are placeholders until D06 (mesh) and D07 (chat).
import type { DesignerHost, ModelVersion } from "@iron/designer";
import type { DemoFlags } from "./server-config";

export const LOCAL_USER = { id: "local", name: "Local user" } as const;

const versionsUrl = (modelId: string) => `/api/models/${encodeURIComponent(modelId)}/versions`;

async function ok(response: Response): Promise<Response> {
  if (!response.ok) throw new Error(`Local store: ${response.status} ${await response.text()}`);
  return response;
}

export function createLocalHost(flags: DemoFlags, fetcher: typeof fetch = fetch): DesignerHost {
  const listVersions = async (modelId: string): Promise<ModelVersion[]> =>
    (await (await ok(await fetcher(versionsUrl(modelId)))).json()) as ModelVersion[];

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

    getMeshProvider: () => ({ name: flags.meshDemo ? "fake" : "meshy", demo: flags.meshDemo }),

    getChatClient: () => ({ name: flags.chatDemo ? "recorded" : "claude", demo: flags.chatDemo }),
  };
}
