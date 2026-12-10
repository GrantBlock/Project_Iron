// POST {design, history, text} (application/json, at most 16 KB): one chat message. Answers 200
// {reply, operations} from Claude, or from the recorded replies in Demo mode (lib/chat.ts);
// chat errors as {error, code} with their status (400, 422, 429, 502, 504). nosniff on every answer.
import { answerChat } from "@iron/designer/server";
import { chatClient } from "../../../lib/chat";
import { jsonResponse, meshFail, readJson } from "../../../lib/mesh-routes";

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readJson(request);
    const answer = await answerChat(body, chatClient(), { signal: request.signal });
    return jsonResponse(answer.body, answer.status);
  } catch (caught) {
    // Request errors (415, 413, 400) as JSON; anything else is rethrown (Next answers 500).
    return meshFail(caught);
  }
}
