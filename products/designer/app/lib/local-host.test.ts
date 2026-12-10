import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as versionRoute from "../app/api/models/[modelId]/versions/[versionId]/route";
import * as versionsRoute from "../app/api/models/[modelId]/versions/route";
import { createLocalHost, LOCAL_USER } from "./local-host";

// Routes the host's fetch calls straight to the shell's route handlers, with the local store in a
// temporary folder: host → route handlers → local store, without a server.
const routeFetch: typeof fetch = async (input, init) => {
  const request = new Request(new URL(String(input), "http://localhost"), init);
  const parts = new URL(request.url).pathname.split("/").map(decodeURIComponent);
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
});
afterEach(async () => {
  delete process.env.DESIGNER_DATA_DIR;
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
    expect(host.getMeshProvider()).toEqual({ name: "fake", demo: true });
    expect(host.getChatClient()).toEqual({ name: "recorded", demo: true });
    const real = createLocalHost({ meshDemo: false, chatDemo: false }, routeFetch);
    expect(real.getMeshProvider()).toEqual({ name: "meshy", demo: false });
    expect(real.getChatClient()).toEqual({ name: "claude", demo: false });
  });
});
