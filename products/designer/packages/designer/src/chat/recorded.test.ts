import { afterEach, describe, expect, it, vi } from "vitest";
import { blockedCalls } from "../../test/no-network";
import { demoDesign } from "../demo/frame";
import { applyChatResult, buildChatRequest, chatContext } from "./apply";
import { RECORDED_REPLY_MS, RecordedChatClient, recordedReply } from "./recorded";
import { ChatClientError } from "./types";
import { validateChatResult } from "./validate";

const design = demoDesign();
const request = (text: string, selected: string | null = null) => buildChatRequest(chatContext(design, design.versions[0], selected, []), design.messages, text);
const reply = (text: string, selected: string | null = null) => recordedReply(request(text, selected));

afterEach(() => vi.useRealTimers());

describe("recordedReply (intents)", () => {
  it('"wider": the whole model, by the amount asked', () => {
    expect(reply("Make it 200 mm wider")).toEqual({ reply: "I made the model 200 mm wider.", operations: [{ type: "transform", scale_xyz_mm: [2925, 1185, 885] }] });
    expect(reply("make it 0.6 m longer").operations).toEqual([{ type: "transform", scale_xyz_mm: [3525, 985, 885] }]);
    expect(reply("Make the legs 100 mm taller").operations).toEqual([{ type: "transform", scale_xyz_mm: [2925, 985, 985] }]);
    expect(reply("Make it 2,000 mm longer").operations).toEqual([{ type: "transform", scale_xyz_mm: [4925, 985, 885] }]);
    expect(reply("Make it narrower").operations).toEqual([{ type: "transform", scale_xyz_mm: [2925, 887, 885] }]);
  });

  it('"wider" on a named or the selected part', () => {
    expect(reply("Make the gearbox 20% bigger").operations).toEqual([{ type: "transform", part: "Gearbox", scale_xyz_mm: [276, 300, 300] }]);
    expect(reply("Make it 50 mm taller", "Control box").operations).toEqual([{ type: "transform", part: "Control box", scale_xyz_mm: [300, 160, 470] }]);
  });

  it('"hide" / "show" a named part (plural or singular), else asks which', () => {
    expect(reply("Hide the guard rails in a new version")).toEqual({ reply: "I hid the guard rails.", operations: [{ type: "set_visibility", part: "Guard rails", shown: false }] });
    expect(reply("show the guard rail").operations).toEqual([{ type: "set_visibility", part: "Guard rails", shown: true }]);
    expect(reply("hide it", "Gearbox").operations).toEqual([{ type: "set_visibility", part: "Gearbox", shown: false }]);
    expect(reply("hide the legs").operations).toEqual([{ type: "ask_user", question: "Which part should I hide? Pick one in the Parts tab or name it." }]);
  });

  it('"steel": every part, or the named part', () => {
    expect(reply("Make an alternative in stainless steel")).toEqual({ reply: "I set every part to stainless steel.", operations: [{ type: "set_material", material: "Stainless steel" }] });
    expect(reply("make the frame aluminium").operations).toEqual([{ type: "set_material", part: "Frame", material: "Aluminum" }]);
  });

  it('"alternative" refines the current version; "generate" makes a new mesh', () => {
    expect(reply("Make an alternative").operations).toEqual([{ type: "refine_mesh", version: "Original", prompt: "Make an alternative" }]);
    expect(reply("Generate a work table").operations).toEqual([{ type: "generate_mesh", prompt: "Generate a work table" }]);
  });

  it("anything else: a fallback reply that asks what to change", () => {
    const r = reply("<b>bold</b> & more");
    expect(r.reply).toBe("In Demo mode I answer with recorded replies.");
    expect(r.operations).toHaveLength(1);
    expect(r.operations[0].type).toBe("ask_user");
  });

  it("every recorded reply is a valid result, and its edits make a version", () => {
    for (const text of ["Make it 200 mm wider", "Make it 100 mm taller", "Hide the guard rails in a new version", "Make an alternative in stainless steel"]) {
      const r = validateChatResult(reply(text));
      const applied = applyChatResult(design, "original", r);
      expect(applied.version?.name).toBe("Alternative C");
      expect(applied.message).toContain("Alternative C");
    }
  });
});

describe("RecordedChatClient", () => {
  it("is the demo client and answers after the prototype's 700 ms, with no network", async () => {
    vi.useFakeTimers();
    const client = new RecordedChatClient();
    expect(client).toMatchObject({ name: "recorded", demo: true });
    let result: unknown;
    void client.send(request("Make it 200 mm wider")).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(RECORDED_REPLY_MS - 1);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toMatchObject({ operations: [{ type: "transform" }] });
    expect(blockedCalls).toEqual([]);
  });

  it("checks the request and can be aborted", async () => {
    const client = new RecordedChatClient({ delayMs: 50 });
    await expect(client.send({ ...request("x"), text: "" })).rejects.toMatchObject({ code: "invalid_input" });
    const controller = new AbortController();
    const pending = client.send(request("x"), { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(ChatClientError);
  });
});
