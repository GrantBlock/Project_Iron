import { describe, expect, it } from "vitest";
import { demoDesign } from "../demo/frame";
import { buildChatRequest, chatContext } from "./apply";
import { ChatClientError } from "./types";
import { parseToolOperation, validateChatRequest, validateChatResult, validateOperation } from "./validate";

const invalid = (f: () => unknown, code: "invalid_reply" | "invalid_input", match?: RegExp) => {
  try {
    f();
  } catch (caught) {
    expect(caught).toBeInstanceOf(ChatClientError);
    expect((caught as ChatClientError).code).toBe(code);
    if (match) expect((caught as Error).message).toMatch(match);
    return;
  }
  throw new Error("expected a ChatClientError");
};

describe("operation validation", () => {
  it("accepts each of the six tools and trims strings", () => {
    expect(parseToolOperation("generate_mesh", { prompt: " a table " })).toEqual({ type: "generate_mesh", prompt: "a table" });
    expect(parseToolOperation("refine_mesh", { version: "Original", prompt: "rounder" })).toEqual({ type: "refine_mesh", version: "Original", prompt: "rounder" });
    expect(parseToolOperation("transform", { scale_xyz_mm: [2925, 1185, 885] })).toEqual({ type: "transform", scale_xyz_mm: [2925, 1185, 885] });
    expect(parseToolOperation("transform", { part: "Gearbox", translate_mm: [0, -50, 0], rotate_deg: [0, 90, 0] })).toEqual({
      type: "transform",
      part: "Gearbox",
      translate_mm: [0, -50, 0],
      rotate_deg: [0, 90, 0],
    });
    expect(parseToolOperation("set_material", { material: "Steel" })).toEqual({ type: "set_material", material: "Steel" });
    expect(parseToolOperation("set_material", { part: "Frame", material: "Steel" })).toEqual({ type: "set_material", part: "Frame", material: "Steel" });
    expect(parseToolOperation("set_visibility", { part: "Frame", shown: false })).toEqual({ type: "set_visibility", part: "Frame", shown: false });
    expect(parseToolOperation("ask_user", { question: "Which part?" })).toEqual({ type: "ask_user", question: "Which part?" });
    expect(validateOperation({ type: "set_visibility", part: "Frame", shown: true })).toEqual({ type: "set_visibility", part: "Frame", shown: true });
  });

  it.each([
    ["an unknown tool", "explode", {}],
    ["a non-object input", "ask_user", "why"],
    ["an unknown field", "set_visibility", { part: "Frame", shown: true, color: "red" }],
    ["an empty prompt", "generate_mesh", { prompt: "  " }],
    ["a prompt over 600 characters", "generate_mesh", { prompt: "x".repeat(601) }],
    ["a missing version", "refine_mesh", { prompt: "x" }],
    ["a transform with nothing to do", "transform", { part: "Frame" }],
    ["a zero size", "transform", { scale_xyz_mm: [0, 1, 1] }],
    ["a negative size", "transform", { scale_xyz_mm: [-5, 1, 1] }],
    ["a size under 1 mm", "transform", { scale_xyz_mm: [0.4, 500, 500] }],
    ["a very long unknown field name", "ask_user", { question: "?", ["x".repeat(500)]: 1 }],
    ["a size over 100 m", "transform", { scale_xyz_mm: [100_001, 1, 1] }],
    ["two numbers", "transform", { scale_xyz_mm: [1, 1] }],
    ["a string number", "transform", { scale_xyz_mm: ["1", 1, 1] }],
    ["NaN", "transform", { scale_xyz_mm: [Number.NaN, 1, 1] }],
    ["a turn over 360°", "transform", { part: "Frame", rotate_deg: [0, 361, 0] }],
    ["moving the whole model", "transform", { translate_mm: [1, 0, 0] }],
    ["shown as a string", "set_visibility", { part: "Frame", shown: "false" }],
    ["a material that is not a string", "set_material", { material: 5 }],
    ["an empty question", "ask_user", { question: "" }],
  ])("refuses %s", (_, name, input) => {
    invalid(() => parseToolOperation(name, input), "invalid_reply", /^Invalid edit: /);
  });

  it("accepts a size of exactly 1 mm and caps echoed field names at 60 characters", () => {
    expect(parseToolOperation("transform", { scale_xyz_mm: [1, 500, 500] })).toEqual({ type: "transform", scale_xyz_mm: [1, 500, 500] });
    const message = (() => {
      try {
        parseToolOperation("ask_user", { question: "?", ["y".repeat(500)]: 1 });
      } catch (caught) {
        return (caught as Error).message;
      }
      return "";
    })();
    expect(message).toContain(`"${"y".repeat(60)}"`);
    expect(message).not.toContain("y".repeat(61));
  });
});

describe("result validation", () => {
  it("accepts a reply with operations, or text only, or operations only", () => {
    expect(validateChatResult({ reply: " Done ", operations: [{ type: "ask_user", question: "?" }] })).toEqual({
      reply: "Done",
      operations: [{ type: "ask_user", question: "?" }],
    });
    expect(validateChatResult({ reply: "Hello", operations: [] }).operations).toEqual([]);
    expect(validateChatResult({ reply: "", operations: [{ type: "set_material", material: "Oak" }] }).reply).toBe("");
  });

  it.each([
    ["null", null],
    ["no operations", { reply: "x" }],
    ["an empty reply", { reply: "", operations: [] }],
    ["an extra field", { reply: "x", operations: [], debug: 1 }],
    ["an invalid operation", { reply: "x", operations: [{ type: "transform" }] }],
    ["too many operations", { reply: "x", operations: Array(21).fill({ type: "ask_user", question: "?" }) }],
  ])("refuses %s", (_, value) => invalid(() => validateChatResult(value), "invalid_reply"));
});

describe("request validation", () => {
  const design = demoDesign();
  const request = buildChatRequest(chatContext(design, design.versions[0], "Gearbox", ["Frame"]), design.messages, "Make it wider");

  it("accepts what the Designer sends", () => {
    expect(validateChatRequest(JSON.parse(JSON.stringify(request)))).toEqual(request);
    expect(request.design.parts[0].shown).toBe(false);
  });

  it.each([
    ["an empty message", { ...request, text: " " }],
    ["a message over 2,000 characters", { ...request, text: "x".repeat(2001) }],
    ["a bad role", { ...request, history: [{ role: "system", text: "x" }] }],
    ["too much history", { ...request, history: Array(21).fill({ role: "user", text: "x" }) }],
    ["a part without size", { ...request, design: { ...request.design, parts: [{ name: "A", bodies: 1, material: "", shown: true }] } }],
    ["an extra field", { ...request, key: "x" }],
    ["no design", { history: [], text: "x" }],
  ])("refuses %s", (_, value) => invalid(() => validateChatRequest(value), "invalid_input", /^Invalid chat request: /));
});
