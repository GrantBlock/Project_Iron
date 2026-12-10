// GET: the model's versions (JSON, oldest first). POST ?label=...: body is the GLB; saves it as a
// new version and returns it. Local file store only (lib/local-store.ts).
import { createLocalStore, MAX_GLB_BYTES, StoreError } from "../../../../../lib/local-store";

type Context = { params: Promise<{ modelId: string }> };

function fail(error: unknown): Response {
  if (error instanceof StoreError) return Response.json({ error: error.message }, { status: error.status });
  throw error;
}

export async function GET(_request: Request, { params }: Context): Promise<Response> {
  const { modelId } = await params;
  try {
    return Response.json(await createLocalStore().list(modelId));
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request, { params }: Context): Promise<Response> {
  const { modelId } = await params;
  const label = new URL(request.url).searchParams.get("label") ?? "";
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_GLB_BYTES) return Response.json({ error: "Model too large" }, { status: 413 });
  try {
    const glb = new Uint8Array(await request.arrayBuffer());
    return Response.json(await createLocalStore().save(modelId, label, glb), { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
