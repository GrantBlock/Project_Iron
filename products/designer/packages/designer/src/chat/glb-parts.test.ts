import { describe, expect, it } from "vitest";
import { boxesToGlb, encodeGlb, GlbError, parseGlb, type GltfJson } from "../mesh/glb";
import { sampleGlb } from "../mesh/samples";
import { loadGlbModel } from "../viewer/model";
import { partLabel } from "../viewer/parts";
import { MAX_OBJECTS, partNameOf, partsFromGlb } from "./glb-parts";

const MAT = [{ name: "steel", color: [0.5, 0.5, 0.5, 1] as [number, number, number, number], metallic: 0.5, roughness: 0.5 }];

/** A GLB of unit-ish boxes named `names`, then `edit` on its JSON (wrappers, transforms). */
function glbWith(names: string[], edit: (json: GltfJson) => void = () => {}): Uint8Array {
  const boxes = names.map((name, i) => ({ name, center: [i, 0.05, 0] as [number, number, number], size: [0.1, 0.1, 0.1] as [number, number, number], material: "steel" }));
  const { json, bin } = parseGlb(boxesToGlb({ boxes, materials: MAT, generator: "t" }));
  edit(json);
  return encodeGlb(json, bin!);
}

describe("partsFromGlb", () => {
  it("groups the conveyor sample's nodes into the prototype's six parts, sizes in mm", () => {
    const { parts, size } = partsFromGlb(sampleGlb("conveyor"));
    expect(parts.map((p) => [p.name, p.bodies])).toEqual([
      ["Frame", 10],
      ["Roller bed", 14],
      ["Guard rails", 8],
      ["Gearbox", 1],
      ["Drive motor", 1],
      ["Control box", 1],
    ]);
    expect(parts.find((p) => p.name === "Gearbox")).toMatchObject({ size: [230, 250, 250], material: "Charcoal" });
    expect(parts.find((p) => p.name === "Frame")!.size).toEqual([2400, 780, 700]);
    expect(size[2]).toBe(885);
  });

  it("names parts with the viewer's rule (partLabel)", () => {
    for (const n of ["roller_bed_3", "Roller_Bed_3", "frame-1", "Leg-2", "motor2", "", "Control box"]) expect(partNameOf(n)).toBe(partLabel(n));
    expect(partNameOf("Roller_Bed_3")).toBe("Roller Bed");
    expect(partNameOf("frame-1")).toBe("Frame");
    expect(partNameOf(undefined)).toBe("Part");
  });

  it("agrees with the viewer: 'Roller_Bed_3', 'frame-1' and a nested wrapper node", async () => {
    // Scene: one unnamed wrapper -> one named-less inner wrapper (scaled 2x, moved) -> the bodies.
    const glb = glbWith(["Roller_Bed_3", "Roller_Bed_4", "frame-1", "frame-2"], (json) => {
      const bodies = json.nodes!.map((_, i) => i);
      json.nodes!.push({ children: bodies, scale: [2, 2, 2], translation: [0, 1, 0] }, { children: [bodies.length] });
      json.scenes = [{ nodes: [bodies.length + 1] }];
    });
    const { parts, size } = partsFromGlb(glb);
    expect(parts.map((p) => [p.name, p.bodies])).toEqual([
      ["Roller Bed", 2],
      ["Frame", 2],
    ]);
    // Boxes are 0.1 m, scaled 2x by the inner wrapper: 200 mm each way; the frame spans x 2..3 (x2).
    expect(parts[0].size).toEqual([2200, 200, 200]);
    expect(parts[1].size).toEqual([2200, 200, 200]);
    expect(size).toEqual([6200, 200, 200]);
    const model = await loadGlbModel(glb);
    expect(model.partList).toEqual(parts.map((p) => ({ name: p.name, bodies: p.bodies })));
  });

  it("reads only the part level: a named top-level node holds its child bodies", async () => {
    const glb = glbWith(["leg_1", "leg_2", "top"], (json) => {
      json.nodes!.push({ name: "Table_1", children: [0, 1, 2] }, { name: "lamp", mesh: 0 });
      json.scenes = [{ nodes: [3, 4] }];
    });
    const { parts } = partsFromGlb(glb);
    expect(parts.map((p) => [p.name, p.bodies])).toEqual([
      ["Table", 3],
      ["Lamp", 1],
    ]);
    const model = await loadGlbModel(glb);
    expect(model.partList).toEqual(parts.map((p) => ({ name: p.name, bodies: p.bodies })));
  });

  it("a node listed twice is built once: a 30-level doubled tree finishes fast", () => {
    const glb = glbWith(["leaf_1"], (json) => {
      // node 0 is the leaf body; nodes 1..30 each list the next one down twice.
      for (let i = 1; i <= 30; i++) json.nodes!.push({ name: `wrap_${i}`, children: [i - 1, i - 1] });
      json.scenes = [{ nodes: [30, 30] }];
    });
    const started = performance.now();
    const { parts } = partsFromGlb(glb);
    expect(performance.now() - started).toBeLessThan(500);
    expect(parts.map((p) => [p.name, p.bodies])).toEqual([["Leaf", 1]]);
    // A cycle stops too.
    const cyclic = glbWith(["a_1"], (json) => {
      json.nodes!.push({ name: "loop", children: [0, 1] });
      json.scenes = [{ nodes: [1] }];
    });
    expect(partsFromGlb(cyclic).parts.map((p) => p.name)).toEqual(["A"]);
  });

  it("refuses a file past the node and primitive budget", () => {
    const glb = glbWith(["big_1"], (json) => {
      const prim = json.meshes![0].primitives[0];
      json.meshes![0].primitives = Array.from({ length: 1000 }, () => ({ ...prim }));
      for (let i = 0; i < 120; i++) json.nodes!.push({ name: `copy_${i}`, mesh: 0 });
      json.scenes = [{ nodes: json.nodes!.map((_, i) => i) }];
    });
    expect(MAX_OBJECTS).toBe(100_000);
    expect(() => partsFromGlb(glb)).toThrow(/more than 100000 nodes/);
  });

  it("refuses a GLB without meshes", () => {
    const empty = boxesToGlb({ boxes: [], materials: [], generator: "t" });
    expect(() => partsFromGlb(empty)).toThrow(GlbError);
    expect(() => partsFromGlb(new Uint8Array([1, 2, 3]))).toThrow(GlbError);
  });
});
