import { describe, expect, it } from "vitest";
import { parseRoute, routePath } from "./route";

describe("routes: computer detail (H4)", () => {
  it("parses /hoard/computers/<id> on the Home tab and round-trips", () => {
    const r = parseRoute("/hoard/computers/pc-1");
    expect(r).toEqual({ tab: "home", settings: false, computer: "pc-1" });
    expect(routePath(r)).toBe("/hoard/computers/pc-1");
  });

  it("encodes and decodes ids", () => {
    const path = routePath({ tab: "home", settings: false, computer: "pc 1/x" });
    expect(path).toBe("/hoard/computers/pc%201%2Fx");
    expect(parseRoute(path).computer).toBe("pc 1/x");
  });

  it("a malformed escape or a missing id falls back to Home", () => {
    expect(parseRoute("/hoard/computers/%E0%A4%A")).toEqual({ tab: "home", settings: false });
    expect(parseRoute("/hoard/computers/")).toEqual({ tab: "home", settings: false });
    expect(routePath(parseRoute("/hoard/computers"))).toBe("/hoard/");
  });

  it("tabs and settings are unchanged", () => {
    expect(parseRoute("/hoard/jolt")).toEqual({ tab: "jolt", settings: false });
    expect(parseRoute("/hoard/settings")).toEqual({ tab: "home", settings: true });
  });
});
