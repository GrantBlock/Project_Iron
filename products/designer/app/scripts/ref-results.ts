// Spec results for `pnpm ref` (scripts/ref.mjs): reads Playwright's JSON report of one run of the
// reference specs and writes reports/ref-results.md (per spec file: prototype and app pass/total,
// then the app's failing tests as the work list). Node-side tooling, not part of the app.
// scripts/ref.mjs imports this file directly (Node strips the types), so it uses only erasable
// TypeScript and no imports.

export type SpecStatus = "passed" | "failed" | "skipped";

/** One test of the reference specs, as one run saw it. */
export interface SpecResult {
  /** Spec file, relative to reference/specs, e.g. "chat.spec.ts". */
  file: string;
  /** describe titles and the test title, joined with " › ". */
  title: string;
  status: SpecStatus;
  /** First line of the first error, for failed tests. */
  error?: string;
}

/** One target's run: its results, or null with the reason it has none. */
export interface TargetRun {
  /** "prototype" or "app". */
  name: string;
  /** What was tested, for the report (no machine-specific paths). */
  target: string;
  results: SpecResult[] | null;
  /** Why there are no results, or a note on the run (e.g. a server error). */
  error?: string;
}

interface PwError {
  message?: string;
}
interface PwTest {
  status?: string;
  results?: { status?: string; error?: PwError; errors?: PwError[] }[];
}
interface PwSpec {
  title?: string;
  file?: string;
  ok?: boolean;
  tests?: PwTest[];
}
interface PwSuite {
  title?: string;
  file?: string;
  specs?: PwSpec[];
  suites?: PwSuite[];
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;

/** The first non-empty line of a Playwright error message, without colour codes, at most 160 characters. */
export function firstLine(message: string | undefined): string {
  const line = (message ?? "").replace(ANSI, "").split("\n").map((l) => l.trim()).find((l) => l) ?? "";
  return line.length > 160 ? `${line.slice(0, 159)}…` : line;
}

/**
 * Flattens Playwright's JSON report (`--reporter=json`) to one result per test, in report order.
 * A test counts as passed when Playwright says it is ok (expected or flaky), skipped when every
 * attempt was skipped, failed otherwise.
 */
export function parseReport(report: unknown): SpecResult[] {
  const out: SpecResult[] = [];
  const walk = (suite: PwSuite, titles: string[], file: string) => {
    const here = suite.title && !/\.(spec|test)\.[cm]?[jt]sx?$/.test(suite.title) ? [...titles, suite.title] : titles;
    const suiteFile = suite.file ?? file;
    for (const spec of suite.specs ?? []) {
      const tests = spec.tests ?? [];
      const skipped = tests.length > 0 && tests.every((t) => t.status === "skipped");
      const status: SpecStatus = skipped ? "skipped" : spec.ok === true ? "passed" : "failed";
      const result: SpecResult = { file: spec.file ?? suiteFile, title: [...here, spec.title ?? ""].join(" › "), status };
      if (status === "failed") {
        const attempts = tests.flatMap((t) => t.results ?? []);
        const failed = attempts.find((r) => r.error?.message || r.errors?.length) ?? attempts[0];
        result.error = firstLine(failed?.error?.message ?? failed?.errors?.[0]?.message) || `status ${failed?.status ?? "unknown"}`;
      }
      out.push(result);
    }
    for (const child of suite.suites ?? []) walk(child, here, suiteFile);
  };
  const suites = (report as { suites?: PwSuite[] } | null)?.suites;
  for (const suite of Array.isArray(suites) ? suites : []) walk(suite, [], suite.file ?? suite.title ?? "");
  return out;
}

export interface Count {
  passed: number;
  failed: number;
  skipped: number;
  total: number;
}

/** Counts results, optionally for one spec file. */
export function count(results: SpecResult[], file?: string): Count {
  const rows = file === undefined ? results : results.filter((r) => r.file === file);
  const n = (s: SpecStatus) => rows.filter((r) => r.status === s).length;
  return { passed: n("passed"), failed: n("failed"), skipped: n("skipped"), total: rows.length };
}

/** "73/74", "73/74 (1 skipped)", or "not run" when the run has no results. */
export function formatCount(run: TargetRun | undefined, file?: string): string {
  if (!run) return "not run";
  if (!run.results) return "no results";
  const c = count(run.results, file);
  return `${c.passed}/${c.total}${c.skipped ? ` (${c.skipped} skipped)` : ""}`;
}

/** Spec files in the order they first appear across the runs. */
export function specFiles(runs: (TargetRun | undefined)[]): string[] {
  return [...new Set(runs.flatMap((r) => r?.results?.map((x) => x.file) ?? []))];
}

/**
 * Exit code for `pnpm ref`: 1 unless every spec passes on the prototype, i.e. when the prototype
 * run has no results, zero results, or any result that is not passed (failed or skipped: a spec
 * that does not pass on the prototype is a bad spec), else 0. App failures are the work list,
 * never a failure of `pnpm ref`. Undefined (the prototype was not run, `--only=app`) gives 0.
 */
export function exitCode(prototype: TargetRun | undefined): number {
  if (!prototype) return 0;
  if (!prototype.results) return 1;
  const c = count(prototype.results);
  return c.total > 0 && c.passed === c.total ? 0 : 1;
}

function failingList(run: TargetRun, files: string[]): string[] {
  const failing = (run.results ?? []).filter((r) => r.status === "failed");
  const lines: string[] = [];
  for (const file of files) {
    const here = failing.filter((r) => r.file === file);
    if (!here.length) continue;
    lines.push(`### ${file} (${here.length})`, "");
    for (const r of here) lines.push(`- [ ] ${r.title}${r.error ? ` — ${r.error}` : ""}`);
    lines.push("");
  }
  return lines;
}

/** The Markdown report (`reports/ref-results.md`). */
export function resultsReport(runs: { prototype?: TargetRun; app?: TargetRun }, options: { date: string }): string {
  const { prototype, app } = runs;
  const files = specFiles([prototype, app]);
  const describe = (label: string, run: TargetRun | undefined) => {
    if (!run) return `- ${label}: not run.`;
    if (!run.results) return `- ${label}: ${run.target}. No results: ${run.error ?? "the run did not complete."}`;
    return `- ${label}: ${run.target}. ${formatCount(run)} pass.${run.error ? ` ${run.error}` : ""}`;
  };
  const lines = [
    "# Designer: reference spec results (prototype vs app)",
    "",
    `Generated by \`pnpm ref\` (products/designer) on ${options.date}. The reference specs (\`reference/specs\`, unchanged) run first on the prototype, then on the app. A spec that fails on the prototype is a bad spec; a spec that fails on the app is work still to do.`,
    "",
    describe("Prototype", prototype),
    describe("App", app),
    "",
    "| Spec file | Prototype | App |",
    "| --- | ---: | ---: |",
    ...files.map((f) => `| ${f} | ${formatCount(prototype, f)} | ${formatCount(app, f)} |`),
    `| **Total** | **${formatCount(prototype)}** | **${formatCount(app)}** |`,
    "",
  ];
  if (prototype?.results && count(prototype.results).failed) {
    lines.push(`## Failing on the prototype: bad specs (${count(prototype.results).failed})`, "", ...failingList(prototype, files));
  }
  if (app?.results) {
    const failed = count(app.results).failed;
    lines.push(`## Work list: failing on the app (${failed})`, "");
    if (failed) lines.push(...failingList(app, files));
    else lines.push("None: every spec passes on the app.", "");
  }
  return lines.join("\n");
}
