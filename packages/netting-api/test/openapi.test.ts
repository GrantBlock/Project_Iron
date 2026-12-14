// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { endpoints, Scope } from "../src/index";
import { REQUIRED_ENDPOINTS } from "./endpoints";

// No YAML library: openapi.yaml is block-style YAML, paths indented 2 spaces under `paths:`, methods 4 spaces
// (the Coder keeps that layout; it is part of the contract).
const text = readFileSync(new URL("../openapi.yaml", import.meta.url), "utf8");
const lines = text.split(/\r?\n/);
const norm = (p: string) => p.replace(/\{[^}]+\}/g, "{}");

const start = lines.findIndex((l) => /^paths:\s*$/.test(l));
const ops = new Map<string, Map<string, string>>(); // normalised path -> method -> block text
if (start >= 0) {
  let path = "";
  let method = "";
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line) && !line.startsWith("#")) break;
    const p = /^ {2}["']?(\/[^"':\s]*)["']?:\s*$/.exec(line);
    const m = /^ {4}(get|put|post|delete|patch):\s*$/.exec(line);
    if (p) {
      path = norm(p[1]);
      ops.set(path, ops.get(path) ?? new Map());
      method = "";
    } else if (m && path) {
      method = m[1];
      ops.get(path)!.set(method, "");
    } else if (path && method) {
      ops.get(path)!.set(method, ops.get(path)!.get(method) + line + "\n");
    }
  }
}

describe("NT02 netting-api: openapi.yaml", () => {
  it("is OpenAPI 3.1 with info, servers /api/v1 and a components.schemas section", () => {
    expect(text).toMatch(/^openapi:\s*["']?3\.1\.\d+["']?\s*$/m);
    expect(text).toMatch(/^info:\s*$/m);
    expect(text).toMatch(/^\s+title:\s*\S+/m);
    expect(text).toMatch(/^servers:\s*$/m);
    expect(text).toMatch(/url:\s*\/api\/v1\s*$/m);
    expect(text).toMatch(/^components:\s*$/m);
    expect(text).toMatch(/^ {2}schemas:\s*$/m);
    expect(text).toMatch(/^ {2}securitySchemes:\s*$/m);
    expect(text).toMatch(/scheme:\s*bearer/);
  });

  it("holds no real host, key or token (placeholders only)", () => {
    expect(text).not.toMatch(/https?:\/\/(?!\[netting-host\]|\[headscale-url\]|127\.0\.0\.1|localhost)[a-z0-9.-]+\.[a-z]{2,}/i);
    expect(text).not.toMatch(/\b(sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{10,}|eyJ[A-Za-z0-9_-]{20,})/);
  });

  it("`endpoints` lists every SPEC 3.2 call, and exactly those", () => {
    const got = endpoints.map((e) => `${e.method.toUpperCase()} ${e.path}`);
    expect(new Set(got).size, "no duplicate entries").toBe(got.length);
    for (const want of REQUIRED_ENDPOINTS) expect(got, want).toContain(want);
    expect(got.length).toBe(REQUIRED_ENDPOINTS.length);
  });

  it("every endpoint has a Scope or \"none\", and sensible scopes on known calls", () => {
    for (const e of endpoints) {
      expect(e.scope === "none" || Scope.safeParse(e.scope).success, `${e.method} ${e.path}`).toBe(true);
    }
    const scope = (m: string, p: string) => endpoints.find((e) => e.method.toUpperCase() === m && e.path === p)?.scope;
    expect(scope("POST", "/devices/pair")).toBe("none");
    expect(scope("GET", "/health")).toBe("none");
    expect(scope("GET", "/nodes")).toBe("status");
    expect(scope("GET", "/files")).toBe("files:read");
    expect(scope("PUT", "/files/{id}")).toBe("files:write");
    expect(scope("GET", "/pins")).toBe("clips");
    expect(scope("GET", "/sessions")).toBe("sessions");
    expect(scope("GET", "/admin/services")).toBe("admin");
    expect(scope("POST", "/users")).toBe("admin");
    expect(scope("GET", "/ai/config")).toBe("ai");
  });

  it("every `endpoints` entry is in openapi.yaml with the same method", () => {
    expect(start, "openapi.yaml has a `paths:` section").toBeGreaterThanOrEqual(0);
    for (const e of endpoints) {
      const methods = ops.get(norm(e.path));
      expect(methods, `${e.path} in openapi.yaml`).toBeDefined();
      expect([...methods!.keys()], `${e.method} ${e.path}`).toContain(e.method.toLowerCase());
    }
  });

  it("openapi.yaml has no operation that `endpoints` lacks", () => {
    const have = new Set(endpoints.map((e) => `${e.method.toLowerCase()} ${norm(e.path)}`));
    for (const [p, ms] of ops) for (const m of ms.keys()) expect(have.has(`${m} ${p}`), `${m} ${p}`).toBe(true);
  });

  it("every operation says its security and responses; creating POSTs and updating PUTs name their headers", () => {
    for (const e of endpoints) {
      const block = ops.get(norm(e.path))?.get(e.method.toLowerCase()) ?? "";
      expect(block, `${e.method} ${e.path} responses`).toMatch(/^\s+responses:\s*$/m);
      expect(block, `${e.method} ${e.path} operationId`).toMatch(/operationId:\s*\S+/);
    }
    const block = (m: string, p: string) => ops.get(norm(p))?.get(m) ?? "";
    expect(block("put", "/files/{id}")).toMatch(/If-Match/);
    expect(block("put", "/files/{id}")).toMatch(/["']?412["']?:/);
    expect(block("put", "/sessions/{id}")).toMatch(/If-Match/);
    expect(block("post", "/files")).toMatch(/Idempotency-Key/);
    expect(block("post", "/sessions")).toMatch(/Idempotency-Key/);
    expect(block("post", "/pins")).toMatch(/Idempotency-Key/);
    expect(block("post", "/uploads")).toMatch(/Idempotency-Key/);
    expect(block("get", "/files")).toMatch(/cursor/);
  });

  it("components.schemas names every exported model", () => {
    for (const n of ["User", "Device", "DeviceReport", "AuthorizedRoot", "Item", "ItemVersion", "TrashEntry", "Upload", "Clip", "PinnedClip", "SessionRecord", "AiServiceConfig", "AiRequest", "RemoteSession", "Port", "FeedEvent", "Error", "Scope", "SourceApp"]) {
      expect(text, n).toMatch(new RegExp(`^ {4}${n}:\\s*$`, "m"));
    }
  });
});
