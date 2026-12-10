// @vitest-environment node
// MeshyProvider against a mocked HTTP layer only: CI cannot reach api.meshy.ai and the run makes
// no paid calls (test/no-network.ts fails any real fetch).
import { describe, expect, it, vi } from "vitest";
import { blockedCalls } from "../../test/no-network";
import { MeshProviderError } from "./errors";
import { MeshyProvider } from "./meshy";
import { sampleGlb } from "./samples";

// Obviously fake key for tests; the committed-keys scan allows "test" and "fake".
const KEY = "msy_test_fake_key_0123456789abcdefghij";
const TASK = "018a210d-8ba4-705c-b111-1f1776f7f578";
const GLB_URL = "https://assets.meshy.ai/tasks/model.glb?Expires=1&Signature=abc";

type Call = { url: string; method: string; headers: Headers; body: unknown };

/** A fetch mock answering by "METHOD url" (url without origin for API calls); records calls. */
function mockFetch(routes: Record<string, (call: Call) => Response | Promise<Response>>) {
  const calls: Call[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const call: Call = { url, method, headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const key = `${method} ${url.replace("https://api.meshy.ai", "")}`;
    const route = routes[key];
    if (!route) throw new Error(`unexpected ${key}`);
    return route(call);
  });
  return { fetcher: fetcher as unknown as typeof fetch, calls };
}

const json = (body: unknown, status = 200) => Response.json(body, { status });
const provider = (fetcher: typeof fetch, extra: Partial<ConstructorParameters<typeof MeshyProvider>[0]> = {}) =>
  new MeshyProvider({ apiKey: KEY, fetch: fetcher, ...extra });

