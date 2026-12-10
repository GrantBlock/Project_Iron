import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseGlb, SAMPLE_GENERATOR } from "@iron/designer/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blockedCalls } from "../../../test/no-network";
import { meshProvider, resetMeshProvider } from "../../../lib/mesh";
import * as generate from "./generate/route";
import * as refine from "./refine/route";
import * as glbRoute from "./tasks/[taskId]/glb/route";
import * as statusRoute from "./tasks/[taskId]/route";

const ENV = ["MESHY_API_KEY", "DESIGNER_FAKE_MESH_DELAY_MS", "DESIGNER_DATA_DIR"] as const;
let saved: Record<string, string | undefined>;
let root: string;

beforeEach(async () => {
  saved = Object.fromEntries(ENV.map((name) => [name, process.env[name]]));
  root = await mkdtemp(path.join(os.tmpdir(), "designer-mesh-"));
  process.env.DESIGNER_DATA_DIR = root;
  process.env.MESHY_API_KEY = "[Meshy API key]";
  process.env.DESIGNER_FAKE_MESH_DELAY_MS = "0";
  resetMeshProvider();
});
afterEach(async () => {
  for (const name of ENV) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  resetMeshProvider();
  vi.useRealTimers();
  await rm(root, { recursive: true, force: true });
});

