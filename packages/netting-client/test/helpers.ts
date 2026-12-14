// SPDX-License-Identifier: Apache-2.0
// Shared by the netting-client tests: a fake fetch that records calls and answers from a queue, an SSE stream
// controller, and a client factory. Fake timers (vi.useFakeTimers) drive every wait; no real network, no real clock.
import { vi } from "vitest";
import { createClient, createMemoryStorage } from "../src/index";

export const TOKEN = "tok-synthetic-0001";
export const BASE = "https://netting-host.example";
export type Call = { url: string; method: string; headers: Record<string, string>; body: string | null; signal?: AbortSignal | null };
export type Step = Response | Error | ((c: Call) => Response | Error | Promise<Response | Error>);

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

export function fakeFetch(steps: Step[] = [], fallback?: Step) {
  const calls: Call[] = [];
  const queue = [...steps];
  const fn = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const headers: Record<string, string> = {};
    new Headers(init.headers ?? {}).forEach((v, k) => (headers[k.toLowerCase()] = v));
    const call: Call = { url: String(input), method: (init.method ?? "GET").toUpperCase(), headers, body: typeof init.body === "string" ? init.body : null, signal: init.signal };
    calls.push(call);
    const step = queue.length ? queue.shift()! : fallback;
    if (!step) throw new Error("fakeFetch: no step left for " + call.method + " " + call.url);
    const r = typeof step === "function" ? await step(call) : step;
    if (r instanceof Error) throw r;
    return r;
  };
  return Object.assign(fn, { calls, queue });
}

/** A text/event-stream response the test feeds by hand. */
export function sseResponse(init: { status?: number; headers?: Record<string, string> } = {}) {
  const enc = new TextEncoder();
  let ctrl!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctrl = c) });
  const res = new Response(body, { status: init.status ?? 200, headers: { "content-type": "text/event-stream", ...init.headers } });
  return {
    res,
    push: (text: string) => ctrl.enqueue(enc.encode(text)),
    close: () => ctrl.close(),
    error: (e: Error) => ctrl.error(e),
  };
}
export const frame = (id: string, ev: unknown) => `id: ${id}\nevent: message\ndata: ${JSON.stringify(ev)}\n\n`;

export function makeClient(f: ReturnType<typeof fakeFetch>, o: Partial<Parameters<typeof createClient>[0]> = {}) {
  const storage = createMemoryStorage();
  const client = createClient({ baseUrl: BASE, token: TOKEN, fetch: f, storage, random: () => 1, retries: 3, ...o } as Parameters<typeof createClient>[0]);
  return { client, storage };
}

/** Let queued promise callbacks run (fake timers do not flush them). */
export const flush = () => vi.advanceTimersByTimeAsync(0);
