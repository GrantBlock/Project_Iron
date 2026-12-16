// SPDX-License-Identifier: AGPL-3.0-only
// NR9 (Lydia, tests first): the guide goes back to https:// now that core serves TLS from the Netting CA (ISSUES 61).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { p } from "./helpers";

const guide = readFileSync(p("GUIDE.md"), "utf8");
const step = (n: number) => {
  const m = new RegExp(`^## Step ${n}\\.[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, "m").exec(guide);
  return m ? m[1]! : "";
};

describe("NR9 install guide: HTTPS", () => {
  it("Step 12 opens the setup page with https://localhost:8443/setup, not http", () => {
    const s = step(12);
    expect(s).toMatch(/https:\/\/localhost:8443\/setup/);
    expect(s).not.toMatch(/http:\/\/localhost:8443/);
  });
  it("Step 12 expects exactly one certificate warning until the PC trusts the Netting CA", () => {
    const s = step(12);
    expect(s).toMatch(/one certificate warning/i);
    expect(s).toMatch(/until[^.]*(trust|CA)/i);
    expect(s).not.toMatch(/Once core serves TLS|Today core serves/i);
  });
  it("Step 12 host-side commands use https against 127.0.0.1 (with -k or --cacert), not plain http on 443", () => {
    const s = step(12);
    expect(s).not.toMatch(/http:\/\/127\.0\.0\.1(:443)?\//);
    expect(s).toMatch(/https:\/\/127\.0\.0\.1(:443)?\/setup\/complete/);
    expect(s).toMatch(/curl[^\n]*(-k\b|--insecure|--cacert)/);
  });
  it("the plain-HTTP notes and the ISSUES 61 references are gone from the whole guide", () => {
    expect(guide).not.toMatch(/ISSUES 61/);
    expect(guide).not.toMatch(/plain HTTP on 443/i);
    expect(guide).not.toMatch(/not wired in yet/i);
    expect(guide).not.toMatch(/http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/(setup|api)/);
  });
  it("the check after Step 12 uses https for the /setup 404 probe", () => {
    expect(step(12)).toMatch(/curl[^\n]*https:\/\/127\.0\.0\.1(:443)?\/setup`/);
  });
  it("hub URLs stay https:// (phone and desktop sections)", () => {
    expect(guide).toMatch(/https:\/\/\[netting-host\]\/hoard\//);
    expect(guide).toMatch(/opens `https:\/\/\[netting-host\]\/`/);
    expect(guide).not.toMatch(/http:\/\/\[netting-host\]/);
  });
  it("only placeholders and 100.64.x.y addresses: no real tailnet IP or host name added", () => {
    expect(guide).not.toMatch(/\b100\.(?!64\.)\d+\.\d+\.\d+\b/);
  });
});
