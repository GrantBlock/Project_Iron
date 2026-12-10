// Sample models for the fake mesh provider (Demo mode), built from boxes in code: no files.
// Sizes follow the P08 prototype's conveyor cell (mm there, metres here, Y up). Node names use the
// prototype's "part_n" convention, so "frame_1" … "frame_10" read as the part "Frame", and the
// material names are the prototype's (matte_gray, brushed_aluminum, ...). Every sample says it is
// one: generator "Designer sample" and asset.extras.sample = true.
import { boxesToGlb, type GlbBox, type GlbMaterial } from "./glb";

export const SAMPLE_GENERATOR = "Designer sample";

export type SampleKind = "conveyor" | "table" | "block";

type Vec3 = [number, number, number];
/** Centre and size of a box, in millimetres. */
type MmBox = { c: Vec3; s: Vec3 };
const box = (c: Vec3, s: Vec3): MmBox => ({ c, s });

const MATERIALS: GlbMaterial[] = [
  { name: "matte_gray", color: [0.18, 0.19, 0.2, 1], metallic: 0.3, roughness: 0.7 },
  { name: "brushed_aluminum", color: [0.62, 0.64, 0.66, 1], metallic: 0.9, roughness: 0.35 },
  { name: "robot_gray", color: [0.45, 0.46, 0.47, 1], metallic: 0.2, roughness: 0.6 },
  { name: "charcoal", color: [0.05, 0.05, 0.06, 1], metallic: 0.3, roughness: 0.6 },
];

const metres = (v: Vec3): Vec3 => [v[0] / 1000, v[1] / 1000, v[2] / 1000];

/** The boxes of one part, named "name_1", "name_2", ... */
function part(name: string, material: string, boxes: MmBox[]): GlbBox[] {
  return boxes.map(({ c, s }, i) => ({ name: `${name}_${i + 1}`, material, center: metres(c), size: metres(s) }));
}

/** The P08 conveyor cell: 2,400 mm long, 800 mm wide, 14 rollers. */
function conveyor(): GlbBox[] {
  const L = 2400;
  const wid = 800;
  const nr = 14;
  const hw = wid / 2;
  const e = L / 2 - 60;
  const sides = [-(hw - 40), hw - 40];
  const frame = [
    ...[-e, e].flatMap((x) => sides.map((z) => box([x, 350, z], [60, 700, 60]))), // legs
    ...sides.map((z) => box([0, 660, z], [L, 80, 60])), // side rails
    ...[-e, -e / 3, e / 3, e].map((x) => box([x, 610, 0], [60, 60, wid - 80])), // cross members
  ];
  const rollers = Array.from({ length: nr }, (_, k) => box([-(L / 2 - 150) + (k * (L - 300)) / (nr - 1), 708, 0], [56, 56, wid - 100]));
  const guards = [-(hw - 10), hw - 10].flatMap((z) => [
    box([0, 830, z], [L, 110, 20]),
    ...[-(L / 2 - 100), 0, L / 2 - 100].map((x) => box([x, 760, z], [30, 80, 30])),
  ]);
  return [
    ...part("frame", "matte_gray", frame),
    ...part("roller_bed", "brushed_aluminum", rollers),
    ...part("guard_rails", "robot_gray", guards),
    ...part("gearbox", "charcoal", [box([L / 2 + 85, 560, 0], [230, 250, 250])]),
    ...part("drive_motor", "brushed_aluminum", [box([L / 2 + 360, 560, 0], [330, 210, 210])]),
    ...part("control_box", "robot_gray", [box([-L / 2 + 300, 300, hw + 100], [300, 420, 160])]),
  ];
}

/** A work table: 1,200 × 600 mm top at 750 mm, four legs. */
function table(): GlbBox[] {
  return [
    ...part("table_top", "charcoal", [box([0, 730, 0], [1200, 40, 600])]),
    ...part("leg", "matte_gray", [-550, 550].flatMap((x) => [-250, 250].map((z) => box([x, 355, z], [50, 710, 50])))),
  ];
}

/** One block, 200 × 100 × 150 mm. */
function block(): GlbBox[] {
  return part("block", "robot_gray", [box([0, 50, 0], [200, 100, 150])]);
}

const BUILD: Record<SampleKind, () => GlbBox[]> = { conveyor, table, block };

/** Which sample fits a prompt: a conveyor unless it asks for a table or a plain block. */
export function sampleKindFor(prompt: string): SampleKind {
  if (/\bconveyor/i.test(prompt)) return "conveyor";
  if (/\b(table|desk|bench|workbench)/i.test(prompt)) return "table";
  if (/\b(block|box|cube|crate|brick)\b/i.test(prompt)) return "block";
  return "conveyor";
}

/** The sample as a GLB, marked as a sample in `asset.generator` and `asset.extras`. */
export function sampleGlb(kind: SampleKind, extras: Record<string, unknown> = {}): Uint8Array {
  return boxesToGlb({
    boxes: BUILD[kind](),
    materials: MATERIALS,
    generator: SAMPLE_GENERATOR,
    extras: { ...extras, sample: true, sampleKind: kind },
  });
}
