// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { DEFAULT_LIMITS, JoltFormatError, ManifestSchema, kindOf, readJolt, writeJolt } from "../src/index";
import * as jolt from "../src/index";
import { NAMES, fakePng, joltFixture, manifestOf, sessionFixture, text, unzip, zip } from "./rawzip";

// T9b (Lydia, written before the code): reader and writer. Contract: test/CONTRACT.md "API", "Reading", "Writing".

const paths = (r: { entries: { path: string }[] }) => r.entries.map((e) => e.path).sort();

describe("readJolt on a .jolt written by the tests' own writer", () => {
  it("reads the manifest and the entries; manifest.json is not an entry", () => {
    const r = readJolt(sessionFixture());
    expect(r.manifest.id).toBe("jolt-test-0001");
    expect(r.manifest.ownerApp).toBe("collide");
    expect(r.manifest.version).toBe(1);
    expect(r.manifest.items).toEqual([{ path: "assets/start.png", kind: "photo", title: "start.png", addedAt: "2026-01-01T10:00:00.000Z" }]);
    expect(paths(r)).toEqual(["assets/start.png", "content/notes.md", "content/plan.md"]);
    const notes = r.entries.find((e) => e.path === "content/notes.md")!;
    expect(notes.size).toBe(notes.bytes!.byteLength);
    expect(text(notes.bytes!)).toBe("# Notes\n\nsynthetic session notes\n");
    expect(kindOf(r.manifest)).toBe("app-session");
  });

  it("an app-session needs ownerApp collide or frag; without it the kind is generic", () => {
    expect(kindOf(readJolt(sessionFixture({ ownerApp: "frag" })).manifest)).toBe("app-session");
    const generic = readJolt(joltFixture({}, { "content/a.txt": "a" }));
    expect(generic.manifest.ownerApp).toBeUndefined();
    expect(kindOf(generic.manifest)).toBe("generic");
  });

  it("reads files that were deflated, not only stored", () => {
    const body = "line of text\n".repeat(500);
    const bytes = zipSync({ "manifest.json": new TextEncoder().encode(JSON.stringify(manifestOf())), "content/big.txt": new TextEncoder().encode(body) });
    const r = readJolt(bytes);
    expect(text(r.entries.find((e) => e.path === "content/big.txt")!.bytes!)).toBe(body);
  });

  it("ignores folder entries (names ending in /) but still checks their names", () => {
    const ok = zip([{ path: "manifest.json", data: JSON.stringify(manifestOf()) }, { path: "content/" }, { path: "content/a.txt", data: "a" }]);
    expect(paths(readJolt(ok))).toEqual(["content/a.txt"]);
    const bad = zip([{ path: "manifest.json", data: JSON.stringify(manifestOf()) }, { path: "../evil/" }]);
    expect(() => readJolt(bad)).toThrowError(expect.objectContaining({ code: "unsafe_path" }));
  });

  it("rejects bytes that are not a zip with code bad_zip", () => {
    for (const junk of [new Uint8Array(0), new Uint8Array([1, 2, 3]), new TextEncoder().encode("PK but not really a zip file at all, just text")]) {
      expect(() => readJolt(junk)).toThrow(JoltFormatError);
      expect(() => readJolt(junk)).toThrowError(expect.objectContaining({ code: "bad_zip" }));
    }
  });
});

describe("a plain .zip reads as generic with a synthesised manifest", () => {
  const plain = zip([{ path: "docs/readme.txt", data: "hello" }, { path: "pics/a.png", data: fakePng("a") }, { path: "top.txt", data: "t" }]);

  it("keeps every entry as it is and kinds as generic", () => {
    const r = readJolt(plain, { name: "holiday.zip" });
    expect(paths(r)).toEqual(["docs/readme.txt", "pics/a.png", "top.txt"]);
    expect(kindOf(r.manifest)).toBe("generic");
    expect(r.manifest.ownerApp).toBeUndefined();
    expect(r.manifest.items).toEqual([]);
    expect(r.manifest.title).toBe("holiday");
    expect(ManifestSchema.safeParse(r.manifest).success).toBe(true);
    expect(Number.isNaN(Date.parse(r.manifest.created))).toBe(false);
    expect(Number.isNaN(Date.parse(r.manifest.modified))).toBe(false);
  });

  it("works without a name (a title is still there)", () => {
    expect(readJolt(plain).manifest.title.length).toBeGreaterThan(0);
  });

  it("a manifest.json that is not a valid .jolt manifest (some other tool's file) leaves the zip plain: generic, manifest.json stays an entry (A)", () => {
    const other = zip([{ path: "manifest.json", data: JSON.stringify({ name: "some-extension", version: "1.2" }) }, { path: "a.txt", data: "a" }]);
    const r = readJolt(other);
    expect(kindOf(r.manifest)).toBe("generic");
    expect(paths(r)).toEqual(["a.txt", "manifest.json"]);
    const notJson = zip([{ path: "manifest.json", data: "not json {" }, { path: "a.txt", data: "a" }]);
    expect(paths(readJolt(notJson))).toEqual(["a.txt", "manifest.json"]);
  });

  it("an unreadable plain zip name does not matter: an empty zip reads as generic with no entries", () => {
    const r = readJolt(zip([]));
    expect(r.entries).toEqual([]);
    expect(kindOf(r.manifest)).toBe("generic");
  });
});

