// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { readJolt, addEntries } from "../src/index";
import { fakePng, joltFixture, manifestFrom, sessionFixture, text, unzip, zip } from "./rawzip";

// T9b (Lydia): addEntries(bytes, files, { modified }). Contract: test/CONTRACT.md "addEntries".

const MODIFIED = "2026-02-03T04:05:06.000Z";
const code = (c: string) => expect.objectContaining({ code: c });

describe("addEntries", () => {
  it("adds the files, keeps every old entry byte for byte, sets modified, raises version by 1, adds an item per asset", () => {
    const before = sessionFixture();
    const photo = fakePng("beach");
    const out = addEntries(before, [{ path: "assets/beach.png", bytes: photo, kind: "photo", title: "beach.png" }], { modified: MODIFIED });

    const oldFiles = unzip(before);
    const newFiles = unzip(out);
    expect([...newFiles.keys()].sort()).toEqual([...oldFiles.keys(), "assets/beach.png"].sort());
    for (const [p, b] of oldFiles) if (p !== "manifest.json") expect(Array.from(newFiles.get(p)!)).toEqual(Array.from(b));
    expect(Array.from(newFiles.get("assets/beach.png")!)).toEqual(Array.from(photo));

    const was = manifestFrom(before);
    const now = manifestFrom(out);
    expect(now.modified).toBe(MODIFIED);
    expect(now.version).toBe(was.version + 1);
    expect(now.id).toBe(was.id);
    expect(now.ownerApp).toBe("collide");
    expect(now.created).toBe(was.created);
    expect(now.sourceDevice).toBe(was.sourceDevice);
    expect(now.title).toBe(was.title);
    expect(now.items).toEqual([...was.items, { path: "assets/beach.png", kind: "photo", title: "beach.png", addedAt: MODIFIED }]);
  });

  it("the result reads with readJolt", () => {
    const r = readJolt(addEntries(sessionFixture(), [{ path: "assets/a.png", bytes: fakePng("a"), kind: "snip" }, { path: "assets/b.png", bytes: fakePng("b"), kind: "photo" }], { modified: MODIFIED }));
    expect(r.entries.map((e) => e.path).sort()).toEqual(["assets/a.png", "assets/b.png", "assets/start.png", "content/notes.md", "content/plan.md"]);
    expect(r.manifest.items.map((i) => i.path)).toEqual(["assets/start.png", "assets/a.png", "assets/b.png"]);
  });

  it("an item's title defaults to the file name; kind stays absent when not given (A)", () => {
    const m = manifestFrom(addEntries(sessionFixture(), [{ path: "assets/plain.png", bytes: fakePng("p") }], { modified: MODIFIED }));
    const item = m.items.find((i) => i.path === "assets/plain.png")!;
    expect(item).toMatchObject({ path: "assets/plain.png", title: "plain.png", addedAt: MODIFIED });
    expect(item.kind).toBeUndefined();
  });

  it("a file outside assets/ gets no item (A: items[] lists the session's assets)", () => {
    const m = manifestFrom(addEntries(sessionFixture(), [{ path: "content/extra.md", bytes: new TextEncoder().encode("x") }], { modified: MODIFIED }));
    expect(m.items.map((i) => i.path)).toEqual(["assets/start.png"]);
  });

  it("does not change the input bytes", () => {
    const before = sessionFixture();
    const copy = Uint8Array.from(before);
    addEntries(before, [{ path: "assets/a.png", bytes: fakePng("a") }], { modified: MODIFIED });
    expect(Array.from(before)).toEqual(Array.from(copy));
  });

  it("no files: only modified and version change", () => {
    const out = addEntries(sessionFixture(), [], { modified: MODIFIED });
    expect(manifestFrom(out)).toMatchObject({ modified: MODIFIED, version: 2 });
    expect([...unzip(out).keys()].sort()).toEqual(["assets/start.png", "content/notes.md", "content/plan.md", "manifest.json"]);
  });

  it("refuses a path that is already in the file (code duplicate_path), whole call", () => {
    const before = sessionFixture();
    expect(() => addEntries(before, [{ path: "assets/new.png", bytes: fakePng("n") }, { path: "assets/start.png", bytes: fakePng("again") }], { modified: MODIFIED })).toThrowError(code("duplicate_path"));
    expect(() => addEntries(before, [{ path: "assets/START.png", bytes: fakePng("again") }], { modified: MODIFIED })).toThrowError(code("duplicate_path"));
  });

  it("refuses two new files with the same path", () => {
    expect(() => addEntries(sessionFixture(), [{ path: "assets/z.png", bytes: fakePng("1") }, { path: "assets/z.png", bytes: fakePng("2") }], { modified: MODIFIED })).toThrowError(code("duplicate_path"));
  });

  it("refuses unsafe paths and manifest.json", () => {
    for (const bad of ["../x.png", "/x.png", "assets\\x.png", "C:/x.png", "assets/a\u0000.png"]) {
      expect(() => addEntries(sessionFixture(), [{ path: bad, bytes: fakePng("x") }], { modified: MODIFIED })).toThrowError(code("unsafe_path"));
    }
    expect(() => addEntries(sessionFixture(), [{ path: "manifest.json", bytes: new Uint8Array(1) }], { modified: MODIFIED })).toThrowError(code("duplicate_path"));
  });

  it("refuses a modified that is not an ISO date", () => {
    expect(() => addEntries(sessionFixture(), [], { modified: "now" })).toThrowError(code("bad_manifest"));
  });

  it("refuses a plain zip (nothing to update: code not_jolt); the app shows those read-only", () => {
    const plain = zip([{ path: "a.txt", data: "a" }]);
    expect(() => addEntries(plain, [{ path: "assets/a.png", bytes: fakePng("a") }], { modified: MODIFIED })).toThrowError(code("not_jolt"));
  });

  it("works on a generic .jolt too (the app, not the package, decides it is read-only)", () => {
    const g = joltFixture({}, { "content/a.txt": "a" });
    expect(text(unzip(addEntries(g, [{ path: "assets/b.txt", bytes: new TextEncoder().encode("b") }], { modified: MODIFIED })).get("assets/b.txt")!)).toBe("b");
  });

  it("applies the reader's limits (a bomb is not made bigger)", () => {
    const lie = zip([{ path: "manifest.json", data: JSON.stringify({ formatVersion: 1, id: "x", title: "t", sourceDevice: "pc-1", created: MODIFIED, modified: MODIFIED, version: 1, items: [] }) }, { path: "content/huge.bin", data: "t", declaredSize: 0xf0000000 }]);
    expect(() => addEntries(lie, [], { modified: MODIFIED })).toThrowError(code("too_large"));
  });

  it("writer-side limits (review r1): refuses what readJolt with the same limits would refuse", () => {
    const before = sessionFixture();
    expect(() => addEntries(before, [{ path: "assets/big.bin", bytes: new Uint8Array(2000) }], { modified: MODIFIED, limits: { maxTotalBytes: 1000 } })).toThrowError(code("too_large"));
    const fifty = Array.from({ length: 50 }, (_, i) => ({ path: `assets/f${i}.png`, bytes: fakePng(String(i)) }));
    expect(() => addEntries(before, fifty, { modified: MODIFIED, limits: { maxEntries: 10 } })).toThrowError(code("too_many_entries"));
    // within the limits: the result reads with the same limits
    const ok = addEntries(before, [{ path: "assets/ok.png", bytes: fakePng("ok") }], { modified: MODIFIED, limits: { maxEntries: 10 } });
    expect(readJolt(ok, { limits: { maxEntries: 10 } }).entries.length).toBe(4);
  });
});
