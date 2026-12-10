import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MeshProviderError } from "@iron/designer";
import { parseGlb } from "@iron/designer/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as generateRoute from "../app/api/mesh/generate/route";
import * as refineRoute from "../app/api/mesh/refine/route";
import * as glbRoute from "../app/api/mesh/tasks/[taskId]/glb/route";
import * as taskRoute from "../app/api/mesh/tasks/[taskId]/route";
import * as versionRoute from "../app/api/models/[modelId]/versions/[versionId]/route";
import * as versionsRoute from "../app/api/models/[modelId]/versions/route";
import { createLocalHost, LOCAL_USER } from "./local-host";
import { resetMeshProvider } from "./mesh";

// Routes the host's fetch calls straight to the shell's route handlers, with the local store in a
// temporary folder: host → route handlers → local store / mesh provider, without a server.
const routeFetch: typeof fetch = async (input, init) => {
  const request = new Request(new URL(String(input), "http://localhost"), init);
  const parts = new URL(request.url).pathname.split("/").map(decodeURIComponent);
  if (parts[2] === "mesh") {
    // ["", "api", "mesh", "generate" | "refine" | "tasks", taskId?, "glb"?]
    if (parts[3] === "generate") return generateRoute.POST(request);
    if (parts[3] === "refine") return refineRoute.POST(request);
    const context = { params: Promise.resolve({ taskId: parts[4] }) };
    return parts[5] === "glb" ? glbRoute.GET(request, context) : taskRoute.GET(request, context);
  }
  // ["", "api", "models", modelId, "versions", versionId?]
  const [modelId, versionId] = [parts[3], parts[5]];
  if (versionId !== undefined) return versionRoute.GET(request, { params: Promise.resolve({ modelId, versionId }) });
  const handler = request.method === "POST" ? versionsRoute.POST : versionsRoute.GET;
  return handler(request, { params: Promise.resolve({ modelId }) });
};

const glb = (...tail: number[]) => new Uint8Array([0x67, 0x6c, 0x54, 0x46, ...tail]);

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "designer-host-"));
  process.env.DESIGNER_DATA_DIR = root;
  process.env.DESIGNER_FAKE_MESH_DELAY_MS = "0";
  delete process.env.MESHY_API_KEY;
  resetMeshProvider();
});
afterEach(async () => {
  delete process.env.DESIGNER_DATA_DIR;
  delete process.env.DESIGNER_FAKE_MESH_DELAY_MS;
  resetMeshProvider();
  await rm(root, { recursive: true, force: true });
});

describe("local DesignerHost", () => {
  const host = createLocalHost({ meshDemo: true, chatDemo: true }, routeFetch);

  it("saves, lists and loads versions through the route handlers", async () => {
    expect(await host.loadModel("frame")).toBeNull();
    const original = await host.saveModel({ modelId: "frame", label: "Original", glb: glb(1, 2, 3) });
    const alt = await host.saveModel({ modelId: "frame", label: "Alternative A", glb: glb(4, 5) });
    expect((await host.listVersions("frame")).map((v) => v.label)).toEqual(["Original", "Alternative A"]);
    expect(await host.loadModel("frame")).toEqual({ version: alt, glb: glb(4, 5) });
    expect(await host.loadModel("frame", original.id)).toEqual({ version: original, glb: glb(1, 2, 3) });
    expect(await host.loadModel("frame", "v9")).toBeNull();
  });

  it("surfaces store errors", async () => {
    await expect(host.saveModel({ modelId: "../x", label: "Original", glb: glb(1) })).rejects.toThrow(
      /400/,
    );
  });

  it("gives the local user and providers that follow the demo flags", async () => {
    expect(await host.currentUser()).toEqual(LOCAL_USER);
    expect(host.getMeshProvider()).toMatchObject({ name: "fake", demo: true });
    expect(host.getMeshProvider()).toBe(host.getMeshProvider()); // stable for useMeshJob
    expect(host.getChatClient()).toMatchObject({ name: "recorded", demo: true });
    expect(host.getChatClient()).toBe(host.getChatClient());
    const real = createLocalHost({ meshDemo: false, chatDemo: false }, routeFetch);
    expect(real.getMeshProvider()).toMatchObject({ name: "meshy", demo: false });
    expect(real.getChatClient()).toMatchObject({ name: "claude", demo: false });
  });

  it("generates, refines and downloads meshes through the mesh routes, then saves a version", async () => {
    const mesh = host.getMeshProvider();
    const taskId = await mesh.generate({ prompt: "A roller conveyor" });
    expect(await mesh.status(taskId)).toEqual({ id: taskId, state: "succeeded", progress: 100 });
    const bytes = await mesh.downloadGlb(taskId);
    expect(parseGlb(bytes).json.asset.extras).toMatchObject({ sample: true });
    const refined = await mesh.refine({ taskId, prompt: "painted steel" });
    expect(parseGlb(await mesh.downloadGlb(refined)).json.asset.extras).toMatchObject({ refinedFrom: taskId });
    const version = await host.saveModel({ modelId: "conveyor", label: "Original", glb: bytes });
    expect(await host.loadModel("conveyor", version.id)).toEqual({ version, glb: bytes });
  });

  it("turns mesh route errors into MeshProviderErrors with the server's code", async () => {
    const mesh = host.getMeshProvider();
    const empty = await mesh.generate({ prompt: "" }).catch((e: unknown) => e);
    expect(empty).toBeInstanceOf(MeshProviderError);
    expect(empty).toMatchObject({ code: "invalid_input", message: "Prompt must be 1 to 600 characters" });
    await expect(mesh.status("fake-unknown")).rejects.toMatchObject({ code: "not_found" });
    await expect(mesh.downloadGlb("fake-unknown")).rejects.toMatchObject({ code: "not_found" });
  });
});
