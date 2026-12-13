// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseNote, serializeNote, stampForSave, updateFrontMatter, setBody, isValidId } from "./index";
import { bytesEqual, fixtureBytes, fixturePaths, fixtureText, text, utf8 } from "../../test/t2-helpers";

// T2 acceptance: round trip, edits keep everything else, first save. Contract: test/T2-CONTRACT.md.
const NOW = "2026-12-13T09:00:00Z";
const NEWID = "01JF3ZFFFF0000000000000006";
const BOM = String.fromCharCode(0xfeff);
const lines = (b: Uint8Array) => text(b).replace(BOM, "").split("\n");

describe("round trip", () => {
  it("finds 50 fixture notes", () => expect(fixturePaths()).toHaveLength(50));
  for (const p of fixturePaths()) {
    it(`serializeNote(parseNote(b)) equals b: ${p}`, () => {
      const b = fixtureBytes(p);
      const n = parseNote(b);
      expect(bytesEqual(n.raw, b)).toBe(true);
      expect(bytesEqual(serializeNote(n), b)).toBe(true);
    });
  }
  it("returns a new array (not the caller's buffer) from serializeNote", () => {
    const b = fixtureBytes("Odd/flow-list.md");
    const out = serializeNote(parseNote(b));
    expect(out).not.toBe(b);
  });
  it("parseNote does not modify its input", () => {
    const b = fixtureBytes("Odd/crlf.md");
    const copy = b.slice();
    parseNote(b);
    expect(bytesEqual(b, copy)).toBe(true);
  });
});

describe("structure of parsed notes", () => {
  it("front-matter is a plain object with every key (unknown too); body starts after the closing line", () => {
    const n = parseNote(fixtureBytes("Odd/unknown-keys.md"));
    expect(Object.keys(n.frontMatter ?? {})).toEqual(["zebra", "id", "tags", "apple", "custom", "Zebra-Case"]);
    expect(n.frontMatter).toMatchObject({ zebra: 1, apple: "quoted: value", custom: { nested: true, list: [1, 2, 3] }, "Zebra-Case": "Yes" });
    expect(n.body).toBe("Body\n");
  });
  it("no front-matter: frontMatter null, body is the whole text", () => {
    const n = parseNote(fixtureBytes("Odd/no-front-matter.md"));
    expect(n.frontMatter).toBeNull();
    expect(n.body).toBe(fixtureText("Odd/no-front-matter.md"));
  });
  it("empty file is a valid note", () => {
    const n = parseNote(new Uint8Array());
    expect(n.frontMatter).toBeNull();
    expect(n.body).toBe("");
    expect(serializeNote(n)).toHaveLength(0);
  });
  it("whitespace-only file: body is the whole text", () => {
    expect(parseNote(fixtureBytes("Odd/whitespace-only.md")).body).toBe("  \n\n\t\n");
  });
  it("BOM is not part of the body or the keys, and survives", () => {
    const b = fixtureBytes("Odd/bom.md");
    expect([b[0], b[1], b[2]]).toEqual([0xef, 0xbb, 0xbf]);
    const n = parseNote(b);
    expect(n.body.charCodeAt(0)).not.toBe(0xfeff);
    expect(Object.keys(n.frontMatter ?? {})).toContain("id");
    expect(serializeNote(n).slice(0, 3)).toEqual(b.slice(0, 3));
  });
  it("CRLF: front-matter recognised, body keeps its CRLF", () => {
    const n = parseNote(fixtureBytes("Odd/crlf.md"));
    expect(n.frontMatter).toMatchObject({ title: "Windows note", tags: ["win", "Legacy"] });
    expect(n.body).toBe("# Heading in CRLF\r\n- [ ] task one\r\n- [X] task two ==marked==\r\nSee [[Other#Sec|alias text]] #win\r\n");
  });
  it("front-matter that never closes is plain body (A)", () => {
    const n = parseNote(fixtureBytes("Odd/unclosed-front-matter.md"));
    expect(n.frontMatter).toBeNull();
    expect(n.body).toBe(fixtureText("Odd/unclosed-front-matter.md"));
  });
  it("closing --- at end of file without newline: body is empty", () => {
    const n = parseNote(fixtureBytes("Odd/only-front-matter.md"));
    expect(n.frontMatter).toEqual({ title: "Nothing else" });
    expect(n.body).toBe("");
  });
  it("a --- later in the body is not front-matter", () => {
    const n = parseNote(utf8("Intro\n---\ntitle: x\n---\n"));
    expect(n.frontMatter).toBeNull();
  });
  it("valid id exposed as id, invalid or missing as null", () => {
    expect(parseNote(fixtureBytes("Odd/flow-list.md")).id).toBe("01JF3ZCCCC0000000000000003");
    expect(parseNote(fixtureBytes("Odd/invalid-id.md")).id).toBeNull();
    expect(parseNote(fixtureBytes("Odd/no-front-matter.md")).id).toBeNull();
  });
  it("isValidId", () => {
    expect(isValidId("01JF3Z8K6Q2W9X7V4T0RMB5N1C")).toBe(true);
    for (const bad of ["", "not-a-ulid", "01JF3Z8K6Q2W9X7V4T0RMB5N1", "01JF3Z8K6Q2W9X7V4T0RMB5N1CC", "01JF3Z8K6Q2W9X7V4T0RMB5N1I", "01jf3z8k6q2w9x7v4t0rmb5n1c"]) expect(isValidId(bad)).toBe(false);
  });
});

