// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { DEFAULT_LIMITS, readJolt, writeJolt, ManifestSchema } from "../src/index";
import { manifestOf, zip } from "./rawzip";

// T9b (Lydia): zip-slip, zip bomb and duplicate-path refusals. Contract: test/CONTRACT.md "Safety". A refused archive is refused
// WHOLE: readJolt throws, it never returns the good entries.

const M = JSON.stringify(manifestOf());
const withEntry = (path: string) => zip([{ path: "manifest.json", data: M }, { path, data: "x" }]);
const code = (c: string) => expect.objectContaining({ code: c });

describe("zip-slip: unsafe entry paths are refused", () => {
  it.each([
    ["a parent segment at the start", "../evil.txt"],
    ["a parent segment in the middle", "content/../../evil.txt"],
    ["a parent segment at the end", "content/.."],
    ["only a parent segment", ".."],
    ["a current-folder segment", "content/./a.txt"],
    ["an absolute path", "/etc/passwd"],
    ["an absolute path with a drive-less UNC start", "//server/share/a.txt"],
    ["a backslash", "content\\a.txt"],
    ["a backslash parent", "..\\evil.txt"],
    ["a drive letter with a slash", "C:/Windows/a.txt"],
    ["a drive letter with a backslash", "c:\\a.txt"],
    ["a bare drive letter prefix", "D:a.txt"],
    ["a NUL byte", "content/a\u0000.txt"],
    ["an empty segment", "content//a.txt"],
    ["an empty name", ""],
    ["a segment `.. ` (dots and a space: Windows makes it ..)", ".. /x"],
    ["a segment `.. ` in the middle", "a/.. /x"],
    ["a segment `. ` in the middle", "a/. /x"],
    ["a name ending in a dot", "x."],
    ["a folder segment ending in a dot", "a./b.txt"],
    ["a name ending in a space", "x "],
    ["a segment ending in a space", "a /b"],
    ["a colon after the first segment (NTFS stream)", "a/b:stream"],
    ["a colon in a file name", "content/notes: draft.md"],
  ])("refuses %s (%j)", (_label, path) => {
    expect(() => readJolt(withEntry(path))).toThrowError(code("unsafe_path"));
  });

  it("the same check is made in plain zips (no manifest)", () => {
    expect(() => readJolt(zip([{ path: "a.txt", data: "a" }, { path: "../b.txt", data: "b" }]))).toThrowError(code("unsafe_path"));
  });

  it("does not refuse names that merely contain dots, colons after the start or backslash look-alikes", () => {
    for (const ok of ["content/my..file.txt", "content/..hidden", "content/a.b.c", "content/v1.2/readme", "assets/photo (pc-2).png", "content/.env", "assets/ünï cödé.png", "a b/c (1).txt", "content/a. b.txt"]) {
      expect(readJolt(withEntry(ok)).entries.map((e) => e.path)).toEqual([ok]);
    }
  });

  it("writeJolt refuses the same paths", () => {
    const manifest = ManifestSchema.parse(manifestOf());
    for (const bad of ["../x", "/x", "a\\b", "C:/x", "a\u0000b", "a/../b"]) {
      expect(() => writeJolt({ manifest, entries: [{ path: bad, bytes: new Uint8Array(1) }] })).toThrowError(code("unsafe_path"));
    }
  });
});

describe("writers refuse what readJolt would refuse: limits (review r1, finding 3)", () => {
  const manifest = ManifestSchema.parse(manifestOf());
  it("writeJolt: too many entries and too many bytes, with the limits given", () => {
    const four = Array.from({ length: 4 }, (_, i) => ({ path: `content/${i}.bin`, bytes: new Uint8Array(300) }));
    expect(() => writeJolt({ manifest, entries: four, limits: { maxTotalBytes: 1000 } })).toThrowError(code("too_large"));
    expect(() => writeJolt({ manifest, entries: four, limits: { maxEntries: 4 } })).toThrowError(code("too_many_entries")); // + manifest.json = 5
    expect(readJolt(writeJolt({ manifest, entries: four, limits: { maxEntries: 5, maxTotalBytes: 1200 + M.length * 2 } }), { limits: { maxEntries: 5 } }).entries.length).toBe(4);
  });
});

