// SPDX-License-Identifier: AGPL-3.0-only
// T9b (Coder): the pure archive helpers (src/explorer/archive.ts) and the main process's image pick (src/native/files.ts).
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Item } from "../contract";
import { createFilesBridge } from "../native/files";
import { archiveItems, assetPaths, batchProblem, cleanName, isArchiveName, locate, mimeOf, openArchiveBytes, refusalText } from "./archive";
import type { SharedApi } from "./api";
import { fakePng, joltFixture, sessionFixture, zip } from "../../../format/test/rawzip";

const item = (p: string, version = 1): Item => ({
  id: `id-${p}`,
  scope: "shared",
  name: p.slice(p.lastIndexOf("/") + 1),
  kind: "file",
  mime: "application/octet-stream",
  size: 1,
  sha256: "",
  path: p,
  sourceDevice: "dev-1",
  sourceApp: "jolt",
  createdAt: "2026-01-01T10:00:00.000Z",
  modifiedAt: "2026-01-01T10:00:00.000Z",
  version,
  trashed: false,
  tags: [],
  format: p.endsWith(".jolt") ? "jolt" : "plain",
});
const names = (items: Item[] | null) => (items ?? []).map((i) => `${i.kind === "folder" ? "d" : "f"}:${i.name}`).sort();

