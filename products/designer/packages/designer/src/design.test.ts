import { describe, expect, it } from "vitest";
import { DEMO_RECENTS, demoDesign } from "./demo/frame";
import { detailsFor, formatBodies, formatMm, formatSize, nextAlternativeName, SIZE_LABEL } from "./design";

describe("formatting", () => {
  it("writes whole millimetres with a thousands comma", () => {
    expect(formatMm(2925)).toBe("2,925");
    expect(formatMm(984.6)).toBe("985");
    expect(formatSize([2925, 1185, 885])).toBe("2,925 × 1,185 × 885 mm");
  });

  it("counts bodies", () => {
    expect(formatBodies(1)).toBe("1 body");
    expect(formatBodies(14)).toBe("14 bodies");
  });

  it("names the next alternative after the existing versions", () => {
    expect(nextAlternativeName(1)).toBe("Alternative A");
    expect(nextAlternativeName(3)).toBe("Alternative C");
    expect(nextAlternativeName(26)).toBe("Alternative Z");
    expect(nextAlternativeName(27)).toBe("Alternative AA");
  });
});

describe("detailsFor", () => {
  const [original, altA, altB] = demoDesign().versions;

  it("nothing selected: the version's parts, bodies, overall size and units", () => {
    expect(detailsFor(original, null)).toEqual({
      title: "Original",
      rows: { Parts: "6", Bodies: "35", [SIZE_LABEL]: "2,925 × 985 × 885 mm", Units: "Millimeters" },
    });
    expect(detailsFor(altA, null).rows[SIZE_LABEL]).toBe("2,925 × 1,185 × 885 mm");
    expect(detailsFor(altB, null).rows).toMatchObject({ Bodies: "39", [SIZE_LABEL]: "3,525 × 985 × 885 mm" });
  });

  it("a part selected: its bodies, size and material", () => {
    expect(detailsFor(original, "Roller bed")).toEqual({
      title: "Roller bed",
      rows: { Bodies: "14", [SIZE_LABEL]: "2,156 × 700 × 53 mm", Material: "Steel tube (A)" },
    });
  });

  it("an unknown selection falls back to the version", () => {
    expect(detailsFor(original, "Wheel").title).toBe("Original");
  });
});

describe("demoDesign", () => {
  it("is the prototype's palletizer frame: three versions, six parts, four messages", () => {
    const d = demoDesign();
    expect(d.name).toBe("Palletizer frame");
    expect(d.versions.map((v) => [v.name, v.note])).toEqual([
      ["Original", "Vault v1"],
      ["Alternative A", "1,000 mm wide"],
      ["Alternative B", "3,000 mm long"],
    ]);
    for (const v of d.versions) expect(v.parts.map((p) => p.name)).toEqual(["Frame", "Roller bed", "Guard rails", "Gearbox", "Drive motor", "Control box"]);
    expect(d.messages[0].reference).toBe("palletizer-frame.step · Vault");
    expect(d.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(DEMO_RECENTS.length).toBeGreaterThan(0);
  });

  it("returns a fresh copy each time", () => {
    const a = demoDesign();
    a.versions[0].parts[0].bodies = 99;
    a.messages.length = 0;
    expect(demoDesign().versions[0].parts[0].bodies).toBe(10);
    expect(demoDesign().messages).toHaveLength(4);
  });
});
