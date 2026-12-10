import { afterEach, describe, expect, it, vi } from "vitest";
import { partsFromGlb } from "../chat/glb-parts";
import { demoDesign } from "../demo/frame";
import type { DesignVersion } from "../design";
import { parseGlb } from "../mesh/glb";
import { sampleGlb } from "../mesh/samples";
import { buildFrameModel, loadGlbModel } from "../viewer/model";
import { downloadBytes, downloadFileName, exportGlb, exportStl } from "./export";

const [original, , altB] = demoDesign().versions;
const PART_NAMES = original.parts.map((p) => p.name);

/** Names of the GLB scene's top-level nodes (the parts). */
function partNodeNames(glb: Uint8Array): string[] {
  const { json } = parseGlb(glb);
  return (json.scenes![json.scene ?? 0].nodes ?? []).map((i) => json.nodes![i].name ?? "");
}

/** A binary STL's triangle count, after checking its size is 84 + 50 n. */
function stlTriangles(stl: Uint8Array): number {
  expect(stl.byteLength).toBeGreaterThanOrEqual(84);
  const n = new DataView(stl.buffer, stl.byteOffset, stl.byteLength).getUint32(80, true);
  expect(stl.byteLength).toBe(84 + 50 * n);
  return n;
}

/** The bounding box of a binary STL's vertices: [min xyz, max xyz]. */
function stlBounds(stl: Uint8Array): [number[], number[]] {
  const view = new DataView(stl.buffer, stl.byteOffset, stl.byteLength);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const n = view.getUint32(80, true);
  for (let t = 0; t < n; t++) {
    const at = 84 + t * 50 + 12; // skip the normal
    for (let v = 0; v < 3; v++) {
      for (let k = 0; k < 3; k++) {
        const x = view.getFloat32(at + v * 12 + k * 4, true);
        min[k] = Math.min(min[k], x);
        max[k] = Math.max(max[k], x);
      }
    }
  }
  return [min, max];
}

/** Triangles of the sample frame with `version`'s sizes (non-indexed: 3 positions each). */
function frameTriangles(version: DesignVersion, hidden: string[] = []): number {
  if (version.model?.kind !== "frame") throw new Error("not a frame");
  let n = 0;
  for (const [name, group] of buildFrameModel(version.model).parts) {
    if (hidden.includes(name)) continue;
    group.traverse((o) => {
      const g = (o as { geometry?: { getAttribute(n: string): { count: number } | undefined; index: unknown } }).geometry;
      if (o.type === "Mesh" && g) n += g.getAttribute("position")!.count / 3;
    });
  }
  return n;
}

describe("exportGlb", () => {
  it("writes a GLB that parses, with one node per part and every body, in metres", async () => {
    const glb = await exportGlb(original, { designName: "Palletizer frame" });
    const { json, bin } = parseGlb(glb);
    expect(bin).not.toBeNull();
    expect(partNodeNames(glb)).toEqual(PART_NAMES);
    const meshNodes = json.nodes!.filter((n) => n.mesh !== undefined);
    expect(meshNodes).toHaveLength(original.parts.reduce((s, p) => s + p.bodies, 0));
    expect(meshNodes.slice(0, 2).map((n) => n.name)).toEqual(["Frame_1", "Frame_2"]);
    // Read back with the shared part rule: the design's parts, bodies and (to the mm) sizes.
    const back = partsFromGlb(glb);
    expect(back.parts.map((p) => [p.name, p.bodies])).toEqual(original.parts.map((p) => [p.name, p.bodies]));
    back.size.forEach((v, i) => expect(Math.abs(v - original.size[i])).toBeLessThanOrEqual(1));
    // The version's details ride along in the scene's extras.
    expect(json.scenes![0].extras?.designer).toMatchObject({ format: 1, design: "Palletizer frame", name: "Original", note: "Vault v1", size: original.size });
    expect(json.materials!.map((m) => m.name)).toContain("Steel, painted (A)");
  });

  it("leaves out hidden parts (Download), and the viewer loads it with the visible parts", async () => {
    const hidden = ["Frame", "Gearbox"];
    const glb = await exportGlb(original, { hidden });
    expect(partNodeNames(glb)).toEqual(PART_NAMES.filter((n) => !hidden.includes(n)));
    const model = await loadGlbModel(glb);
    expect(model.partList).toEqual(original.parts.filter((p) => !hidden.includes(p.name)).map((p) => ({ name: p.name, bodies: p.bodies })));
  });

  it("refuses when every part is hidden or there is no model", async () => {
    await expect(exportGlb(original, { hidden: PART_NAMES })).rejects.toThrow(/nothing to export/);
    await expect(exportGlb({ ...original, model: undefined })).rejects.toThrow(/no model/);
  });

  it("draws the chat edits into the export (a 2x wider model)", async () => {
    const wide: DesignVersion = { ...original, model: { ...original.model!, edits: { scale: [1, 2, 1] } } };
    const { size } = partsFromGlb(await exportGlb(wide));
    expect(Math.abs(size[0] - original.size[0])).toBeLessThanOrEqual(1);
    expect(Math.abs(size[1] - 2 * original.size[1])).toBeLessThanOrEqual(2);
  });

  it("exports a GLB version (a mesh job's) with its parts, still in metres", async () => {
    const sample = sampleGlb("conveyor");
    const version: DesignVersion = { ...original, id: "g", name: "Alternative C", model: { kind: "glb", glb: sample } };
    const glb = await exportGlb(version);
    expect(partsFromGlb(glb).size).toEqual(partsFromGlb(sample).size);
    expect(partsFromGlb(glb).parts.map((p) => [p.name, p.bodies, p.size])).toEqual(partsFromGlb(sample).parts.map((p) => [p.name, p.bodies, p.size]));
  });
});

