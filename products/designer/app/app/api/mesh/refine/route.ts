// POST {taskId, prompt?} (application/json): refines a finished mesh task, answers 202 {taskId}
// with the new task's id. 409 while the source task has not finished.
import { meshProvider } from "../../../../lib/mesh";
import { jsonResponse, meshFail, readJson } from "../../../../lib/mesh-routes";

export async function POST(request: Request): Promise<Response> {
  try {
    const { taskId, prompt } = await readJson(request);
    // The provider checks the task id and the optional prompt (invalid_input -> 400).
    const refined = await meshProvider().refine({ taskId: taskId as string, prompt: prompt as string | undefined });
    return jsonResponse({ taskId: refined }, 202);
  } catch (caught) {
    return meshFail(caught);
  }
}
