import { describe, expect, it } from "vitest";
import { boxesToGlb, GlbError } from "../mesh/glb";
import { sampleGlb } from "../mesh/samples";
import { partNameOf, partsFromGlb } from "./glb-parts";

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

  it("names parts from node names", () => {
    expect(partNameOf("roller_bed_3")).toBe("Roller bed");
    expect(partNameOf("Leg-2")).toBe("Leg");
    expect(partNameOf(undefined)).toBe("Mesh");
    expect(partNameOf("42")).toBe("Mesh");
  });

  it("refuses a GLB without meshes", () => {
    const empty = boxesToGlb({ boxes: [], materials: [], generator: "t" });
    expect(() => partsFromGlb(empty)).toThrow(GlbError);
    expect(() => partsFromGlb(new Uint8Array([1, 2, 3]))).toThrow(GlbError);
  });
});
