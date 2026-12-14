// Local file store of the standalone shell (server only). Each model is a folder under the data
// directory with one GLB per version and an index.json of its versions, oldest first.
// The website replaces this with Vault; the package only sees it through DesignerHost.
import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ModelVersion } from "@iron/designer";

/** Largest GLB the local store accepts (A: 50 MB). */
export const MAX_GLB_BYTES = 50 * 1024 * 1024;
/** Media type of binary glTF; the only body the save endpoint accepts. */
export const GLB_TYPE = "model/gltf-binary";
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const VERSION_ID = /^v(\d+)$/;
const MAX_LABEL = 80;
/** Every GLB starts with the ASCII magic "glTF". */
const GLB_MAGIC = [0x67, 0x6c, 0x54, 0x46];

export class StoreError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 413 | 415,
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

export function isGlb(bytes: Uint8Array): boolean {
  return bytes.byteLength >= GLB_MAGIC.length && GLB_MAGIC.every((byte, i) => bytes[i] === byte);
}

// Saves to one model run one at a time (per model folder, across store instances in this
// process), so two saves never get the same version id or race on index.json.
const locks = new Map<string, Promise<void>>();

function serialize<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const run = previous.then(task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  locks.set(key, tail);
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key);
  });
  return run;
}

export interface LocalStore {
  save(modelId: string, label: string, glb: Uint8Array): Promise<ModelVersion>;
  list(modelId: string): Promise<ModelVersion[]>;
  read(modelId: string, versionId: string): Promise<Uint8Array>;
}

export function createLocalStore(root: string = dataDir()): LocalStore {
  const modelDir = (modelId: string) => path.join(path.resolve(root), "models", checkId("model", modelId));
  const indexFile = (modelId: string) => path.join(modelDir(modelId), "index.json");

  async function list(modelId: string): Promise<ModelVersion[]> {
    try {
      return JSON.parse(await readFile(indexFile(modelId), "utf8")) as ModelVersion[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  /** Writes the GLB under the next free version id ("wx": never overwrites a file). */
  async function writeNewGlb(dir: string, versions: ModelVersion[], glb: Uint8Array): Promise<string> {
    let next = Math.max(0, ...versions.map((v) => Number(VERSION_ID.exec(v.id)?.[1] ?? 0))) + 1;
    for (;;) {
      const id = `v${next}`;
      try {
        await writeFile(path.join(dir, `${id}.glb`), glb, { flag: "wx" });
        return id;
      } catch (error) {
        // A GLB left by a save that stopped before its index update: skip that id.
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        next += 1;
      }
    }
  }

  return {
    list,

    async save(modelId, label, glb) {
      const name = label.trim();
      const dir = modelDir(modelId);
      if (name === "" || name.length > MAX_LABEL) throw new StoreError("Label must be 1 to 80 characters", 400);
      if (glb.byteLength === 0) throw new StoreError("Empty model", 400);
      if (glb.byteLength > MAX_GLB_BYTES) throw new StoreError("Model too large", 413);
      if (!isGlb(glb)) throw new StoreError("Not a GLB file", 400);
      return serialize(dir, async () => {
        const versions = await list(modelId);
        await mkdir(dir, { recursive: true });
        const id = await writeNewGlb(dir, versions, glb);
        const version: ModelVersion = { id, modelId, label: name, createdAt: new Date().toISOString() };
        const tmp = `${indexFile(modelId)}.${process.pid}.${randomUUID()}.tmp`;
        try {
          await writeFile(tmp, JSON.stringify([...versions, version], null, 2), { flag: "wx" });
          await rename(tmp, indexFile(modelId));
        } catch (error) {
          await rm(tmp, { force: true });
          throw error;
        }
        return version;
      });
    },

    async read(modelId, versionId) {
      checkId("version", versionId);
      const versions = await list(modelId);
      if (!versions.some((v) => v.id === versionId)) throw new StoreError("No such version", 404);
      return new Uint8Array(await readFile(path.join(modelDir(modelId), `${versionId}.glb`)));
    },
  };
}
