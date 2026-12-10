import { describe, expect, it } from "vitest";
import { recordedReply } from "./chat/recorded";
import { demoDesign } from "./demo/frame";
import { canSend, currentVersion, designerReducer, hookState, initialUiState, type DesignerUiState } from "./state";

const start = () => initialUiState(demoDesign());
const run = (s: DesignerUiState, ...actions: Parameters<typeof designerReducer>[1][]) => actions.reduce(designerReducer, s);
const layout = { phone: false, canvas: { width: 700, height: 600 } };

describe("initialUiState", () => {
  it("opens the first version on the Chat tab, Iso and Shaded, nothing selected or hidden", () => {
    const s = start();
    expect(currentVersion(s)?.name).toBe("Original");
    expect(s).toMatchObject({ tab: "chat", selected: null, hidden: [], view: "iso", display: "shaded", busy: false });
    expect(s.camera).toEqual({ yaw: -35, pitch: 24 });
  });

  it("handles a design with no versions", () => {
    const s = initialUiState({ ...demoDesign(), versions: [] });
    expect(currentVersion(s)).toBeUndefined();
    expect(hookState(s, layout)).toMatchObject({ version: "", parts: [], details: { title: "", rows: {} } });
  });
});

describe("designerReducer", () => {
  it("switches tabs", () => {
    expect(run(start(), { type: "tab", tab: "details" }).tab).toBe("details");
  });

  it("switches to a known version and ignores an unknown one", () => {
    const s = run(start(), { type: "version", id: "alternative-a" });
    expect(currentVersion(s)?.name).toBe("Alternative A");
    expect(run(s, { type: "version", id: "nope" })).toBe(s);
  });

  it("selects a part, moves the selection, and clears it on a second click", () => {
    let s = run(start(), { type: "select", name: "Frame" });
    expect(s.selected).toBe("Frame");
    s = run(s, { type: "select", name: "Gearbox" });
    expect(s.selected).toBe("Gearbox");
    expect(run(s, { type: "select", name: "Gearbox" }).selected).toBeNull();
    expect(run(s, { type: "select", name: "Wheel" })).toBe(s);
  });

  it("keeps the selection and hidden parts across versions", () => {
    const s = run(start(), { type: "select", name: "Roller bed" }, { type: "toggleHidden", name: "Guard rails" }, { type: "version", id: "alternative-b" });
    const h = hookState(s, layout);
    expect(h.selected).toBe("Roller bed");
    expect(h.hidden).toEqual(["Guard rails"]);
    expect(h.details.rows.Bodies).toBe("18");
  });

  it("hides and shows parts; hiding the selected part clears the selection", () => {
    let s = run(start(), { type: "select", name: "Frame" }, { type: "toggleHidden", name: "Control box" }, { type: "toggleHidden", name: "Frame" });
    expect(s.selected).toBeNull();
    expect(hookState(s, layout).hidden).toEqual(["Frame", "Control box"]);
    s = run(s, { type: "toggleHidden", name: "Frame" });
    expect(hookState(s, layout).hidden).toEqual(["Control box"]);
  });

  it("sets the view and its camera angles, and the display mode", () => {
    const s = run(start(), { type: "view", view: "right" }, { type: "display", display: "wire" });
    expect(s).toMatchObject({ view: "right", camera: { yaw: -90, pitch: 0 }, display: "wire" });
    expect(run(s, { type: "view", view: "front" }).camera).toEqual({ yaw: 0, pitch: 0 });
  });

  it("takes the viewer's camera angles; an orbit un-presses the view button", () => {
    let s = run(start(), { type: "camera", yaw: -20, pitch: 24, orbited: false });
    expect(s).toMatchObject({ view: "iso", camera: { yaw: -20, pitch: 24 } });
    s = run(s, { type: "camera", yaw: -20, pitch: 24, orbited: true });
    expect(s).toMatchObject({ view: null, camera: { yaw: -20, pitch: 24 } });
    expect(run(s, { type: "camera", yaw: -20, pitch: 24, orbited: true })).toBe(s);
    expect(run(s, { type: "view", view: "top" })).toMatchObject({ view: "top", camera: { yaw: 0, pitch: 90 } });
  });

  it("a click in the view selects the part, again clears it, empty space clears it", () => {
    let s = run(start(), { type: "pick", name: "Gearbox" });
    expect(s.selected).toBe("Gearbox");
    expect(run(s, { type: "pick", name: "Gearbox" }).selected).toBeNull();
    expect(run(s, { type: "pick", name: "Frame" }).selected).toBe("Frame");
    s = run(s, { type: "pick", name: null });
    expect(s.selected).toBeNull();
    expect(run(s, { type: "pick", name: null })).toBe(s);
    expect(run(s, { type: "pick", name: "No such part" })).toBe(s);
  });

  it("sends trimmed text, opens Chat and waits for the reply", () => {
    const s = run(start(), { type: "tab", tab: "parts" }, { type: "send", text: "  Make it taller \n" });
    expect(s.tab).toBe("chat");
    expect(s.busy).toBe(true);
    expect(s.design.messages.at(-1)).toEqual({ role: "user", text: "Make it taller" });
  });

  it("ignores empty text and a second message while a reply is pending", () => {
    const s = start();
    expect(canSend(s, "   ")).toBe(false);
    expect(run(s, { type: "send", text: " " })).toBe(s);
    const busy = run(s, { type: "send", text: "One" });
    expect(canSend(busy, "Two")).toBe(false);
    expect(run(busy, { type: "send", text: "Two" })).toBe(busy);
  });

  it("sending builds the chat request from the current version, the selection and the thread", () => {
    const s = run(start(), { type: "version", id: "alternative-b" }, { type: "select", name: "Roller bed" }, { type: "send", text: " Steel " });
    expect(s.outbox?.fromId).toBe("alternative-b");
    expect(s.outbox?.request.text).toBe("Steel");
    expect(s.outbox?.request.design).toMatchObject({ version: "Alternative B", selected: "Roller bed", size: [3525, 985, 885] });
    expect(s.outbox?.request.history.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
  });

  it("a reply's edits add the next alternative from the version the message was sent from", () => {
    const reply = recordedReply;
    let s = run(start(), { type: "version", id: "alternative-b" }, { type: "send", text: "Steel" });
    s = run(s, { type: "version", id: "original" }, { type: "reply", result: reply(s.outbox!.request) });
    expect(s.busy).toBe(false);
    expect(s.outbox).toBeNull();
    const added = s.design.versions.at(-1)!;
    expect(added).toMatchObject({ name: "Alternative C", note: "In steel", size: [3525, 985, 885] });
    expect(added.parts.map((p) => p.material)).toEqual(Array(6).fill("Steel"));
    expect(added.parts[1].bodies).toBe(18);
    expect(s.design.messages.at(-1)).toMatchObject({ role: "assistant" });
    expect(s.design.messages.at(-1)!.text).toContain("Alternative C");
    expect(currentVersion(s)?.name).toBe("Original");
    s = run(s, { type: "send", text: "Make it 1 m longer" });
    s = run(s, { type: "reply", result: reply(s.outbox!.request) });
    expect(s.design.versions.map((v) => v.name).slice(3)).toEqual(["Alternative C", "Alternative D"]);
    expect(s.design.versions.at(-1)).toMatchObject({ note: "3,925 mm long", size: [3925, 985, 885] });
    expect(new Set(s.design.versions.map((v) => v.id)).size).toBe(5);
  });

  it("ignores a reply when none is pending", () => {
    const s = start();
    expect(run(s, { type: "reply", result: { reply: "Hi", operations: [] } })).toBe(s);
    expect(run(s, { type: "replyFailed", error: "x" })).toBe(s);
    expect(run(s, { type: "retry" })).toBe(s);
  });

  it("a failed reply keeps the request for Retry; Dismiss drops it", () => {
    const sent = run(start(), { type: "send", text: "Taller" });
    const failed = run(sent, { type: "replyFailed", error: "Claude did not answer in time" });
    expect(failed).toMatchObject({ busy: false, outbox: null, failed: { error: "Claude did not answer in time", fromId: "original" } });
    expect(canSend(failed, "Again")).toBe(true);
    const retried = run(failed, { type: "retry" });
    expect(retried.busy).toBe(true);
    expect(retried.outbox?.request).toBe(sent.outbox?.request);
    expect(retried.design.messages).toHaveLength(5);
    expect(run(failed, { type: "dismissError" }).failed).toBeNull();
  });

  it("opening a version made by hiding parts hides them (and keeps them hidden after)", () => {
    let s = run(start(), { type: "send", text: "x" });
    s = run(s, { type: "reply", result: { reply: "", operations: [{ type: "set_visibility", part: "guard rails", shown: false }] } });
    const made = s.design.versions.at(-1)!;
    expect(made).toMatchObject({ name: "Alternative C", note: "Guard rails hidden", hidden: ["Guard rails"] });
    expect(s.hidden).toEqual([]);
    s = run(s, { type: "version", id: made.id });
    expect(s.hidden).toEqual(["Guard rails"]);
    expect(run(s, { type: "version", id: "original" }).hidden).toEqual(["Guard rails"]);
  });

  it("mesh jobs: started, then done with the GLB's parts as a new version", () => {
    let s = run(start(), { type: "send", text: "x" });
    s = run(s, { type: "reply", result: { reply: "Making it.", operations: [{ type: "refine_mesh", version: "Original", prompt: "rounder" }] } });
    expect(s.jobs).toEqual([
      { id: "job-1", kind: "generate", prompt: "Palletizer frame, rounder", fromVersionId: "original", sourceTaskId: null, taskId: null, status: "starting", error: null },
    ]);
    expect(s.design.messages.at(-1)).toMatchObject({ role: "assistant", jobId: "job-1" });
    const done = { type: "jobDone" as const, jobId: "job-1", parts: [{ name: "Block", bodies: 1, size: [200, 150, 100] as const, material: "Robot gray" }], size: [200, 150, 100] as const, glb: new Uint8Array([0x67, 0x6c, 0x54, 0x46]) };
    expect(run(s, done)).toBe(s); // not started yet
    s = run(s, { type: "jobStarted", jobId: "job-1", taskId: "fake-1" });
    expect(s.jobs[0]).toMatchObject({ status: "running", taskId: "fake-1" });
    s = run(s, done);
    expect(s.jobs[0].status).toBe("done");
    expect(s.design.versions.at(-1)).toMatchObject({ name: "Alternative C", note: "New mesh from Original", size: [200, 150, 100], mesh: { taskId: "fake-1" } });
    // The viewer draws the finished mesh: a GLB model (D04).
    expect(s.design.versions.at(-1)!.model).toEqual({ kind: "glb", glb: new Uint8Array([0x67, 0x6c, 0x54, 0x46]) });
    expect(s.design.messages.at(-1)!.text).toBe("Alternative C is ready: new mesh from Original, 200 × 150 × 100 mm.");
    expect(run(s, done)).toBe(s);
    expect(run(s, { type: "jobFailed", jobId: "job-1", error: "x" })).toBe(s);
  });

  it("a failed mesh job records its error and adds no version", () => {
    let s = run(start(), { type: "send", text: "x" });
    s = run(s, { type: "reply", result: { reply: "", operations: [{ type: "generate_mesh", prompt: "a" }, { type: "generate_mesh", prompt: "b" }] } });
    expect(s.design.messages.at(-1)).toMatchObject({ text: "Another mesh: b", jobId: "job-2" });
    s = run(s, { type: "jobFailed", jobId: "job-2", error: "Meshy: no credits" });
    expect(s.jobs.map((j) => j.status)).toEqual(["starting", "failed"]);
    expect(s.jobs[1].error).toBe("Meshy: no credits");
    expect(s.design.versions).toHaveLength(3);
  });
});

describe("hookState", () => {
  it("reports the HOOK.md fields from the UI state and the layout", () => {
    const h = hookState(start(), { phone: true, canvas: { width: 360, height: 448 } });
    expect(h).toMatchObject({
      version: "Original",
      versions: ["Original", "Alternative A", "Alternative B"],
      selected: null,
      hidden: [],
      view: "iso",
      display: "shaded",
      camera: { yaw: -35, pitch: 24 },
      tab: "chat",
      busy: false,
      phone: true,
      canvas: { width: 360, height: 448 },
    });
    expect(h.parts.map((p) => [p.name, p.bodies, p.shown])).toEqual([
      ["Frame", 10, true],
      ["Roller bed", 14, true],
      ["Guard rails", 8, true],
      ["Gearbox", 1, true],
      ["Drive motor", 1, true],
      ["Control box", 1, true],
    ]);
    expect(h.details).toEqual({
      title: "Original",
      rows: { Parts: "6", Bodies: "35", "Size L × W × H": "2,925 × 985 × 885 mm", Units: "Millimeters" },
    });
    expect(h.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(Object.keys(h.messages[0])).toEqual(["role", "text"]);
  });
});
