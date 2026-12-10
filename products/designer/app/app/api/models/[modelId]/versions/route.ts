// GET: the model's versions (JSON, oldest first). POST ?label=...: body is the GLB
// (Content-Type model/gltf-binary, at most MAX_GLB_BYTES, read as a stream); saves it as a new
// version and returns it. Local file store only (lib/local-store.ts).
import { createLocalStore, GLB_TYPE, MAX_GLB_BYTES, StoreError } from "../../../../../lib/local-store";
import { declaredLength, readBodyCapped } from "../../../../../lib/read-body";

type Context = { params: Promise<{ modelId: string }> };

const NOSNIFF = { "x-content-type-options": "nosniff" };

function error(message: string, status: number): Response {
  return Response.json({ error: message }, { status, headers: NOSNIFF });
}

function fail(caught: unknown): Response {
  if (caught instanceof StoreError) return error(caught.message, caught.status);
  throw caught;
}

export async function GET(_request: Request, { params }: Context): Promise<Response> {
  const { modelId } = await params;
  try {
    return Response.json(await createLocalStore().list(modelId), { headers: NOSNIFF });
  } catch (caught) {
    return fail(caught);
  }
}

export async function POST(request: Request, { params }: Context): Promise<Response> {
  const { modelId } = await params;
  // Only model/gltf-binary: a cross-site form or no-cors fetch cannot send that type without a
  // preflight, which this shell does not answer.
  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== GLB_TYPE) return error(`Content-Type must be ${GLB_TYPE}`, 415);
  const declared = declaredLength(request.headers.get("content-length"));
  if (declared !== null && declared > MAX_GLB_BYTES) return error("Model too large", 413);
  const glb = await readBodyCapped(request.body, MAX_GLB_BYTES);
  if (glb === null) return error("Model too large", 413);
  const label = new URL(request.url).searchParams.get("label") ?? "";
  try {
    return Response.json(await createLocalStore().save(modelId, label, glb), { status: 201, headers: NOSNIFF });
  } catch (caught) {
    return fail(caught);
  }
}