const post = (body: unknown, type = "application/json") =>
  new Request("http://127.0.0.1/api/mesh/generate", {
    method: "POST",
    headers: type ? { "content-type": type } : {},
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const ctx = (taskId: string) => ({ params: Promise.resolve({ taskId }) });

async function start(prompt = "A roller conveyor"): Promise<string> {
  const response = await generate.POST(post({ prompt }));
  expect(response.status).toBe(202);
  return ((await response.json()) as { taskId: string }).taskId;
}

describe("mesh routes in Demo mode (fake provider)", () => {
  it("generate -> status -> GLB, kept on local disk", async () => {
    const taskId = await start();
    expect(meshProvider()).toMatchObject({ name: "fake", demo: true });

    const status = await statusRoute.GET(new Request("http://127.0.0.1/"), ctx(taskId));
    expect(status.status).toBe(200);
    expect(status.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await status.json()).toEqual({ id: taskId, state: "succeeded", progress: 100 });

    const glb = await glbRoute.GET(new Request("http://127.0.0.1/"), ctx(taskId));
    expect(glb.status).toBe(200);
    expect(glb.headers.get("content-type")).toBe("model/gltf-binary");
    expect(glb.headers.get("x-content-type-options")).toBe("nosniff");
    const bytes = new Uint8Array(await glb.arrayBuffer());
    expect(parseGlb(bytes).json.asset).toMatchObject({ generator: SAMPLE_GENERATOR, extras: { sample: true } });

    // Kept under <data dir>/mesh/<task id>.glb and served from there after a restart.
    expect(new Uint8Array(await readFile(path.join(root, "mesh", `${taskId}.glb`)))).toEqual(bytes);
    resetMeshProvider();
    const again = await glbRoute.GET(new Request("http://127.0.0.1/"), ctx(taskId));
    expect(new Uint8Array(await again.arrayBuffer())).toEqual(bytes);
    expect((await readdir(path.join(root, "mesh"))).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("reports progress, and 409 for the GLB while the task runs", async () => {
    vi.useFakeTimers();
    process.env.DESIGNER_FAKE_MESH_DELAY_MS = "1000";
    resetMeshProvider();
    const taskId = await start();
    vi.advanceTimersByTime(400);
    expect(await (await statusRoute.GET(new Request("http://127.0.0.1/"), ctx(taskId))).json()).toEqual({ id: taskId, state: "in_progress", progress: 40 });
    const early = await glbRoute.GET(new Request("http://127.0.0.1/"), ctx(taskId));
    expect(early.status).toBe(409);
    expect(await early.json()).toMatchObject({ code: "not_ready" });
    const refineEarly = await refine.POST(post({ taskId }));
    expect(refineEarly.status).toBe(409);
    vi.advanceTimersByTime(600);
    expect((await glbRoute.GET(new Request("http://127.0.0.1/"), ctx(taskId))).status).toBe(200);
  });

  it("refines a finished task", async () => {
    const source = await start("work table");
    const response = await refine.POST(post({ taskId: source, prompt: "oak top" }));
    expect(response.status).toBe(202);
    const { taskId } = (await response.json()) as { taskId: string };
    expect(taskId).not.toBe(source);
    const bytes = new Uint8Array(await (await glbRoute.GET(new Request("http://127.0.0.1/"), ctx(taskId))).arrayBuffer());
    expect(parseGlb(bytes).json.asset.extras).toMatchObject({ refinedFrom: source, sampleKind: "table" });
  });

  it.each([
    ["text/plain", "{}"],
    ["application/x-www-form-urlencoded", "prompt=x"],
    ["multipart/form-data; boundary=x", "x"],
    ["", "{}"],
  ])("refuses Content-Type %j (415)", async (type, body) => {
    const response = await generate.POST(post(body, type));
    expect(response.status).toBe(415);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it.each([
    ["not JSON", "{prompt"],
    ["an array", [1]],
    ["no prompt", {}],
    ["an empty prompt", { prompt: "  " }],
    ["a number", { prompt: 5 }],
    ["a prompt over 600 characters", { prompt: "x".repeat(601) }],
  ])("answers 400 for %s", async (_, body) => {
    const response = await generate.POST(post(body));
    expect(response.status).toBe(400);
  });

  it("answers 413 for a body over 16 KB", async () => {
    const response = await generate.POST(post({ prompt: "x", pad: "y".repeat(17 * 1024) }));
    expect(response.status).toBe(413);
  });

  it("checks task ids: 400 malformed, 404 unknown", async () => {
    for (const bad of ["../x", "a/b", "x".repeat(65), ""]) {
      expect((await statusRoute.GET(new Request("http://127.0.0.1/"), ctx(bad))).status).toBe(400);
      expect((await glbRoute.GET(new Request("http://127.0.0.1/"), ctx(bad))).status).toBe(400);
    }
    expect((await refine.POST(post({ taskId: "../x" }))).status).toBe(400);
    const missing = await statusRoute.GET(new Request("http://127.0.0.1/"), ctx("fake-unknown"));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "No such mesh task", code: "not_found" });
    expect((await glbRoute.GET(new Request("http://127.0.0.1/"), ctx("fake-unknown"))).status).toBe(404);
    expect(await readdir(root)).toEqual([]);
  });

  it("makes no network call", async () => {
    const taskId = await start();
    await glbRoute.GET(new Request("http://127.0.0.1/"), ctx(taskId));
    expect(blockedCalls).toEqual([]);
  });
});

describe("mesh routes with a real-looking key (Meshy, network blocked)", () => {
  it("select Meshy and turn its errors into gateway answers without the key", async () => {
    const key = "msy_test_fake_route_key_0123456789";
    process.env.MESHY_API_KEY = key;
    resetMeshProvider();
    expect(meshProvider()).toMatchObject({ name: "meshy", demo: false });

    // The test setup's fetch fails every call: the route answers 502, and only api.meshy.ai was tried.
    const response = await generate.POST(post({ prompt: "A conveyor" }));
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body).toEqual({ error: "Meshy generate: could not reach Meshy", code: "network" });
    expect(JSON.stringify(body)).not.toContain(key);
    expect(blockedCalls).toEqual(["https://api.meshy.ai/openapi/v2/text-to-3d"]);

    // A 401 from Meshy is the server's key at fault: 502 with a clear message, no key.
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ message: "Invalid API key" }, { status: 401 })));
    const denied = await statusRoute.GET(new Request("http://127.0.0.1/"), ctx("018a210d-8ba4-705c-b111-1f1776f7f578"));
    expect(denied.status).toBe(502);
    const deniedBody = await denied.json();
    expect(deniedBody).toMatchObject({ code: "unauthorized" });
    expect(deniedBody.error).toMatch(/rejected the API key \(401\)/);
    expect(JSON.stringify(deniedBody)).not.toContain(key);

    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 429 })));
    expect((await generate.POST(post({ prompt: "A conveyor" }))).status).toBe(429);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 402 })));
    expect((await generate.POST(post({ prompt: "A conveyor" }))).status).toBe(402);
  });
});
