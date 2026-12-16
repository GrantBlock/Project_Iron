// SPDX-License-Identifier: AGPL-3.0-only
// R2-2 (Hrongar): the request bar's texts and resolvePick, which builds a pick's answer from fresh listings only.
import { describe, expect, it } from "vitest";
import type { Clip, Item, JoltQueuedRequest } from "../contract";
import { acceptsText, requestSelectionText } from "./model";
import { checkRefs, resolvePick, type ResolveDeps } from "./requests";

const T = "2026-12-01T10:00:00.000Z";
const item = (path: string, mime: string, over: Partial<Item> = {}): Item =>
  ({ id: `id-${path}`, name: path.split("/").pop()!, path, scope: "shared", kind: "file", mime, size: 3, sourceDevice: "dev-1", sourceApp: "jolt", modifiedAt: T, createdAt: T, version: 1, ...over }) as Item;
const clip = (id: string, type: Clip["type"], status: "clean" | "masked" = "clean"): Clip =>
  ({ id, type, content: status === "clean" ? "synthetic" : undefined, preview: "synthetic", size: 9, sha256: "x", deviceId: "dev-1", sourceApp: "other-app", capturedAt: T, filter: { status } }) as unknown as Clip;
const req = (over: Partial<JoltQueuedRequest> = {}): JoltQueuedRequest => ({ requestId: "r1", hostApp: "frag", app: "frag", purpose: "Add photo", mode: "pick", accept: ["image/*"], sources: ["recent", "clipboard", "shared"], multiple: false, ...over });

const SHARED: Record<string, Item[]> = {
  "/Snips": [item("/Snips/a.png", "image/png"), item("/Snips/b.png", "image/png"), item("/Snips/n.md", "text/markdown"), item("/Snips/sub", "", { kind: "folder" })],
};
const deps = (over: Partial<ResolveDeps> = {}): ResolveDeps => ({
  listShared: async (p) => SHARED[p] ?? [],
  clips: async () => [clip("c-img", "image"), clip("c-txt", "text"), clip("c-masked", "image", "masked")],
  local: {
    info: async () => ({ pc: "pc-1", deviceId: "dev-1", root: "/home/u/Local" }),
    list: async (rel) => (rel === "/Documents" ? [item("/Documents/p.png", "image/png", { scope: "local" })] : []),
  },
  ...over,
});

describe("request bar texts", () => {
  it("accepts: globs joined, any file for */* or none", () => {
    expect(acceptsText(["image/*"])).toBe("image/*");
    expect(acceptsText(["text/markdown", "image/png"])).toBe("text/markdown, image/png");
    expect(acceptsText(["*/*"])).toBe("any file");
    expect(acceptsText([])).toBe("any file");
  });
  it("selection line", () => {
    expect(requestSelectionText("Frag", [])).toBe("Nothing selected");
    expect(requestSelectionText("Frag", [{ name: "a.png", ok: true }])).toBe("a.png");
    expect(requestSelectionText("Frag", [{ name: "n.md", ok: false }])).toBe("n.md · Frag can't open this type");
    expect(requestSelectionText("Frag", [{ name: "a", ok: true }, { name: "b", ok: false }])).toBe("2 selected · Frag can't open this type");
  });
});

describe("resolvePick", () => {
  it("sends the listing's own copy of an accepted Shared file", async () => {
    const r = await resolvePick(req(), [{ kind: "item", loc: "/Snips/a.png", id: "id-/Snips/a.png" }], deps());
    expect(r).toEqual({ requestId: "r1", status: "ok", items: [{ kind: "item", item: SHARED["/Snips"]![0] }] });
  });
  it("refuses a type the host does not take, a folder, a forged id and another PC's file", async () => {
    await expect(resolvePick(req(), [{ kind: "item", loc: "/Snips/n.md", id: "id-/Snips/n.md" }], deps())).rejects.toThrow(/type/);
    await expect(resolvePick(req({ accept: [] }), [{ kind: "item", loc: "/Snips/sub", id: "id-/Snips/sub" }], deps())).rejects.toThrow();
    await expect(resolvePick(req(), [{ kind: "item", loc: "/Snips/a.png", id: "forged" }], deps())).rejects.toThrow();
    await expect(resolvePick(req({ sources: ["local"] }), [{ kind: "item", loc: "pc-2:/Documents/p.png", id: "id-/Documents/p.png" }], deps())).rejects.toThrow();
  });
  it("a This PC file goes with its OS path", async () => {
    const r = await resolvePick(req({ sources: ["local"] }), [{ kind: "item", loc: "pc-1:/Documents/p.png", id: "id-/Documents/p.png" }], deps());
    expect((r.items![0] as { item: Item }).item.path).toBe("/home/u/Local/Documents/p.png");
  });
  it("review r1: the request's sources hold for files: Shared needs shared, This PC needs local (empty: all)", async () => {
    const shared = { kind: "item" as const, loc: "/Snips/a.png", id: "id-/Snips/a.png" };
    const local = { kind: "item" as const, loc: "pc-1:/Documents/p.png", id: "id-/Documents/p.png" };
    await expect(resolvePick(req({ sources: ["clipboard", "recent"] }), [shared], deps())).rejects.toThrow(/Shared files/);
    await expect(resolvePick(req({ sources: ["shared"] }), [local], deps())).rejects.toThrow(/Local files/);
    expect((await resolvePick(req({ sources: ["shared"] }), [shared], deps())).status).toBe("ok");
    expect((await resolvePick(req({ sources: [] }), [local], deps())).status).toBe("ok");
  });
  it("one item unless multiple", async () => {
    const two = [
      { kind: "item" as const, loc: "/Snips/a.png", id: "id-/Snips/a.png" },
      { kind: "item" as const, loc: "/Snips/b.png", id: "id-/Snips/b.png" },
    ];
    await expect(resolvePick(req(), two, deps())).rejects.toThrow(/one/);
    expect((await resolvePick(req({ multiple: true }), two, deps())).items).toHaveLength(2);
  });
  it("clips: clean, accepted and only with the clipboard source; a masked clip never", async () => {
    expect((await resolvePick(req(), [{ kind: "clip", id: "c-img" }], deps())).items![0]).toMatchObject({ kind: "clip", clip: { id: "c-img" } });
    await expect(resolvePick(req(), [{ kind: "clip", id: "c-txt" }], deps())).rejects.toThrow();
    await expect(resolvePick(req({ accept: ["*/*"] }), [{ kind: "clip", id: "c-masked" }], deps())).rejects.toThrow();
    await expect(resolvePick(req({ sources: ["shared"] }), [{ kind: "clip", id: "c-img" }], deps())).rejects.toThrow();
  });
  it("checkRefs takes only references", () => {
    expect(checkRefs([{ kind: "item", loc: "/a.png", id: "x" }])).toEqual([{ kind: "item", loc: "/a.png", id: "x" }]);
    for (const bad of [[], null, [{ kind: "item", loc: "../x", id: "x" }], [{ kind: "item", item: {} }], [{ kind: "clip" }]]) expect(() => checkRefs(bad)).toThrow();
  });
});
