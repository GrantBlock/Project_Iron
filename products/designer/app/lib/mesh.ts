// Server-only: the shell's mesh provider and the local disk copy of finished meshes.
// The provider comes from the package's selectMeshProvider: the fake one while MESHY_API_KEY is
// missing or the placeholder (Demo mode), Meshy with a real key. The key stays in this process.
// Finished GLBs are kept under <data dir>/mesh/<task id>.glb (A: local disk; R2 later), so a GLB
// is downloaded from the provider once and survives the provider's expiring URLs.
import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { checkTaskId, GlbError, MeshProviderError, parseGlb, selectMeshProvider, type MeshProvider } from "@iron/designer/server";
import { dataDir } from "./local-store";

// One provider per server process, kept on globalThis so every route handler (and dev reloads)
// shares the fake provider's tasks.
const PROVIDER = Symbol.for("iron.designer.app.meshProvider");
type Holder = { [PROVIDER]?: MeshProvider };

/** DESIGNER_FAKE_MESH_DELAY_MS (a whole number of ms), else the fake's default 1.5 s. */
function fakeDelay(env: Record<string, string | undefined>): number | undefined {
  const raw = env.DESIGNER_FAKE_MESH_DELAY_MS?.trim();
  return raw && /^\d{1,6}$/.test(raw) ? Number(raw) : undefined;
}

export function meshProvider(): MeshProvider {
  const holder = globalThis as Holder;
  holder[PROVIDER] ??= selectMeshProvider(process.env, { fake: { delayMs: fakeDelay(process.env) } });
  return holder[PROVIDER];
}

/** Drops the provider so the next call reads the environment again (tests). */
export function resetMeshProvider(): void {
  delete (globalThis as Holder)[PROVIDER];
}

const meshFile = (taskId: string) => path.join(path.resolve(dataDir()), "mesh", `${checkTaskId(taskId)}.glb`);

/** The kept GLB of a finished task, or null when it is not on disk yet. */
export async function readKeptGlb(taskId: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(meshFile(taskId)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Keeps a finished task's GLB on disk (written to a temporary file, then renamed into place). */
export async function keepGlb(taskId: string, glb: Uint8Array): Promise<void> {
  const file = meshFile(taskId);
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, glb, { flag: "wx" });
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
}

// Downloads in flight, per task id: concurrent requests for one task share one download.
const IN_FLIGHT = Symbol.for("iron.designer.app.meshDownloads");
type Flights = { [IN_FLIGHT]?: Map<string, Promise<Uint8Array>> };
const flights = () => ((globalThis as Flights)[IN_FLIGHT] ??= new Map());

/** Downloads the GLB, checks it is a whole GLB 2.0 file, then keeps it on disk. */
async function downloadAndKeep(taskId: string, provider: MeshProvider): Promise<Uint8Array> {
  const glb = await provider.downloadGlb(taskId);
  try {
    parseGlb(glb);
  } catch (caught) {
    if (caught instanceof GlbError) throw new MeshProviderError("The provider's model is not a valid GLB file", "upstream");
    throw caught;
  }
  await keepGlb(taskId, glb);
  return glb;
}

/** The finished task's GLB: from disk when kept, else from the provider (then kept). */
export async function taskGlb(taskId: string, provider: MeshProvider = meshProvider()): Promise<Uint8Array> {
  const id = checkTaskId(taskId);
  const kept = await readKeptGlb(id);
  if (kept) return kept;
  const running = flights().get(id);
  if (running) return (await running).slice();
  const download = downloadAndKeep(id, provider).finally(() => flights().delete(id));
  flights().set(id, download);
  return (await download).slice();
}
