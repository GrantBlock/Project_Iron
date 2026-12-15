// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { TAP_MIN, layoutFor } from "../src/web/layout";
import { parseMountOptions } from "../src/web/options";
import { TOKEN_REQUEST, parseSessionMessage } from "../src/web/handshake";
import { librariesFromListing } from "../src/web/libraries";

// T13 acceptance (Lydia, before the code): the pure helpers of the web build for Hoard (test/T13-CONTRACT.md "Names used by Vitest"): the layout class of a width, the mount
// options, the token handshake with the Hoard page that frames Distill, and the libraries read from the host. Red until the modules exist. No network, no DOM.
describe("layoutFor (T13-3): phone, tablet, desktop", () => {
  it("under 640 px a phone, from 640 to 1099 a tablet (iPad), from 1100 the desktop layout (the web build keeps it, so the desktop build and a wide browser look the same)", () => {
    for (const w of [320, 375, 390, 430, 639]) expect(layoutFor(w), String(w)).toBe("phone");
    for (const w of [640, 768, 820, 1024, 1099]) expect(layoutFor(w), String(w)).toBe("tablet");
    for (const w of [1100, 1280, 1440, 2560]) expect(layoutFor(w), String(w)).toBe("desktop");
  });
  it("a bad width is the desktop layout, never a throw", () => {
    for (const w of [0, -5, NaN, Infinity]) expect(["phone", "tablet", "desktop"]).toContain(layoutFor(w));
  });
  it("tap targets are 44 px (A, the iOS minimum)", () => {
    expect(TAP_MIN).toBe(44);
  });
});

describe("parseMountOptions: what the host page may pass to mountDistill (T13-2)", () => {
  const ok = { host: { url: "https://netting.example:8443/v1", token: "FAKE-DEVICE-TOKEN-0001" } };
  it("the smallest valid option is a host with a url and a token; the rest defaults", () => {
    const r = parseMountOptions(ok);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.options.host.url).toBe("https://netting.example:8443/v1");
      expect(r.options.theme).toBe("system");
    }
  });
  it("the host may give a getToken function instead of a token (read on every request, never kept); one of the two is needed", () => {
    expect(parseMountOptions({ host: { url: ok.host.url, getToken: async () => "t" } }).ok).toBe(true);
    const none = parseMountOptions({ host: { url: ok.host.url } });
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.reason).toMatch(/token/i);
  });
  it("theme: system, light, dark or aura with a ground; onNavigate a function; libraries a list of { id, name, root }", () => {
    for (const theme of ["system", "light", "dark", "aura"]) expect(parseMountOptions({ ...ok, theme }).ok, theme).toBe(true);
    expect(parseMountOptions({ ...ok, theme: "aura", aura: "umber" }).ok).toBe(true);
    expect(parseMountOptions({ ...ok, onNavigate: () => undefined }).ok).toBe(true);
    expect(parseMountOptions({ ...ok, libraries: [{ id: "plant", name: "Plant", root: "Shared/Plant" }] }).ok).toBe(true);
    for (const bad of [{ theme: "neon" }, { onNavigate: "go" }, { libraries: [{ id: "a" }] }, { libraries: "all" }, { aura: "chartreuse" }]) expect(parseMountOptions({ ...ok, ...bad }).ok, JSON.stringify(bad)).toBe(false);
  });
  it("the url must be an http(s) address with no credentials, query or hash; anything else is refused with a reason that does not echo the token", () => {
    for (const url of ["javascript:alert(1)", "file:///etc/passwd", "ftp://x/y", "//netting/v1", "netting/v1", "https://user:pw@netting.example/v1", "https://netting.example/v1?token=abc", "https://netting.example/v1#x", ""]) {
      const r = parseMountOptions({ host: { url, token: "FAKE-DEVICE-TOKEN-0001" } });
      expect(r.ok, url).toBe(false);
      if (!r.ok) expect(r.reason).not.toContain("FAKE-DEVICE-TOKEN-0001");
    }
  });
  it("unknown keys, a non-object and an empty or huge token are refused", () => {
    for (const bad of [null, "x", 3, { ...ok, extra: 1 }, { host: { ...ok.host, extra: 1 } }, { host: { url: ok.host.url, token: "" } }, { host: { url: ok.host.url, token: "t".repeat(5000) } }]) expect(parseMountOptions(bad).ok, JSON.stringify(bad)?.slice(0, 60)).toBe(false);
  });
  it("a refusal's reason never contains the token, even when the token is what is wrong", () => {
    const r = parseMountOptions({ host: { url: ok.host.url, token: "t".repeat(5000) }, extra: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).not.toContain("t".repeat(50));
  });
});

