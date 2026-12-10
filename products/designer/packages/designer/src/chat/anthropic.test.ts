// @vitest-environment node
// The SDK refuses to run in a browser-like environment (jsdom): these tests run in Node, as the server does.
import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { blockedCalls } from "../../test/no-network";
import { demoDesign } from "../demo/frame";
import { AnthropicChatClient, buildChatParams, CHAT_MODEL, parseClaudeResponse, type AnthropicMessagesClient } from "./anthropic";
import { buildChatRequest, chatContext } from "./apply";
import { answerChat, selectChatClient } from "./server";
import { CHAT_SYSTEM_PROMPT, CHAT_TOOLS } from "./tools";
import { ChatClientError } from "./types";

const KEY = "sk-ant-api03-test-not-a-real-key-0123456789abcdef";
const design = demoDesign();
const request = (text = "Make it 200 mm wider", selected: string | null = "Gearbox") => buildChatRequest(chatContext(design, design.versions[0], selected, []), design.messages, text);

function mockClient(answer: unknown | (() => unknown)) {
  const create = vi.fn(async () => (typeof answer === "function" ? (answer as () => unknown)() : answer));
  const client: AnthropicMessagesClient = { messages: { create } };
  return { client, create };
}

const message = (content: unknown[], stop_reason = "tool_use") => ({ id: "msg_1", type: "message", role: "assistant", model: CHAT_MODEL, content, stop_reason });

