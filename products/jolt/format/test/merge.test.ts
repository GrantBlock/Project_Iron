// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { mergeJolt, readJolt } from "../src/index";
import { fakePng, joltFixture, manifestFrom, text, unzip, zip, type Bytes } from "./rawzip";

// T9b (Lydia): mergeJolt(base?, mine, theirs, { theirDevice }). Contract: test/CONTRACT.md "mergeJolt".
// Rules (A where marked): per path, compared with the base (no base = every path counts as added on the side that has it):
//   changed = added or different bytes. One side changed -> that side's file. Both changed with equal bytes -> one file. Both changed
//   with different bytes -> mine at the path, theirs beside it as `name (<theirDevice>).ext`. Deleted on one side and unchanged on the
//   other -> deleted (A); deleted on one side and changed on the other -> the changed file stays (A); deleted on both -> gone.

const T = "pc-2";
const BASE_FILES = { "content/a.md": "a v1\n", "content/b.md": "b v1\n", "assets/p.png": fakePng("p") };
const ITEMS = [{ path: "assets/p.png", kind: "photo", title: "p.png", addedAt: "2026-01-01T10:00:00.000Z" }];
const make = (files: Record<string, Bytes>, m: Parameters<typeof joltFixture>[0] = {}) => joltFixture({ ownerApp: "collide", items: ITEMS, ...m }, files);
const base = () => make(BASE_FILES);
const withFiles = (patch: Record<string, Bytes | null>, m: Parameters<typeof joltFixture>[0] = {}) => {
  const files: Record<string, Bytes> = { ...BASE_FILES };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete files[k];
    else files[k] = v;
  }
  return make(files, m);
};
const run = (b: Uint8Array | undefined, mine: Uint8Array, theirs: Uint8Array) => {
  const r = mergeJolt(b, mine, theirs, { theirDevice: T });
  const files = unzip(r.bytes);
  files.delete("manifest.json");
  return { r, files, names: [...files.keys()].sort(), m: manifestFrom(r.bytes) };
};
const body = (files: Map<string, Uint8Array>, p: string) => text(files.get(p)!);

