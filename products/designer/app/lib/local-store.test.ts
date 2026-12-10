import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLocalStore, MAX_GLB_BYTES, StoreError } from "./local-store";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "designer-store-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const glb = (byte: number) => new Uint8Array([0x67, 0x6c, 0x54, 0x46, byte]);

describe("local store", () => {
  it("has no versions for a new model", async () => {
    expect(await createLocalStore(root).list("frame")).toEqual([]);
  });

  it("saves versions in order and reads each one back", async () => {
    const store = createLocalStore(root);
    const first = await store.save("frame", "Original", glb(1));
    const second = await store.save("frame", " Alternative A ", glb(2));
    expect(first).toMatchObject({ id: "v1", modelId: "frame", label: "Original" });
    expect(second).toMatchObject({ id: "v2", label: "Alternative A" });
    expect((await store.list("frame")).map((v) => v.id)).toEqual(["v1", "v2"]);
    expect(await store.read("frame", "v1")).toEqual(glb(1));
    expect(await store.read("frame", "v2")).toEqual(glb(2));
    expect((await readdir(path.join(root, "models", "frame"))).sort()).toEqual(["index.json", "v1.glb", "v2.glb"]);
  });

  it.each(["../etc", "a/b", "", "..", "x".repeat(65), "a b"])("rejects the model id %j", async (id) => {
    const store = createLocalStore(root);
    await expect(store.list(id)).rejects.toMatchObject({ status: 400 });
    await expect(store.save(id, "Original", glb(1))).rejects.toBeInstanceOf(StoreError);
  });

  it("rejects a bad version id and reports a missing version", async () => {
    const store = createLocalStore(root);
    await store.save("frame", "Original", glb(1));
    await expect(store.read("frame", "../index")).rejects.toMatchObject({ status: 400 });
    await expect(store.read("frame", "v9")).rejects.toMatchObject({ status: 404 });
  });

  it("rejects empty labels, empty models and models over the limit", async () => {
    const store = createLocalStore(root);
    await expect(store.save("frame", "  ", glb(1))).rejects.toMatchObject({ status: 400 });
    await expect(store.save("frame", "Original", new Uint8Array())).rejects.toMatchObject({ status: 400 });
    await expect(store.save("frame", "Original", new Uint8Array(MAX_GLB_BYTES + 1))).rejects.toMatchObject({
      status: 413,
    });
    expect(await store.list("frame")).toEqual([]);
  });
});
