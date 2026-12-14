import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeHost, memoryHost, type MemoryStore } from "../../test/fake-host";
import { demoDesign } from "../demo/frame";
import { freshAlternativeName, type Design, type DesignVersion } from "../design";
import { Designer } from "../Designer";
import type { DesignerHost, ModelVersion } from "../host";
import { boxesToGlb, encodeGlb, GlbError, parseGlb } from "../mesh/glb";
import { sampleGlb } from "../mesh/samples";
import { designerReducer, initialUiState } from "../state";
import { exportGlb } from "./export";
import { latestPerLabel, mergeSaved, readVersionDetails, savedId, savedVersion, versionLabel } from "./saved";
import { versionsStatusText } from "./useVersions";

const hostVersion = (id: string, label: string, createdAt = "2026-12-10T01:00:00.000Z"): ModelVersion => ({ id, modelId: "palletizer-frame", label, createdAt });
const [original, altA] = demoDesign().versions;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("saved versions", () => {
  it("a saved GLB loads back as the same version: note, parts, sizes, materials", async () => {
    const glb = await exportGlb(altA, { designName: "Palletizer frame" });
    const v = savedVersion({ version: hostVersion("v3", "Alternative A"), glb });
    expect(v).toMatchObject({ id: "saved-v3", name: "Alternative A", note: altA.note, parts: altA.parts, size: altA.size, saved: { id: "v3" } });
    expect(v.model).toEqual({ kind: "glb", glb });
  });

  it("a GLB without the details is read from its nodes, noted with the save date", () => {
    const v = savedVersion({ version: hostVersion("v1", "Scan"), glb: sampleGlb("conveyor") });
    expect(v.note).toBe("Saved 10 Dec 2026");
    expect(v.parts.map((p) => p.name)).toEqual(["Frame", "Roller bed", "Guard rails", "Gearbox", "Drive motor", "Control box"]);
    expect(() => savedVersion({ version: hostVersion("v2", "Bad"), glb: new Uint8Array([1, 2, 3]) })).toThrow(GlbError);
  });

  it("malformed details are ignored (the nodes are read instead)", () => {
    const { json, bin } = parseGlb(sampleGlb("block"));
    for (const designer of [
      { format: 2, note: "x", size: [1, 1, 1], parts: [] },
      { format: 1, note: "x", size: [1, 1], parts: [{ name: "A", bodies: 1, size: [1, 1, 1], material: "m" }] },
      { format: 1, note: "x", size: [1, 1, 1], parts: [{ name: "A", bodies: -1, size: [1, 1, 1], material: "m" }] },
      { format: 1, note: "x".repeat(500), size: [1, 1, 1], parts: [{ name: "A", bodies: 1, size: [1, 1, 1], material: "m" }] },
      "nope",
    ]) {
      json.scenes = [{ ...json.scenes![0], extras: { designer } }];
      expect(readVersionDetails(encodeGlb(json, bin!))).toBeNull();
    }
    json.scenes = [{ ...json.scenes![0], extras: { designer: { format: 1, note: "ok", size: [1, 2, 3], parts: [{ name: "A", bodies: 1, size: [1, 2, 3], material: "m" }], mesh: { taskId: "../x" } } } }];
    expect(readVersionDetails(encodeGlb(json, bin!))).toEqual({ note: "ok", size: [1, 2, 3], parts: [{ name: "A", bodies: 1, size: [1, 2, 3], material: "m" }] });
    expect(readVersionDetails(boxesToGlb({ boxes: [], materials: [], generator: "t" }))).toBeNull();
  });

  it("keeps the latest save of each label, in order of first save", () => {
    const list = [hostVersion("v1", "Alternative C"), hostVersion("v2", "Original"), hostVersion("v3", "Alternative C")];
    expect(latestPerLabel(list).map((v) => v.id)).toEqual(["v3", "v2"]);
  });

  it("merges saved versions into the strip: same name in place, others at the end", () => {
    const design = demoDesign();
    const savedOriginal: DesignVersion = { ...original, id: savedId("v1"), saved: { id: "v1", createdAt: "" } };
    const savedC: DesignVersion = { ...altA, id: savedId("v2"), name: "Alternative D" };
    const { design: merged, replaced } = mergeSaved(design, [savedOriginal, savedC]);
    expect(merged.versions.map((v) => [v.id, v.name])).toEqual([
      ["saved-v1", "Original"],
      ["alternative-a", "Alternative A"],
      ["alternative-b", "Alternative B"],
      ["saved-v2", "Alternative D"],
    ]);
    expect([...replaced]).toEqual([["original", "saved-v1"]]);
    // The next chat version skips the saved D.
    expect(freshAlternativeName(merged.versions)).toBe("Alternative E");
    expect(freshAlternativeName(design.versions)).toBe("Alternative C");
  });

  it("the reducer keeps the current version when it is replaced, and marks saves", () => {
    let s = initialUiState(demoDesign());
    s = designerReducer(s, { type: "savedLoaded", versions: [{ ...original, id: "saved-v1", hidden: ["Gearbox"] }] });
    expect(s.versionId).toBe("saved-v1");
    expect(s.hidden).toEqual(["Gearbox"]);
    s = designerReducer(s, { type: "saved", versionId: "alternative-b", saved: { id: "v2", createdAt: "t" } });
    expect(s.design.versions.find((v) => v.id === "alternative-b")!.saved).toEqual({ id: "v2", createdAt: "t" });
    expect(designerReducer(s, { type: "saved", versionId: "nope", saved: { id: "v9", createdAt: "t" } })).toBe(s);
    expect(designerReducer(s, { type: "savedLoaded", versions: [] })).toBe(s);
  });

  it("status line: saving, preparing, errors for the current version, saved", () => {
    const v = { ...original, saved: { id: "v1", createdAt: "" } };
    expect(versionsStatusText({ kind: "busy", task: "save", versionId: "original" }, v, false)).toBe("Saving…");
    expect(versionsStatusText({ kind: "busy", task: "stl", versionId: "original" }, v, false)).toBe("Preparing STL…");
    expect(versionsStatusText({ kind: "error", task: "save", versionId: "original", message: "disk full" }, v, false)).toBe("Could not save: disk full");
    expect(versionsStatusText({ kind: "error", task: "glb", versionId: "other", message: "x" }, v, false)).toBe("Saved");
    expect(versionsStatusText({ kind: "error", task: "load", versionId: null, message: "x" }, original, false)).toBe("Could not load saved versions");
    expect(versionsStatusText({ kind: "idle" }, original, true)).toBe("Loading saved versions…");
    expect(versionsStatusText({ kind: "idle" }, original, false)).toBe("");
  });
});

