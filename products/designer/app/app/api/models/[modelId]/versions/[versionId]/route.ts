// GET: one version's GLB bytes from the local file store.
import { createLocalStore, GLB_TYPE, StoreError } from "../../../../../../lib/local-store";

type Context = { params: Promise<{ modelId: string; versionId: string }> };

const NOSNIFF = { "x-content-type-options": "nosniff" };

export async function GET(_request: Request, { params }: Context): Promise<Response> {
  const { modelId, versionId } = await params;
  try {
    const glb = await createLocalStore().read(modelId, versionId);
    return new Response(glb as Uint8Array<ArrayBuffer>, { headers: { "content-type": GLB_TYPE, ...NOSNIFF } });
  } catch (caught) {
    if (caught instanceof StoreError) return Response.json({ error: caught.message }, { status: caught.status, headers: NOSNIFF });
    throw caught;
  }
}
