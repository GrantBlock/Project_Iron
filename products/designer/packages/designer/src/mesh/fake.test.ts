// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { blockedCalls } from "../../test/no-network";
import { checkGltf } from "../../test/gltf-check";
import { MeshProviderError } from "./errors";
import { FAKE_MESH_DELAY_MS, FakeMeshProvider } from "./fake";
import { boxesToGlb, GlbError, hasGlbMagic, parseGlb } from "./glb";
import { SAMPLE_GENERATOR, sampleKindFor } from "./samples";

afterEach(() => {
  vi.useRealTimers();
});

/** Part names as the P08 prototype groups nodes: "roller_bed_3" -> "Roller bed". */
const partName = (node: string) => {
  const name = node.replace(/_\d+$/, "").replace(/_/g, " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
};

describe("FakeMeshProvider", () => {
  it("is the demo provider and runs a task for the default 1.5 s", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-10T07:00:00Z") });
    const provider = new FakeMeshProvider();
    expect(provider).toMatchObject({ name: "fake", demo: true });
    expect(FAKE_MESH_DELAY_MS).toBe(1500);
    const id = await provider.generate({ prompt: "A roller conveyor" });
    expect(id).toMatch(/^fake-[a-z0-9]+-[a-z0-9]{12}$/);
    expect(await provider.status(id)).toEqual({ id, state: "pending", progress: 0 });
    vi.advanceTimersByTime(750);
    expect(await provider.status(id)).toEqual({ id, state: "in_progress", progress: 50 });
    await expect(provider.downloadGlb(id)).rejects.toMatchObject({ code: "not_ready" });
    vi.advanceTimersByTime(750);
    expect(await provider.status(id)).toEqual({ id, state: "succeeded", progress: 100 });
    expect(hasGlbMagic(await provider.downloadGlb(id))).toBe(true);
  });

  it("succeeds at once with delay 0 and returns a valid GLB 2.0 marked as a sample", async () => {
    const provider = new FakeMeshProvider({ delayMs: 0 });
    const id = await provider.generate({ prompt: "  A roller conveyor, 2.4 m  " });
    expect((await provider.status(id)).state).toBe("succeeded");
    const glb = await provider.downloadGlb(id);

    // Header: magic "glTF", version 2, total length; then a JSON chunk and a BIN chunk.
    const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    expect(new TextDecoder().decode(glb.subarray(0, 4))).toBe("glTF");
    expect(view.getUint32(4, true)).toBe(2);
    expect(view.getUint32(8, true)).toBe(glb.byteLength);
    expect(new TextDecoder().decode(glb.subarray(16, 20))).toBe("JSON");
    const jsonLength = view.getUint32(12, true);
    expect(jsonLength % 4).toBe(0);
    expect(new TextDecoder().decode(glb.subarray(20 + jsonLength + 4, 20 + jsonLength + 8))).toBe("BIN\0");
    expect(glb.byteLength % 4).toBe(0);

    const { json } = checkGltf(glb);
    expect(json.asset).toMatchObject({
      version: "2.0",
      generator: SAMPLE_GENERATOR,
      extras: { sample: true, sampleKind: "conveyor", prompt: "A roller conveyor, 2.4 m" },
    });
    const names = json.nodes!.map((n) => n.name!);
    expect(new Set(names).size).toBe(names.length); // one named node per box
    expect([...new Set(names.map(partName))]).toEqual(["Frame", "Roller bed", "Guard rails", "Gearbox", "Drive motor", "Control box"]);
    expect(names.filter((n) => n.startsWith("roller_bed_"))).toHaveLength(14);
    expect(json.materials!.map((m) => m.name)).toEqual(["matte_gray", "brushed_aluminum", "robot_gray", "charcoal"]);
  });

  it("picks the sample from the prompt", async () => {
    expect(sampleKindFor("conveyor with a control box")).toBe("conveyor");
    expect(sampleKindFor("A steel work table")).toBe("table");
    expect(sampleKindFor("a block 200 mm long")).toBe("block");
    expect(sampleKindFor("something else")).toBe("conveyor");
    const provider = new FakeMeshProvider({ delayMs: 0 });
    const table = checkGltf(await provider.downloadGlb(await provider.generate({ prompt: "Work table" })));
    expect([...new Set(table.json.nodes!.map((n) => partName(n.name!)))]).toEqual(["Table top", "Leg"]);
    const block = checkGltf(await provider.downloadGlb(await provider.generate({ prompt: "A block" })));
    expect(block.json.nodes!.map((n) => n.name)).toEqual(["block_1"]);
  });

  it("refines a finished task into a new task with the same sample, marked as refined", async () => {
    vi.useFakeTimers();
    const provider = new FakeMeshProvider({ delayMs: 100 });
    const source = await provider.generate({ prompt: "Work table" });
    await expect(provider.refine({ taskId: source })).rejects.toMatchObject({ code: "not_ready" });
    vi.advanceTimersByTime(100);
    const refined = await provider.refine({ taskId: source, prompt: "brushed steel" });
    expect(refined).not.toBe(source);
    expect((await provider.status(refined)).state).toBe("pending");
    vi.advanceTimersByTime(100);
    const { json } = checkGltf(await provider.downloadGlb(refined));
    expect(json.asset.extras).toMatchObject({ sample: true, sampleKind: "table", refinedFrom: source, prompt: "brushed steel" });
  });

  it("checks its input and reports unknown tasks", async () => {
    const provider = new FakeMeshProvider({ delayMs: 0 });
    await expect(provider.generate({ prompt: "   " })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(provider.generate({ prompt: "x".repeat(601) })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(provider.status("../etc")).rejects.toMatchObject({ code: "invalid_input" });
    await expect(provider.status("fake-unknown")).rejects.toBeInstanceOf(MeshProviderError);
    await expect(provider.status("fake-unknown")).rejects.toMatchObject({ code: "not_found" });
    await expect(provider.refine({ taskId: "fake-unknown" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("returns a copy of the GLB each time and keeps at most maxTasks tasks", async () => {
    const provider = new FakeMeshProvider({ delayMs: 0, maxTasks: 2 });
    const first = await provider.generate({ prompt: "a block" });
    const glb = await provider.downloadGlb(first);
    glb[0] = 0;
    expect(hasGlbMagic(await provider.downloadGlb(first))).toBe(true);
    await provider.generate({ prompt: "a block" });
    await provider.generate({ prompt: "a block" });
    await expect(provider.status(first)).rejects.toMatchObject({ code: "not_found" });
  });

  it("makes no network call", async () => {
    const provider = new FakeMeshProvider({ delayMs: 0 });
    await provider.downloadGlb(await provider.generate({ prompt: "conveyor" }));
    expect(fetch).not.toHaveBeenCalled();
    expect(blockedCalls).toEqual([]);
  });
});

describe("GLB writer and reader", () => {
  it("rejects files that are not GLB 2.0", () => {
    const good = boxesToGlb({
      boxes: [{ name: "a_1", center: [0, 0, 0], size: [1, 2, 3], material: "m" }],
      materials: [{ name: "m", color: [1, 1, 1, 1], metallic: 0, roughness: 1 }],
      generator: "test",
    });
    expect(checkGltf(good).json.accessors![0]).toMatchObject({ min: [-0.5, -1, -1.5], max: [0.5, 1, 1.5] });
    const broken = (mutate: (copy: Uint8Array, view: DataView) => void) => {
      const copy = good.slice();
      mutate(copy, new DataView(copy.buffer));
      return () => parseGlb(copy);
    };
    expect(() => parseGlb(new Uint8Array([1, 2, 3]))).toThrow(GlbError);
    expect(broken((c) => (c[0] = 0x00))).toThrow("Not a GLB file");
    expect(broken((_, v) => v.setUint32(4, 1, true))).toThrow("Not glTF 2.0");
    expect(broken((_, v) => v.setUint32(8, 99, true))).toThrow("GLB length");
    expect(broken((_, v) => v.setUint32(16, 0, true))).toThrow("First chunk is not JSON");
    expect(broken((c) => (c[20] = 0x7b + 1))).toThrow("not valid JSON");
    expect(() => parseGlb(good.subarray(0, good.byteLength - 4))).toThrow();
    expect(() =>
      boxesToGlb({ boxes: [{ name: "a", center: [0, 0, 0], size: [1, 1, 1], material: "missing" }], materials: [], generator: "t" }),
    ).toThrow("Unknown material missing");
  });
});
