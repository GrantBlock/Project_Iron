// SPDX-License-Identifier: AGPL-3.0-only
// NT15 / NA12: egress allowlist guard (A: core/src/egress.ts exports assertAllowedEgress(url, allowlist) -> void, throws EgressBlockedError).
import { describe, expect, it } from "vitest";
import { assertAllowedEgress } from "../../src/egress";

const ALLOW = ["api.ai-service.example.test", "100.64.0.9", "derp.example.test"];

describe("NT15 egress allowlist (NA12)", () => {
  it("allows an exact listed host over https, with a port and a path", () => {
    expect(() => assertAllowedEgress("https://api.ai-service.example.test/v1/x?y=1", ALLOW)).not.toThrow();
    expect(() => assertAllowedEgress("https://derp.example.test:443/", ALLOW)).not.toThrow();
    expect(() => assertAllowedEgress("http://100.64.0.9:8080/", ALLOW)).not.toThrow();
  });
  it("is case-insensitive on the host", () => {
    expect(() => assertAllowedEgress("https://API.AI-Service.Example.Test/", ALLOW)).not.toThrow();
  });
  it("blocks any other host, with an error that names the host but carries no query string or userinfo", () => {
    expect(() => assertAllowedEgress("https://evil.example.test/steal?k=secret-synthetic", ALLOW)).toThrow(/evil\.example\.test/);
    try { assertAllowedEgress("https://u:p@evil.example.test/a?k=secret-synthetic", ALLOW); } catch (e) {
      expect(String((e as Error).message)).not.toMatch(/secret-synthetic|u:p/);
    }
  });
  it("blocks subdomains, parent domains and look-alikes of an allowed host", () => {
    for (const u of ["https://x.api.ai-service.example.test/", "https://example.test/", "https://api.ai-service.example.test.evil.test/", "https://evil-api.ai-service.example.test/"]) {
      expect(() => assertAllowedEgress(u, ALLOW), u).toThrow();
    }
  });
  it("blocks the userinfo trick, where the allowed host is only the username", () => {
    expect(() => assertAllowedEgress("https://api.ai-service.example.test@evil.example.test/", ALLOW)).toThrow();
    expect(() => assertAllowedEgress("https://evil.example.test#@api.ai-service.example.test/", ALLOW)).toThrow();
  });
  it("blocks unlisted IP literals, loopback and metadata addresses unless listed", () => {
    for (const u of ["http://169.254.169.254/latest/meta-data", "http://127.0.0.1:9/", "http://[::1]/", "http://100.64.0.10/", "http://2130706433/"]) {
      expect(() => assertAllowedEgress(u, ALLOW), u).toThrow();
    }
  });
  it("blocks non-http(s) schemes even for an allowed host, and unparsable URLs", () => {
    for (const u of ["ftp://api.ai-service.example.test/", "file:///etc/passwd", "ws://derp.example.test/", "not a url", "", "//api.ai-service.example.test/"]) {
      expect(() => assertAllowedEgress(u, ALLOW), JSON.stringify(u)).toThrow();
    }
  });
  it("an empty allowlist blocks everything; entries are never treated as patterns", () => {
    expect(() => assertAllowedEgress("https://api.ai-service.example.test/", [])).toThrow();
    expect(() => assertAllowedEgress("https://anything.example.test/", ["*"])).toThrow();
    expect(() => assertAllowedEgress("https://a.example.test/", ["*.example.test"])).toThrow();
  });
  it("the thrown error is typed so adapters can map it (A: name \"EgressBlockedError\")", () => {
    try { assertAllowedEgress("https://evil.example.test/", ALLOW); throw new Error("should have thrown"); }
    catch (e) { expect((e as Error).name).toBe("EgressBlockedError"); }
  });
});

describe("NT15 every outbound adapter calls the guard (NA12)", () => {
  it.todo("NT09 AI router: a configured URL outside the allowlist is refused before fetch is called (fake fetch records zero calls)");
  it.todo("NT09 AI router: a redirect to an unlisted host is refused (follow manually, re-check each hop)");
  it.todo("NT04 Headscale adapter: calls only [headscale-url]; any other URL is refused");
  it.todo("NT10 Agent: contacts only core, the tailnet and package/model sources at install (egress guard on every outbound call)");
  it.todo("NT14 Certificates: ACME calls only Let's Encrypt for the public Headscale name");
  it.todo("NT15 follow-up: a grep test that no src file under core/ or agent/ calls fetch/http.request outside a module that imports assertAllowedEgress");
});
