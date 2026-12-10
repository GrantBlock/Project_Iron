// The chat editor on Claude (server only: it holds ANTHROPIC_API_KEY). One Messages API call per
// chat message, with the six tools of RUN.md; the tool_use blocks of the answer become the edit
// operations (checked by validate.ts), the text blocks the reply. The tools are not run on the
// server and no tool results go back: the Designer applies the operations in the browser.
//
// Never import this into client code. The key is never logged, and no error message carries it
// or any upstream text: errors are fixed messages per kind, passed through redactSecrets anyway.
import Anthropic from "@anthropic-ai/sdk";
import type { ChatClient } from "../host";
import { isPlaceholderKey } from "../keys";
import { redactSecrets } from "../mesh/meshy";
import { CHAT_SYSTEM_PROMPT, CHAT_TOOLS, designPrompt } from "./tools";
import { CHAT_LIMITS, ChatClientError, type ChatErrorCode, type ChatOperation, type ChatRequest, type ChatResult, type ChatSendOptions } from "./types";
import { parseToolOperation, validateChatRequest } from "./validate";

/** The model of every chat call (RUN.md: Opus 5.5 is the standard, Grant 2026-12-09). */
export const CHAT_MODEL = "claude-opus-5-5";
/** Output cap of one reply (a short text and a few tool calls; thinking counts towards it). */
export const CHAT_MAX_TOKENS = 16_000;
/** Server-side fallback when the model declines for policy reasons (opt-in beta). */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;

/** The one SDK call this client makes; tests pass a mock, the default is the real SDK client. */
export interface AnthropicMessagesClient {
  beta: { messages: { create(body: CreateParams, options?: { signal?: AbortSignal; timeout?: number }): PromiseLike<unknown> } };
}

export interface AnthropicChatClientOptions {
  /** ANTHROPIC_API_KEY from the server's environment. */
  apiKey: string;
  /** The SDK client (default: a new `Anthropic` with this key, timeout and retries). Tests pass a mock. */
  client?: AnthropicMessagesClient;
  /** Model id (default claude-opus-5-5). */
  model?: string;
  /** Timeout of each attempt in ms (default 60 s, A). */
  timeoutMs?: number;
  /** Retries the SDK makes on connection errors, 408, 409, 429 and 5xx (default 1, A). */
  maxRetries?: number;
  /** Effort (default "medium", A: Opus 5.5's own default, set explicitly). */
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
}

/** Claude as the chat editor's ChatClient. */
export class AnthropicChatClient implements ChatClient {
  readonly name = "claude";
  readonly demo = false;
  readonly #key: string;
  readonly #client: AnthropicMessagesClient;
  readonly #model: string;
  readonly #timeoutMs: number;
  readonly #effort: NonNullable<AnthropicChatClientOptions["effort"]>;

  constructor({ apiKey, client, model = CHAT_MODEL, timeoutMs = 60_000, maxRetries = 1, effort = "medium" }: AnthropicChatClientOptions) {
    if (isPlaceholderKey(apiKey)) throw new ChatClientError("AnthropicChatClient needs a real ANTHROPIC_API_KEY", "unauthorized");
    this.#key = apiKey;
    this.#model = model;
    this.#timeoutMs = timeoutMs;
    this.#effort = effort;
    // An explicit key, so the SDK never falls back to another credential on this machine.
    this.#client = client ?? new Anthropic({ apiKey, timeout: timeoutMs, maxRetries });
  }

