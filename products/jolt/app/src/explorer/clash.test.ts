// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { findClashes, keepBothName, resolveClash } from "./clash";

// T4 (Lydia, written before the code): the name clash prompt of SPEC screen 2 (A): Keep both, Replace, Skip.
// Contract: test/T4-CONTRACT.md section 5. Names are compared without regard to case (Windows, A).

describe("keepBothName: `name (2).ext`", () => {
  it("adds (2) before the extension", () => {
    expect(keepBothName("report.txt", [])).toBe("report (2).txt");
    expect(keepBothName("report.txt", ["report.txt"])).toBe("report (2).txt");
  });

  it("counts up while the name is taken", () => {
    expect(keepBothName("report.txt", ["report.txt", "report (2).txt"])).toBe("report (3).txt");
    expect(keepBothName("report.txt", ["report.txt", "report (2).txt", "report (3).txt", "report (5).txt"])).toBe("report (4).txt");
  });

  it("works without an extension", () => {
    expect(keepBothName("README", ["README"])).toBe("README (2)");
    expect(keepBothName("README", ["README", "README (2)"])).toBe("README (3)");
  });

  it("uses only the last extension, and keeps a leading dot as part of the name", () => {
    expect(keepBothName("archive.tar.gz", ["archive.tar.gz"])).toBe("archive.tar (2).gz");
    expect(keepBothName(".env", [".env"])).toBe(".env (2)");
    expect(keepBothName(".env.local", [])).toBe(".env (2).local");
  });

  it("appends to the name as given (a name that already ends in (2) gets another counter)", () => {
    expect(keepBothName("note (2).md", ["note (2).md"])).toBe("note (2) (2).md");
  });

  it("compares names without regard to case", () => {
    expect(keepBothName("Report.TXT", ["report (2).txt"])).toBe("Report (3).TXT");
  });

  it("accepts any iterable of taken names and never changes it", () => {
    const taken = new Set(["a.txt"]);
    expect(keepBothName("a.txt", taken)).toBe("a (2).txt");
    expect([...taken]).toEqual(["a.txt"]);
  });
});

describe("findClashes", () => {
  it("returns the incoming names that already exist, in the incoming order", () => {
    expect(findClashes(["a.txt", "b.txt", "c.txt"], ["c.txt", "a.txt", "z.txt"])).toEqual(["a.txt", "c.txt"]);
  });

  it("ignores case, returns the incoming spelling, and is empty when nothing clashes", () => {
    expect(findClashes(["Notes.MD"], ["notes.md"])).toEqual(["Notes.MD"]);
    expect(findClashes(["a.txt"], [])).toEqual([]);
    expect(findClashes([], ["a.txt"])).toEqual([]);
  });

  it("names the same incoming name once", () => {
    expect(findClashes(["a.txt", "a.txt"], ["a.txt"])).toEqual(["a.txt"]);
  });
});

describe("resolveClash", () => {
  const taken = ["report.txt", "report (2).txt"];

  it("Keep both writes under the next free name", () => {
    expect(resolveClash("report.txt", taken, "keep-both")).toEqual({ action: "write", name: "report (3).txt" });
  });

  it("Replace writes under the same name (the old file goes to the trash on the side it is on)", () => {
    expect(resolveClash("report.txt", taken, "replace")).toEqual({ action: "write", name: "report.txt", replace: true });
  });

  it("Skip writes nothing", () => {
    expect(resolveClash("report.txt", taken, "skip")).toEqual({ action: "skip" });
  });

  it("a name that does not clash is written as it is, whatever the choice says", () => {
    for (const choice of ["keep-both", "replace", "skip"] as const) {
      expect(resolveClash("fresh.txt", taken, choice)).toEqual({ action: "write", name: "fresh.txt" });
    }
  });
});
