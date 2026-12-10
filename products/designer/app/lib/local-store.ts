// Local file store of the standalone shell (server only). Each model is a folder under the data
// directory with one GLB per version and an index.json of its versions, oldest first.
// The website replaces this with Vault; the package only sees it through DesignerHost.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ModelVersion } from "@iron/designer";

/** Largest GLB the local store accepts (A: 50 MB). */
export const MAX_GLB_BYTES = 50 * 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_LABEL = 80;

export class StoreError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 413,
  ) {
    super(message);
  }
}

/** The data folder: DESIGNER_DATA_DIR, else app/.data (gitignored). */
export function dataDir(): string {
  return process.env.DESIGNER_DATA_DIR || path.join(process.cwd(), ".data");
}

function checkId(kind: string, id: string): string {
  if (!ID.test(id)) throw new StoreError(`Invalid ${kind} id`, 400);
  return id;
}

export interface LocalStore {
  save(modelId: string, label: string, glb: Uint8Array): Promise<ModelVersion>;
  list(modelId: string): Promise<ModelVersion[]>;
  read(modelId: string, versionId: string): Promise<Uint8Array>;
}

export function createLocalStore(root: string = dataDir()): LocalStore {
  const modelDir = (modelId: string) => path.join(root, "models", checkId("model", modelId));
  const indexFile = (modelId: string) => path.join(modelDir(modelId), "index.json");

  async function list(modelId: string): Promise<ModelVersion[]> {
    try {
      return JSON.parse(await readFile(indexFile(modelId), "utf8")) as ModelVersion[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  return {
    list,

    async save(modelId, label, glb) {
      const name = label.trim();
      if (name === "" || name.length > MAX_LABEL) throw new StoreError("Label must be 1 to 80 characters", 400);
      if (glb.byteLength === 0) throw new StoreError("Empty model", 400);
      if (glb.byteLength > MAX_GLB_BYTES) throw new StoreError("Model too large", 413);
      const versions = await list(modelId);
      const version: ModelVersion = {
        id: `v${versions.length + 1}`,
        modelId,
        label: name,
        createdAt: new Date().toISOString(),
      };
      await mkdir(modelDir(modelId), { recursive: true });
      await writeFile(path.join(modelDir(modelId), `${version.id}.glb`), glb);
      const tmp = `${indexFile(modelId)}.tmp`;
      await writeFile(tmp, JSON.stringify([...versions, version], null, 2));
      await rename(tmp, indexFile(modelId));
      return version;
    },

    async read(modelId, versionId) {
      checkId("version", versionId);
      const versions = await list(modelId);
      if (!versions.some((v) => v.id === versionId)) throw new StoreError("No such version", 404);
      return new Uint8Array(await readFile(path.join(modelDir(modelId), `${versionId}.glb`)));
    },
  };
}
