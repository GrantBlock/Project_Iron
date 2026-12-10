// `pnpm ref`: the reference harness (RUN.md, D02). Runs the reference specs in ../reference/specs,
// unchanged and with their own Playwright config, twice:
//   1. against the prototype (file://…/prototype/exports/P08-3d-viewer/index.html?project=frame,
//      the specs' default)
//   2. against the app: `next build`, then `next start` on 127.0.0.1 at a free port, in Demo mode
//      (placeholder keys) with a temporary data folder; DESIGNER_TARGET_URL points at it and
//      DESIGNER_TARGET_NAME=app
// It never stops early: a failed build or server start is recorded as the app's result. Each run
// saves its screenshots in ../reference/shots/<target>/. Then it writes
//   ../reports/ref-results.md     per spec file: prototype and app pass/total; the app's failing
//                                 tests (the work list). With --only=<target>:
//                                 ../reports/ref-results-<target>.md (gitignored) instead
//   ../reports/screenshot-diff.md each prototype/app screenshot pair compared pixel by pixel;
//                                 pairs above 2% listed for Grant, not failed (only when both ran)
// and stops the server it started.
//
// Options: --no-build (reuse .next/), --only=prototype|app; anything else goes to
// `playwright test` (e.g. a spec file name, --workers=4).
// Exit code: 1 unless every spec passes on the prototype (a failed or skipped spec, or no
// results at all); app failures are the work list.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exitCode, formatCount, parseReport, resultsReport, specFiles } from "./ref-results.ts";
import { compareDirs, diffReport } from "./screenshot-diff.ts";

const appDir = fileURLToPath(new URL("..", import.meta.url));
const referenceDir = path.resolve(appDir, "../reference");
const reportsDir = path.resolve(appDir, "../reports");
const shotsDir = path.join(referenceDir, "shots");
const resultsDir = path.join(appDir, "test-results", "ref");
const nextBin = path.join(appDir, "node_modules", "next", "dist", "bin", "next");
const THRESHOLD = 2;
const SERVER_TIMEOUT_MS = 120_000;

const argv = process.argv.slice(2).filter((a) => a !== "--");
const flag = (name) => argv.includes(name);
const only = (argv.find((a) => a.startsWith("--only=")) || "").slice("--only=".length);
if (only && only !== "prototype" && only !== "app") {
  console.error(`[ref] --only must be prototype or app, not "${only}"`);
  process.exit(2);
}
const passThrough = argv.filter((a) => a !== "--no-build" && !a.startsWith("--only="));
const targets = ["prototype", "app"].filter((t) => !only || t === only);

/** Runs `command args` and resolves to its exit code (never rejects). */
function run(command, args, options) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: "inherit", shell: process.platform === "win32", ...options });
    child.on("error", (error) => {
      console.error(`[ref] ${command}: ${error.message}`);
      resolve(-1);
    });
    child.on("exit", (code, signal) => resolve(code ?? (signal ? 128 : -1)));
  });
}

/** Runs the reference specs with DESIGNER_TARGET_* set; resolves to the parsed results, or null. */
async function runSpecs(target, url) {
  const json = path.join(resultsDir, `${target}.json`);
  rmSync(json, { force: true });
  rmSync(path.join(shotsDir, target), { recursive: true, force: true });
  // The specs import @playwright/test. Use the reference folder's own install if it has one (one
  // copy of Playwright per run); otherwise this app's, found through NODE_PATH.
  const cwd = existsSync(path.join(referenceDir, "node_modules", "@playwright", "test")) ? referenceDir : appDir;
  const env = {
    ...process.env,
    NODE_PATH: [path.join(appDir, "node_modules"), process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
    DESIGNER_TARGET_NAME: target,
    PLAYWRIGHT_JSON_OUTPUT_FILE: json,
  };
  if (url) env.DESIGNER_TARGET_URL = url;
  else delete env.DESIGNER_TARGET_URL;
  delete env.DESIGNER_SHOTS_DIR;
  console.log(`\n[ref] ${target}: ${url || "the prototype (file://, ?project=frame)"}`);
  await run(
    "pnpm",
    [
      "exec", "playwright", "test",
      "-c", path.join(referenceDir, "playwright.config.ts"),
      "--reporter=dot,json",
      "--output", path.join(resultsDir, target),
      ...passThrough,
    ],
    { cwd, env },
  );
  if (!existsSync(json)) return null;
  try {
    return parseReport(JSON.parse(readFileSync(json, "utf8")));
  } catch (error) {
    console.error(`[ref] ${target}: unreadable JSON report: ${error.message}`);
    return null;
  }
}

/** A free TCP port on 127.0.0.1 (the system picks it, so runs in other checkouts never collide). */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Starts `next start` on 127.0.0.1:port in Demo mode; resolves once it answers, or rejects. */
async function startServer(port, dataDir) {
  const child = spawn(process.execPath, [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: appDir,
    stdio: ["ignore", "inherit", "inherit"],
    // Own process group, so stopServer can stop anything next spawns.
    detached: process.platform !== "win32",
    env: {
      ...process.env,
      // Demo mode, whatever .env.local holds: the night run makes no paid calls.
      MESHY_API_KEY: "[Meshy API key]",
      ANTHROPIC_API_KEY: "[Anthropic API key]",
      DESIGNER_DATA_DIR: dataDir,
    },
  });
  let exited = null;
  child.on("exit", (code, signal) => (exited = { code, signal }));
  child.on("error", (error) => (exited = { code: -1, signal: null, error }));
  const url = `http://127.0.0.1:${port}/`;
  const deadline = Date.now() + SERVER_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited) break;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      await response.arrayBuffer();
      if (response.status < 500) return { child, url };
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await stopServer(child);
  throw new Error(exited ? `next start exited (code ${exited.code ?? exited.signal})` : `next start did not answer within ${SERVER_TIMEOUT_MS / 1000} s`);
}

