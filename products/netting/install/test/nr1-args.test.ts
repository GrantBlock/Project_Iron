// SPDX-License-Identifier: AGPL-3.0-only
// NR1 (Lydia, tests first): core main accepts repeatable --bind and --data-dir, refuses wildcard binds.
// Contract: core/src/main.ts exports
//   parseArgs(argv: string[]): { binds: { host: string; port: number }[]; dataDir: string | undefined; firstRun: boolean }
// argv excludes node and the script (process.argv.slice(2)). IPv6 brackets are stripped from host.
import { describe, it, expect } from "vitest";
import * as main from "../../core/src/main";

const parse = (argv: string[]) => {
  const fn = (main as unknown as { parseArgs?: (a: string[]) => { binds: { host: string; port: number }[]; dataDir?: string; firstRun: boolean } }).parseArgs;
  if (typeof fn !== "function") throw new Error("core/src/main.ts must export parseArgs(argv) (NR1)");
  return fn(argv);
};
const TS = "100.64.0.7";

describe("NR1 core main parseArgs", () => {
  it("is exported", () => { expect(typeof (main as Record<string, unknown>).parseArgs).toBe("function"); });
  it("reads --data-dir and a repeatable --bind host:port, in order", () => {
    const r = parse(["--data-dir", "/srv/netting", "--bind", "127.0.0.1:443", "--bind", `${TS}:443`]);
    expect(r.dataDir).toBe("/srv/netting");
    expect(r.binds).toEqual([{ host: "127.0.0.1", port: 443 }, { host: TS, port: 443 }]);
    expect(r.firstRun).toBe(false);
  });
  it("accepts the --flag=value spelling and --first-run", () => {
    const r = parse([`--bind=${TS}:8443`, "--data-dir=/srv/netting", "--first-run"]);
    expect(r.binds).toEqual([{ host: TS, port: 8443 }]);
    expect(r.dataDir).toBe("/srv/netting");
    expect(r.firstRun).toBe(true);
  });
  it("strips IPv6 brackets from a loopback bind", () => {
    expect(parse(["--bind", "[::1]:443", "--data-dir", "/d"]).binds).toEqual([{ host: "::1", port: 443 }]);
  });
  it("refuses wildcard and empty hosts", () => {
    for (const b of ["0.0.0.0:443", "[::]:443", "*:443", ":443", "0.0.0.0"]) {
      expect(() => parse(["--bind", b, "--data-dir", "/d"]), b).toThrow(/refus|wildcard|bind/i);
    }
  });
  it("refuses a wildcard even when a good bind comes first", () => {
    expect(() => parse(["--bind", `${TS}:443`, "--bind", "0.0.0.0:443", "--data-dir", "/d"])).toThrow();
  });
  it("refuses a bad port, a missing value and an unknown flag", () => {
    expect(() => parse(["--bind", `${TS}:99999`, "--data-dir", "/d"])).toThrow();
    expect(() => parse(["--bind"])).toThrow();
    expect(() => parse(["--data-dir"])).toThrow();
    expect(() => parse(["--listen-everywhere"])).toThrow();
  });
  it("loadConfig still refuses a wildcard NETTING_BIND (no regression)", () => {
    expect(() => main.loadConfig({ NETTING_BIND: "0.0.0.0", NETTING_DATA_DIR: "/d" })).toThrow();
  });
});
