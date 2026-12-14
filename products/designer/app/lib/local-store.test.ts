import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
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

  it("rejects bytes that are not a GLB", async () => {
    const store = createLocalStore(root);
    await expect(store.save("frame", "Original", new Uint8Array([1, 2, 3, 4, 5]))).rejects.toMatchObject({
      status: 400,
      message: "Not a GLB file",
    });
    await expect(store.save("frame", "Original", new Uint8Array([0x67, 0x6c, 0x54]))).rejects.toMatchObject({ status: 400 });
    expect(await store.list("frame")).toEqual([]);
  });

  it("serializes concurrent saves to one model: distinct ids, both files intact", async () => {
    const [a, b] = await Promise.all([
      createLocalStore(root).save("frame", "Alternative A", glb(1)),
      createLocalStore(root).save("frame", "Alternative B", glb(2)),
    ]);
    expect([a.id, b.id].sort()).toEqual(["v1", "v2"]);
    const store = createLocalStore(root);
    expect((await store.list("frame")).map((v) => v.label).sort()).toEqual(["Alternative A", "Alternative B"]);
    expect(await store.read("frame", a.id)).toEqual(glb(1));
    expect(await store.read("frame", b.id)).toEqual(glb(2));
    expect((await readdir(path.join(root, "models", "frame"))).sort()).toEqual(["index.json", "v1.glb", "v2.glb"]);
  });

  it("serializes many concurrent saves", async () => {
    const versions = await Promise.all(
      Array.from({ length: 8 }, (_, i) => createLocalStore(root).save("frame", `Version ${i}`, glb(i))),
    );
    expect(new Set(versions.map((v) => v.id)).size).toBe(8);
    for (const [i, v] of versions.entries()) expect(await createLocalStore(root).read("frame", v.id)).toEqual(glb(i));
  });

  it("never overwrites a GLB left behind without an index entry", async () => {
    const store = createLocalStore(root);
    await store.save("frame", "Original", glb(1));
    await writeFile(path.join(root, "models", "frame", "v2.glb"), glb(9));
    const next = await store.save("frame", "Alternative A", glb(2));
    expect(next.id).toBe("v3");
    expect(await store.read("frame", "v3")).toEqual(glb(2));
    expect(await readFile(path.join(root, "models", "frame", "v2.glb"))).toEqual(Buffer.from(glb(9)));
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
