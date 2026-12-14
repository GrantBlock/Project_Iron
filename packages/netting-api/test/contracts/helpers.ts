// SPDX-License-Identifier: Apache-2.0
// The recorded-call contract suite runner (NT02). A suite is a list of recorded request/response pairs (synthetic).
// It checks: the method + path is in `endpoints` (path matched against its `{param}` template, query ignored); the
// request body, when it has a schema, parses; the response body parses with the schema named for it.
import { describe, expect, it } from "vitest";
import * as api from "../../src/index";

export type Call = {
  /** What the app does, in a few words. */
  name: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Relative to /api/v1, with a query when the app sends one. */
  path: string;
  /** Request headers worth recording (If-Match, Idempotency-Key). */
  headers?: Record<string, string>;
  /** Request body and the name of its schema, when the contract has one. */
  request?: unknown;
  requestSchema?: string;
  status: number;
  /** Response body. For `stream: "sse"` an array of recorded events, each parsed with FeedEvent. */
  response: unknown;
  /** An export name of netting-api ("Item", "Health"), `Page(Item)` for a list, "ApiError" for 4xx. */
  schema: string;
  stream?: "sse";
};

type Schema = { safeParse(v: unknown): { success: boolean } };
export function resolveSchema(name: string): Schema {
  const a = api as unknown as Record<string, unknown>;
  const page = /^Page\((\w+)\)$/.exec(name);
  if (page) return (a.Page as (s: unknown) => Schema)(a[page[1]]);
  const s = a[name] as Schema | undefined;
  if (!s || typeof s.safeParse !== "function") throw new Error(`netting-api exports no schema named ${name}`);
  return s;
}

const toRe = (tpl: string) => new RegExp("^" + tpl.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{[^}]+\}/g, "[^/]+") + "$");
export function findEndpoint(method: string, path: string) {
  const bare = path.split("?")[0];
  return api.endpoints.find((e) => e.method.toUpperCase() === method && toRe(e.path).test(bare));
}

/** `mustCover`: the "METHOD /template" calls this app's "Now" column (SPEC 3.3) needs; each must appear in the suite. */
export function runContractSuite(app: string, calls: Call[], mustCover: string[]) {
  describe(`NT02 contract: ${app}`, () => {
    it("records at least five calls, with at least one error response", () => {
      expect(calls.length).toBeGreaterThanOrEqual(5);
      expect(calls.some((c) => c.status >= 400)).toBe(true);
    });

    it("covers the calls SPEC 3.3 lists for this app", () => {
      const seen = new Set(calls.map((c) => { const e = findEndpoint(c.method, c.path); return e ? `${e.method.toUpperCase()} ${e.path}` : ""; }));
      for (const m of mustCover) expect(seen, m).toContain(m);
    });

    for (const c of calls) {
      describe(`${c.method} ${c.path} (${c.name})`, () => {
        it("is in `endpoints`", () => {
          expect(c.path.startsWith("/"), "relative to /api/v1, leading slash").toBe(true);
          expect(c.path, "no token or key in the URL").not.toMatch(/token=|access_token|api[_-]?key/i);
          expect(findEndpoint(c.method, c.path), `${c.method} ${c.path} is not in endpoints`).toBeDefined();
        });
        it("has the headers the conventions ask for", () => {
          const h = Object.fromEntries(Object.entries(c.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
          expect(h).not.toHaveProperty("authorization");
          if (c.method === "PUT" && c.status !== 400) expect(h["if-match"], "PUT carries If-Match").toBeTruthy();
          if (c.method === "POST" && c.status < 300 && c.stream !== "sse" && !c.path.startsWith("/agent/")) {
            expect(h["idempotency-key"], "creating POST carries Idempotency-Key").toBeTruthy();
          }
          if (c.status === 412) expect(c.method).toBe("PUT");
        });
        if (c.request !== undefined && c.requestSchema) {
          it(`request body parses with ${c.requestSchema}`, () => {
            expect(resolveSchema(c.requestSchema!).safeParse(c.request).success).toBe(true);
          });
        }
        it(`response parses with ${c.schema}`, () => {
          const schema = resolveSchema(c.schema);
          if (c.stream === "sse") {
            expect(Array.isArray(c.response)).toBe(true);
            expect(c.schema).toBe("FeedEvent");
            for (const ev of c.response as unknown[]) expect(schema.safeParse(ev).success, JSON.stringify(ev)).toBe(true);
          } else {
            expect(schema.safeParse(c.response).success, JSON.stringify(c.response)).toBe(true);
          }
        });
        it("uses ApiError exactly for error statuses", () => {
          expect(c.schema === "ApiError").toBe(c.status >= 400);
        });
      });
    }
  });
}
