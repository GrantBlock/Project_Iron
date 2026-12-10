// GET: one version's GLB bytes from the local file store.
import { createLocalStore, StoreError } from "../../../../../../lib/local-store";

type Context = { params: Promise<{ modelId: string; versionId: string }> };

export async function GET(_request: Request, { params }: Context): Promise<Response> {
  const { modelId, versionId } = await params;
  try {
    const glb = await createLocalStore().read(modelId, versionId);
    return new Response(glb as Uint8Array<ArrayBuffer>, { headers: { "content-type": "model/gltf-binary" } });
  } catch (error) {
    if (error instanceof StoreError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