describe("AnthropicChatClient", () => {
  it("sends one Messages API call: Opus 5.5, the six tools, the system prompt with the design, the thread", async () => {
    const { client, create } = mockClient(message([{ type: "text", text: "Made it wider." }]));
    const chat = new AnthropicChatClient({ apiKey: KEY, client });
    expect(chat).toMatchObject({ name: "claude", demo: false });
    await chat.send(request());
    expect(create).toHaveBeenCalledTimes(1);
    const [body, options] = create.mock.calls[0] as unknown as [ReturnType<typeof buildChatParams>, { timeout: number; signal?: AbortSignal }];
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.max_tokens).toBe(16_000);
    expect(body).toMatchObject({ output_config: { effort: "medium" }, tool_choice: { type: "auto" } });
    // No server-side refusal fallback (Draft, not approved): RUN.md sets Opus 5.5.
    expect(body).not.toHaveProperty("fallbacks");
    expect(body).not.toHaveProperty("betas");
    expect(body).not.toHaveProperty("thinking"); // Opus 5.5 always thinks (adaptive); disabling it is a 400
    expect(body.tools!.map((t) => (t as { name: string }).name)).toEqual(["generate_mesh", "refine_mesh", "transform", "set_material", "set_visibility", "ask_user"]);
    for (const t of body.tools as unknown as { input_schema: { type: string; additionalProperties: boolean } }[]) expect(t.input_schema).toMatchObject({ type: "object", additionalProperties: false });
    const system = body.system as { text: string; cache_control?: unknown }[];
    expect(system[0]).toEqual({ type: "text", text: CHAT_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } });
    expect(system[1].text).toContain('"selected":"Gearbox"');
    expect(system[1].text).toContain('"size":[2925,985,885]');
    expect(body.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    expect(body.messages.at(-1)).toEqual({ role: "user", content: "Make it 200 mm wider" });
    expect(options.timeout).toBe(60_000);
    expect(JSON.stringify(body)).not.toContain(KEY);
  });

  it("merges consecutive messages of one role and starts the thread with the user", () => {
    const r = { ...request("Next"), history: [{ role: "assistant" as const, text: "Hi" }, { role: "user" as const, text: "A" }, { role: "user" as const, text: "B" }, { role: "assistant" as const, text: "C" }, { role: "assistant" as const, text: "D" }] };
    expect(buildChatParams(r).messages).toEqual([
      { role: "user", content: "A\n\nB" },
      { role: "assistant", content: "C\n\nD" },
      { role: "user", content: "Next" },
    ]);
  });

  it("turns tool_use blocks into operations and text blocks into the reply", async () => {
    const { client } = mockClient(
      message([
        { type: "thinking", thinking: "", signature: "x" },
        { type: "text", text: "Wider and in steel." },
        { type: "tool_use", id: "t1", name: "transform", input: { scale_xyz_mm: [2925, 1185, 885] } },
        { type: "tool_use", id: "t2", name: "set_material", input: { part: "Frame", material: "Steel" } },
        { type: "tool_use", id: "t3", name: "generate_mesh", input: { prompt: "a gearbox guard" } },
        { type: "some_future_block", data: 1 }, // unknown block types are ignored
      ]),
    );
    const result = await new AnthropicChatClient({ apiKey: KEY, client }).send(request());
    expect(result).toEqual({
      reply: "Wider and in steel.",
      operations: [
        { type: "transform", scale_xyz_mm: [2925, 1185, 885] },
        { type: "set_material", part: "Frame", material: "Steel" },
        { type: "generate_mesh", prompt: "a gearbox guard" },
      ],
    });
  });

  it("refuses an unknown tool or an invalid tool input", async () => {
    for (const block of [
      { type: "tool_use", id: "t", name: "delete_everything", input: {} },
      { type: "tool_use", id: "t", name: "transform", input: { scale_xyz_mm: [1, -1, 1] } },
      { type: "tool_use", id: "t", name: "set_visibility", input: { part: "Frame" } },
    ]) {
      const { client } = mockClient(message([block]));
      await expect(new AnthropicChatClient({ apiKey: KEY, client }).send(request())).rejects.toMatchObject({ code: "invalid_reply" });
    }
  });

  it("refusals, cut-off and empty answers are errors", () => {
    expect(() => parseClaudeResponse(message([], "refusal"))).toThrow(expect.objectContaining({ code: "refused" }));
    expect(() => parseClaudeResponse(message([{ type: "text", text: "x" }], "max_tokens"))).toThrow(expect.objectContaining({ code: "invalid_reply" }));
    expect(() => parseClaudeResponse(message([], "end_turn"))).toThrow(expect.objectContaining({ code: "invalid_reply" }));
    expect(() => parseClaudeResponse({ nope: true })).toThrow(ChatClientError);
  });

  it("maps SDK errors to chat errors with fixed messages and never the key", async () => {
    const headers = new Headers();
    const cases: [unknown, string][] = [
      [new Anthropic.AuthenticationError(401, { error: { message: `invalid x-api-key ${KEY}` } }, `401 invalid x-api-key ${KEY}`, headers), "unauthorized"],
      [new Anthropic.PermissionDeniedError(403, {}, "403", headers), "unauthorized"],
      [new Anthropic.RateLimitError(429, {}, `429 ${KEY}`, headers), "rate_limited"],
      [new Anthropic.InternalServerError(529, {}, "overloaded", headers), "upstream"],
      [new Anthropic.BadRequestError(400, {}, `bad ${KEY}`, headers), "upstream"],
      [new Anthropic.APIConnectionTimeoutError(), "timeout"],
      [new Anthropic.APIConnectionError({ message: `connect ECONNREFUSED ${KEY}` }), "network"],
      [new Anthropic.APIUserAbortError(), "network"],
      [new TypeError(`boom ${KEY}`), "upstream"],
    ];
    for (const [error, code] of cases) {
      const { client } = mockClient(() => {
        throw error;
      });
      const caught = await new AnthropicChatClient({ apiKey: KEY, client }).send(request()).catch((e: unknown) => e);
      expect(caught).toBeInstanceOf(ChatClientError);
      expect((caught as ChatClientError).code).toBe(code);
      expect((caught as Error).message).not.toContain(KEY);
      expect((caught as Error).message).not.toContain("sk-ant-");
      expect(String((caught as Error).stack)).not.toContain(KEY);
    }
  });

  it("checks the request before calling Claude", async () => {
    const { client, create } = mockClient(message([{ type: "text", text: "x" }]));
    await expect(new AnthropicChatClient({ apiKey: KEY, client }).send({ ...request(), text: "" })).rejects.toMatchObject({ code: "invalid_input" });
    expect(create).not.toHaveBeenCalled();
  });

  it("needs a real key; the real SDK client is used with the timeout and no network in tests", async () => {
    expect(() => new AnthropicChatClient({ apiKey: "[Anthropic API key]" })).toThrow(ChatClientError);
    const chat = new AnthropicChatClient({ apiKey: KEY, maxRetries: 0, timeoutMs: 2000 });
    // The test setup's fetch fails every call: a network error, only api.anthropic.com tried, no key in the message.
    const caught = (await chat.send(request()).catch((e: unknown) => e)) as ChatClientError;
    expect(caught.code).toBe("network");
    expect(caught.message).not.toContain(KEY);
    expect(blockedCalls.map((u) => new URL(u).host)).toEqual(["api.anthropic.com"]);
  });

  it("tool schemas match the validators' rules", () => {
    const transform = CHAT_TOOLS.find((t) => t.name === "transform")!;
    expect(Object.keys(transform.input_schema.properties)).toEqual(["part", "scale_xyz_mm", "translate_mm", "rotate_deg"]);
    expect(CHAT_TOOLS.find((t) => t.name === "set_visibility")!.input_schema.required).toEqual(["part", "shown"]);
    expect((transform.input_schema.properties.scale_xyz_mm as { items: { minimum: number } }).items.minimum).toBe(1);
  });
});

describe("selectChatClient and answerChat", () => {
  it("recorded replies without a real key, Claude with one", () => {
    for (const key of [undefined, "", "  ", "[Anthropic API key]"]) expect(selectChatClient({ ANTHROPIC_API_KEY: key })).toMatchObject({ name: "recorded", demo: true });
    expect(selectChatClient({ ANTHROPIC_API_KEY: KEY })).toMatchObject({ name: "claude", demo: false });
  });

  it("answers 200 with the checked result, and chat errors with their status and code", async () => {
    const ok = await answerChat(request("Make it 200 mm wider", null), selectChatClient({}, { recorded: { delayMs: 0 } }));
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ operations: [{ type: "transform", scale_xyz_mm: [2925, 1185, 885] }] });

    expect(await answerChat({ text: "x" }, selectChatClient({}, { recorded: { delayMs: 0 } }))).toMatchObject({ status: 400, body: { code: "invalid_input" } });

    const { client } = mockClient(() => {
      throw new Anthropic.RateLimitError(429, {}, "429", new Headers());
    });
    const limited = await answerChat(request(), selectChatClient({ ANTHROPIC_API_KEY: KEY }, { anthropic: { client } }));
    expect(limited).toEqual({ status: 429, body: { error: "Claude: too many requests, try again shortly (429)", code: "rate_limited" } });
  });
});
