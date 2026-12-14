// Vitest setup: tests never reach the network (CI cannot reach api.meshy.ai, and the night run
// makes no paid calls). The global fetch is replaced by one that fails and records the URL;
// tests that need HTTP pass their own mocked fetch to the provider.
import { afterEach, beforeEach, vi } from "vitest";

export const blockedCalls: string[] = [];

function blockedFetch(input: RequestInfo | URL): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  blockedCalls.push(url);
  return Promise.reject(new TypeError(`Network is off in tests (${new URL(url, "http://localhost").host})`));
}

beforeEach(() => {
  blockedCalls.length = 0;
  vi.stubGlobal("fetch", vi.fn(blockedFetch));
});

afterEach(() => {
  vi.unstubAllGlobals();
});
