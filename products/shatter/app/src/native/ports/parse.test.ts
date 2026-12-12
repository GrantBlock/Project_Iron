// @vitest-environment node
// T9 acceptance (Lydia, written before the code): port input parsing and validation, saved ports per node, and what an
// opened port becomes (a PortConnection). Pure functions, shared by the renderer and the main process.
//
// What the app must provide, module `src/native/ports/parse.ts` (names (A) where the ticket leaves them open):
//   COMMON_PORTS: readonly number[] = [5900, 5901, 5902, 5903, 80, 443, 3000, 5173, 8080, 8088]   (ticket (A), this order)
//   validateNodePort(text: string): { ok: true; node: string; port: number } | { ok: false; error: string }
//     "<node>:<port>", whitespace around it ignored. node = letters, digits, `.` and `-`, 1–253 characters (the same rule as
//     the CLI's `open-port` and the local port); port = digits only, integer 1–65535. Anything else is { ok: false, error }
//     where error is one line a person can read: it contains "node" when the node part is missing or bad, and "port" when
//     the port is missing, 0, over 65535 or not a number. A plain `<node>` with no port is refused (error contains "port").
//   portKind(port: number, vncPorts?: readonly number[]): "vnc" | "web"
//     5900–5903 and every port in `vncPorts` (Settings → VNC ports, T8) are "vnc"; everything else is "web" (A).
//   connectionFor(node: string, port: number, vncPorts?: readonly number[]):
//       { node: string; port: number; kind: "vnc" | "web"; target: string }
//     This is the PortConnection (D23). vnc: target `node:port`. web: `http://node:port`; port 80 → `http://node`, port 443 →
//     `https://node` (no port in the URL) (A).
//   parseSavedPorts(text: string): Record<string, number[]> | null
//     Grant's Settings field "Saved ports": `node:port` tokens separated by commas and/or whitespace; the same node's ports
//     are merged in the order given without duplicates; "" or only separators → {}; a bad token → null (refused).
//   formatSavedPorts(saved: Record<string, number[]>): string
//     "pc-2:5900, pc-2:8080, pc-3:80": nodes in key order, ports in array order, ", " between; {} → "".
import { describe, expect, it } from "vitest";
import { COMMON_PORTS, connectionFor, formatSavedPorts, parseSavedPorts, portKind, validateNodePort } from "./parse";

describe("COMMON_PORTS", () => {
  it("is the ticket's list in order", () => {
    expect([...COMMON_PORTS]).toEqual([5900, 5901, 5902, 5903, 80, 443, 3000, 5173, 8080, 8088]);
  });
});

describe("validateNodePort", () => {
  it("accepts node:port", () => {
    expect(validateNodePort("pc-2:5900")).toEqual({ ok: true, node: "pc-2", port: 5900 });
    expect(validateNodePort("  pc-3:8080 ")).toEqual({ ok: true, node: "pc-3", port: 8080 });
    expect(validateNodePort("100.64.0.2:1")).toEqual({ ok: true, node: "100.64.0.2", port: 1 });
    expect(validateNodePort("line-pc.tail1234.ts.net:65535")).toEqual({ ok: true, node: "line-pc.tail1234.ts.net", port: 65535 });
  });
  it("refuses a bad node and says node", () => {
    for (const t of [":5900", "pc 2:5900", "pc_2:5900", "pc-2/x:80", "http://pc-2:80", "a;b:80", "a@b:80", `${"a".repeat(254)}:80`]) {
      const r = validateNodePort(t);
      expect(r.ok, JSON.stringify(t)).toBe(false);
      if (!r.ok) expect(r.error, JSON.stringify(t)).toMatch(/node/i);
    }
  });
  it("refuses a bad port and says port", () => {
    for (const t of ["pc-2", "pc-2:", "pc-2:0", "pc-2:65536", "pc-2:abc", "pc-2:80x", "pc-2:-1", "pc-2:5.5", "pc-2:08 0", "pc-2:80:80"]) {
      const r = validateNodePort(t);
      expect(r.ok, JSON.stringify(t)).toBe(false);
      if (!r.ok) expect(r.error, JSON.stringify(t)).toMatch(/port/i);
    }
  });
  it("refuses empty input", () => {
    for (const t of ["", "   "]) expect(validateNodePort(t).ok).toBe(false);
  });
});

describe("portKind and connectionFor (the PortConnection)", () => {
  it("5900–5903 are vnc, the others web, and Settings' VNC ports count as vnc", () => {
    for (const p of [5900, 5901, 5902, 5903]) expect(portKind(p), String(p)).toBe("vnc");
    for (const p of [80, 443, 3000, 5173, 8080, 8088, 5904, 5899]) expect(portKind(p), String(p)).toBe("web");
    expect(portKind(5950, [5950])).toBe("vnc");
    expect(portKind(5950, [5951])).toBe("web");
  });
  it("builds the target", () => {
    expect(connectionFor("pc-2", 5900)).toEqual({ node: "pc-2", port: 5900, kind: "vnc", target: "pc-2:5900" });
    expect(connectionFor("pc-2", 8080)).toEqual({ node: "pc-2", port: 8080, kind: "web", target: "http://pc-2:8080" });
    expect(connectionFor("pc-3", 80)).toEqual({ node: "pc-3", port: 80, kind: "web", target: "http://pc-3" });
    expect(connectionFor("pc-3", 443)).toEqual({ node: "pc-3", port: 443, kind: "web", target: "https://pc-3" });
    expect(connectionFor("pc-1", 5950, [5950])).toEqual({ node: "pc-1", port: 5950, kind: "vnc", target: "pc-1:5950" });
  });
});

describe("saved ports per node", () => {
  it("parses node:port tokens, merging a node's ports in order without duplicates", () => {
    expect(parseSavedPorts("pc-2:5900")).toEqual({ "pc-2": [5900] });
    expect(parseSavedPorts("pc-2:5900, pc-3:80 pc-2:8080,,pc-2:5900")).toEqual({ "pc-2": [5900, 8080], "pc-3": [80] });
    expect(parseSavedPorts("")).toEqual({});
    expect(parseSavedPorts(" , ")).toEqual({});
  });
  it("refuses a token that is not node:port", () => {
    for (const t of ["pc-2", "pc-2:0", "pc-2:70000", "pc-2:abc", ":80", "pc-2:80;pc-3:80", "pc-2:80-90", "a b:80 c"]) expect(parseSavedPorts(t), t).toBeNull();
  });
  it("formats back so that parse(format(x)) is x", () => {
    const saved = { "pc-2": [5900, 8080], "pc-3": [80] };
    expect(formatSavedPorts(saved)).toBe("pc-2:5900, pc-2:8080, pc-3:80");
    expect(parseSavedPorts(formatSavedPorts(saved))).toEqual(saved);
    expect(formatSavedPorts({})).toBe("");
  });
});
