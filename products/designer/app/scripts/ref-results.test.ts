import { describe, expect, it } from "vitest";
import { count, exitCode, firstLine, formatCount, parseReport, resultsReport, specFiles, type TargetRun } from "./ref-results";

/** A small Playwright JSON report: two files, nested describes, a top-level test, a skip and a flaky retry. */
const report = {
  suites: [
    {
      title: "chat.spec.ts",
      file: "chat.spec.ts",
      specs: [],
      suites: [
        {
          title: "chat",
          file: "chat.spec.ts",
          specs: [
            { title: "sends a message", file: "chat.spec.ts", ok: true, tests: [{ status: "expected", results: [{ status: "passed" }] }] },
            {
              title: "shows the thread",
              file: "chat.spec.ts",
              ok: false,
              tests: [
                {
                  status: "unexpected",
                  results: [{ status: "timedOut", error: { message: "\u001b[31mTest timeout of 30000ms exceeded.\u001b[39m\n\nmore" } }],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      title: "parts.spec.ts",
      file: "parts.spec.ts",
      specs: [
        { title: "screenshots", file: "parts.spec.ts", ok: false, tests: [{ status: "unexpected", results: [{ status: "failed", errors: [{ message: "Error: no hook" }] }] }] },
        { title: "later", file: "parts.spec.ts", ok: true, tests: [{ status: "skipped", results: [{ status: "skipped" }] }] },
        { title: "flaky one", file: "parts.spec.ts", ok: true, tests: [{ status: "flaky", results: [{ status: "failed" }, { status: "passed" }] }] },
      ],
      suites: [],
    },
  ],
};

describe("parseReport", () => {
  it("flattens describes, files and statuses, with the first error line", () => {
    expect(parseReport(report)).toEqual([
      { file: "chat.spec.ts", title: "chat › sends a message", status: "passed" },
      { file: "chat.spec.ts", title: "chat › shows the thread", status: "failed", error: "Test timeout of 30000ms exceeded." },
      { file: "parts.spec.ts", title: "screenshots", status: "failed", error: "Error: no hook" },
      { file: "parts.spec.ts", title: "later", status: "skipped" },
      { file: "parts.spec.ts", title: "flaky one", status: "passed" },
    ]);
  });

  it("returns nothing for an empty or malformed report", () => {
    expect(parseReport({})).toEqual([]);
    expect(parseReport(null)).toEqual([]);
    expect(parseReport({ suites: "x" })).toEqual([]);
  });

  it("names a failure without a message by its status", () => {
    const r = parseReport({ suites: [{ title: "a.spec.ts", file: "a.spec.ts", specs: [{ title: "t", ok: false, tests: [{ results: [{ status: "interrupted" }] }] }] }] });
    expect(r).toEqual([{ file: "a.spec.ts", title: "t", status: "failed", error: "status interrupted" }]);
  });
});

describe("firstLine", () => {
  it("strips colours, skips blank lines and shortens long lines", () => {
    expect(firstLine("\n  \u001b[2mexpect(x)\u001b[22m  \nrest")).toBe("expect(x)");
    expect(firstLine(undefined)).toBe("");
    const long = firstLine("x".repeat(300));
    expect(long).toHaveLength(160);
    expect(long.endsWith("…")).toBe(true);
  });
});

const results = parseReport(report);
const prototype: TargetRun = {
  name: "prototype",
  target: "the prototype",
  results: results.map((r) => ({ file: r.file, title: r.title, status: r.status === "skipped" ? "skipped" : "passed" })),
};
const app: TargetRun = { name: "app", target: "the app", results };

describe("count and formatCount", () => {
  it("counts per file and in total", () => {
    expect(count(results)).toEqual({ passed: 2, failed: 2, skipped: 1, total: 5 });
    expect(count(results, "chat.spec.ts")).toEqual({ passed: 1, failed: 1, skipped: 0, total: 2 });
    expect(formatCount(app)).toBe("2/5 (1 skipped)");
    expect(formatCount(app, "chat.spec.ts")).toBe("1/2");
    expect(formatCount(undefined)).toBe("not run");
    expect(formatCount({ name: "app", target: "x", results: null, error: "build failed" })).toBe("no results");
  });

  it("lists spec files in first-seen order", () => {
    expect(specFiles([prototype, undefined, app])).toEqual(["chat.spec.ts", "parts.spec.ts"]);
  });
});

describe("exitCode", () => {
  const passing = { ...prototype, results: (prototype.results ?? []).map((r) => ({ ...r, status: "passed" as const })) };

  it("is 0 when every prototype spec passes, or the prototype was not run (--only=app)", () => {
    expect(exitCode(passing)).toBe(0);
    expect(exitCode(undefined)).toBe(0);
  });

  it("is 1 when the prototype fails a spec or gave no results", () => {
    expect(exitCode({ ...prototype, results: null })).toBe(1);
    expect(exitCode({ ...prototype, results })).toBe(1);
  });

  it("is 1 when the prototype run has zero results", () => {
    expect(exitCode({ ...prototype, results: [] })).toBe(1);
  });

  it("is 1 when a prototype spec is skipped (skipped counts as not passed)", () => {
    expect(count(prototype.results ?? [])).toMatchObject({ failed: 0, skipped: 1 });
    expect(exitCode(prototype)).toBe(1);
  });
});

describe("resultsReport", () => {
  it("has a per-file table and the app's failing tests as the work list", () => {
    const md = resultsReport({ prototype, app }, { date: "2026-12-10" });
    expect(md).toContain("# Designer: reference spec results (prototype vs app)");
    expect(md).toContain("on 2026-12-10");
    expect(md).toContain("| chat.spec.ts | 2/2 | 1/2 |");
    expect(md).toContain("| parts.spec.ts | 2/3 (1 skipped) | 1/3 (1 skipped) |");
    expect(md).toContain("| **Total** | **4/5 (1 skipped)** | **2/5 (1 skipped)** |");
    expect(md).toContain("## Work list: failing on the app (2)");
    expect(md).toContain("### chat.spec.ts (1)\n\n- [ ] chat › shows the thread — Test timeout of 30000ms exceeded.");
    expect(md).toContain("### parts.spec.ts (1)\n\n- [ ] screenshots — Error: no hook");
    expect(md).not.toContain("bad specs");
  });

  it("lists prototype failures as bad specs", () => {
    const md = resultsReport({ prototype: { ...prototype, results }, app }, { date: "2026-12-10" });
    expect(md).toContain("## Failing on the prototype: bad specs (2)");
  });

  it("records an app run without results and its reason", () => {
    const md = resultsReport({ prototype, app: { name: "app", target: "the app", results: null, error: "`next build` failed (exit 1)." } }, { date: "2026-12-10" });
    expect(md).toContain("- App: the app. No results: `next build` failed (exit 1).");
    expect(md).toContain("| chat.spec.ts | 2/2 | no results |");
    expect(md).not.toContain("Work list");
  });

  it("says so when every spec passes on the app", () => {
    const md = resultsReport({ prototype, app: { ...prototype, name: "app" } }, { date: "2026-12-10" });
    expect(md).toContain("None: every spec passes on the app.");
  });
});
