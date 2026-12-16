// @vitest-environment node
// S1 acceptance (Lydia, written before the code): the Headscale server address check. Contract: tickets/S1-CONTRACT.md.
//   src/native/headscale.ts exports
//     checkHeadscaleUrl(input: string): { ok: true; value: string } | { ok: false; error: string }
//   Leading and trailing whitespace is trimmed first; "" (or only whitespace) is ok with value "" (= not set).
//   The value returned is the trimmed text as typed (no rewriting: no added or removed "/").
import { describe, expect, it } from "vitest";
import { checkHeadscaleUrl, HEADSCALE_HINT } from "./headscale";

const okValue = (s: string) => {
  const r = checkHeadscaleUrl(s);
  expect(r, `${JSON.stringify(s)} should be accepted`).toMatchObject({ ok: true });
  return (r as { ok: true; value: string }).value;
};
const refused = (s: string) => {
  const r = checkHeadscaleUrl(s);
  expect(r, `${JSON.stringify(s)} should be refused`).toMatchObject({ ok: false });
  const e = (r as { ok: false; error: string }).error;
  expect(typeof e).toBe("string");
  expect(e.length).toBeGreaterThan(10);
  return e;
};

describe("S1 checkHeadscaleUrl", () => {
  it("the hint text is exact", () => {
    expect(HEADSCALE_HINT).toBe("Leave empty to use the Tailscale client's current server.");
  });

  it("empty and whitespace-only mean not set", () => {
    expect(okValue("")).toBe("");
    expect(okValue("   ")).toBe("");
  });

  it("accepts https URLs, as typed", () => {
    expect(okValue("https://headscale.example.test")).toBe("https://headscale.example.test");
    expect(okValue("https://headscale.example.test/")).toBe("https://headscale.example.test/");
    expect(okValue("https://headscale.example.test:8443")).toBe("https://headscale.example.test:8443");
    expect(okValue("https://hs.example.test/base/path")).toBe("https://hs.example.test/base/path");
    expect(okValue("https://192.0.2.10:8080")).toBe("https://192.0.2.10:8080");
  });

  it("trims leading and trailing whitespace", () => {
    expect(okValue("  https://headscale.example.test \n")).toBe("https://headscale.example.test");
  });

  it("http only for localhost and 127.0.0.1", () => {
    expect(okValue("http://localhost")).toBe("http://localhost");
    expect(okValue("http://localhost:8080")).toBe("http://localhost:8080");
    expect(okValue("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080");
    expect(okValue("http://127.0.0.1")).toBe("http://127.0.0.1");
    for (const bad of ["http://headscale.example.test", "http://192.0.2.10:8080", "http://localhost.example.test", "http://127.0.0.1.example.test", "http://0.0.0.0:8080", "http://[::1]:8080"]) refused(bad);
  });

  it("refuses credentials", () => {
    for (const bad of ["https://user:secret@headscale.example.test", "https://user@headscale.example.test", "https://:secret@headscale.example.test", "http://user:pw@localhost:8080"]) refused(bad);
  });

  it("refuses a query and a fragment, even an empty one", () => {
    for (const bad of ["https://headscale.example.test/?a=b", "https://headscale.example.test?a=b", "https://headscale.example.test/#frag", "https://headscale.example.test/?", "https://headscale.example.test/#", "https://headscale.example.test/x?y#z"]) refused(bad);
  });

  it("refuses other schemes", () => {
    for (const bad of ["ftp://headscale.example.test", "ssh://headscale.example.test", "file:///etc/hosts", "javascript:alert(1)", "data:text/plain,x", "wss://headscale.example.test", "tailscale://headscale.example.test"]) refused(bad);
  });

  it("refuses junk: no scheme, no host, not a URL", () => {
    for (const bad of ["headscale.example.test", "//headscale.example.test", "https://", "https:///path", "https:headscale.example.test", "not a url", "https", "://x", "https://:8080"]) refused(bad);
  });

  it("refuses whitespace and control characters inside", () => {
    for (const bad of ["https://headscale example.test", "https://headscale.example.test/a b", "https://headscale.example.test\t/x", "https://headscale.example.test/\u0000", "https://headscale.example.test\nhttps://other.example.test"]) refused(bad);
  });

  it("refuses a value that could be read as a CLI flag or a second argument", () => {
    for (const bad of ["--login-server", "-x https://headscale.example.test", "https://headscale.example.test --authkey=tskey-placeholder"]) refused(bad);
  });

  it("refuses an absurd length (more than 2048 characters)", () => {
    refused(`https://headscale.example.test/${"a".repeat(2100)}`);
  });
});
