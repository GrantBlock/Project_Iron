import { describe, expect, it } from "vitest";

// H3: the pairing payload `hoard-pair:v1:<server-origin>:<code>` (A). Module: src/pairing/payload.ts, named exports
// parsePairPayload(text) -> { origin, code } | null and formatPairPayload({ origin, code }) -> string.
// The module is imported by a computed path so `tsc` (part of `pnpm build`) stays green before H3 exists.
const path = "../src/pairing/payload";
type Payload = { origin: string; code: string };
const load = async () =>
  (await import(/* @vite-ignore */ path)) as {
    parsePairPayload: (s: string) => Payload | null;
    formatPairPayload: (p: Payload) => string;
  };

describe("H3 pairing payload", () => {
  it("parses origin and code; the origin may contain a port, the code is after the last colon", async () => {
    const { parsePairPayload } = await load();
    expect(parsePairPayload("hoard-pair:v1:http://localhost:4318:PAIR-0001")).toEqual({ origin: "http://localhost:4318", code: "PAIR-0001" });
    expect(parsePairPayload("hoard-pair:v1:https://[netting-host]:K7Q2-M9XD")).toEqual({ origin: "https://[netting-host]", code: "K7Q2-M9XD" });
    expect(parsePairPayload("hoard-pair:v1:https://netting.example.test:8443:abc123")).toEqual({ origin: "https://netting.example.test:8443", code: "abc123" });
  });
  it("trims whitespace and newlines from typed or pasted text", async () => {
    const { parsePairPayload } = await load();
    expect(parsePairPayload("  hoard-pair:v1:http://localhost:4318:PAIR-0001\n")).toEqual({ origin: "http://localhost:4318", code: "PAIR-0001" });
  });
  it("rejects anything else", async () => {
    const { parsePairPayload } = await load();
    for (const bad of [
      "",
      "PAIR-0001",
      "hoard-pair:v2:http://localhost:4318:PAIR-0001",
      "hoard-pair:v1:http://localhost:4318:",
      "hoard-pair:v1::PAIR-0001",
      "hoard-pair:v1:ftp://host:PAIR-0001",
      "hoard-pair:v1:localhost:4318:PAIR-0001",
      "hoard-pair:v1:http://localhost:4318/path:PAIR-0001",
      "other:v1:http://localhost:4318:PAIR-0001",
    ])
      expect(parsePairPayload(bad), JSON.stringify(bad)).toBeNull();
  });
  it("format and parse round-trip", async () => {
    const { parsePairPayload, formatPairPayload } = await load();
    const p = { origin: "http://localhost:4318", code: "PAIR-0001" };
    expect(formatPairPayload(p)).toBe("hoard-pair:v1:http://localhost:4318:PAIR-0001");
    expect(parsePairPayload(formatPairPayload(p))).toEqual(p);
  });
});
