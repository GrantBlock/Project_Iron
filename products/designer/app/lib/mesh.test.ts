import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { FakeMeshProvider, type MeshProvider } from "@iron/designer/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readKeptGlb, taskGlb } from "./mesh";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "designer-meshlib-"));
  process.env.DESIGNER_DATA_DIR = root;
});
afterEach(async () => {
  delete process.env.DESIGNER_DATA_DIR;
  await rm(root, { recursive: true, force: true });
});

describe("taskGlb", () => {
  it("shares one download between concurrent requests for a task, then serves it from disk", async () => {
    const fake = new FakeMeshProvider({ delayMs: 0 });
    const taskId = await fake.generate({ prompt: "conveyor" });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const downloadGlb = vi.fn(async (id: string) => {
      await gate;
      return fake.downloadGlb(id);
    });
    const provider = { ...fake, name: "fake", demo: true, downloadGlb } as unknown as MeshProvider;
    const all = Promise.all([taskGlb(taskId, provider), taskGlb(taskId, provider), taskGlb(taskId, provider)]);
    release();
    const [a, b, c] = await all;
    expect(downloadGlb).toHaveBeenCalledTimes(1);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(await taskGlb(taskId, provider)).toEqual(a);
    expect(downloadGlb).toHaveBeenCalledTimes(1);
    expect(await readKeptGlb(taskId)).toEqual(a);
  });

  it("refuses and does not keep a download that is not a whole GLB", async () => {
    const broken = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0]);
    const downloadGlb = vi.fn(async () => broken);
    const provider = { name: "meshy", demo: false, downloadGlb } as unknown as MeshProvider;
    await expect(taskGlb("task-1", provider)).rejects.toMatchObject({ code: "upstream", message: "The provider's model is not a valid GLB file" });
    expect(await readKeptGlb("task-1")).toBeNull();
    expect(await readdir(root)).toEqual([]);
    // A failed download is not cached in flight: the next request tries again.
    await expect(taskGlb("task-1", provider)).rejects.toMatchObject({ code: "upstream" });
    expect(downloadGlb).toHaveBeenCalledTimes(2);
  });
});