describe("the token handshake with the Hoard page that frames Distill (A, T13-1)", () => {
  const SELF = "https://netting.example:8443";
  const good = { type: "hoard:session", version: 1, token: "FAKE-DEVICE-TOKEN-0001", host: "https://netting.example:8443/v1" };
  it("the request Distill sends to its parent is exactly { type: 'distill:token-request', version: 1 }", () => {
    expect(TOKEN_REQUEST).toEqual({ type: "distill:token-request", version: 1 });
  });
  it("a { type: 'hoard:session', version: 1, token, host? } from the page's own origin gives the token and the host", () => {
    expect(parseSessionMessage(good, SELF, SELF)).toEqual({ token: "FAKE-DEVICE-TOKEN-0001", host: "https://netting.example:8443/v1" });
    expect(parseSessionMessage({ type: "hoard:session", version: 1, token: "t" }, SELF, SELF)).toEqual({ token: "t" });
  });
  it("a message from another origin is ignored (null), however well formed", () => {
    for (const origin of ["https://evil.example", "http://netting.example:8443", "https://netting.example:9999", "null", ""]) expect(parseSessionMessage(good, origin, SELF), origin).toBeNull();
  });
  it("a malformed or foreign message is ignored: wrong type or version, no token, a token that is not a string or is empty, extra keys, a host that is not an http(s) address, non-objects", () => {
    for (const bad of [null, "hoard:session", 7, [], {}, { ...good, type: "other" }, { ...good, version: 2 }, { type: "hoard:session", version: 1 }, { ...good, token: 5 }, { ...good, token: "" }, { ...good, extra: true }, { ...good, host: "javascript:1" }, { ...good, host: 3 }]) {
      expect(parseSessionMessage(bad, SELF, SELF), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe("librariesFromListing: the libraries of a host that gave none (A: each folder under Shared/ is a library)", () => {
  it("every folder becomes a library { id, name, root: 'Shared/<name>' } in name order; files and hidden folders are skipped", () => {
    const libs = librariesFromListing([
      { name: "Shop notes", kind: "dir" },
      { name: "Plant", kind: "dir" },
      { name: "README.txt", kind: "file" },
      { name: ".distill", kind: "dir" },
      { name: ".stfolder", kind: "dir" },
    ]);
    expect(libs.map((l) => [l.name, l.root])).toEqual([["Plant", "Shared/Plant"], ["Shop notes", "Shared/Shop notes"]]);
    expect(new Set(libs.map((l) => l.id)).size).toBe(2);
    for (const l of libs) expect(l.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
  });
  it("ids are stable (the same listing gives the same ids) and distinct for names that differ only in case or punctuation", () => {
    const a = librariesFromListing([{ name: "Plant", kind: "dir" }, { name: "plant", kind: "dir" }, { name: "Plant!", kind: "dir" }]);
    expect(new Set(a.map((l) => l.id)).size).toBe(3);
    expect(librariesFromListing([{ name: "Plant", kind: "dir" }])[0]!.id).toBe(librariesFromListing([{ name: "Plant", kind: "dir" }])[0]!.id);
  });
  it("an empty listing is no libraries", () => {
    expect(librariesFromListing([])).toEqual([]);
  });
});
