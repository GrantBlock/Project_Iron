// GET: a finished mesh task's GLB (model/gltf-binary). Kept on local disk after the first
// download (lib/mesh.ts). 409 while the task is still running, 404 for an unknown task.
import { checkTaskId } from "@iron/designer/server";
import { GLB_TYPE } from "../../../../../../lib/local-store";
import { taskGlb } from "../../../../../../lib/mesh";
import { meshFail, NOSNIFF } from "../../../../../../lib/mesh-routes";

type Context = { params: Promise<{ taskId: string }> };

export async function GET(_request: Request, { params }: Context): Promise<Response> {
  try {
    const taskId = checkTaskId((await params).taskId);
    const glb = await taskGlb(taskId);
    return new Response(glb as Uint8Array<ArrayBuffer>, {
      headers: { "content-type": GLB_TYPE, "cache-control": "no-store", ...NOSNIFF },
    });
  } catch (caught) {
    return meshFail(caught);
  }
}