/** `glb` with its stored details changed by `edit`. */
function withDetails(glb: Uint8Array, edit: (d: Record<string, unknown>) => void): Uint8Array {
  const { json, bin } = parseGlb(glb);
  const d = structuredClone(json.scenes![0].extras!.designer) as Record<string, unknown>;
  edit(d);
  json.scenes![0] = { ...json.scenes![0], extras: { designer: d } };
  return encodeGlb(json, bin!);
}
type P = { name: string; bodies: number; size: number[]; material: string };

describe("saved versions: checks on the stored details (review fixes)", () => {
  it("details whose parts or body counts differ from the file's nodes are not used", async () => {
    const glb = await exportGlb(original);
    for (const edit of [
      (d: Record<string, unknown>) => ((d.parts as P[])[0].name = "Chassis"),
      (d: Record<string, unknown>) => ((d.parts as P[])[1].bodies = 99),
      (d: Record<string, unknown>) => (d.parts as P[]).pop(),
    ]) {
      const changed = withDetails(glb, edit);
      expect(readVersionDetails(changed)).not.toBeNull();
      const v = savedVersion({ version: hostVersion("v1", "Original"), glb: changed });
      expect(v.note).toBe("Saved 10 Dec 2026");
      expect(v.parts.map((p) => [p.name, p.bodies])).toEqual(original.parts.map((p) => [p.name, p.bodies]));
    }
    // Unchanged details are used as stored.
    expect(savedVersion({ version: hostVersion("v1", "Original"), glb }).note).toBe("Vault v1");
  });

  it("rejects duplicate part names, sizes over 100 m and too many bodies", async () => {
    const glb = await exportGlb(original);
    expect(readVersionDetails(withDetails(glb, (d) => ((d.parts as P[])[1].name = "Frame")))).toBeNull();
    expect(readVersionDetails(withDetails(glb, (d) => (d.size = [100_001, 1, 1])))).toBeNull();
    expect(readVersionDetails(withDetails(glb, (d) => ((d.parts as P[])[0].size = [1, 1e9, 1])))).toBeNull();
    expect(readVersionDetails(withDetails(glb, (d) => ((d.parts as P[])[0].bodies = 100_001)))).toBeNull();
    expect(readVersionDetails(withDetails(glb, (d) => (d.size = [100_000, 1, 1])))).not.toBeNull();
  });

  it("keeps only hidden names that are parts, once each, and ignores an oversized list", async () => {
    const glb = await exportGlb(original);
    const kept = readVersionDetails(withDetails(glb, (d) => (d.hidden = ["Gearbox", "Nope", "Gearbox", 7, "Frame"])));
    expect(kept!.hidden).toEqual(["Gearbox", "Frame"]);
    const big = readVersionDetails(withDetails(glb, (d) => (d.hidden = Array.from({ length: 1001 }, () => "Gearbox"))));
    expect(big).not.toBeNull();
    expect(big!.hidden).toBeUndefined();
  });

  it("caps the host's label at 80 characters and names a blank one after its id", () => {
    expect(versionLabel({ id: "v7", label: "  Alternative   C " })).toBe("Alternative C");
    const long = versionLabel({ id: "v7", label: "x".repeat(500) });
    expect(long).toHaveLength(80);
    expect(long.endsWith("…")).toBe(true);
    expect(versionLabel({ id: "v7", label: "   " })).toBe("Saved v7");
    expect(versionLabel({ id: "v7", label: undefined as unknown as string })).toBe("Saved v7");
    expect(savedVersion({ version: hostVersion("v2", "y".repeat(300)), glb: sampleGlb("block") }).name).toHaveLength(80);
    expect(latestPerLabel([hostVersion("v1", "A "), hostVersion("v2", " A")]).map((v) => v.id)).toEqual(["v2"]);
  });
});

