// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { p, read, walkFiles, nettingRoot } from "./helpers";

const files = () => walkFiles(p(".")).filter((f) => !/package\.json$|tsconfig\.json$|vitest\.config\.ts$/.test(f));
const rel = (f: string) => f.slice(p(".").length + 1);

function inCgnat(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return a === 100 && b! >= 64 && b! <= 127;
}

describe("NT14 no real hosts or addresses in the public repo", () => {
  it("there are install files to scan", () => {
    expect(files().length).toBeGreaterThan(10);
  });
  it("only 127.0.0.1 and 100.64.0.0/10 addresses appear (0.0.0.0 only for Headscale STUN)", () => {
    for (const f of files()) {
      const t = readFileSync(f, "utf8");
      for (const m of t.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.]*\d)/g)) {
        const ip = m[1]!;
        if (ip === "127.0.0.1" || inCgnat(ip)) continue;
        if (ip === "0.0.0.0" && /headscale\/config/.test(f)) continue;
        expect.fail(`${rel(f)} has ${ip}`);
      }
      expect(t, rel(f)).not.toMatch(/\b(?:[0-9a-f]{1,4}:){3,}[0-9a-f]{1,4}\b/i);
    }
  });
  it("no real domain: only example.* and placeholders", () => {
    const tld = "com|org|net|io|dev|app|ai|co|me|us|eu|de|uk|info|biz|xyz|cloud|tech|ca|fr|nl";
    const re = new RegExp(String.raw`\b([a-z0-9-]+\.)+(${tld})\b`, "gi");
    for (const f of files()) {
      for (const m of readFileSync(f, "utf8").matchAll(re)) {
        if (/^(?:[a-z0-9-]+\.)*example\.(com|org|net)$/i.test(m[0])) continue;
        // NR4 (Planner-approved, ISSUES 57): the CAA record in the install guide names letsencrypt.org.
        // NR4 r2 (Planner-approved, ISSUES 61): GUIDE.md only, also the NodeSource setup host and the public repo clone host.
        if (["letsencrypt.org", "deb.nodesource.com", "github.com"].includes(m[0].toLowerCase()) && /install\/GUIDE\.md$/.test(f)) continue;
        expect.fail(`${rel(f)} has ${m[0]}`);
      }
    }
  });
  it("no private keys, tokens or key-looking blobs", () => {
    for (const f of files()) {
      const t = readFileSync(f, "utf8");
      expect(t, rel(f)).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY|tskey-|hskey-|sk-ant-|sk-[A-Za-z0-9]{20,}|[A-Za-z0-9+/]{48,}={0,2}/);
    }
  });
  it("[headscale-url] and [netting-host] stay placeholders", () => {
    expect(read("host/headscale/config.yaml.template")).toContain("[headscale-url]");
  });
});

describe("NT14 Windows Agent installer (resedit route, no Wine)", () => {
  const spec = () => read("agent/windows/installer-spec.md");
  it("a script spec exists, references resedit, is offline, and says no Wine", () => {
    expect(existsSync(p("agent/windows/installer-spec.md"))).toBe(true);
    expect(spec()).toMatch(/resedit/i);
    expect(spec()).toMatch(/offline/i);
    expect(spec()).toMatch(/no wine|without wine/i);
  });
  it("describes consent before trusting the CA, Credential Manager and a clean uninstall (NA16)", () => {
    expect(spec()).toMatch(/consent|agree/i);
    expect(spec()).toMatch(/Credential Manager/);
    expect(spec()).toMatch(/uninstall/i);
  });
  it("the Windows build is listed in TESTER-NOTES under the Windows checks (A)", () => {
    const notes = readFileSync(join(nettingRoot, "TESTER-NOTES.md"), "utf8");
    const sec = /## Windows checks[\s\S]*?(?=\n## |$)/.exec(notes)?.[0] ?? "";
    expect(sec).toMatch(/NT14/);
    expect(sec).toMatch(/resedit/i);
    expect(sec).toMatch(/build/i);
  });
});