describe("editing keeps what the user wrote", () => {
  it("changing updated changes only that line", () => {
    const b = fixtureBytes("Odd/flow-list.md");
    const out = serializeNote(updateFrontMatter(parseNote(b), { updated: "2026-12-13T10:11:12Z" }));
    const a = lines(b), c = lines(out);
    expect(c).toHaveLength(a.length);
    const diff = a.map((l, i) => (l === c[i] ? -1 : i)).filter((i) => i >= 0);
    expect(diff).toHaveLength(1);
    expect(c[diff[0]]).toBe("updated: 2026-12-13T10:11:12Z");
    expect(a[diff[0]].startsWith("updated:")).toBe(true);
  });
  it("changing updated on a CRLF note keeps CRLF and the BOM", () => {
    const src = BOM + "---\r\nid: 01JF3ZCCCC0000000000000003\r\nupdated: 2026-11-02T09:30:00Z\r\n---\r\nBody\r\n";
    const out = text(serializeNote(updateFrontMatter(parseNote(utf8(src)), { updated: "2026-12-13T10:11:12Z" })));
    expect(out).toBe(src.replace("2026-11-02T09:30:00Z", "2026-12-13T10:11:12Z"));
  });
  it("setting a key to its current value changes no byte", () => {
    const b = fixtureBytes("Odd/flow-list.md");
    expect(bytesEqual(serializeNote(updateFrontMatter(parseNote(b), { title: "Flow lists" })), b)).toBe(true);
  });
  const tagLines = (ls: string[]) => {
    const out: number[] = [];
    ls.forEach((l, i) => { if (/^tags:/.test(l) || (out.length && /^\s*-\s/.test(l) && out[out.length - 1] === i - 1)) out.push(i); });
    return out;
  };
  for (const p of ["Odd/flow-list.md", "Odd/block-list.md", "Odd/unknown-keys.md", "Odd/comments.md"]) {
    it(`unknown keys, comments and key order survive an edit of tags: ${p}`, () => {
      const b = fixtureBytes(p);
      const before = parseNote(b);
      const out = serializeNote(updateFrontMatter(before, { tags: ["new-one", "Second Tag"] }));
      const after = parseNote(out);
      expect(after.frontMatter?.tags).toEqual(["new-one", "Second Tag"]);
      expect(Object.keys(after.frontMatter ?? {})).toEqual(Object.keys(before.frontMatter ?? {}));
      expect(after.body).toBe(before.body);
      const strip = (bb: Uint8Array) => { const ls = lines(bb); const t = new Set(tagLines(ls)); return ls.filter((_, i) => !t.has(i)); };
      expect(strip(out)).toEqual(strip(b));
    });
  }
  it("a key that was absent is appended after the existing ones", () => {
    const out = serializeNote(updateFrontMatter(parseNote(fixtureBytes("Odd/unknown-keys.md")), { aliases: ["Zed"] }));
    expect(Object.keys(parseNote(out).frontMatter ?? {})).toEqual(["zebra", "id", "tags", "apple", "custom", "Zebra-Case", "aliases"]);
  });
  it("an undefined value removes the key and only its lines", () => {
    const b = fixtureBytes("Odd/unknown-keys.md");
    const out = text(serializeNote(updateFrontMatter(parseNote(b), { apple: undefined })));
    expect(out).toBe(text(b).replace('apple: "quoted: value"\n', ""));
  });
  it("setBody replaces only the body bytes", () => {
    const b = fixtureBytes("Odd/flow-list.md");
    const out = text(serializeNote(setBody(parseNote(b), "New body\n")));
    expect(out).toBe(text(b).replace("Body line.\n", "New body\n"));
  });
  it("edit functions return a new Note and leave the old one untouched", () => {
    const n = parseNote(fixtureBytes("Odd/flow-list.md"));
    const raw = n.raw.slice();
    const m = updateFrontMatter(n, { tags: ["x"] });
    expect(m).not.toBe(n);
    expect(bytesEqual(n.raw, raw)).toBe(true);
    expect(bytesEqual(serializeNote(n), raw)).toBe(true);
  });
});