describe("mergeJolt: files", () => {
  it("only mine changed a file: mine's version", () => {
    const { files, names } = run(base(), withFiles({ "content/a.md": "a MINE\n" }), base());
    expect(names).toEqual(["assets/p.png", "content/a.md", "content/b.md"]);
    expect(body(files, "content/a.md")).toBe("a MINE\n");
  });

  it("only theirs changed a file: theirs' version", () => {
    const { files, names } = run(base(), base(), withFiles({ "content/b.md": "b THEIRS\n" }));
    expect(names).toEqual(["assets/p.png", "content/a.md", "content/b.md"]);
    expect(body(files, "content/b.md")).toBe("b THEIRS\n");
  });

  it("changes in different files on both sides: both kept, no copies", () => {
    const { files, r } = run(base(), withFiles({ "content/a.md": "a MINE\n" }), withFiles({ "content/b.md": "b THEIRS\n" }));
    expect(body(files, "content/a.md")).toBe("a MINE\n");
    expect(body(files, "content/b.md")).toBe("b THEIRS\n");
    expect(r.copies).toEqual([]);
  });

  it("the same file changed on both sides, differently: two copies, theirs as `name (pc-2).ext`", () => {
    const { files, names, r } = run(base(), withFiles({ "content/a.md": "a MINE\n" }), withFiles({ "content/a.md": "a THEIRS\n" }));
    expect(names).toEqual(["assets/p.png", "content/a (pc-2).md", "content/a.md", "content/b.md"]);
    expect(body(files, "content/a.md")).toBe("a MINE\n");
    expect(body(files, "content/a (pc-2).md")).toBe("a THEIRS\n");
    expect(r.copies).toEqual([{ path: "content/a.md", copyPath: "content/a (pc-2).md" }]);
  });

  it("the same file changed on both sides to the same bytes: one file, no copy", () => {
    const { names, files, r } = run(base(), withFiles({ "content/a.md": "same\n" }), withFiles({ "content/a.md": "same\n" }));
    expect(names).toEqual(["assets/p.png", "content/a.md", "content/b.md"]);
    expect(body(files, "content/a.md")).toBe("same\n");
    expect(r.copies).toEqual([]);
  });

  it("a name with no extension: `name (pc-2)`; a dotfile: `.env (pc-2)`; a name with several dots keeps the last extension", () => {
    const b = make({ "content/README": "r0", "content/.env": "e0", "content/a.tar.gz": "z0" });
    const mine = make({ "content/README": "r1", "content/.env": "e1", "content/a.tar.gz": "z1" });
    const theirs = make({ "content/README": "r2", "content/.env": "e2", "content/a.tar.gz": "z2" });
    expect(run(b, mine, theirs).names).toEqual(["content/.env", "content/.env (pc-2)", "content/README", "content/README (pc-2)", "content/a.tar (pc-2).gz", "content/a.tar.gz"]);
  });

  it("the copy name is free: when `name (pc-2).ext` exists already, the copy is `name (pc-2 2).ext`", () => {
    const b = make({ "content/a.md": "a0", "content/a (pc-2).md": "old copy" });
    const mine = make({ "content/a.md": "a1", "content/a (pc-2).md": "old copy" });
    const theirs = make({ "content/a.md": "a2", "content/a (pc-2).md": "old copy" });
    const { names, files } = run(b, mine, theirs);
    expect(names).toEqual(["content/a (pc-2 2).md", "content/a (pc-2).md", "content/a.md"]);
    expect(body(files, "content/a (pc-2 2).md")).toBe("a2");
  });

  it("added on each side (different names): the file lists are combined", () => {
    const { names } = run(base(), withFiles({ "assets/mine.png": fakePng("m") }), withFiles({ "assets/theirs.png": fakePng("t") }));
    expect(names).toEqual(["assets/mine.png", "assets/p.png", "assets/theirs.png", "content/a.md", "content/b.md"]);
  });

  it("added on each side under the same name with different bytes: two copies; with the same bytes: one", () => {
    const diff = run(base(), withFiles({ "assets/new.png": fakePng("m") }), withFiles({ "assets/new.png": fakePng("t") }));
    expect(diff.names).toContain("assets/new.png");
    expect(diff.names).toContain("assets/new (pc-2).png");
    expect(Array.from(diff.files.get("assets/new.png")!)).toEqual(Array.from(fakePng("m")));
    expect(Array.from(diff.files.get("assets/new (pc-2).png")!)).toEqual(Array.from(fakePng("t")));
    const same = run(base(), withFiles({ "assets/new.png": fakePng("s") }), withFiles({ "assets/new.png": fakePng("s") }));
    expect(same.names).toEqual(["assets/new.png", "assets/p.png", "content/a.md", "content/b.md"]);
  });

  it("deleted on one side and unchanged on the other: deleted (A)", () => {
    expect(run(base(), withFiles({ "content/a.md": null }), base()).names).toEqual(["assets/p.png", "content/b.md"]);
    expect(run(base(), base(), withFiles({ "content/b.md": null })).names).toEqual(["assets/p.png", "content/a.md"]);
  });

  it("deleted on one side and CHANGED on the other: the changed file stays, no copy (A)", () => {
    const r1 = run(base(), withFiles({ "content/a.md": null }), withFiles({ "content/a.md": "a THEIRS\n" }));
    expect(body(r1.files, "content/a.md")).toBe("a THEIRS\n");
    expect(r1.r.copies).toEqual([]);
    const r2 = run(base(), withFiles({ "content/b.md": "b MINE\n" }), withFiles({ "content/b.md": null }));
    expect(body(r2.files, "content/b.md")).toBe("b MINE\n");
  });

  it("deleted on both sides: gone", () => {
    expect(run(base(), withFiles({ "content/a.md": null }), withFiles({ "content/a.md": null })).names).toEqual(["assets/p.png", "content/b.md"]);
  });

  it("unchanged on both sides: as is", () => {
    const { names, files } = run(base(), base(), base());
    expect(names).toEqual(["assets/p.png", "content/a.md", "content/b.md"]);
    expect(body(files, "content/a.md")).toBe("a v1\n");
  });

  it("no base: every file of either side is kept; the same path with different bytes is two copies, with the same bytes one; nothing is deleted", () => {
    const mine = make({ "content/only-mine.md": "m", "content/both.md": "same", "content/clash.md": "mine" });
    const theirs = make({ "content/only-theirs.md": "t", "content/both.md": "same", "content/clash.md": "theirs" });
    const { names, files } = run(undefined, mine, theirs);
    expect(names).toEqual(["content/both.md", "content/clash (pc-2).md", "content/clash.md", "content/only-mine.md", "content/only-theirs.md"]);
    expect(body(files, "content/clash.md")).toBe("mine");
    expect(body(files, "content/clash (pc-2).md")).toBe("theirs");
  });

  it("the result is a valid .jolt with safe paths (reads with readJolt) and does not change its inputs", () => {
    const b = base();
    const mine = withFiles({ "content/a.md": "a MINE\n" });
    const theirs = withFiles({ "content/a.md": "a THEIRS\n" });
    const snap = [b, mine, theirs].map((x) => Array.from(x));
    const { r } = run(b, mine, theirs);
    expect(readJolt(r.bytes).entries.length).toBe(4);
    expect([b, mine, theirs].map((x) => Array.from(x))).toEqual(snap);
  });

  it("theirDevice that would make an unsafe name is refused (code bad_name)", () => {
    for (const bad of ["", "a/b", "a\\b", "x\u0000", ".."]) {
      expect(() => mergeJolt(base(), base(), base(), { theirDevice: bad })).toThrowError(expect.objectContaining({ code: "bad_name" }));
    }
  });

  it("refuses two different sessions (manifest id differs): code id_mismatch (A)", () => {
    expect(() => mergeJolt(undefined, make({}, { id: "one" }), make({}, { id: "two" }), { theirDevice: T })).toThrowError(expect.objectContaining({ code: "id_mismatch" }));
  });

  it("refuses a plain zip on any side (code not_jolt) and bytes that are no zip (code bad_zip)", () => {
    const plain = zip([{ path: "a.txt", data: "a" }]);
    expect(() => mergeJolt(undefined, plain, base(), { theirDevice: T })).toThrowError(expect.objectContaining({ code: "not_jolt" }));
    expect(() => mergeJolt(undefined, base(), plain, { theirDevice: T })).toThrowError(expect.objectContaining({ code: "not_jolt" }));
    expect(() => mergeJolt(plain, base(), base(), { theirDevice: T })).toThrowError(expect.objectContaining({ code: "not_jolt" }));
    expect(() => mergeJolt(undefined, new Uint8Array([1, 2, 3]), base(), { theirDevice: T })).toThrowError(expect.objectContaining({ code: "bad_zip" }));
  });
});

