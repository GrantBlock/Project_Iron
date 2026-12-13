// SPDX-License-Identifier: AGPL-3.0-only
// T9 (Lydia, written before the code): the clamp and parse rules of the Settings fields. Contract: test/T9-CONTRACT.md section 2.
// The Coder adds src/settings/clamp.ts with exactly these exports.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_ADDRESS,
  HISTORY,
  SIZE_MB,
  clampHistory,
  clampSizeMb,
  mbToBytes,
  parseAgentAddress,
  parseHistory,
  parseProcessName,
  parseSizeMb,
} from "./clamp";

describe("constants", () => {
  it("history 5 to 15 default 10; size 50 to 250 MB default 250; agent 127.0.0.1:3800", () => {
    expect(HISTORY).toEqual({ min: 5, max: 15, default: 10 });
    expect(SIZE_MB).toEqual({ min: 50, max: 250, default: 250 });
    expect(DEFAULT_AGENT_ADDRESS).toBe("127.0.0.1:3800");
  });
  it("mbToBytes: 1 MB is 1 048 576 bytes", () => {
    expect(mbToBytes(50)).toBe(52_428_800);
    expect(mbToBytes(250)).toBe(262_144_000);
  });
});

describe("clampHistory (a number)", () => {
  it.each([
    [4, 5],
    [5, 5],
    [10, 10],
    [15, 15],
    [16, 15],
    [0, 5],
    [-3, 5],
    [1000, 15],
    [7.4, 7],
    [7.6, 8],
    [4.4, 5],
    [15.4, 15],
  ])("%s -> %s", (n, want) => expect(clampHistory(n)).toBe(want));
  it("NaN and infinities fall back to the default / the ends", () => {
    expect(clampHistory(Number.NaN)).toBe(10);
    expect(clampHistory(Number.POSITIVE_INFINITY)).toBe(10);
    expect(clampHistory(Number.NEGATIVE_INFINITY)).toBe(10);
  });
});

describe("parseHistory (typed text)", () => {
  it.each([
    ["4", 5],
    ["16", 15],
    ["5", 5],
    ["15", 15],
    ["10", 10],
    [" 12 ", 12],
    ["+9", 9],
    ["7.6", 8],
    ["-3", 5],
    ["0", 5],
    ["007", 7],
  ])("%j -> %s", (text, want) => expect(parseHistory(text)).toBe(want));
  it.each(["", "   ", "abc", "1e2", "NaN", "Infinity", "5 clips", "0x10", "1,5", "--5", "5.", ".5", "٥"])("%j is refused (null)", (text) => expect(parseHistory(text)).toBeNull());
});

describe("clampSizeMb / parseSizeMb", () => {
  it.each([
    [49, 50],
    [50, 50],
    [100, 100],
    [250, 250],
    [251, 250],
    [0, 50],
    [99999, 250],
    [120.5, 121],
  ])("clamp %s -> %s", (n, want) => expect(clampSizeMb(n)).toBe(want));
  it("NaN falls back to the default 250", () => expect(clampSizeMb(Number.NaN)).toBe(250));
  it.each([
    ["49", 50],
    ["251", 250],
    ["100", 100],
    [" 250 ", 250],
  ])("parse %j -> %s", (t, want) => expect(parseSizeMb(t)).toBe(want));
  it.each(["", "big", "1e2", "100MB", "NaN"])("parse %j is refused", (t) => expect(parseSizeMb(t)).toBeNull());
});

describe("parseAgentAddress", () => {
  it.each([
    ["127.0.0.1:3800", "127.0.0.1", 3800],
    [" 127.0.0.1:3801 ", "127.0.0.1", 3801],
    ["localhost:3801", "localhost", 3801],
    ["LOCALHOST:8080", "localhost", 8080],
    ["127.0.0.1:1", "127.0.0.1", 1],
    ["127.0.0.1:65535", "127.0.0.1", 65535],
    ["127.0.0.1:03800", "127.0.0.1", 3800],
  ])("%j is accepted", (text, host, port) => {
    const r = parseAgentAddress(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.host).toBe(host);
    expect(r.port).toBe(port);
    expect(r.address).toBe(`${host}:${port}`);
    expect(r.url).toBe(`http://${host}:${port}`);
  });

  it.each([
    "192.168.1.5:3800",
    "example.com:3800",
    "0.0.0.0:3800",
    "127.0.0.2:3800",
    "127.0.0.1.evil.test:3800",
    "127.0.0.1@evil.test:3800",
    "evil.test@127.0.0.1:3800",
    "[::1]:3800",
    "127.0.0.1",
    "127.0.0.1:",
    ":3800",
    "127.0.0.1:0",
    "127.0.0.1:65536",
    "127.0.0.1:99999",
    "127.0.0.1:38x0",
    "127.0.0.1:-1",
    "127.0.0.1:3800/path",
    "127.0.0.1:3800?x=1",
    "http://127.0.0.1:3800",
    "127.0.0.1 :3800",
    "127.0.0.1:38 00",
    "",
    "   ",
    "localhost",
  ])("%j is refused with a message", (text) => {
    const r = parseAgentAddress(text);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(typeof r.message).toBe("string");
    expect(r.message.length).toBeGreaterThan(5);
  });

  it("the message names the reason: loopback for a foreign host, the port range for a bad port", () => {
    const host = parseAgentAddress("192.168.1.5:3800");
    const port = parseAgentAddress("127.0.0.1:70000");
    expect(!host.ok && /loopback/i.test(host.message)).toBe(true);
    expect(!port.ok && /1 to 65535/.test(port.message)).toBe(true);
  });
});

describe("parseProcessName", () => {
  it("accepts a plain name, trimmed, stored as typed", () => {
    expect(parseProcessName("  T9-Synthetic-Tool.exe ", [])).toEqual({ ok: true, name: "T9-Synthetic-Tool.exe" });
    expect(parseProcessName("tool", ["other.exe"])).toEqual({ ok: true, name: "tool" });
    expect(parseProcessName("a".repeat(128), [])).toEqual({ ok: true, name: "a".repeat(128) });
  });
  it.each(["", "   ", "a/b.exe", "c:\\x.exe", "x\\y.exe", "a\u0000b.exe", "a\nb.exe", "a".repeat(129)])("%j is refused", (t) => {
    const r = parseProcessName(t, []);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message.length).toBeGreaterThan(5);
  });
  it("a name already in the list is refused, case-insensitively", () => {
    for (const t of ["keepassxc.exe", "KeePassXC.EXE", " keepassxc.exe "]) {
      const r = parseProcessName(t, ["KeePassXC.exe", "other.exe"]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/already/i);
    }
  });
});
