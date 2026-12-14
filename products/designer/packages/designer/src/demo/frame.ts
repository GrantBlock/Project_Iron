/**
 * The sample design: the P08 prototype's palletizer frame (`?project=frame`), shown in Demo mode
 * while the host has no saved model (A). Values are the prototype's, worked out from its geometry
 * (reference/README.md, "Sample design"); materials are (A) in the prototype too.
 */
import type { Design, DesignPart, DesignVersion, SizeMm } from "../design";

const part = (name: string, bodies: number, size: SizeMm, material: string): DesignPart => ({ name, bodies, size, material });

/** The parts that do not change between the three sample versions. */
const DRIVE_AND_CONTROLS = [
  part("Gearbox", 1, [230, 250, 250], "Cast iron (A)"),
  part("Drive motor", 1, [330, 205, 210], "Aluminum housing (A)"),
  part("Control box", 1, [300, 160, 420], "Stainless steel (A)"),
];

const VERSIONS: DesignVersion[] = [
  {
    id: "original",
    name: "Original",
    note: "Vault v1",
    size: [2925, 985, 885],
    model: { kind: "frame", length: 2400, width: 800, rollers: 14 },
    parts: [
      part("Frame", 10, [2400, 780, 700], "Steel, painted (A)"),
      part("Roller bed", 14, [2156, 700, 53], "Steel tube (A)"),
      part("Guard rails", 8, [2400, 810, 165], "Steel plate (A)"),
      ...DRIVE_AND_CONTROLS,
    ],
  },
  {
    id: "alternative-a",
    name: "Alternative A",
    note: "1,000 mm wide",
    size: [2925, 1185, 885],
    model: { kind: "frame", length: 2400, width: 1000, rollers: 14 },
    parts: [
      part("Frame", 10, [2400, 980, 700], "Steel, painted (A)"),
      part("Roller bed", 14, [2156, 900, 53], "Steel tube (A)"),
      part("Guard rails", 8, [2400, 1010, 165], "Steel plate (A)"),
      ...DRIVE_AND_CONTROLS,
    ],
  },
  {
    id: "alternative-b",
    name: "Alternative B",
    note: "3,000 mm long",
    size: [3525, 985, 885],
    model: { kind: "frame", length: 3000, width: 800, rollers: 18 },
    parts: [
      part("Frame", 10, [3000, 780, 700], "Steel, painted (A)"),
      part("Roller bed", 18, [2756, 700, 53], "Steel tube (A)"),
      part("Guard rails", 8, [3000, 810, 165], "Steel plate (A)"),
      ...DRIVE_AND_CONTROLS,
    ],
  },
];

/** A fresh copy of the sample design (callers may keep it in state). */
export function demoDesign(): Design {
  return {
    id: "palletizer-frame",
    name: "Palletizer frame",
    project: "BC-Q-26041",
    versions: VERSIONS.map((v) => ({ ...v, parts: v.parts.map((p) => ({ ...p })) })),
    messages: [
      { role: "user", text: "Make the conveyor 200 mm wider and keep the rollers evenly spaced.", reference: "palletizer-frame.step · Vault" },
      {
        role: "assistant",
        text: "I made Alternative A. The frame is now 1,000 mm wide, the rollers and cross members are 200 mm longer, and the spacing is unchanged. The original stays in Vault as it was.",
      },
      { role: "user", text: "Now make the original 600 mm longer with four more rollers." },
      {
        role: "assistant",
        text: "I made Alternative B from the original: 3,000 mm long with 18 rollers. Pick a version below the model to compare them.",
      },
    ],
  };
}

/** Sample chats for the sidebar's Recents list (the prototype's, A). */
export const DEMO_RECENTS: readonly string[] = [
  "GitHub branch organization workflow",
  "Downtime by cause from stoppage CSV",
  "Gear ratio for a hoist drive",
  "Compare 304 and 316 stainless for washdown",
  "Cable tray fill calculation",
  "Compressed air leak estimate",
  "PLC tag naming convention",
  "Quote template wording",
];