describe("first save and later saves", () => {
  it("note without front-matter gets id, created, updated and the body bytes are unchanged", () => {
    const b = fixtureBytes("Odd/no-front-matter.md");
    const out = serializeNote(stampForSave(parseNote(b), NOW, () => NEWID));
    expect(text(out)).toBe(`---\nid: ${NEWID}\ncreated: ${NOW}\nupdated: ${NOW}\n---\n` + fixtureText("Odd/no-front-matter.md"));
    expect(text(out).endsWith(text(b))).toBe(true);
  });
  it("first save uses newId() by default: a valid ULID", () => {
    const n = stampForSave(parseNote(fixtureBytes("Odd/no-front-matter.md")), NOW);
    expect(isValidId(String(n.frontMatter?.id))).toBe(true);
    expect(n.id).toBe(n.frontMatter?.id);
  });
  it("empty file: first save writes front-matter and an empty body", () => {
    const out = text(serializeNote(stampForSave(parseNote(new Uint8Array()), NOW, () => NEWID)));
    expect(out).toBe(`---\nid: ${NEWID}\ncreated: ${NOW}\nupdated: ${NOW}\n---\n`);
  });
  it("CRLF note with BOM and no front-matter: front-matter in CRLF after the BOM, body bytes intact", () => {
    const b = fixtureBytes("Odd/crlf-bom-no-fm.md");
    const out = serializeNote(stampForSave(parseNote(b), NOW, () => NEWID));
    const body = text(b).slice(1);
    expect(text(out)).toBe(BOM + `---\r\nid: ${NEWID}\r\ncreated: ${NOW}\r\nupdated: ${NOW}\r\n---\r\n` + body);
  });
  it("a valid id and created are never changed; only updated is", () => {
    const b = fixtureBytes("Odd/flow-list.md");
    const out = text(serializeNote(stampForSave(parseNote(b), NOW, () => NEWID)));
    expect(out).toBe(text(b).replace("updated: 2026-11-02T09:30:00Z", `updated: ${NOW}`));
  });
  it("missing created is added; unknown keys and comments kept", () => {
    const out = serializeNote(stampForSave(parseNote(fixtureBytes("Odd/unknown-keys.md")), NOW));
    const fm = parseNote(out).frontMatter ?? {};
    expect(fm.id).toBe("01JF3ZEEEE0000000000000005");
    expect(fm.created).toBe(NOW);
    expect(fm.updated).toBe(NOW);
    expect(text(out)).toContain("# Front-matter written by another tool\n");
    expect(Object.keys(fm).slice(0, 6)).toEqual(["zebra", "id", "tags", "apple", "custom", "Zebra-Case"]);
  });
  it("an invalid id is replaced only on save and the old value is kept as distill-old-id (A)", () => {
    const b = fixtureBytes("Odd/invalid-id.md");
    const parsed = parseNote(b);
    expect(bytesEqual(serializeNote(parsed), b)).toBe(true); // parsing alone never rewrites
    const fm = parseNote(serializeNote(stampForSave(parsed, NOW, () => NEWID))).frontMatter ?? {};
    expect(fm.id).toBe(NEWID);
    expect(fm["distill-old-id"]).toBe("not-a-ulid");
    expect(fm.title).toBe("Old id");
  });
  it("a missing id in existing front-matter is added", () => {
    const out = parseNote(serializeNote(stampForSave(parseNote(utf8("---\ntitle: T\n---\nx\n")), NOW, () => NEWID))).frontMatter ?? {};
    expect(out.id).toBe(NEWID);
    expect(out["distill-old-id"]).toBeUndefined();
  });
  it("saving twice is stable: second save changes only updated", () => {
    const once = stampForSave(parseNote(fixtureBytes("Odd/no-front-matter.md")), NOW, () => NEWID);
    const twice = text(serializeNote(stampForSave(once, "2026-12-14T00:00:00Z", () => "01JF3ZGGGG0000000000000007")));
    expect(twice).toBe(text(serializeNote(once)).replace(`updated: ${NOW}`, "updated: 2026-12-14T00:00:00Z"));
  });
  it("bad ai: value is read as manual, original text kept, and an issue is reported", () => {
    const b = fixtureBytes("Odd/bad-ai.md");
    const n = parseNote(b);
    expect(n.ai).toBe("manual");
    expect(n.issues.some((i) => i.key === "ai" && /manual/.test(i.message) && /enabled/.test(i.message))).toBe(true);
    const out = text(serializeNote(stampForSave(updateFrontMatter(n, { tags: ["t"] }), NOW)));
    expect(out).toContain("\nai: sometimes\n");
  });
  it("ai: enabled is read as enabled; absent is manual with no issue", () => {
    const e = parseNote(utf8("---\nai: enabled\n---\n"));
    expect(e.ai).toBe("enabled");
    expect(e.issues).toEqual([]);
    expect(parseNote(fixtureBytes("Odd/flow-list.md")).ai).toBe("manual");
  });
});

