import { describe, expect, it } from "vitest";
import { checkProxyUrl, probeFraming, refusesFraming } from "./framing";

// H7 (Coder unit tests): framing-header rules and the HEAD probe.
const HOARD = "http://localhost:4318";
const APP = "http://port-1.ports.localhost:4318/";
const refuses = (xfo: string | null, csp: string | null, parent = HOARD) => refusesFraming({ xfo, csp }, parent, APP);

describe("refusesFraming", () => {
  it("no headers: allowed", () => expect(refuses(null, null)).toBe(false));
  it("X-Frame-Options DENY and SAMEORIGIN refuse; an unknown value is ignored", () => {
    expect(refuses("DENY", null)).toBe(true);
    expect(refuses("sameorigin", null)).toBe(true);
    expect(refuses("ALLOW-FROM http://localhost:4318", null)).toBe(false);
  });
  it("CSP frame-ancestors wins over X-Frame-Options", () => {
    expect(refuses(null, "frame-ancestors 'none'")).toBe(true);
    expect(refuses("DENY", "default-src 'self'; frame-ancestors http://localhost:4318")).toBe(false);
    expect(refuses(null, "frame-ancestors *")).toBe(false);
    expect(refuses(null, "frame-ancestors 'self'")).toBe(true);
    expect(refuses(null, "frame-ancestors http:")).toBe(false);
    expect(refuses(null, "frame-ancestors https:")).toBe(true);
    expect(refuses(null, "frame-ancestors *.example.com", "https://hoard.example.com")).toBe(false);
    expect(refuses(null, "frame-ancestors https://example.com", "https://hoard.example.com")).toBe(true);
    expect(refuses(null, "frame-ancestors localhost:*")).toBe(false);
    expect(refuses(null, "frame-ancestors localhost:9999")).toBe(true);
  });
  it("every policy must allow the parent", () => {
    expect(refuses(null, "frame-ancestors *, frame-ancestors 'none'")).toBe(true);
    expect(refuses(null, "script-src 'self', frame-ancestors http://localhost:4318")).toBe(false);
  });
});

describe("probeFraming", () => {
  const res = (headers: Record<string, string>, status = 200) => new Response(null, { status, headers });
  it("reads the exposed framing headers with a plain HEAD (no Authorization)", async () => {
    let init: RequestInit | undefined;
    const r = await probeFraming(APP, HOARD, async (_u, i) => {
      init = i;
      return res({ "x-frame-options": "DENY" });
    });
    expect(r).toBe("refused");
    expect(init?.method).toBe("HEAD");
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
    expect(await probeFraming(APP, HOARD, async () => res({}))).toBe("allowed");
  });
  it("a failed or refused probe (CORS, network, 4xx/5xx) is unknown", async () => {
    expect(await probeFraming(APP, HOARD, async () => Promise.reject(new TypeError("Failed to fetch")))).toBe("unknown");
    expect(await probeFraming(APP, HOARD, async () => res({}, 401))).toBe("unknown");
  });
});

describe("checkProxyUrl (review r1 must-fix 1)", () => {
  const LOCAL = "http://localhost:4318";
  const NET = "https://netting.example";
  const ok = (url: string, id = "port-1", server = LOCAL, hoard = server) => checkProxyUrl(url, id, server, hoard);
  it("accepts the port's own subdomain of the server", () => {
    expect(ok("http://port-1.ports.localhost:4318/")).toBe("http://port-1.ports.localhost:4318/");
    expect(ok("https://port-1.ports.netting.example/", "port-1", NET)).toBe("https://port-1.ports.netting.example/");
  });
  it("refuses hostile answers", () => {
    for (const bad of [
      "http://localhost:4318/",
      "http://localhost:4318/hoard/",
      "https://evil.example/",
      "javascript:alert(1)",
      "data:text/html,<h1>x</h1>",
      "http://port-1.ports.localhost.evil.com:4318/",
      "http://port-2.ports.localhost:4318/",
      "http://a.port-1.ports.localhost:4318/",
      "http://user:pw@port-1.ports.localhost:4318/",
      "http://port-1.ports.localhost:4319/",
      "https://port-1.ports.localhost:4318/",
      "not a url",
    ]) expect(ok(bad), bad).toBeNull();
    expect(ok("http://port-1.ports.netting.example/", "port-1", NET), "http to a real server").toBeNull();
    expect(ok("https://port-1.ports.netting.example:8443/", "port-1", NET), "other port").toBeNull();
    expect(ok("https://x.y.ports.netting.example/", "x.y", NET), "id must be one label").toBeNull();
  });
});
