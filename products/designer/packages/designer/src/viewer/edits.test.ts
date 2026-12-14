import { Box3, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { applyChatResult } from "../chat/apply";
import { demoDesign } from "../demo/frame";
import { sampleGlb } from "../mesh/samples";
import { applyModelEdits, noEdits } from "./edits";
import { buildFrameModel, loadGlbModel } from "./model";

/** `[L, W, H]` of a box, in model units. */
const lwh = (box: Box3) => {
  const s = box.getSize(new Vector3());
  return [s.x, s.z, s.y].map((n) => Math.round(n));
};
const partBox = (model: ReturnType<typeof buildFrameModel>, name: string) => new Box3().setFromObject(model.parts.get(name)!);

const design = demoDesign();
const original = design.versions[0];

/** The viewer model of the version a chat reply makes from Original. */
function chatVersionModel(operations: Parameters<typeof applyChatResult>[2]["operations"]) {
  const version = applyChatResult(design, "original", { reply: "", operations }).version!;
  const m = version.model!;
  if (m.kind !== "frame") throw new Error("expected the frame");
  return { version, model: applyModelEdits(buildFrameModel(m), m.edits, 1) };
}

describe("chat-made versions in the viewer (D07 on D04)", () => {
  it("the sample frame's bounds are the design's overall size", () => {
    expect(lwh(buildFrameModel({ length: 2400, width: 800, rollers: 14 }).bounds)).toEqual([...original.size]);
  });

  it("'200 mm wider' draws the frame 1,185 mm wide, standing on the same ground", () => {
    const { version, model } = chatVersionModel([{ type: "transform", scale_xyz_mm: [2925, 1185, 885] }]);
    expect(version.model).toMatchObject({ kind: "frame", length: 2400, width: 800, rollers: 14, edits: { scale: [1, 1.203046, 1] } });
    expect(lwh(model.bounds)).toEqual([2925, 1185, 885]);
    expect(model.bounds.min.y).toBeCloseTo(0, 3);
    expect(model.grid.y).toBeCloseTo(model.bounds.min.y, 6);
  });

  it("a part resize, move and turn reach that part only", () => {
    const before = buildFrameModel({ length: 2400, width: 800, rollers: 14 });
    const { model } = chatVersionModel([{ type: "transform", part: "Gearbox", scale_xyz_mm: [230, 500, 250], translate_mm: [0, 0, 100] }]);
    expect(lwh(partBox(model, "Gearbox"))).toEqual([230, 500, 250]);
    const lift = partBox(model, "Gearbox").getCenter(new Vector3()).y - partBox(before, "Gearbox").getCenter(new Vector3()).y;
    expect(Math.round(lift)).toBe(100);
    expect(lwh(partBox(model, "Frame"))).toEqual(lwh(partBox(before, "Frame")));
    const turned = chatVersionModel([{ type: "transform", part: "Control box", rotate_deg: [0, 0, 90] }]).model;
    expect(lwh(partBox(turned, "Control box"))).toEqual([160, 300, 420]);
  });

  it("edits add up over versions (C from Original, D from C)", () => {
    const c = applyChatResult(design, "original", { reply: "", operations: [{ type: "transform", scale_xyz_mm: [2925, 1185, 885] }] });
    const d = applyChatResult(c.design, c.version!.id, { reply: "", operations: [{ type: "transform", scale_xyz_mm: [2925, 1185, 985] }] }).version!;
    const m = d.model!;
    if (m.kind !== "frame") throw new Error("expected the frame");
    expect(lwh(applyModelEdits(buildFrameModel(m), m.edits, 1).bounds)).toEqual([2925, 1185, 985]);
  });

  it("material and visibility edits keep the geometry; hidden parts go with the version", () => {
    const { version, model } = chatVersionModel([
      { type: "set_material", material: "Steel" },
      { type: "set_visibility", part: "Guard rails", shown: false },
    ]);
    expect(noEdits(version.model!.edits)).toBe(true);
    expect(version.hidden).toEqual(["Guard rails"]);
    expect(lwh(model.bounds)).toEqual([...original.size]);
  });

  it("moves on a GLB model are mm turned into metres", async () => {
    const plain = await loadGlbModel(sampleGlb("block"));
    const moved = applyModelEdits(await loadGlbModel(sampleGlb("block")), { parts: { Block: { offsetMm: [100, 0, 0] } } }, 0.001);
    expect(moved.bounds.min.x - plain.bounds.min.x).toBeCloseTo(0.1, 6);
  });
});