describe("invalid UTF-8 bytes are never lost by an edit (review r1 must-fix 3)", () => {
  const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, a) => n + a.length, 0)); let k = 0; for (const a of p) { o.set(a, k); k += a.length; } return o; };
  const BAD = Uint8Array.of(0x63, 0x61, 0x66, 0xff, 0xe9, 0x0a); // "caf", 0xFF, 0xE9, LF
  const tail = (out: Uint8Array, t: Uint8Array) => bytesEqual(out.slice(out.length - t.length), t);

  it("first save of a note without front-matter keeps every body byte", () => {
    const b = cat(utf8("line one\n"), BAD, utf8("end\n"));
    const out = serializeNote(stampForSave(parseNote(b), NOW, () => NEWID));
    expect(tail(out, b)).toBe(true);
    expect(text(out.slice(0, out.length - b.length))).toBe(`---\nid: ${NEWID}\ncreated: ${NOW}\nupdated: ${NOW}\n---\n`);
  });
  it("stampForSave on a note with front-matter keeps every body byte", () => {
    const body = cat(utf8("hello\n"), BAD);
    const b = cat(utf8(`---\nid: ${NEWID}\ncreated: ${NOW}\nupdated: 2026-01-01T00:00:00Z\n---\n`), body);
    expect(tail(serializeNote(stampForSave(parseNote(b), NOW, () => NEWID)), body)).toBe(true);
  });
  it("updateFrontMatter keeps every body byte", () => {
    const body = cat(utf8("hello\n"), BAD);
    const b = cat(utf8("---\ntitle: T\n---\n"), body);
    expect(tail(serializeNote(updateFrontMatter(parseNote(b), { tags: ["a"] })), body)).toBe(true);
    const nofm = cat(utf8("x\n"), BAD);
    expect(tail(serializeNote(updateFrontMatter(parseNote(nofm), { title: "T" })), nofm)).toBe(true);
  });
  it("setBody leaves the front-matter bytes untouched (even with an invalid byte in a comment)", () => {
    const fm = cat(utf8("---\ntitle: T # "), Uint8Array.of(0xff), utf8("\n---\n"));
    const out = serializeNote(setBody(parseNote(cat(fm, utf8("old\n"))), "new\n"));
    expect(bytesEqual(out.slice(0, fm.length), fm)).toBe(true);
    expect(text(out.slice(fm.length))).toBe("new\n");
  });
  it("an unedited note with an invalid byte round-trips byte for byte", () => {
    const b = cat(utf8("---\ntitle: T\n---\n"), BAD);
    expect(bytesEqual(serializeNote(parseNote(b)), b)).toBe(true);
  });
});