/** Stops the server (its whole process group), waiting up to 5 s before SIGKILL. */
async function stopServer(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  const kill = (signal) => {
    try {
      if (process.platform === "win32") child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch {
      // Already gone.
    }
  };
  kill("SIGTERM");
  const timer = setTimeout(() => kill("SIGKILL"), 5_000);
  await exited;
  clearTimeout(timer);
}

/** The app run: build, start, run the specs, stop. Never throws; problems go into the result. */
async function runApp() {
  const base = { name: "app", target: "the Next shell (`next start` on 127.0.0.1, free port, Demo mode)", results: null };
  if (!existsSync(nextBin)) return { ...base, error: "Next is not installed (run `pnpm install`)." };
  if (!flag("--no-build")) {
    console.log("\n[ref] app: next build");
    const code = await run(process.execPath, [nextBin, "build"], { cwd: appDir, shell: false });
    if (code !== 0) return { ...base, error: `\`next build\` failed (exit ${code}); the specs did not run.` };
  }
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "designer-ref-"));
  let server = null;
  const stop = async () => {
    await stopServer(server?.child);
    rmSync(dataDir, { recursive: true, force: true });
  };
  const onSignal = (signal) => {
    stop().finally(() => process.exit(signal === "SIGINT" ? 130 : 143));
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  try {
    server = await startServer(await freePort(), dataDir);
    const results = await runSpecs("app", server.url);
    return results ? { ...base, results } : { ...base, error: "Playwright wrote no JSON report." };
  } catch (error) {
    return { ...base, error: `${error.message}; the specs did not run.` };
  } finally {
    await stop();
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}

mkdirSync(resultsDir, { recursive: true });
const runs = {};
if (targets.includes("prototype")) {
  const results = await runSpecs("prototype", null);
  runs.prototype = {
    name: "prototype",
    target: "`prototype/exports/P08-3d-viewer/index.html?project=frame` (file://)",
    results,
    ...(results ? {} : { error: "Playwright wrote no JSON report." }),
  };
}
if (targets.includes("app")) runs.app = await runApp();

const date = new Date().toISOString().slice(0, 10);
mkdirSync(reportsDir, { recursive: true });
// A partial run (--only=...) never overwrites the committed report: it goes to
// ref-results-<target>.md (gitignored).
const resultsPath = path.join(reportsDir, only ? `ref-results-${only}.md` : "ref-results.md");
writeFileSync(resultsPath, resultsReport(runs, { date }));

console.log(`\n${"Spec file".padEnd(20)}  ${"prototype".padEnd(12)}  app`);
for (const f of specFiles([runs.prototype, runs.app])) {
  console.log(`${f.padEnd(20)}  ${formatCount(runs.prototype, f).padEnd(12)}  ${formatCount(runs.app, f)}`);
}
console.log(`${"Total".padEnd(20)}  ${formatCount(runs.prototype).padEnd(12)}  ${formatCount(runs.app)}`);
for (const r of [runs.prototype, runs.app]) if (r?.error) console.log(`[ref] ${r.name}: ${r.error}`);
console.log(`Report: ${path.relative(process.cwd(), resultsPath) || resultsPath}`);

// Screenshots: only when both targets ran.
if (runs.prototype && runs.app) {
  const pairs = compareDirs(path.join(shotsDir, "prototype"), path.join(shotsDir, "app"));
  const diffPath = path.join(reportsDir, "screenshot-diff.md");
  writeFileSync(diffPath, diffReport(pairs, { threshold: THRESHOLD, date }));
  const over = pairs.filter((p) => p.percent === null || p.percent > THRESHOLD);
  console.log(`\nScreenshots: ${pairs.length} pairs, ${over.length} above ${THRESHOLD}% or missing (listed, not failed).`);
  console.log(`Report: ${path.relative(process.cwd(), diffPath) || diffPath}`);
}

const code = exitCode(runs.prototype);
if (code) console.error("\n[ref] Not every spec passes on the prototype (failed, skipped, or no results): that is a bad spec, not an app bug.");
process.exit(code);
