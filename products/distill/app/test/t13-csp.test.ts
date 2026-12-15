// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
// ---------------------------------------------------------------------------------------------------------------------
// Review r1 (4dc50f82): the policy of the page Distill owns, and the pinned bridge.
// ---------------------------------------------------------------------------------------------------------------------
import { WEB_STATIC_CSP, webCsp } from "../src/web/csp";

const directives = (csp: string): Map<string, string[]> =>
  new Map(
    csp
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const [name, ...v] = d.split(/\s+/);
        return [name!.toLowerCase(), v];
      }),
  );

describe("the Content-Security-Policy of the web page (review r1 should-fix 2; policy (A), ISSUES)", () => {
  const HOST = "https://netting.example:8443";
  it("the policy written at run time, once the host is known: connect-src is self and the host's origin only; frames, plug-ins, base and forms are closed", () => {
    const d = directives(webCsp(`${HOST}/v1`));
    expect(d.get("connect-src")?.sort()).toEqual(["'self'", HOST].sort());
    expect(d.get("object-src")).toEqual(["'none'"]);
    expect(d.get("base-uri")).toEqual(["'self'"]);
    expect(d.get("form-action")).toEqual(["'none'"]);
    const frame = d.get("frame-src") ?? [];
    expect(frame.length).toBeGreaterThan(0);
    for (const v of frame) expect(["'none'", "'self'", HOST], v).toContain(v);
  });
  it("only the host's origin is let through, never its path, and nothing but http(s) addresses", () => {
    expect(webCsp("https://netting.example:8443/v1/files?x=1")).not.toContain("/v1");
    for (const bad of ["javascript:alert(1)", "", "not a url", "ftp://x"]) expect(() => webCsp(bad), bad).toThrow();
  });
  // A source that opens connect-src too far: a literal *, data:, blob:, or a bare scheme (https:, http:, ws:, wss:) as a whole source (an origin such as https://host:8443 is not one).
  const LOOSE = /\*|data:|blob:|(^|\s)(https?|wss?):(\s|$)/;
  it("no wildcard, no data: or blob: and no bare scheme in connect-src, no unsafe-eval anywhere (ISSUES 90)", () => {
    const csp = webCsp(`${HOST}/v1`);
    expect(csp).not.toMatch(/unsafe-eval/);
    const connect = directives(csp).get("connect-src")!.join(" ");
    expect(connect, "the host's own origin is a real source, not a bare scheme").toContain(HOST);
    expect(connect).not.toMatch(LOOSE);
  });
  it("the check itself catches what it is for: each loose source, added to a policy, is found; a good policy is not", () => {
    expect(LOOSE.test("'self' https://netting.example:8443")).toBe(false);
    expect(LOOSE.test("'self' http://localhost:3000 wss://netting.example")).toBe(false);
    for (const loose of ["*", "https:", "http:", "data:", "blob:", "ws:", "wss:"]) {
      expect(LOOSE.test(`'self' https://netting.example:8443 ${loose}`), `${loose} at the end`).toBe(true);
      expect(LOOSE.test(`${loose} 'self'`), `${loose} at the start`).toBe(true);
    }
    expect(LOOSE.test("'self' https://*.example.com")).toBe(true);
  });
  it("the static policy of the built page has the four closed directives and no connect-src (the host is not known yet; the run-time policy adds it)", () => {
    const d = directives(WEB_STATIC_CSP);
    expect(d.get("object-src")).toEqual(["'none'"]);
    expect(d.get("base-uri")).toEqual(["'self'"]);
    expect(d.get("form-action")).toEqual(["'none'"]);
    expect(d.get("frame-src")).toEqual(["'none'"]);
    expect(d.has("connect-src")).toBe(false);
    expect(d.has("default-src")).toBe(false);
  });
});
