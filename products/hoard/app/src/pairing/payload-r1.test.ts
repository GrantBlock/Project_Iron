// Coder's regression tests for review r1 must-fix 3 (Hrongar): hostile or malformed origins in the pairing payload.
import { describe, expect, it } from "vitest";
import { parsePairPayload } from "./payload";

const P = "hoard-pair:v1:";

describe("pairing payload origin (review r1)", () => {
  it("accepts https hosts, the placeholder host, and http only on localhost / 127.0.0.1", () => {
    for (const origin of ["https://netting.example.test", "https://netting.example.test:8443", "https://[netting-host]", "https://[::1]:8443", "http://localhost:4318", "http://127.0.0.1:4318"]) {
      expect(parsePairPayload(`${P}${origin}:CODE-1`), origin).toEqual({ origin, code: "CODE-1" });
    }
  });

  it("refuses hostile or malformed origins", () => {
    for (const origin of [
      "javascript:alert(1)//x",
      "data:text/html,x",
      "http://netting.example.test",
      "http://evil.test:4318",
      "http://localhost.evil.test",
      "https://user@netting.example.test",
      "https://user:pw@netting.example.test",
      "https://a\\b",
      "https://netting.example.test/",
      "https://netting.example.test/hoard",
      "https://netting.example.test?x=1",
      "https://netting.example.test#x",
      "HTTPS://netting.example.test",
      "https://Netting.Example.test",
      "https://netting example.test",
      "file:///etc",
      "ws://netting.example.test",
      "https://",
    ]) {
      expect(parsePairPayload(`${P}${origin}:CODE-1`), origin).toBeNull();
    }
  });

  it("refuses odd codes", () => {
    for (const code of ["", "a b", "x/y", "<script>"]) expect(parsePairPayload(`${P}https://netting.example.test:${code}`), code).toBeNull();
  });
});
