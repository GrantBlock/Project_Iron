// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, expectTypeOf, it } from "vitest";
import { noteFrontMatterSchema, classifyAttachment, parseNote, type NoteFrontMatter } from "./index";
import { utf8 } from "../../test/t2-helpers";

const ID = "01JF3Z8K6Q2W9X7V4T0RMB5N1C";

describe("zod schema", () => {
  it("accepts a full valid front-matter", () => {
    const r = noteFrontMatterSchema.safeParse({
      id: ID, title: "T", created: "2026-12-12T15:04:00Z", updated: "2026-12-12T15:20:11Z", tags: ["a"], aliases: ["b"], ai: "enabled",
      source: { app: "frag", ref: "sess-1" },
    });
    expect(r.success).toBe(true);
  });
  it("every key is optional; ai defaults to manual", () => {
    const r = noteFrontMatterSchema.parse({});
    expect(r.ai).toBe("manual");
  });
  it("unknown keys pass through untouched", () => expect(noteFrontMatterSchema.parse({ x: { y: 1 }, "distill-old-id": "z" })).toMatchObject({ x: { y: 1 }, "distill-old-id": "z" }));
  it("rejects a bad ai value with a clear error naming ai and the allowed values", () => {
    const r = noteFrontMatterSchema.safeParse({ ai: "sometimes" });
    expect(r.success).toBe(false);
    if (!r.success) {
      const issue = r.error.issues[0];
      expect(issue.path).toEqual(["ai"]);
      expect(issue.message).toMatch(/manual/);
      expect(issue.message).toMatch(/enabled/);
    }
  });
  it("rejects a non-string ai", () => expect(noteFrontMatterSchema.safeParse({ ai: true }).success).toBe(false));
  it("rejects a bad id", () => {
    for (const id of ["not-a-ulid", "", 5, "01JF3Z8K6Q2W9X7V4T0RMB5N1"]) expect(noteFrontMatterSchema.safeParse({ id }).success).toBe(false);
  });
  it("created and updated must be ISO-8601 UTC", () => {
    for (const ok of ["2026-12-12T15:04:00Z", "2026-12-12T15:04:00.123Z"]) expect(noteFrontMatterSchema.safeParse({ created: ok }).success).toBe(true);
    for (const bad of ["2026-12-12", "2026-12-12 15:04:00", "2026-12-12T15:04:00+02:00", "yesterday", 5]) {
      expect(noteFrontMatterSchema.safeParse({ updated: bad }).success).toBe(false);
    }
  });
  it("source collide passes, and the parsed source.app is exactly frag | jolt | hoard | collide", () => {
    const r = noteFrontMatterSchema.safeParse({ source: { app: "collide", ref: "x" } });
    expect(r.success).toBe(true);
    if (r.success) {
      const app = r.data.source?.app;
      expectTypeOf<NonNullable<NoteFrontMatter["source"]>["app"]>().toEqualTypeOf<"frag" | "jolt" | "hoard" | "collide">();
      expect(["frag", "jolt", "hoard", "collide"]).toContain(app);
      expect(app).toBe("collide");
    }
  });
  it("an invalid source.app gives an issue on key source", () => {
    const n = parseNote(utf8("---\nsource:\n  app: other\n  ref: x\n---\nbody\n"));
    expect(n.issues.some((i) => i.key === "source")).toBe(true);
    const r = noteFrontMatterSchema.safeParse({ source: { app: "other", ref: "x" } });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.some((i) => i.path[0] === "source")).toBe(true);
  });
  it("source.app is one of frag | jolt | hoard | collide; ref is a string", () => {
    for (const app of ["frag", "jolt", "hoard", "collide"]) expect(noteFrontMatterSchema.safeParse({ source: { app, ref: "r" } }).success).toBe(true);
    expect(noteFrontMatterSchema.safeParse({ source: { app: "other", ref: "r" } }).success).toBe(false);
    expect(noteFrontMatterSchema.safeParse({ source: { app: "frag", ref: 3 } }).success).toBe(false);
  });
  it("tags and aliases must be string arrays", () => {
    expect(noteFrontMatterSchema.safeParse({ tags: "a" }).success).toBe(false);
    expect(noteFrontMatterSchema.safeParse({ aliases: [1] }).success).toBe(false);
  });
});

describe("classifyAttachment", () => {
  const k = (t: string) => classifyAttachment(t);
  it("images, any case", () => {
    for (const f of ["a.png", "b.JPG", "c.jpeg", "d.gif", "e.webp", "f.svg", "Sub dir/g.PNG"]) expect(k(f)).toEqual({ kind: "image", ref: "assets" });
  });
  it("pdf", () => expect(k("Doc.pdf")).toEqual({ kind: "pdf", ref: "assets" }));
  it("excalidraw: .excalidraw and .excalidraw.md", () => {
    expect(k("ink-01JF3Z9A.excalidraw.md")).toEqual({ kind: "excalidraw", ref: "assets" });
    expect(k("Diagram.excalidraw")).toEqual({ kind: "excalidraw", ref: "assets" });
  });
  it("audio", () => {
    for (const f of ["a.m4a", "b.mp3", "c.wav", "d.ogg", "e.webm", "f.flac"]) expect(k(f).kind).toBe("audio");
  });
  it("transcript wins over plain .md", () => expect(k("audio-2026-12-12-0930.transcript.md")).toEqual({ kind: "transcript", ref: "assets" }));
  it("ai-notes.md", () => expect(k("Conveyor retrofit.assets/ai-notes.md")).toEqual({ kind: "ai-notes", ref: "assets" }));
  it("anything else is file; a note is a file", () => {
    expect(k("Other note.md")).toEqual({ kind: "file", ref: "assets" });
    expect(k("data.xlsx")).toEqual({ kind: "file", ref: "assets" });
    expect(k("noextension")).toEqual({ kind: "file", ref: "assets" });
  });
  it("under <note>.assets/ is assets", () => expect(k("Conveyor retrofit.assets/paste-2026-12-12-0912.png")).toEqual({ kind: "image", ref: "assets" }));
  it("jolt:// and absolute paths are jolt-link, kind still by extension", () => {
    expect(k("jolt://host/Projects/plan.pdf")).toEqual({ kind: "pdf", ref: "jolt-link" });
    expect(k("/jolt/Share/photo.png")).toEqual({ kind: "image", ref: "jolt-link" });
    expect(k("C:\\Jolt\\Share\\clip.m4a")).toEqual({ kind: "audio", ref: "jolt-link" });
    expect(k("\\\\host\\share\\sheet.xlsx")).toEqual({ kind: "file", ref: "jolt-link" });
  });
  it("a #heading or ?query after the name does not hide the extension", () => expect(k("scan.pdf#page=3").kind).toBe("pdf"));
});
