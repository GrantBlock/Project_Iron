// T5 (Lydia): src/frag/subjects.ts.
// Contract: export interface Subject { id: string; name: string; promptNotes: string }
//   export const SUBJECTS: readonly Subject[] -- exactly, in this order (names shown to Grant):
//     general "General", cad "CAD", plc "PLC/automation", windows "Windows/software", documents "Documents".
//   export const DEFAULT_SUBJECT_ID = "general";   export function getSubject(id: string): Subject  (unknown id -> General)
//   promptNotes: a non-empty, one-paragraph note per subject (what to look for / how to answer), different for each.
import { describe, expect, it } from "vitest";
import { DEFAULT_SUBJECT_ID, getSubject, SUBJECTS } from "./subjects";

describe("subjects", () => {
  it("five, in order, with ids and names", () => {
    expect(SUBJECTS.map((s) => [s.id, s.name])).toEqual([
      ["general", "General"],
      ["cad", "CAD"],
      ["plc", "PLC/automation"],
      ["windows", "Windows/software"],
      ["documents", "Documents"],
    ]);
    expect(DEFAULT_SUBJECT_ID).toBe("general");
  });

  it("each has its own non-empty prompt notes", () => {
    for (const s of SUBJECTS) expect(s.promptNotes.trim().length).toBeGreaterThan(20);
    expect(new Set(SUBJECTS.map((s) => s.promptNotes)).size).toBe(5);
  });

  it("getSubject finds by id and falls back to General", () => {
    expect(getSubject("plc").name).toBe("PLC/automation");
    expect(getSubject("nope").id).toBe("general");
  });
});