describe("writeJolt", () => {
  const manifest = ManifestSchema.parse(manifestOf({ ownerApp: "frag", sessionRef: "talk-17", primary: "content/talk.md", items: [{ path: "assets/x.png", kind: "snip", title: "x.png", addedAt: "2026-01-01T10:00:00.000Z" }] }));
  const entries = [
    { path: "content/talk.md", bytes: new TextEncoder().encode("# Talk\n") },
    { path: "assets/x.png", bytes: fakePng("x") },
    { path: "preview/thumb.png", bytes: fakePng("thumb") },
  ];

  it("round trip: read(write(x)) gives the same manifest and the same entries, byte for byte", () => {
    const back = readJolt(writeJolt({ manifest, entries }));
    expect(back.manifest).toEqual(manifest);
    expect(back.entries.map((e) => ({ path: e.path, size: e.size, bytes: Array.from(e.bytes!) })).sort((a, b) => a.path.localeCompare(b.path))).toEqual(
      entries.map((e) => ({ path: e.path, size: e.bytes.byteLength, bytes: Array.from(e.bytes) })).sort((a, b) => a.path.localeCompare(b.path)),
    );
  });

  it("the zip has manifest.json (valid JSON, first entry) and the layout paths as given, and an independent reader agrees", () => {
    const out = writeJolt({ manifest, entries });
    const raw = unzip(out);
    expect([...raw.keys()][0]).toBe("manifest.json");
    expect(NAMES(out)).toEqual(["assets/x.png", "content/talk.md", "manifest.json", "preview/thumb.png"]);
    expect(JSON.parse(text(raw.get("manifest.json")!)).ownerApp).toBe("frag");
    expect(text(raw.get("content/talk.md")!)).toBe("# Talk\n");
  });

  it("is deterministic: the same input gives the same bytes (A: fixed zip timestamps)", () => {
    expect(Array.from(writeJolt({ manifest, entries }))).toEqual(Array.from(writeJolt({ manifest, entries })));
  });

  it("keeps unknown manifest keys through a round trip (A: a newer writer's extra fields are not dropped)", () => {
    const m = { ...manifest, futureField: { a: 1 } } as typeof manifest;
    const back = readJolt(writeJolt({ manifest: m, entries: [] })).manifest as Record<string, unknown>;
    expect(back.futureField).toEqual({ a: 1 });
  });

  it("refuses an invalid manifest, an entry without bytes, a manifest.json entry, an unsafe or duplicate path", () => {
    expect(() => writeJolt({ manifest: { ...manifest, id: "" }, entries })).toThrowError(expect.objectContaining({ code: "bad_manifest" }));
    expect(() => writeJolt({ manifest, entries: [{ path: "content/a.txt" } as never] })).toThrowError(expect.objectContaining({ code: "missing_bytes" }));
    expect(() => writeJolt({ manifest, entries: [{ path: "manifest.json", bytes: new Uint8Array(1) }] })).toThrowError(expect.objectContaining({ code: "duplicate_path" }));
    expect(() => writeJolt({ manifest, entries: [{ path: "../a.txt", bytes: new Uint8Array(1) }] })).toThrowError(expect.objectContaining({ code: "unsafe_path" }));
    expect(() => writeJolt({ manifest, entries: [{ path: "a.txt", bytes: new Uint8Array(1) }, { path: "a.txt", bytes: new Uint8Array(2) }] })).toThrowError(expect.objectContaining({ code: "duplicate_path" }));
  });

  it("empty entries are fine", () => {
    expect(readJolt(writeJolt({ manifest, entries: [] })).entries).toEqual([]);
  });
});

describe("export(itemId, target, purpose) is a stub", () => {
  it("throws a clear 'not decided (J-F3)' error", async () => {
    await expect(async () => {
      await jolt.export("item-1", "clipboard", "copy");
    }).rejects.toThrow(/not decided \(J-F3\)/);
  });
});

describe("limits are exported", () => {
  it("DEFAULT_LIMITS: entry count and total uncompressed size (A: values chosen by the Coder inside these bounds)", () => {
    expect(Number.isInteger(DEFAULT_LIMITS.maxEntries)).toBe(true);
    expect(DEFAULT_LIMITS.maxEntries).toBeGreaterThanOrEqual(1000);
    expect(DEFAULT_LIMITS.maxEntries).toBeLessThanOrEqual(100_000);
    expect(DEFAULT_LIMITS.maxTotalBytes).toBeGreaterThanOrEqual(16 * 1024 * 1024);
    expect(DEFAULT_LIMITS.maxTotalBytes).toBeLessThanOrEqual(2 * 1024 * 1024 * 1024);
  });
});
