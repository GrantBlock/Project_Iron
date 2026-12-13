// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseNote } from "../src/model";
import { prepareSave } from "../src/editor/save";
import { ISO, ULID, bodyOf, frontMatterOf, TASKS } from "./t5-fixtures";

// T5 acceptance (Lydia, before the code): what an autosave puts in the file. Contract: test/T5-CONTRACT.md "src/editor/save.ts".
const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const NOW = "2026-12-13T10:30:00Z";
const LATER = "2026-12-13T10:35:09Z";
const fixedId = () => "01JF3Z8K6Q2W9X7V4T0RMB5N1Z";

describe("first save (no file yet)", () => {
  it("stamps id (a ULID), created and updated, and keeps the body exactly", () => {
    const plan = prepareSave({ body: "# Pump skid notes\n\nCheck the drive\n", current: null, fileName: null, now: NOW, makeId: fixedId })!;
    expect(plan).not.toBeNull();
    const text = dec(plan.bytes);
    const fm = frontMatterOf(text);
    expect(fm.id).toMatch(ULID);
    expect(fm.id).toBe(fixedId());
    expect(fm.created).toMatch(ISO);
    expect(fm.updated).toMatch(ISO);
    expect(Date.parse(fm.created)).toBe(Date.parse(NOW));
    expect(Date.parse(fm.updated)).toBe(Date.parse(NOW));
    expect(bodyOf(text)).toBe("# Pump skid notes\n\nCheck the drive\n");
  });

  it("uses the real id generator when none is given", () => {
    const plan = prepareSave({ body: "# A\n", current: null, fileName: null, now: NOW })!;
    expect(frontMatterOf(dec(plan.bytes)).id).toMatch(ULID);
  });

  it("the file name follows the title (T2 fileNameFor), with .md", () => {
    const name = (body: string) => prepareSave({ body, current: null, fileName: null, now: NOW })!.fileName;
    expect(name("# Pump skid notes\n\nx\n")).toBe("Pump skid notes.md");
    expect(name("# Line 3: infeed / guides?\n")).toBe("Line 3 infeed  guides.md");
    expect(name("# con\n")).toBe("con_.md");
    expect(name("no heading, just words\n")).toBe("Untitled.md");
  });

  it("nothing to save for an empty body on a new note", () => {
    expect(prepareSave({ body: "", current: null, fileName: null, now: NOW })).toBeNull();
  });
});

describe("later saves (file exists)", () => {
  const first = () => prepareSave({ body: "# Pump skid notes\n\nCheck the drive\n", current: null, fileName: null, now: NOW, makeId: fixedId })!;

  it("changes `updated`, keeps id and created and the file name", () => {
    const f = first();
    const plan = prepareSave({ body: "# Pump skid notes\n\nCheck the drive and the guard\n", current: f.bytes, fileName: f.fileName, now: LATER })!;
    const fm = frontMatterOf(dec(plan.bytes));
    expect(fm.id).toBe(fixedId());
    expect(Date.parse(fm.created)).toBe(Date.parse(NOW));
    expect(Date.parse(fm.updated)).toBe(Date.parse(LATER));
    expect(bodyOf(dec(plan.bytes))).toBe("# Pump skid notes\n\nCheck the drive and the guard\n");
    expect(plan.fileName).toBe(f.fileName);
  });

  it("returns null when the body is the one already in the file (nothing to write, `updated` untouched)", () => {
    const f = first();
    expect(prepareSave({ body: "# Pump skid notes\n\nCheck the drive\n", current: f.bytes, fileName: f.fileName, now: LATER })).toBeNull();
  });

  it("a note without id or created gets them on its first real change", () => {
    const current = enc("# Something else\n\nBody text here\n");
    const plan = prepareSave({ body: "# Something else\n\nBody text here, more\n", current, fileName: "Odd name.md", now: NOW, makeId: fixedId })!;
    const fm = frontMatterOf(dec(plan.bytes));
    expect(fm.id).toBe(fixedId());
    expect(Date.parse(fm.created)).toBe(Date.parse(NOW));
    expect(Date.parse(fm.updated)).toBe(Date.parse(NOW));
    expect(plan.fileName).toBe("Odd name.md");
  });

  it("keeps unknown front-matter keys and their comments byte for byte; only `updated` changes in the front matter", () => {
    const before = TASKS;
    const body = bodyOf(before).replace("- [ ] first task", "- [x] first task");
    const plan = prepareSave({ body, current: enc(before), fileName: "Tasks.md", now: LATER })!;
    const after = dec(plan.bytes);
    expect(after).toContain("status: active   # keep this comment\n");
    expect(after.replace(/^updated: .*$/m, "updated: X")).toBe(before.replace(/^updated: .*$/m, "updated: X").replace("- [ ] first task", "- [x] first task"));
    expect(frontMatterOf(after).updated).toMatch(ISO);
    expect(Date.parse(frontMatterOf(after).updated)).toBe(Date.parse(LATER));
  });

  it("the saved bytes parse back to the same body (T2 model)", () => {
    const f = first();
    const plan = prepareSave({ body: "# Pump\n\n- [ ] a\n", current: f.bytes, fileName: f.fileName, now: LATER })!;
    expect(parseNote(plan.bytes).body).toBe("# Pump\n\n- [ ] a\n");
  });
});
