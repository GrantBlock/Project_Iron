import { buildChatRequest, chatContext, demoDesign } from "@iron/designer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blockedCalls } from "../../../test/no-network";
import { chatClient, resetChatClient } from "../../../lib/chat";
import { createLocalChatClient } from "../../../lib/local-host";
import * as route from "./route";

const ENV = ["ANTHROPIC_API_KEY", "DESIGNER_FAKE_CHAT_DELAY_MS"] as const;
let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = Object.fromEntries(ENV.map((name) => [name, process.env[name]]));
  process.env.ANTHROPIC_API_KEY = "[Anthropic API key]";
  process.env.DESIGNER_FAKE_CHAT_DELAY_MS = "0";
  resetChatClient();
});
afterEach(() => {
  for (const name of ENV) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  resetChatClient();
});

const design = demoDesign();
const chatRequest = (text: string) => buildChatRequest(chatContext(design, design.versions[0], null, []), design.messages, text);
const post = (body: unknown, type = "application/json") =>
  new Request("http://127.0.0.1/api/chat", {
    method: "POST",
    headers: type ? { "content-type": type } : {},
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("POST /api/chat in Demo mode (recorded replies)", () => {
  it("answers the recorded reply's operations, with nosniff and no network", async () => {
    expect(chatClient()).toMatchObject({ name: "recorded", demo: true });
    const response = await route.POST(post(chatRequest("Make it 200 mm wider")));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ reply: "I made the model 200 mm wider.", operations: [{ type: "transform", scale_xyz_mm: [2925, 1185, 885] }] });
    expect(blockedCalls).toEqual([]);
  });

  it.each([
    ["text/plain", "{}"],
    ["application/x-www-form-urlencoded", "text=x"],
    ["multipart/form-data; boundary=x", "x"],
    ["", "{}"],
  ])("refuses Content-Type %j (415)", async (type, body) => {
    const response = await route.POST(post(body, type));
    expect(response.status).toBe(415);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("answers 413 for a body over 16 KB", async () => {
    const response = await route.POST(post({ ...chatRequest("x"), pad: "y".repeat(17 * 1024) }));
    expect(response.status).toBe(413);
  });

  it.each([
    ["not JSON", "{text"],
    ["an array", [1]],
    ["no design", { history: [], text: "x" }],
    ["an empty message", { ...chatRequest("x"), text: "  " }],
    ["an unknown field", { ...chatRequest("x"), apiKey: "x" }],
  ])("answers 400 for %s", async (_, body) => {
    const response = await route.POST(post(body));
    expect(response.status).toBe(400);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });
});

describe("POST /api/chat with a real-looking key (Claude, network blocked)", () => {
  it("selects Claude and answers a gateway error without the key", async () => {
    const key = "sk-ant-api03-test-fake-route-key-0123456789";
    process.env.ANTHROPIC_API_KEY = key;
    resetChatClient();
    expect(chatClient()).toMatchObject({ name: "claude", demo: false });
    const response = await route.POST(post(chatRequest("Make it wider")));
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body).toEqual({ error: "Claude: could not reach the API", code: "network" });
    expect(JSON.stringify(body)).not.toContain(key);
    expect(new Set(blockedCalls.map((u) => new URL(u).host))).toEqual(new Set(["api.anthropic.com"]));
  }, 30_000);
});

describe("the browser's chat client (lib/local-host.ts)", () => {
  const routeFetch: typeof fetch = async (input, init) => route.POST(new Request(new URL(String(input), "http://localhost"), init));

  it("posts the request to the route and returns the checked result", async () => {
    const client = createLocalChatClient({ chatDemo: true }, routeFetch);
    expect(client).toMatchObject({ name: "recorded", demo: true });
    expect(await client.send(chatRequest("Hide the guard rails"))).toEqual({
      reply: "I hid the guard rails.",
      operations: [{ type: "set_visibility", part: "Guard rails", shown: false }],
    });
  });

  it("turns the route's errors and unreachable servers into ChatClientErrors", async () => {
    const client = createLocalChatClient({ chatDemo: true }, routeFetch);
    await expect(client.send({ ...chatRequest("x"), text: "" })).rejects.toMatchObject({ name: "ChatClientError", code: "invalid_input" });
    const down = createLocalChatClient({ chatDemo: false }, vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(down.send(chatRequest("x"))).rejects.toMatchObject({ code: "network", message: "Could not reach the chat service" });
    const html = createLocalChatClient({ chatDemo: false }, vi.fn(async () => new Response("<html>", { status: 500 })));
    await expect(html.send(chatRequest("x"))).rejects.toMatchObject({ code: "upstream", message: "Chat request failed (500)" });
    const odd = createLocalChatClient({ chatDemo: false }, vi.fn(async () => Response.json({ error: "x", code: "<script>" }, { status: 502 })));
    await expect(odd.send(chatRequest("x"))).rejects.toMatchObject({ code: "upstream", message: "x" });
    const known = createLocalChatClient({ chatDemo: false }, vi.fn(async () => Response.json({ error: "slow", code: "timeout" }, { status: 504 })));
    await expect(known.send(chatRequest("x"))).rejects.toMatchObject({ code: "timeout" });
    const bad = createLocalChatClient({ chatDemo: false }, vi.fn(async () => Response.json({ reply: "x", operations: [{ type: "nope" }] })));
    await expect(bad.send(chatRequest("x"))).rejects.toMatchObject({ code: "invalid_reply" });
  });
});