describe("duplicate paths are refused", () => {
  it("the same path twice", () => {
    const dup = zip([{ path: "manifest.json", data: M }, { path: "content/a.txt", data: "1" }, { path: "content/a.txt", data: "2" }]);
    expect(() => readJolt(dup)).toThrowError(code("duplicate_path"));
  });
  it("a path that differs only in case (A: Jolt is Windows only, where they are one file)", () => {
    const dup = zip([{ path: "manifest.json", data: M }, { path: "content/A.txt", data: "1" }, { path: "content/a.txt", data: "2" }]);
    expect(() => readJolt(dup)).toThrowError(code("duplicate_path"));
  });
  it("a second manifest.json", () => {
    expect(() => readJolt(zip([{ path: "manifest.json", data: M }, { path: "manifest.json", data: M }]))).toThrowError(code("duplicate_path"));
  });
  it("also in a plain zip", () => {
    expect(() => readJolt(zip([{ path: "a.txt", data: "1" }, { path: "a.txt", data: "2" }]))).toThrowError(code("duplicate_path"));
  });
});

describe("zip-bomb guard: total uncompressed size and entry count", () => {
  it("DEFAULT: a header that declares more than the size cap is refused before anything is inflated", () => {
    const lie = zip([{ path: "manifest.json", data: M }, { path: "content/huge.bin", data: "tiny", declaredSize: 0xf0000000 }]);
    expect(0xf0000000).toBeGreaterThan(DEFAULT_LIMITS.maxTotalBytes);
    expect(() => readJolt(lie)).toThrowError(code("too_large"));
  });

  it("DEFAULT: more entries than the entry cap", () => {
    const many = zip(Array.from({ length: DEFAULT_LIMITS.maxEntries + 1 }, (_, i) => ({ path: `content/f${i}.txt`, data: "" })));
    expect(() => readJolt(many)).toThrowError(code("too_many_entries"));
  });

  it("DEFAULT: exactly the entry cap is fine", () => {
    const n = DEFAULT_LIMITS.maxEntries;
    const edge = zip([{ path: "manifest.json", data: M }, ...Array.from({ length: n - 1 }, (_, i) => ({ path: `content/f${i}.txt`, data: "" }))]);
    expect(readJolt(edge).entries.length).toBe(n - 1);
  });

  it("limits can be lowered per call: a real deflated bomb (8 MiB of zeros in a few KB) with a 1 MiB cap", () => {
    const bomb = zipSync({ "manifest.json": new TextEncoder().encode(M), "content/zeros.bin": new Uint8Array(8 * 1024 * 1024) });
    expect(bomb.byteLength).toBeLessThan(64 * 1024);
    expect(() => readJolt(bomb, { limits: { maxTotalBytes: 1024 * 1024 } })).toThrowError(code("too_large"));
    expect(readJolt(bomb).entries[0]!.size).toBe(8 * 1024 * 1024); // under the default cap it reads
  });

  it("the cap counts all entries together, not each", () => {
    const four = zip(Array.from({ length: 4 }, (_, i) => ({ path: `content/${i}.bin`, data: new Uint8Array(300) })));
    expect(() => readJolt(four, { limits: { maxTotalBytes: 1000 } })).toThrowError(code("too_large"));
    expect(readJolt(four, { limits: { maxTotalBytes: 1200 } }).entries.length).toBe(4);
  });

  it("the entry cap can be lowered per call", () => {
    const four = zip(Array.from({ length: 4 }, (_, i) => ({ path: `content/${i}.txt`, data: "x" })));
    expect(() => readJolt(four, { limits: { maxEntries: 3 } })).toThrowError(code("too_many_entries"));
    expect(readJolt(four, { limits: { maxEntries: 4 } }).entries.length).toBe(4);
  });

  it("a folder entry counts as an entry (A)", () => {
    const z = zip([{ path: "a/" }, { path: "b/" }, { path: "c.txt", data: "c" }]);
    expect(() => readJolt(z, { limits: { maxEntries: 2 } })).toThrowError(code("too_many_entries"));
  });
});