describe("MeshyProvider requests", () => {
  it("generates a preview: POST /openapi/v2/text-to-3d with the Bearer key", async () => {
    const { fetcher, calls } = mockFetch({ "POST /openapi/v2/text-to-3d": () => json({ result: TASK }) });
    const meshy = provider(fetcher);
    expect(meshy).toMatchObject({ name: "meshy", demo: false });
    expect(await meshy.generate({ prompt: "  A roller conveyor  " })).toBe(TASK);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.meshy.ai/openapi/v2/text-to-3d");
    expect(calls[0].headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(calls[0].headers.get("content-type")).toBe("application/json");
    expect(calls[0].body).toEqual({ mode: "preview", prompt: "A roller conveyor" });
  });

  it("refines: mode refine with preview_task_id (and texture_prompt when given)", async () => {
    const { fetcher, calls } = mockFetch({ "POST /openapi/v2/text-to-3d": () => json({ result: "refine-1" }) });
    const meshy = provider(fetcher);
    expect(await meshy.refine({ taskId: TASK })).toBe("refine-1");
    expect(await meshy.refine({ taskId: TASK, prompt: "brushed steel" })).toBe("refine-1");
    expect(calls.map((c) => c.body)).toEqual([
      { mode: "refine", preview_task_id: TASK },
      { mode: "refine", preview_task_id: TASK, texture_prompt: "brushed steel" },
    ]);
  });

  it.each([
    [{ status: "PENDING", progress: 0 }, { state: "pending", progress: 0 }],
    [{ status: "IN_PROGRESS", progress: 42.4 }, { state: "in_progress", progress: 42 }],
    [{ status: "SUCCEEDED", progress: 100, model_urls: { glb: GLB_URL } }, { state: "succeeded", progress: 100 }],
    [{ status: "FAILED", progress: 10, task_error: { message: "Prompt was rejected" } }, { state: "failed", progress: 10, error: "Prompt was rejected" }],
    [{ status: "FAILED", progress: 0, task_error: { message: "" } }, { state: "failed", progress: 0, error: "The task failed" }],
    [{ status: "CANCELED", progress: 30 }, { state: "canceled", progress: 30, error: "The task was canceled" }],
    [{ status: "IN_PROGRESS", progress: 140 }, { state: "in_progress", progress: 100 }],
    [{ status: "PENDING" }, { state: "pending", progress: 0 }],
  ])("maps status %j", async (task, expected) => {
    const { fetcher, calls } = mockFetch({ [`GET /openapi/v2/text-to-3d/${TASK}`]: () => json({ id: TASK, ...task }) });
    expect(await provider(fetcher).status(TASK)).toEqual({ id: TASK, ...expected });
    expect(calls[0].headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(calls[0].body).toBeUndefined();
  });

  it("rejects an unknown status or a missing task id as upstream errors", async () => {
    const { fetcher } = mockFetch({
      [`GET /openapi/v2/text-to-3d/${TASK}`]: () => json({ status: "WEIRD" }),
      "POST /openapi/v2/text-to-3d": () => json({ nope: true }),
    });
    await expect(provider(fetcher).status(TASK)).rejects.toMatchObject({ code: "upstream" });
    await expect(provider(fetcher).generate({ prompt: "x" })).rejects.toMatchObject({ code: "upstream" });
  });

  it("downloads model_urls.glb from a fresh status, without sending the key to the asset host", async () => {
    const glb = sampleGlb("block");
    const { fetcher, calls } = mockFetch({
      [`GET /openapi/v2/text-to-3d/${TASK}`]: () => json({ id: TASK, status: "SUCCEEDED", progress: 100, model_urls: { glb: GLB_URL } }),
      [`GET ${GLB_URL}`]: () => new Response(glb as Uint8Array<ArrayBuffer>, { headers: { "content-type": "model/gltf-binary" } }),
    });
    expect(await provider(fetcher).downloadGlb(TASK)).toEqual(glb);
    expect(calls.map((c) => c.url)).toEqual([`https://api.meshy.ai/openapi/v2/text-to-3d/${TASK}`, GLB_URL]);
    expect(calls[1].headers.get("authorization")).toBeNull();
  });

  it("refuses to download before the task succeeded, without a GLB URL, or when the file is not a GLB", async () => {
    const answers = [
      { status: "IN_PROGRESS", progress: 50 },
      { status: "SUCCEEDED", progress: 100, model_urls: {} },
      { status: "SUCCEEDED", progress: 100, model_urls: { glb: "http://insecure.example/model.glb" } },
      { status: "SUCCEEDED", progress: 100, model_urls: { glb: GLB_URL } },
    ];
    const { fetcher } = mockFetch({
      [`GET /openapi/v2/text-to-3d/${TASK}`]: () => json(answers.shift()),
      [`GET ${GLB_URL}`]: () => new Response("<html>not a model</html>"),
    });
    const meshy = provider(fetcher);
    await expect(meshy.downloadGlb(TASK)).rejects.toMatchObject({ code: "not_ready" });
    await expect(meshy.downloadGlb(TASK)).rejects.toMatchObject({ code: "upstream", message: "Meshy gave no GLB URL for the task" });
    await expect(meshy.downloadGlb(TASK)).rejects.toMatchObject({ code: "upstream", message: "Meshy gave a GLB URL that is not allowed" });
    await expect(meshy.downloadGlb(TASK)).rejects.toMatchObject({ code: "upstream", message: "Meshy's model is not a valid GLB file" });
  });

  it("refuses a file that only starts like a GLB (full parse, not just the magic bytes)", async () => {
    const truncated = sampleGlb("block").slice(0, 64);
    const { fetcher } = mockFetch({
      [`GET /openapi/v2/text-to-3d/${TASK}`]: () => json({ status: "SUCCEEDED", progress: 100, model_urls: { glb: GLB_URL } }),
      [`GET ${GLB_URL}`]: () => new Response(truncated),
    });
    await expect(provider(fetcher).downloadGlb(TASK)).rejects.toMatchObject({ code: "upstream", message: "Meshy's model is not a valid GLB file" });
  });

  it("stops a download past the size cap", async () => {
    const big = new Uint8Array(4096);
    big.set(sampleGlb("block").subarray(0, 4));
    const { fetcher } = mockFetch({
      [`GET /openapi/v2/text-to-3d/${TASK}`]: () => json({ status: "SUCCEEDED", progress: 100, model_urls: { glb: GLB_URL } }),
      [`GET ${GLB_URL}`]: () => new Response(big),
    });
    await expect(provider(fetcher, { maxGlbBytes: 1024 }).downloadGlb(TASK)).rejects.toMatchObject({ message: "Meshy's model is too large" });
  });

  it("checks the prompt and task id before calling Meshy", async () => {
    const { fetcher, calls } = mockFetch({});
    const meshy = provider(fetcher);
    await expect(meshy.generate({ prompt: "" })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(meshy.status("../../v1/balance")).rejects.toMatchObject({ code: "invalid_input" });
    await expect(meshy.refine({ taskId: "a/b" })).rejects.toMatchObject({ code: "invalid_input" });
    expect(calls).toHaveLength(0);
  });

  it("needs a real key", () => {
    expect(() => new MeshyProvider({ apiKey: "[Meshy API key]" })).toThrow(MeshProviderError);
    expect(() => new MeshyProvider({ apiKey: "" })).toThrow(/real MESHY_API_KEY/);
  });
});

describe("MeshyProvider errors", () => {
  it.each([
    [401, "unauthorized", /rejected the API key \(401\)/],
    [402, "payment_required", /needs payment \(402\)/],
    [403, "unauthorized", /refused the request \(403\)/],
    [404, "not_found", /no such task \(404\)/],
    [429, "rate_limited", /\(429\)/],
    [500, "upstream", /server failed \(500\)/],
    [503, "upstream", /server failed \(503\)/],
  ])("HTTP %i -> %s with a clear message and no key", async (status, code, message) => {
    // The body echoes the key, as a careless upstream might: it must not reach the error.
    const { fetcher } = mockFetch({ "POST /openapi/v2/text-to-3d": () => json({ message: `bad key ${KEY}` }, status) });
    const error = await provider(fetcher).generate({ prompt: "x" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MeshProviderError);
    expect(error).toMatchObject({ code });
    expect((error as Error).message).toMatch(message);
    expect((error as Error).message).not.toContain(KEY);
    expect(JSON.stringify(error)).not.toContain(KEY);
  });

  it("passes on Meshy's message for other 4xx answers, with the key redacted", async () => {
    const { fetcher } = mockFetch({ "POST /openapi/v2/text-to-3d": () => json({ message: `Invalid prompt for ${KEY}` }, 400) });
    const error = (await provider(fetcher).generate({ prompt: "x" }).catch((e: unknown) => e)) as MeshProviderError;
    expect(error.code).toBe("invalid_input");
    expect(error.message).toBe("Meshy generate was refused (400): Invalid prompt for [redacted]");
  });

  it("turns a network failure into a network error without the key", async () => {
    const fetcher = vi.fn(async () => {
      throw new TypeError(`connect ECONNREFUSED (Authorization: Bearer ${KEY})`);
    }) as unknown as typeof fetch;
    const error = (await provider(fetcher).status(TASK).catch((e: unknown) => e)) as MeshProviderError;
    expect(error).toMatchObject({ code: "network", message: "Meshy status: could not reach Meshy" });
  });

  it("times out a call that does not answer", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn(
        (_url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
      ) as unknown as typeof fetch;
      const pending = provider(fetcher, { timeoutMs: 5000 }).status(TASK).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await pending).toMatchObject({ code: "timeout", message: "Meshy status timed out after 5000 ms" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers that are not JSON are upstream errors", async () => {
    const { fetcher } = mockFetch({ [`GET /openapi/v2/text-to-3d/${TASK}`]: () => new Response("<html>") });
    await expect(provider(fetcher).status(TASK)).rejects.toMatchObject({ code: "upstream" });
  });

  it("never keeps the key where JSON or inspection would show it", () => {
    const meshy = provider(mockFetch({}).fetcher);
    expect(JSON.stringify(meshy)).not.toContain(KEY);
    expect(Object.values(meshy).join(" ")).not.toContain(KEY);
  });

  it("uses the injected fetch only: the global fetch is never called", async () => {
    const { fetcher } = mockFetch({ "POST /openapi/v2/text-to-3d": () => json({ result: TASK }) });
    await provider(fetcher).generate({ prompt: "x" });
    expect(blockedCalls).toEqual([]);
  });

  it("would call the global fetch without an injected one, which tests block", async () => {
    const meshy = new MeshyProvider({ apiKey: KEY });
    await expect(meshy.generate({ prompt: "x" })).rejects.toMatchObject({ code: "network" });
    expect(blockedCalls).toEqual(["https://api.meshy.ai/openapi/v2/text-to-3d"]);
  });

  it("redacts keys from task_error text before it reaches the browser", async () => {
    const other = ["sk-ant", "-api03-", "Qw1Er2Ty3Ui4Op5As6Df7Gh8"].join("");
    const { fetcher } = mockFetch({
      [`GET /openapi/v2/text-to-3d/${TASK}`]: () =>
        json({ status: "FAILED", progress: 0, task_error: { message: `Auth ${KEY} failed; also ${other} and msy_abcdefgh12345678` } }),
    });
    const status = await provider(fetcher).status(TASK);
    expect(status.error).toBe("Auth [redacted] failed; also [redacted] and [redacted]");
  });
});

describe("MeshyProvider GLB download guard (SSRF)", () => {
  const glb = sampleGlb("block");

  /** A provider whose task points at `glbUrl`; records every URL fetched. */
  function withGlbUrl(glbUrl: string, options: Partial<ConstructorParameters<typeof MeshyProvider>[0]> = {}) {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.startsWith("https://api.meshy.ai/")) return json({ status: "SUCCEEDED", progress: 100, model_urls: { glb: glbUrl } });
      return new Response(glb as Uint8Array<ArrayBuffer>);
    }) as unknown as typeof fetch;
    return { meshy: provider(fetcher, options), calls };
  }

  it.each([
    ["a host not on the list", "https://evil.example/model.glb"],
    ["user info pointing elsewhere", "https://assets.meshy.ai@evil.example/model.glb"],
    ["user info on the allowed host", "https://user:pass@assets.meshy.ai/model.glb"],
    ["a non-default port", "https://assets.meshy.ai:8443/model.glb"],
    ["the http scheme", "http://assets.meshy.ai/model.glb"],
    ["a look-alike host", "https://assets.meshy.ai.evil.example/model.glb"],
    ["a suffix-only match", "https://evilassets.meshy.ai/model.glb"],
    ["an internal address", "https://169.254.169.254/latest/meta-data"],
    ["a file URL", "file:///etc/passwd"],
    ["garbage", "not a url"],
  ])("refuses %s without fetching it or echoing it", async (_, glbUrl) => {
    const { meshy, calls } = withGlbUrl(glbUrl);
    const error = (await meshy.downloadGlb(TASK).catch((e: unknown) => e)) as MeshProviderError;
    expect(error).toMatchObject({ code: "upstream", message: "Meshy gave a GLB URL that is not allowed" });
    expect(error.message).not.toContain(glbUrl);
    expect(calls.map((c) => c.url)).toEqual([`https://api.meshy.ai/openapi/v2/text-to-3d/${TASK}`]);
  });

  it.each([["https://assets.meshy.ai/t/model.glb"], ["https://cdn.assets.meshy.ai/t/model.glb"], ["https://ASSETS.meshy.ai:443/t/model.glb"]])(
    "downloads from the allowed host or its subdomains: %s",
    async (glbUrl) => {
      const { meshy, calls } = withGlbUrl(glbUrl);
      expect(await meshy.downloadGlb(TASK)).toEqual(glb);
      expect(calls[1].init?.redirect).toBe("error");
      expect(new Headers(calls[1].init?.headers).get("authorization")).toBeNull();
    },
  );

  it("takes its own host list", async () => {
    const { meshy } = withGlbUrl("https://files.example.com/model.glb", { glbHosts: ["example.com"] });
    expect(await meshy.downloadGlb(TASK)).toEqual(glb);
    const refused = withGlbUrl("https://assets.meshy.ai/model.glb", { glbHosts: ["example.com"] });
    await expect(refused.meshy.downloadGlb(TASK)).rejects.toMatchObject({ message: "Meshy gave a GLB URL that is not allowed" });
  });

  it("refuses a redirect", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith("https://api.meshy.ai/")) return json({ status: "SUCCEEDED", progress: 100, model_urls: { glb: GLB_URL } });
      // What fetch does with redirect "error" on a 3xx: a network error.
      if (init?.redirect === "error") throw new TypeError("fetch failed: unexpected redirect");
      return new Response(glb as Uint8Array<ArrayBuffer>);
    }) as unknown as typeof fetch;
    await expect(provider(fetcher).downloadGlb(TASK)).rejects.toMatchObject({ code: "network" });
    expect(calls).toHaveLength(2);

    // A fetch that hands back the 3xx itself (redirect "manual" style) is refused too.
    const manual = vi.fn(async (input: RequestInfo | URL) =>
      String(input).startsWith("https://api.meshy.ai/")
        ? json({ status: "SUCCEEDED", progress: 100, model_urls: { glb: GLB_URL } })
        : new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }),
    ) as unknown as typeof fetch;
    await expect(provider(manual).downloadGlb(TASK)).rejects.toMatchObject({ code: "upstream", message: "Meshy gave a GLB URL that is not allowed" });
  });
});
