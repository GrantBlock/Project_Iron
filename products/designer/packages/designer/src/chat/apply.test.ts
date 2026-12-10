import { describe, expect, it } from "vitest";
import { demoDesign } from "../demo/frame";
import { applyChatResult, buildChatRequest, chatContext, fitDesignContext, MAX_CHAT_DESIGN_BYTES } from "./apply";
import { validateChatRequest } from "./validate";

const design = demoDesign();
const apply = (operations: Parameters<typeof applyChatResult>[2]["operations"], from = "original", reply = "") => applyChatResult(design, from, { reply, operations });

describe("applyChatResult", () => {
  it("scales the whole model in mm: the overall size is the new size, parts scale by the same factors", () => {
    const { design: next, version, message, jobs } = apply([{ type: "transform", scale_xyz_mm: [2925, 1185, 885] }], "original", "200 mm wider.");
    expect(version).toMatchObject({ id: "v4", name: "Alternative C", note: "1,185 mm wide", size: [2925, 1185, 885] });
    expect(version!.parts.find((p) => p.name === "Frame")!.size).toEqual([2400, Math.round((780 * 1185) / 985), 700]);
    expect(next.versions.map((v) => v.name)).toEqual(["Original", "Alternative A", "Alternative B", "Alternative C"]);
    expect(design.versions).toHaveLength(3); // the input is not changed
    expect(message).toBe("200 mm wider.\n\nSaved as Alternative C, from Original: 2,925 × 1,185 × 885 mm.");
    expect(jobs).toEqual([]);
  });

  it("resizes, moves and turns one part; the overall box grows to hold it", () => {
    const { version } = apply([{ type: "transform", part: "gearbox", scale_xyz_mm: [230, 1200, 250], translate_mm: [10, 0, -5], rotate_deg: [0, 270, 0] }]);
    const gearbox = version!.parts.find((p) => p.name === "Gearbox")!;
    expect(gearbox).toMatchObject({ size: [230, 1200, 250], offsetMm: [10, 0, -5], rotationDeg: [0, -90, 0] });
    expect(version!.size).toEqual([2925, 1200, 885]);
    expect(version!.note).toBe("1,200 mm wide");
  });

  it("sets a material on one part or every part", () => {
    expect(apply([{ type: "set_material", part: "Frame", material: "Aluminum" }]).version!.parts.map((p) => p.material)[0]).toBe("Aluminum");
    const all = apply([{ type: "set_material", material: "Stainless steel" }]).version!;
    expect(new Set(all.parts.map((p) => p.material))).toEqual(new Set(["Stainless steel"]));
    expect(all.note).toBe("In stainless steel");
  });

  it("hides and shows parts in the new version", () => {
    const { version } = apply([
      { type: "set_visibility", part: "Guard rails", shown: false },
      { type: "set_visibility", part: "Gearbox", shown: false },
      { type: "set_visibility", part: "Gearbox", shown: true },
    ]);
    expect(version).toMatchObject({ hidden: ["Guard rails"], note: "Guard rails hidden" });
  });

  it("all edits of one reply make one version, from the version the message was sent from", () => {
    const { design: next, version } = apply(
      [
        { type: "transform", scale_xyz_mm: [3525, 985, 985] },
        { type: "set_material", part: "Roller bed", material: "Steel" },
      ],
      "alternative-b",
    );
    expect(next.versions).toHaveLength(4);
    expect(version).toMatchObject({ size: [3525, 985, 985], note: "985 mm tall" });
    expect(version!.parts[1]).toMatchObject({ bodies: 18, material: "Steel" });
  });

  it("notes unknown parts and makes no version when nothing applied", () => {
    const r = apply([{ type: "set_visibility", part: "Legs", shown: false }], "original", "Hidden.");
    expect(r.version).toBeNull();
    expect(r.design).toBe(design);
    expect(r.message).toBe('Hidden.\n\nThere is no part named "Legs" in Original.');
  });

  it("puts ask_user questions in the message", () => {
    const r = apply([{ type: "ask_user", question: "Which leg?" }]);
    expect(r).toMatchObject({ version: null, message: "Which leg?", jobs: [] });
  });

  it("turns mesh operations into jobs: generate, refine of a meshed version, refine of one without a mesh", () => {
    const meshed = { ...design, versions: [...design.versions, { ...design.versions[0], id: "m", name: "Alternative C", mesh: { taskId: "fake-9" } }] };
    const r = applyChatResult(meshed, "original", {
      reply: "OK",
      operations: [
        { type: "generate_mesh", prompt: "a table" },
        { type: "refine_mesh", version: "Alternative C", prompt: "rounder" },
        { type: "refine_mesh", version: "Original", prompt: "rounder" },
        { type: "refine_mesh", version: "Alternative Z", prompt: "x" },
      ],
    });
    expect(r.version).toBeNull();
    expect(r.jobs).toEqual([
      { kind: "generate", prompt: "a table", fromVersionId: null, sourceTaskId: null },
      { kind: "refine", prompt: "rounder", fromVersionId: "m", sourceTaskId: "fake-9" },
      { kind: "generate", prompt: "Palletizer frame, rounder", fromVersionId: "original", sourceTaskId: null },
    ]);
    expect(r.message).toContain('There is no version named "Alternative Z".');
    expect(r.message).toContain("Making 3 meshes now");
  });
});

describe("buildChatRequest", () => {
  it("cuts a large design context (a 100-part mesh, 100 versions) so the request stays under the route's cap", () => {
    const parts = Array.from({ length: 100 }, (_, i) => ({ name: `Generated part number ${i + 1} with a long name`, bodies: 3, size: [1234, 567, 890] as const, material: "Brushed aluminum, anodized" }));
    const versions = Array.from({ length: 100 }, (_, i) => ({ ...design.versions[0], id: `x${i}`, name: i === 0 ? "Original" : `Alternative ${i}`, note: "A long note about this version ".repeat(5).trim(), parts }));
    const big = { ...design, versions };
    const selected = parts[99].name;
    const ctx = chatContext(big, versions[50], selected, []);
    expect(new TextEncoder().encode(JSON.stringify(ctx)).byteLength).toBeGreaterThan(16 * 1024);
    const r = buildChatRequest(ctx, design.messages, "x".repeat(2000));
    const bytes = new TextEncoder().encode(JSON.stringify(r)).byteLength;
    expect(bytes).toBeLessThanOrEqual(15 * 1024);
    expect(new TextEncoder().encode(JSON.stringify(r.design)).byteLength).toBeLessThanOrEqual(MAX_CHAT_DESIGN_BYTES);
    expect(r.design.versions.map((v) => v.name)).toContain("Alternative 50");
    expect(r.design.parts.map((p) => p.name)).toContain(selected);
    expect(r.design.parts.length).toBeGreaterThan(5);
    expect(r.design.parts[0].name).toBe(parts[0].name);
    expect(validateChatRequest(JSON.parse(JSON.stringify(r)))).toEqual(r);
    expect(fitDesignContext(chatContext(design, design.versions[0], null, []))).toEqual(chatContext(design, design.versions[0], null, []));
  });

  it("keeps the newest history that fits the byte budget", () => {
    const ctx = chatContext(design, design.versions[0], null, []);
    const thread = Array.from({ length: 30 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", text: `${i} ${"x".repeat(1500)}` }));
    const r = buildChatRequest(ctx, thread, "Next");
    expect(r.history.length).toBeLessThan(20);
    expect(r.history.at(-1)!.text.startsWith("29 ")).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify(r)).byteLength).toBeLessThanOrEqual(15 * 1024);
  });
});
