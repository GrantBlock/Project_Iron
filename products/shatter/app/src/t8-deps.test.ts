// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// T8 acceptance (Lydia, written before the code): dependencies and the hook document.
//
// What the app must provide:
//   - package.json `dependencies` (or devDependencies, bundled by Vite) lists `@novnc/novnc` (the viewer, ticket Build).
//   - Ticket Build and app/CLAUDE.md: every new dependency needs a line in ../PLAN.md ("Dependencies approved") before it
//     is added: for each of `@novnc/novnc` and `ws` that package.json lists, PLAN.md names it. (`ws` is optional (A):
//     Node's own upgrade handling is allowed instead; but if it is added, it is logged.) No other new runtime package may
//     be added for T8: the allowed set is the one at T7 plus these two.
//   - reference/HOOK.md has a section "Fields added in T8" with the `vnc` hook field and the Settings fields.
const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const pkg = JSON.parse(read("../package.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
const all = { ...pkg.devDependencies, ...pkg.dependencies };

describe("T8 dependencies", () => {
  it("lists @novnc/novnc, with an exact-enough version", () => {
    expect(all["@novnc/novnc"]).toMatch(/^[\^~]?\d+\.\d+/);
  });
  it("logs each new dependency in PLAN.md", () => {
    const plan = read("../../PLAN.md");
    expect(plan).toContain("@novnc/novnc");
    if (all.ws) expect(plan).toMatch(/\bws\b/);
  });
  it("adds nothing else at runtime (T8 allows @novnc/novnc and ws only beyond T7)", () => {
    const allowedNew = new Set(["@novnc/novnc", "ws"]);
    const t7 = new Set(JSON.parse(read("../tests/fixtures/t7-dependencies.json")) as string[]);
    const added = Object.keys(pkg.dependencies ?? {}).filter((d) => !t7.has(d) && !allowedNew.has(d));
    expect(added).toEqual([]);
  });
});

describe("T8 hook document", () => {
  it("HOOK.md describes the T8 fields", () => {
    const hook = read("../reference/HOOK.md");
    const at = hook.indexOf("## Fields added in T8");
    expect(at).toBeGreaterThan(0);
    const section = hook.slice(at);
    for (const word of ["vnc", "state", "viewOnly", "fit", "fullscreen", "frames", "barHidden", "vncPorts", "controlRule", "Session bar"]) expect(section).toContain(word);
  });
});
