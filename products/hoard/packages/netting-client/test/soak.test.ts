// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, createMemoryStorage } from "@hoard/netting-client";
import { mulberry32, TOKEN } from "./helpers";
import { fragItem, nodeStatus } from "../../netting-api/test/fixtures";

// H2 / SPEC Acceptance 5: 10 simulated minutes of flaky network (fake timers) stay under 1 failed auth per minute.
// The network is an in-memory model of the server (a mock fetch) so virtual time can run freely: 40 % of requests die
// with a network error, 10 % answer 503. Four minutes in the server revokes the token (every request then gets 401).
// The phone polls every 5 s, queues a note every 15 s, keeps the SSE stream open and replays its outbox.
describe("H2 soak", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T10:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("10 minutes of flaky network: under 1 failed auth per minute, no request after the 401, no duplicate notes", async () => {
    const start = Date.now();
    const rand = mulberry32(42);
    const authFailures: number[] = [];
    const eventRequests: number[] = [];
    let requestsAfterFirst401 = 0;
    const noteKeys = new Map<string, string>(); // idempotency key -> body: what the server applied
    const applied: string[] = [];
    let seq = 0;
    const enc = new TextEncoder();
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

    const fetchMock = async (input: unknown, init?: { method?: string; headers?: HeadersInit }) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      const now = Date.now();
      if (authFailures.length > 0) requestsAfterFirst401++;
      if (rand() < 0.4) throw new TypeError("fetch failed");
      if (now - start >= 4 * 60_000 || headers.get("authorization") !== `Bearer ${TOKEN}`) {
        authFailures.push(now);
        return json(401, { code: "unauthorized", message: "token revoked" });
      }
      if (rand() < 0.1) return json(503, { code: "unavailable", message: "try later" });
      if (method === "GET" && url.pathname === "/api/v1/nodes") return json(200, { items: [nodeStatus], nextCursor: null });
      if (method === "POST" && /\/api\/v1\/frag\/sessions\/[^/]+\/notes$/.test(url.pathname)) {
        const key = headers.get("idempotency-key") ?? "";
        if (!noteKeys.has(key)) {
          noteKeys.set(key, "applied");
          applied.push(key);
        }
        return json(201, fragItem);
      }
      if (method === "GET" && url.pathname === "/api/v1/events") {
        eventRequests.push(now);
        const body = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(enc.encode(`id: ${++seq}\nevent: node.status\ndata: ${JSON.stringify(nodeStatus)}\n\n`));
            setTimeout(() => c.error(new TypeError("terminated")), 30_000);
          },
        });
        return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      return json(404, { code: "not_found", message: "no" });
    };

    const client = createClient({
      baseUrl: "https://netting.test",
      token: TOKEN,
      fetch: fetchMock as unknown as typeof fetch,
      storage: createMemoryStorage(),
      random: mulberry32(7),
      retries: 3,
    });
    await client.ready;
    let revokedEvents = 0;
    client.revoked.subscribe(() => revokedEvents++);
    const received: string[] = [];
    client.events.subscribe((e: { id: string }) => received.push(e.id), {});
    client.outbox.start();

    let queued = 0;
    for (let s = 0; s < 600; s += 5) {
      void client.nodes().catch(() => undefined);
      if (s % 15 === 0) {
        queued++;
        void client.outbox.enqueue("note", { sessionId: "sess-1", body: `note ${s}` }).catch(() => undefined);
      }
      await vi.advanceTimersByTimeAsync(5000);
    }
    await vi.advanceTimersByTimeAsync(120_000);

    const minutes = 10;
    expect(authFailures.length / minutes).toBeLessThan(1); // the acceptance line
    expect(authFailures.length).toBeLessThanOrEqual(2); // one 401 (two if two requests were already in flight)
    expect(authFailures.every((t) => t - start >= 4 * 60_000)).toBe(true); // flakiness alone never causes an auth failure
    expect(requestsAfterFirst401).toBeLessThanOrEqual(1); // nothing is sent after the token was refused
    expect(client.revoked.value).toBe(true);
    expect(revokedEvents).toBe(1);

    // The flaky phase did real work: notes reached the server, once each, and the stream kept reconnecting.
    expect(queued).toBe(40);
    expect(applied.length).toBeGreaterThanOrEqual(5);
    expect(new Set(applied).size).toBe(applied.length);
    expect(received.length).toBeGreaterThanOrEqual(2);
    expect(eventRequests.length).toBeGreaterThanOrEqual(2);
    expect(eventRequests.length).toBeLessThan(300); // backoff: not a reconnect storm
  });
});