describe("archives open like folders", () => {
  it("isArchiveName: .jolt and .zip in any case", () => {
    expect(["a.jolt", "B.ZIP", "c.Jolt"].every(isArchiveName)).toBe(true);
    expect(["a.jolts", "zip", "a.txt", "a.jolt.txt"].some(isArchiveName)).toBe(false);
  });

  it("an app session is writable; its root always shows content and assets; files carry the archive's dates and device", () => {
    const a = openArchiveBytes(item("/S/s.jolt"), sessionFixture(), 1);
    expect(a).toMatchObject({ kind: "app-session", writable: true, isJolt: true, version: 1 });
    expect(names(archiveItems(a, ""))).toEqual(["d:assets", "d:content"]);
    const content = archiveItems(a, "content")!;
    expect(names(content)).toEqual(["f:notes.md", "f:plan.md"]);
    expect(content[0]).toMatchObject({ path: "/S/s.jolt/content/notes.md", sourceDevice: "dev-1", mime: "text/markdown", format: "plain" });
    expect(archiveItems(a, "nope")).toBeNull();
    const empty = openArchiveBytes(item("/S/e.jolt"), joltFixture({ ownerApp: "frag" }, {}), 1);
    expect(names(archiveItems(empty, ""))).toEqual(["d:assets", "d:content"]);
  });

  it("a generic .jolt and a plain zip are read-only; a zip shows only its own entries", () => {
    expect(openArchiveBytes(item("/S/g.jolt"), joltFixture({}, { "content/a.txt": "a" }), 1)).toMatchObject({ kind: "generic", writable: false, isJolt: true });
    const z = openArchiveBytes(item("/S/p.zip"), zip([{ path: "docs/r.txt", data: "r" }, { path: "top.txt", data: "t" }]), 1);
    expect(z).toMatchObject({ kind: "generic", writable: false, isJolt: false });
    expect(names(archiveItems(z, ""))).toEqual(["d:docs", "f:top.txt"]);
  });

  it("a refused archive throws, and the alert says why", () => {
    let err: unknown;
    try {
      openArchiveBytes(item("/S/x.zip"), zip([{ path: "../evil", data: "x" }]), 1);
    } catch (e) {
      err = e;
    }
    expect(refusalText("x.zip", err)).toMatch(/^Jolt can't open x\.zip: .*unsafe/);
    expect(() => openArchiveBytes(item("/S/y.zip"), new Uint8Array([1, 2, 3]), 1)).toThrow();
  });

  it("locate finds the archive of a location and the path inside it", () => {
    const a = openArchiveBytes(item("/S/s.jolt"), sessionFixture(), 1);
    const m = new Map([[a.path, a]]);
    expect(locate(m, "/S/s.jolt")).toMatchObject({ inner: "" });
    expect(locate(m, "/S/s.jolt/content")).toMatchObject({ inner: "content" });
    expect(locate(m, "/S/s.jolts")).toBeNull();
    expect(locate(m, "/S")).toBeNull();
  });

  it("assetPaths: a taken name (any case) or one earlier in the batch becomes name (2).ext; the first is never replaced", () => {
    const a = openArchiveBytes(item("/S/s.jolt"), sessionFixture(), 1);
    expect(assetPaths(a, ["new.png", "START.png", "new.png"])).toEqual(["assets/new.png", "assets/START (2).png", "assets/new (2).png"]);
  });

  it("cleanName keeps the last segment and drops characters an entry path refuses; mimeOf by extension", () => {
    expect(cleanName("C:\\pics\\a.png")).toBe("a.png");
    expect(cleanName("x/y/b:c.png")).toBe("b_c.png");
    expect(cleanName("..")).toBe("image.png");
    expect(cleanName("shot.png. ")).toBe("shot.png");
    expect(mimeOf("a.PNG")).toBe("image/png");
    expect(mimeOf("s.jolt")).toBe("application/vnd.netting.jolt+zip");
  });
});

describe("files.pickImages (main process, Add photos / Add snip)", () => {
  const disk = new Map<string, Uint8Array>([
    ["/home/u/a.png", fakePng("a")],
    ["/home/u/b.jpg", fakePng("b")],
    ["/home/u/c.txt", new TextEncoder().encode("c")],
  ]);
  const fs = {
    statSync: (p: string) => {
      if (!disk.has(p)) throw new Error("ENOENT");
      return { isFile: () => true, size: disk.get(p)!.byteLength, mtimeMs: 0 };
    },
    readFileSync: (p: string) => disk.get(p)!,
    writeFileSync: () => undefined,
  };
  const make = (dialog: string[]) => {
    const asked: boolean[] = [];
    const f = createFilesBridge({
      fs,
      path: path.posix,
      api: {} as SharedApi,
      showOpen: async () => ["/home/u/c.txt"],
      showOpenImages: async (multiple) => (asked.push(multiple), dialog),
      showSave: async () => null,
      isOffline: () => false,
    });
    return { f, asked };
  };

  it("asks the image dialog (multiple for photos, one for a snip) and returns names and bytes", async () => {
    const { f, asked } = make(["/home/u/a.png", "/home/u/b.jpg"]);
    expect((await f.pickImages({ multiple: true })).map((p) => p.name)).toEqual(["a.png", "b.jpg"]);
    await expect(f.pickImages({ multiple: false })).rejects.toThrow(/one image/);
    expect(asked).toEqual([true, false]);
  });

  it("setNextPick replaces the dialog once; a non-image is refused; bad arguments are refused", async () => {
    const { f, asked } = make([]);
    f.setNextPick(["/home/u/a.png"]);
    expect((await f.pickImages({ multiple: false }))[0]!.bytes).toEqual(fakePng("a"));
    expect(await f.pickImages({ multiple: true })).toEqual([]);
    expect(asked).toEqual([true]);
    f.setNextPick(["/home/u/c.txt"]);
    await expect(f.pickImages({ multiple: true })).rejects.toThrow(/not an image/);
    await expect(f.pickImages({})).rejects.toThrow(/multiple/);
    await expect(f.pickImages(null)).rejects.toThrow(/multiple/);
  });

  it("a pick of more than 20 images is refused (review r1); batchProblem checks count, type and size before any read", async () => {
    const many = Array.from({ length: 21 }, (_, i) => `/home/u/p${i}.png`);
    for (const p of many) disk.set(p, fakePng(p));
    const { f } = make(many);
    await expect(f.pickImages({ multiple: true })).rejects.toThrow(/at most 20/);
    expect(batchProblem(many.slice(0, 20).map((n) => ({ name: n, size: 1 })), true)).toBeNull();
    expect(batchProblem(many.map((n) => ({ name: n, size: 1 })), true)).toMatch(/at most 20/);
    expect(batchProblem([{ name: "a.png", size: 51 * 1024 * 1024 }], true)).toMatch(/50 MB/);
    expect(batchProblem([{ name: "a.svg", size: 1 }], true)).toMatch(/not an image/);
    expect(batchProblem([{ name: "a.png", size: 1 }, { name: "b.png", size: 1 }], false)).toMatch(/one image/);
  });

  it("paths picked for images never count as picked for upload", async () => {
    const { f } = make([]);
    f.setNextPick(["/home/u/a.png"]);
    await f.pickImages({ multiple: true });
    await expect(f.upload({ paths: ["/home/u/a.png"], folder: "/S" })).rejects.toThrow(/only files you picked/);
  });
});
