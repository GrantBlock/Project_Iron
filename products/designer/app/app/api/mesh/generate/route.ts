// POST {prompt} (application/json): starts a mesh task from text and answers 202 {taskId}.
// The provider is the fake one in Demo mode, Meshy with a real MESHY_API_KEY (lib/mesh.ts).
import { meshProvider } from "../../../../lib/mesh";
import { jsonResponse, meshFail, readJson } from "../../../../lib/mesh-routes";

export async function POST(request: Request): Promise<Response> {
  try {
    const { prompt } = await readJson(request);
    // The provider checks the prompt (1 to 600 characters) and answers invalid_input -> 400.
    const taskId = await meshProvider().generate({ prompt: prompt as string });
    return jsonResponse({ taskId }, 202);
  } catch (caught) {
    return meshFail(caught);
  }
}
