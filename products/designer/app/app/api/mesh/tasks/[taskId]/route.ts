// GET: a mesh task's status {id, state, progress, error?}. 400 for a malformed id, 404 unknown.
import { checkTaskId } from "@iron/designer/server";
import { meshProvider } from "../../../../../lib/mesh";
import { jsonResponse, meshFail } from "../../../../../lib/mesh-routes";

type Context = { params: Promise<{ taskId: string }> };

export async function GET(_request: Request, { params }: Context): Promise<Response> {
  try {
    const taskId = checkTaskId((await params).taskId);
    return jsonResponse(await meshProvider().status(taskId));
  } catch (caught) {
    return meshFail(caught);
  }
}
