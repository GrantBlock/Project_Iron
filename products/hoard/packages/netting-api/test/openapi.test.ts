// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// H2: openapi.yaml (OpenAPI 3.1, hand-written) lists every path of SPEC's "Netting core APIs Hoard needs" table.
// No YAML library: the file is block-style YAML, paths indented 2 spaces under `paths:`, methods 4 spaces.
const text = readFileSync(new URL("../openapi.yaml", import.meta.url), "utf8");
const lines = text.split(/\r?\n/);
const norm = (p: string) => p.replace(/\{[^}]+\}/g, "{}");

const start = lines.findIndex((l) => /^paths:\s*$/.test(l));
const ops = new Map<string, Map<string, string>>(); // path -> method -> block text
if (start >= 0) {
  let path = "";
  let method = "";
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line) && !line.startsWith("#")) break;
    const p = /^ {2}["']?(\/[^"':\s]*)["']?:\s*$/.exec(line);
    const m = /^ {4}(get|put|post|delete|patch):\s*$/.exec(line);
    if (p) {
      path = norm(p[1]);
      ops.set(path, new Map());
      method = "";
    } else if (m && path) {
      method = m[1];
      ops.get(path)!.set(method, "");
    } else if (path && method) {
      ops.get(path)!.set(method, ops.get(path)!.get(method) + line + "\n");
    }
  }
}

const TABLE: Array<[string, string[]]> = [
  ["/devices/pair", ["post"]],
  ["/me", ["get"]],
  ["/devices", ["get"]],
  ["/devices/{}", ["delete"]],
  ["/health", ["get"]],
  ["/nodes", ["get"]],
  ["/nodes/{}", ["get"]],
  ["/events", ["get"]],
  ["/jolt/shared", ["get"]],
  ["/jolt/files/{}", ["get", "put"]],
  ["/jolt/files/{}/thumb", ["get"]],
  ["/jolt/files", ["post"]],
  ["/jolt/clips", ["get", "post"]],
  ["/jolt/clips/{}", ["get"]], // Planner, ISSUES 18
  ["/frag/sessions", ["get"]],
  ["/frag/sessions/{}", ["get"]],
  ["/frag/sessions/{}/notes", ["post"]],
  ["/frag/sessions/{}/messages", ["post"]],
  ["/uploads", ["post"]],
  ["/uploads/{}/parts/{}", ["put"]],
  ["/uploads/{}/complete", ["post"]],
  ["/ports", ["get"]],
  ["/ports/{}/open", ["post"]],
  ["/transcribe", ["post"]], // Planner, ISSUES 46
  ["/jobs/{}", ["get"]], // Planner, ISSUES 46
  ["/uploads/{}", ["get"]], // Planner, ISSUES 46
];

describe("H2 netting-api: openapi.yaml", () => {
  it("is OpenAPI 3.1 with base /api/v1 and bearer auth", () => {
    expect(text).toMatch(/^openapi:\s*["']?3\.1\.\d+["']?\s*$/m);
    expect(text).toMatch(/^servers:/m);
    expect(text).toMatch(/url:\s*["']?\/api\/v1["']?\s*$/m);
    expect(text).toMatch(/bearer/i);
  });

  it("has a paths section", () => {
    expect(start).toBeGreaterThanOrEqual(0);
  });

  it.each(TABLE)("documents %s with %j", (path, methods) => {
    expect(ops.has(path), `path ${path}`).toBe(true);
    for (const m of methods) expect(ops.get(path)!.has(m), `${m.toUpperCase()} ${path}`).toBe(true);
  });

  it("has no path outside the SPEC table", () => {
    const allowed = new Set(TABLE.map(([p]) => p));
    for (const p of ops.keys()) expect(allowed.has(p), `extra path ${p}`).toBe(true);
  });

  it("every POST takes the Idempotency-Key header", () => {
    const posts = [...ops.entries()].flatMap(([p, ms]) => (ms.has("post") ? [[p, ms.get("post")!] as const] : []));
    expect(posts.length).toBeGreaterThanOrEqual(8);
    for (const [p, block] of posts) expect(block, `POST ${p}`).toMatch(/Idempotency-?Key/);
    expect(text).toMatch(/name:\s*Idempotency-Key/);
  });

  it("documents If-Match with 412 on PUT /jolt/files/{id}, ETag on lists, Last-Event-ID on /events", () => {
    const put = ops.get("/jolt/files/{}")?.get("put") ?? "";
    expect(put).toMatch(/If-Match/);
    expect(put).toMatch(/["']?412["']?:/);
    expect(text).toMatch(/ETag/);
    expect(ops.get("/events")?.get("get") ?? "").toMatch(/Last-Event-ID/);
    expect(ops.get("/events")?.get("get") ?? "").toMatch(/text\/event-stream/);
  });

  it("defines a schema for every zod schema of the contract", () => {
    for (const n of ["Device", "NodeStatus", "FileEntry", "Clip", "FragSession", "FragItem", "MobilePort", "Health", "ApiError", "SseEvent"]) {
      expect(text, n).toMatch(new RegExp(`^ {4}${n}:\\s*$`, "m"));
    }
  });
});
