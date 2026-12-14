// Server side of the chat editor: picks the chat client from the server's environment and answers
// one chat request for a host's route handler (server only: it reads the key).
// ANTHROPIC_API_KEY missing, blank or still the "[Anthropic API key]" placeholder -> recorded
// replies (Demo mode, no network); a real key -> Claude.
import type { ChatClient } from "../host";
import { isPlaceholderKey } from "../keys";
import type { ProviderEnv } from "../mesh/select";
import { AnthropicChatClient, type AnthropicChatClientOptions } from "./anthropic";
import { RecordedChatClient, type RecordedChatClientOptions } from "./recorded";
import { chatErrorHttpStatus, ChatClientError, type ChatResult } from "./types";
import { validateChatRequest, validateChatResult } from "./validate";

export interface SelectChatClientOptions {
  /** Options of the recorded replies (delay). */
  recorded?: RecordedChatClientOptions;
  /** Options of the Claude client other than the key (mock SDK client, model, timeouts). */
  anthropic?: Omit<AnthropicChatClientOptions, "apiKey">;
}

/** Recorded replies without a real ANTHROPIC_API_KEY, else Claude with that key. */
export function selectChatClient(env: ProviderEnv, options: SelectChatClientOptions = {}): ChatClient {
  const key = env.ANTHROPIC_API_KEY;
  if (isPlaceholderKey(key)) return new RecordedChatClient(options.recorded);
  return new AnthropicChatClient({ ...options.anthropic, apiKey: (key as string).trim() });
}

/** A route's answer: HTTP status and JSON body. */
export interface ChatAnswer {
  status: number;
  body: ChatResult | { error: string; code: string };
}

/**
 * Answers one chat request body (already parsed JSON): checks it, sends it to `client`, checks the
 * result. Chat errors become `{error, code}` with their HTTP status; anything else is rethrown.
 */
export async function answerChat(body: unknown, client: ChatClient, options: { signal?: AbortSignal } = {}): Promise<ChatAnswer> {
  try {
    const request = validateChatRequest(body);
    const result = validateChatResult(await client.send(request, options));
    return { status: 200, body: result };
  } catch (caught) {
    if (caught instanceof ChatClientError) return { status: chatErrorHttpStatus(caught.code), body: { error: caught.message, code: caught.code } };
    throw caught;
  }
}