  /** The Messages API body for `request` (exported for tests through `buildChatParams`). */
  params(request: ChatRequest): CreateParams {
    return buildChatParams(request, this.#model, this.#effort);
  }

  async send(request: ChatRequest, { signal }: ChatSendOptions = {}): Promise<ChatResult> {
    const checked = validateChatRequest(request);
    let response: unknown;
    try {
      response = await this.#client.beta.messages.create(this.params(checked), { signal, timeout: this.#timeoutMs });
    } catch (caught) {
      throw this.#error(caught);
    }
    return parseClaudeResponse(response);
  }

  /** A ChatClientError for an SDK error: a fixed message per kind, never the key or upstream text. */
  #error(caught: unknown): ChatClientError {
    const [code, message] = classify(caught);
    return new ChatClientError(redactSecrets(message, this.#key), code);
  }
}

function classify(caught: unknown): [ChatErrorCode, string] {
  if (caught instanceof ChatClientError) return [caught.code, caught.message];
  if (caught instanceof Anthropic.APIUserAbortError) return ["network", "Claude: the request was canceled"];
  if (caught instanceof Anthropic.APIConnectionTimeoutError) return ["timeout", "Claude did not answer in time"];
  if (caught instanceof Anthropic.APIConnectionError) return ["network", "Claude: could not reach the API"];
  if (caught instanceof Anthropic.APIError) {
    const status = caught.status ?? 0;
    if (status === 401 || status === 403) return ["unauthorized", `Claude rejected the server's API key (${status})`];
    if (status === 429) return ["rate_limited", "Claude: too many requests, try again shortly (429)"];
    if (status === 408 || status === 504) return ["timeout", `Claude did not answer in time (${status})`];
    if (status === 400 || status === 413) return ["upstream", `Claude rejected the request (${status})`];
    return ["upstream", `Claude failed (${status || "no status"})`];
  }
  return ["upstream", "Claude: unexpected error"];
}

/**
 * Thread messages for the API: consecutive messages of one role merged, the thread starting with
 * a user message, and the new message last.
 */
function apiMessages(request: ChatRequest): Anthropic.Beta.Messages.BetaMessageParam[] {
  const out: { role: "user" | "assistant"; content: string }[] = [];
  for (const m of [...request.history, { role: "user" as const, text: request.text }]) {
    if (out.length === 0 && m.role !== "user") continue;
    const last = out.at(-1);
    if (last && last.role === m.role) last.content = `${last.content}\n\n${m.text}`;
    else out.push({ role: m.role, content: m.text });
  }
  return out;
}

/** The Messages API body: tools, the cached instructions, the design context and the thread. */
export function buildChatParams(request: ChatRequest, model = CHAT_MODEL, effort: AnthropicChatClientOptions["effort"] = "medium"): CreateParams {
  return {
    model,
    max_tokens: CHAT_MAX_TOKENS,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    output_config: { effort },
    system: [
      { type: "text", text: CHAT_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
      { type: "text", text: designPrompt(request.design) },
    ],
    tools: CHAT_TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema })),
    tool_choice: { type: "auto" },
    messages: apiMessages(request),
  };
}

/**
 * The reply and operations from a Messages API response: text blocks joined, every tool_use
 * block checked and turned into an operation. Refusals, cut-off answers, unknown tools and
 * invalid inputs are ChatClientErrors.
 */
export function parseClaudeResponse(response: unknown): ChatResult {
  const r = response as { stop_reason?: unknown; content?: unknown } | null;
  if (!r || typeof r !== "object" || !Array.isArray(r.content)) throw new ChatClientError("Claude answered something unexpected", "invalid_reply");
  if (r.stop_reason === "refusal") throw new ChatClientError("Claude declined this request. Try describing the change differently.", "refused");
  if (r.stop_reason === "max_tokens") throw new ChatClientError("Claude's answer was cut off. Try a shorter request.", "invalid_reply");
  const texts: string[] = [];
  const operations: ChatOperation[] = [];
  for (const block of r.content as { type?: unknown; text?: unknown; name?: unknown; input?: unknown }[]) {
    if (block?.type === "text" && typeof block.text === "string") texts.push(block.text);
    else if (block?.type === "tool_use") operations.push(parseToolOperation(String(block.name), block.input));
  }
  if (operations.length > CHAT_LIMITS.operations) throw new ChatClientError(`Claude asked for more than ${CHAT_LIMITS.operations} edits`, "invalid_reply");
  const reply = texts.join("\n\n").trim().slice(0, CHAT_LIMITS.reply);
  if (!reply && !operations.length) throw new ChatClientError("Claude answered with nothing", "invalid_reply");
  return { reply, operations };
}