describe("mergeJolt: writer-side limits (review r1)", () => {
  it("a merge whose result is over the limits is refused, not written", () => {
    const mine = withFiles({ "assets/m1.png": fakePng("m1"), "assets/m2.png": fakePng("m2") });
    const theirs = withFiles({ "assets/t1.png": fakePng("t1"), "assets/t2.png": fakePng("t2") });
    expect(() => mergeJolt(base(), mine, theirs, { theirDevice: T, limits: { maxEntries: 6 } })).toThrowError(expect.objectContaining({ code: "too_many_entries" }));
    expect(() => mergeJolt(base(), mine, theirs, { theirDevice: T, limits: { maxTotalBytes: 100 } })).toThrowError(expect.objectContaining({ code: "too_large" }));
    expect(readJolt(mergeJolt(base(), mine, theirs, { theirDevice: T, limits: { maxEntries: 8 } }).bytes, { limits: { maxEntries: 8 } }).entries.length).toBe(7);
  });
});

describe("mergeJolt: manifest", () => {
  const mineM = { modified: "2026-03-01T00:00:00.000Z", version: 3 };
  const theirsM = { modified: "2026-04-01T00:00:00.000Z", version: 5 };

  it("keeps mine's identity fields; modified = the later of the two; version = the higher + 1 (A)", () => {
    const { m } = run(base(), withFiles({}, mineM), withFiles({}, theirsM));
    expect(m).toMatchObject({ id: "jolt-test-0001", ownerApp: "collide", sourceDevice: "pc-1", created: "2026-01-01T10:00:00.000Z", modified: theirsM.modified, version: 6 });
    expect(run(base(), withFiles({}, theirsM), withFiles({}, mineM)).m.modified).toBe(theirsM.modified);
  });

  it("items: the union by path, mine first, then the ones only theirs has", () => {
    const mine = withFiles({ "assets/m.png": fakePng("m") }, { items: [...ITEMS, { path: "assets/m.png", kind: "photo", title: "m.png", addedAt: "2026-03-01T00:00:00.000Z" }] });
    const theirs = withFiles({ "assets/t.png": fakePng("t") }, { items: [...ITEMS, { path: "assets/t.png", kind: "snip", title: "t.png", addedAt: "2026-04-01T00:00:00.000Z" }] });
    const { m } = run(base(), mine, theirs);
    expect(m.items.map((i) => i.path)).toEqual(["assets/p.png", "assets/m.png", "assets/t.png"]);
    expect(m.items.find((i) => i.path === "assets/t.png")).toMatchObject({ kind: "snip" });
  });

  it("a copy kept for theirs gets its own item (same kind and title), and every item's path is an entry of the result", () => {
    const mine = withFiles({ "assets/n.png": fakePng("m") }, { items: [...ITEMS, { path: "assets/n.png", kind: "photo", title: "n.png", addedAt: "2026-03-01T00:00:00.000Z" }] });
    const theirs = withFiles({ "assets/n.png": fakePng("t") }, { items: [...ITEMS, { path: "assets/n.png", kind: "snip", title: "n.png", addedAt: "2026-04-01T00:00:00.000Z" }] });
    const { m, names } = run(base(), mine, theirs);
    expect(names).toContain("assets/n (pc-2).png");
    expect(m.items.find((i) => i.path === "assets/n.png")).toMatchObject({ kind: "photo" });
    expect(m.items.find((i) => i.path === "assets/n (pc-2).png")).toMatchObject({ kind: "snip" });
    for (const i of m.items) expect(names).toContain(i.path);
  });

  it("an item whose file was deleted in the merge is dropped", () => {
    const { m, names } = run(base(), withFiles({ "assets/p.png": null }, { items: [] }), base());
    expect(names).not.toContain("assets/p.png");
    expect(m.items).toEqual([]);
  });
});
