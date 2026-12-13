// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { KEY_PATTERNS, keyFileMatches, keyFilePattern } from "./keyfile";

// T4 (Lydia, written before the code): the key-file rule of SPEC "Security" (J8, Grant 2026-12-12): `.env`, `*.pem`, `*.key` and
// `id_*` going to Shared show "This looks like a key or secrets file". Contract: test/T4-CONTRACT.md section 6.
// The pattern ids (what the log carries, never the name) are exactly KEY_PATTERNS: ".env", "*.pem", "*.key", "id_*".
// Decisions (A, recorded in the contract): matching is on the base name only, case-insensitive (Windows); `.env.local` and
// every `.env.<suffix>` count as `.env`; `.envrc` and `env.txt` do not; `id_*` also matches `id_rsa.pub` (SPEC literal, a false
// positive costs one click); `*.key` and `*.pem` need the extension to be the LAST one (`keynote.key.txt` does not match).

describe("KEY_PATTERNS", () => {
  it("are the four patterns of J8, in this order", () => {
    expect([...KEY_PATTERNS]).toEqual([".env", "*.pem", "*.key", "id_*"]);
  });
});

describe("keyFilePattern: names that match", () => {
  const cases: [string, string][] = [
    [".env", ".env"],
    [".env.local", ".env"],
    [".env.production", ".env"],
    ["deploy.pem", "*.pem"],
    ["server.key", "*.key"],
    ["a.b.c.key", "*.key"],
    [".pem", "*.pem"],
    [".key", "*.key"],
    ["id_rsa", "id_*"],
    ["id_ed25519", "id_*"],
    ["id_ecdsa", "id_*"],
    ["id_rsa.pub", "id_*"],
    ["id_anything at all", "id_*"],
  ];
  for (const [name, pattern] of cases) {
    it(`${JSON.stringify(name)} -> ${pattern}`, () => {
      expect(keyFilePattern(name)).toBe(pattern);
    });
  }

  it("ignores case (Windows names)", () => {
    expect(keyFilePattern(".ENV")).toBe(".env");
    expect(keyFilePattern("SERVER.PEM")).toBe("*.pem");
    expect(keyFilePattern("Cert.Key")).toBe("*.key");
    expect(keyFilePattern("ID_RSA")).toBe("id_*");
  });

  it("looks at the base name of a path, with / or \\", () => {
    expect(keyFilePattern("/home/sample/project/.env")).toBe(".env");
    expect(keyFilePattern("C:\\Users\\sample\\keys\\server.key")).toBe("*.key");
    expect(keyFilePattern("netting://shared/Projects/id_rsa")).toBe("id_*");
    // a folder named like a key in the middle of the path does not count
    expect(keyFilePattern("/home/sample/server.key/readme.txt")).toBeNull();
  });
});

describe("keyFilePattern: near misses never match", () => {
  const misses = [
    "environment.txt",
    "env.txt",
    "myenv",
    "dotenv.md",
    ".envrc",
    ".environment",
    "keynote.key.txt",
    "key.txt",
    "key",
    "pem.txt",
    "server.pem.bak",
    "monkey",
    "turkey.txt",
    "idea.txt",
    "id.txt",
    "id",
    "valid_rsa",
    "grid_rsa",
    "notes.md",
    "",
  ];
  for (const name of misses) {
    it(`${JSON.stringify(name)} -> no match`, () => {
      expect(keyFilePattern(name)).toBeNull();
    });
  }
});

describe("keyFileMatches", () => {
  it("lists the matching names with their pattern, in the order given, once each", () => {
    const names = ["notes.md", ".env", "deploy.pem", "a.txt", "id_rsa", "server.key", ".env"];
    expect(keyFileMatches(names)).toEqual([
      { name: ".env", pattern: ".env" },
      { name: "deploy.pem", pattern: "*.pem" },
      { name: "id_rsa", pattern: "id_*" },
      { name: "server.key", pattern: "*.key" },
    ]);
  });

  it("is empty when nothing matches, and never changes its input", () => {
    const names = Object.freeze(["a.txt", "b.md"]) as readonly string[];
    expect(keyFileMatches(names)).toEqual([]);
    expect(names).toEqual(["a.txt", "b.md"]);
    expect(keyFileMatches([])).toEqual([]);
  });
});