describe("exportStl", () => {
  it("writes a valid binary STL: 80-byte header, count, 50 bytes per triangle, in mm", async () => {
    const stl = await exportStl(original);
    expect(stlTriangles(stl)).toBe(frameTriangles(original));
    const [min, max] = stlBounds(stl);
    // x is L, y is H (Y up), z is W: the overall size in mm.
    expect(Math.round(max[0] - min[0])).toBe(original.size[0]);
    expect(Math.round(max[1] - min[1])).toBe(original.size[2]);
    expect(Math.round(max[2] - min[2])).toBe(original.size[1]);
  });

  it("follows the version and the hidden parts", async () => {
    const stl = await exportStl(altB, { hidden: ["Roller bed"] });
    expect(stlTriangles(stl)).toBe(frameTriangles(altB, ["Roller bed"]));
    const [min, max] = stlBounds(stl);
    expect(Math.round(max[0] - min[0])).toBe(altB.size[0]);
  });

  it("turns a GLB version's metres into mm", async () => {
    const stl = await exportStl({ ...original, model: { kind: "glb", glb: sampleGlb("conveyor") } });
    stlTriangles(stl);
    const [min, max] = stlBounds(stl);
    expect(Math.round(max[1] - min[1])).toBe(partsFromGlb(sampleGlb("conveyor")).size[2]);
  });
});

describe("downloadFileName", () => {
  it("joins the design and version names into a safe file name", () => {
    expect(downloadFileName("Palletizer frame", "Alternative A", "glb")).toBe("palletizer-frame-alternative-a.glb");
    expect(downloadFileName("Palletizer frame", "Original", "stl")).toBe("palletizer-frame-original.stl");
  });

  it("drops path separators, dots, control and reserved characters", () => {
    expect(downloadFileName("../../etc/passwd", "v1", "glb")).toBe("etc-passwd-v1.glb");
    expect(downloadFileName('a<b>:"c"|d?*\\e', "\u0000\nx", "stl")).toBe("a-b-c-d-e-x.stl");
    expect(downloadFileName("Rahmen größe", "Variante Ä", "glb")).toBe("rahmen-größe-variante-ä.glb");
  });

  it("falls back to 'model' and caps the length", () => {
    expect(downloadFileName("", "", "glb")).toBe("model.glb");
    expect(downloadFileName("...", "///", "stl")).toBe("model.stl");
    const long = downloadFileName("x".repeat(300), "y", "glb");
    expect(long.length).toBeLessThanOrEqual(104);
    expect(long.endsWith(".glb")).toBe(true);
    expect(long).not.toMatch(/-\.glb$/);
  });
});

describe("downloadBytes", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("clicks a hidden link to a Blob URL with the file name, then revokes the URL", async () => {
    vi.useFakeTimers();
    const create = vi.fn((blob: Blob) => {
      expect(blob.type).toBe("model/stl");
      expect(blob.size).toBe(3);
      return "blob:test/1";
    });
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const clicks: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this);
    });
    downloadBytes(new Uint8Array([1, 2, 3]), "a.stl", "model/stl");
    expect(clicks).toHaveLength(1);
    expect(clicks[0].download).toBe("a.stl");
    expect(clicks[0].getAttribute("href")).toBe("blob:test/1");
    expect(clicks[0].isConnected).toBe(false);
    expect(revoke).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledWith("blob:test/1");
  });
});
