// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect } from "vitest";
import { read } from "./helpers";

const CONFIG = "host/headscale/config.yaml.template";
const ACL = "host/headscale/acl.json";

interface Rule { action: string; src: string[]; dst: string[] }
const acl = () => JSON.parse(read(ACL)) as { tagOwners: Record<string, string[]>; acls: Rule[] };

/** dst entries look like "tag:host:443", "tag:pc:*", "tag:host:443,3478". Returns true if src tag may reach dst tag on port. */
function reaches(src: string, dst: string, port: number | "any"): boolean {
  return acl().acls.some((r) => {
    if (r.action !== "accept") return false;
    if (!r.src.includes(src) && !r.src.includes("*")) return false;
    return r.dst.some((d) => {
      const i = d.lastIndexOf(":");
      const tag = d.slice(0, i), ports = d.slice(i + 1);
      if (tag !== dst && tag !== "*") return false;
      if (ports === "*") return true;
      if (port === "any") return true;
      return ports.split(",").some((x) => {
        const [a, b] = x.split("-").map(Number);
        return port >= a! && port <= (b ?? a!);
      });
    });
  });
}

describe("NT14 Headscale config template", () => {
  it("uses the [headscale-url] placeholder for server_url and the Let's Encrypt hostname", () => {
    const t = read(CONFIG);
    expect(t).toMatch(/^server_url:\s*https:\/\/\[headscale-url\]\s*$/m);
    expect(t).toMatch(/^tls_letsencrypt_hostname:\s*"?\[headscale-url\]"?\s*$/m);
    expect(t).toMatch(/^listen_addr:\s*"?\[[a-z-]+\]:443"?\s*$/m);
  });
  it("enables the embedded DERP and STUN on 3478/udp", () => {
    const t = read(CONFIG);
    expect(t).toMatch(/^derp:\s*\n\s+server:\s*\n\s+enabled:\s*true\s*$/m);
    expect(t).toMatch(/^\s+stun_listen_addr:\s*"?[\d.]+:3478"?\s*$/m);
  });
  it("points policy at the ACL file", () => {
    expect(read(CONFIG)).toMatch(/policy:[\s\S]*?path:\s*\S*acl\.json/);
  });
  it("holds no key material", () => {
    expect(read(CONFIG)).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY|api[_-]?key:\s*\S{16,}|authkey/i);
  });
});

describe("NT14 Headscale ACL policy (SPEC 6, N24)", () => {
  it("parses as plain JSON and declares tag:host, tag:pc, tag:phone", () => {
    const a = acl();
    for (const t of ["tag:host", "tag:pc", "tag:phone"]) expect(Object.keys(a.tagOwners)).toContain(t);
    expect(Array.isArray(a.acls)).toBe(true);
  });
  it("has no wildcard source and only accept rules", () => {
    for (const r of acl().acls) {
      expect(r.action).toBe("accept");
      expect(r.src).not.toContain("*");
    }
  });
  it("tag:phone reaches tag:host:443 and nothing else", () => {
    expect(reaches("tag:phone", "tag:host", 443)).toBe(true);
    expect(reaches("tag:phone", "tag:host", 22)).toBe(false);
    expect(reaches("tag:phone", "tag:host", 5900)).toBe(false);
    expect(reaches("tag:phone", "tag:phone", "any")).toBe(false);
    expect(reaches("tag:phone", "tag:pc", "any")).toBe(false);
  });
  it("tag:pc reaches tag:host:443, and no other PC or phone statically (VNC rule is added by core while a session is live)", () => {
    expect(reaches("tag:pc", "tag:host", 443)).toBe(true);
    expect(reaches("tag:pc", "tag:host", 22)).toBe(false);
    expect(reaches("tag:pc", "tag:pc", "any")).toBe(false);
    expect(reaches("tag:pc", "tag:phone", "any")).toBe(false);
  });
  it("tag:host reaches every PC, not phones (A)", () => {
    expect(reaches("tag:host", "tag:pc", "any")).toBe(true);
    expect(reaches("tag:host", "tag:phone", "any")).toBe(false);
  });
  it("no rule lets any source reach a phone", () => {
    for (const r of acl().acls) for (const d of r.dst) expect(d.startsWith("tag:phone")).toBe(false);
  });
});