const chip = (name: string) => within(screen.getByRole("group", { name: "Versions" })).getByRole("button", { name: new RegExp(`^${name}\\b`) });
const status = () => within(screen.getByRole("toolbar", { name: "Page" })).getByRole("status");
const state = () => window.__designer!.state();

/** The sample design plus "Alternative C": the sample frame 200 mm longer (a chat edit). */
function designWithC(): Design {
  const d = demoDesign();
  const c: DesignVersion = { ...original, id: "v4", name: "Alternative C", note: "200 mm longer", size: [3125, 985, 885], model: { ...original.model!, edits: { scale: [3125 / 2925, 1, 1] } } };
  return { ...d, versions: [...d.versions, c] };
}

describe("Save and load through the host (Designer)", () => {
  it("Save waits while the saved versions are loading; Download does not", async () => {
    let finish!: (v: ModelVersion[]) => void;
    const save = vi.fn(async () => hostVersion("v1", "Original"));
    const host: DesignerHost = { ...fakeHost(), listVersions: () => new Promise((resolve) => (finish = resolve)), saveModel: save };
    render(<Designer host={host} />);
    const saveBtn = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(status().textContent).toBe("Loading saved versions…");
    expect(saveBtn.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Download" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(saveBtn);
    await act(async () => {});
    expect(save).not.toHaveBeenCalled();
    await act(async () => finish([]));
    expect(saveBtn.disabled).toBe(false);
    fireEvent.click(saveBtn);
    await waitFor(() => expect(status().textContent).toBe("Saved"));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("Save stores the current version as a GLB; a new Designer on the same store shows it again", async () => {
    const store: MemoryStore = { versions: [] };
    const first = render(<Designer host={memoryHost(store)} design={designWithC()} />);
    await waitFor(() => expect(status().textContent).toBe(""));
    fireEvent.click(chip("Alternative C"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(status().textContent).toBe("Saved"));
    expect(store.versions.map((v) => [v.version.modelId, v.version.label])).toEqual([["palletizer-frame", "Alternative C"]]);
    expect(parseGlb(store.versions[0].glb).json.scenes![0].extras?.designer).toMatchObject({ name: "Alternative C", note: "200 mm longer" });
    first.unmount();

    // "Reload": the sample design, and the saved Alternative C back at the end of the strip.
    render(<Designer host={memoryHost(store)} />);
    await waitFor(() => expect(state().versions).toEqual(["Original", "Alternative A", "Alternative B", "Alternative C"]));
    expect(chip("Alternative C").textContent).toContain("200 mm longer");
    fireEvent.click(chip("Alternative C"));
    expect(state().details.rows["Size L × W × H"]).toBe("3,125 × 985 × 885 mm");
    expect(status().textContent).toBe("Saved");
    expect(state().parts.map((p) => p.name)).toEqual(original.parts.map((p) => p.name));
  });

  it("keeps the sample design when nothing is saved, and loads versions of its own model id only", async () => {
    const store: MemoryStore = { versions: [] };
    const other = memoryHost(store);
    await other.saveModel({ modelId: "another", label: "Elsewhere", glb: await exportGlb(original) });
    render(<Designer host={memoryHost(store)} modelId="palletizer-frame" />);
    await waitFor(() => expect(status().textContent).toBe(""));
    expect(state().versions).toEqual(["Original", "Alternative A", "Alternative B"]);
  });

  it("uses the modelId prop for saving and loading", async () => {
    const store: MemoryStore = { versions: [] };
    render(<Designer host={memoryHost(store)} modelId="e2e-1" />);
    await waitFor(() => expect(status().textContent).toBe(""));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(status().textContent).toBe("Saved"));
    expect(store.versions[0].version).toMatchObject({ modelId: "e2e-1", label: "Original" });
  });

  it("shows a save error, and a failed list leaves the sample design", async () => {
    const host: DesignerHost = { ...fakeHost(), listVersions: async () => Promise.reject(new Error("offline")), saveModel: async () => Promise.reject(new Error("disk full")) };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<Designer host={host} />);
    await waitFor(() => expect(status().textContent).toBe("Could not load saved versions"));
    expect(state().versions).toEqual(["Original", "Alternative A", "Alternative B"]);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(status().textContent).toBe("Could not save: disk full"));
    // Another version: its own (empty) status.
    fireEvent.click(chip("Alternative A"));
    expect(status().textContent).toBe("");
  });

  it("Download opens a menu with GLB and STL; Escape closes it and returns focus", async () => {
    render(<Designer host={fakeHost()} />);
    const download = screen.getByRole("button", { name: "Download" });
    expect(download.getAttribute("aria-haspopup")).toBe("menu");
    fireEvent.click(download);
    const menu = screen.getByRole("menu", { name: "Download format" });
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["GLBbinary glTF", "STLbinary, mm"]);
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(download);
    await act(async () => {});
  });

  it("Download STL hands the browser a binary STL named after the design and version", async () => {
    const files: { name: string; blob: Blob }[] = [];
    let blob: Blob | null = null;
    Object.assign(URL, { createObjectURL: (b: Blob) => ((blob = b), "blob:x"), revokeObjectURL: () => {} });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      files.push({ name: this.download, blob: blob! });
    });
    render(<Designer host={fakeHost()} />);
    fireEvent.click(chip("Alternative B"));
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^STL/ }));
    await waitFor(() => expect(files).toHaveLength(1));
    expect(files[0].name).toBe("palletizer-frame-alternative-b.stl");
    const bytes = new Uint8Array(await files[0].blob.arrayBuffer());
    const n = new DataView(bytes.buffer).getUint32(80, true);
    expect(n).toBeGreaterThan(0);
    expect(bytes.byteLength).toBe(84 + 50 * n);
  });
});
