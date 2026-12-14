// @vitest-environment node
// T8 acceptance (Lydia, written before the code): VNC targets and Grant's "VNC ports" Settings field.
//
// What the app must provide, module `src/native/vnc/target.ts` (pure, shared by the renderer and main):
//   parseVncTarget(target: string, defaultPort: number): { host: string; port: number } | null
//     "host", "host:port", "a.b.c.d", "a.b.c.d:port", "[v6]:port" (IPv6 only in brackets, returned without them). Host: letters,
//     digits, `.`, `-`, `_`; port 1..65535. Anything else (empty, spaces, a URL scheme, port 0 / > 65535 / not a number, a
//     path, `;`, `@`, two colons without brackets) is null. T7's own shortcut check (paths.ts) already allows only these.
//   parsePorts(text: string): number[] | null
//     Grant's Settings field "VNC ports": numbers 1..65535 separated by commas and/or whitespace, in the order given, no
//     duplicates kept; "" or only separators → [] (not set yet); any token that is not such a number → null (refused).
import { describe, expect, it } from "vitest";
import { parsePorts, parseVncTarget } from "./target";

describe("parseVncTarget", () => {
  it("takes host, host:port and addresses, using the default port when none is given", () => {
    expect(parseVncTarget("pc-2", 5900)).toEqual({ host: "pc-2", port: 5900 });
    expect(parseVncTarget("pc-2:5901", 5900)).toEqual({ host: "pc-2", port: 5901 });
    expect(parseVncTarget("100.64.0.2", 5902)).toEqual({ host: "100.64.0.2", port: 5902 });
    expect(parseVncTarget("100.64.0.2:5900", 1)).toEqual({ host: "100.64.0.2", port: 5900 });
    expect(parseVncTarget("[fd7a::1]:5900", 1)).toEqual({ host: "fd7a::1", port: 5900 });
    expect(parseVncTarget("line-pc.tail1234.ts.net:65535", 1)).toEqual({ host: "line-pc.tail1234.ts.net", port: 65535 });
  });
  it("refuses anything else", () => {
    for (const t of ["", " ", "pc 2", "http://pc-2", "pc-2:0", "pc-2:65536", "pc-2:abc", "pc-2:", ":5900", "pc-2/x", "a;b", "a@b", "fd7a::1:5900", "pc-2:5900:1"]) {
      expect(parseVncTarget(t, 5900), JSON.stringify(t)).toBeNull();
    }
  });
});

describe("parsePorts", () => {
  it("reads numbers separated by commas and spaces, in order, without duplicates", () => {
    expect(parsePorts("5900")).toEqual([5900]);
    expect(parsePorts("5901, 5900 5902,,5901")).toEqual([5901, 5900, 5902]);
    expect(parsePorts("")).toEqual([]);
    expect(parsePorts(" , ")).toEqual([]);
  });
  it("refuses a token that is not a port", () => {
    for (const t of ["abc", "0", "65536", "5900-5910", "59.5", "-1", "5900;1"]) expect(parsePorts(t), t).toBeNull();
  });
});
