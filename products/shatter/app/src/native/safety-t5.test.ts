// @vitest-environment node
// T5 acceptance (Lydia, written before the code): the safety filter grows for clipboard capture (improvement 9, R2).
// T4's contract (`safety.test.ts`) still holds unchanged; T5 adds two kinds of secret-looking value.
//
// What the app must provide (extends `src/native/safety.ts`, still no Node or Electron imports):
//   classify(text) also flags
//     "api-token"     a JSON Web Token: three base64url parts joined by ".", the first starting "eyJ" (a JSON header),
//                     each part 10+ characters
//     "high-entropy"  a long random-looking token: 32+ characters of [A-Za-z0-9+/=_-] with no spaces that mixes upper
//                     case, lower case and digits and looks random (A: the exact entropy threshold is the Coder's; the
//                     cases below are the contract)
//   Not flagged: hex hashes (git SHAs, sha256), UUIDs, URLs and file paths made of words, long identifiers without
//   digits, ordinary prose and Markdown.
//   reasons still lists every kind found, once each; masked still never holds the secret's characters.
//
// Secret-looking strings are built at run time here, so the public repository never holds one.
import { describe, expect, it } from "vitest";
import { classify } from "./safety";

const rnd = (n: number, alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789") =>
  Array.from({ length: n }, (_, i) => alphabet[(i * 7 + 3) % alphabet.length]).join("");
const b64url = (s: string) => Buffer.from(s).toString("base64url");
const jwt = [b64url('{"alg":"HS256","typ":"JWT"}'), b64url('{"sub":"pc-2","iat":1765440000,"scope":"all"}'), rnd(43, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")].join(".");
const randomToken = rnd(44);

describe("T5 safety filter: more secret-looking values", () => {
  it("flags and masks a JSON Web Token as api-token", () => {
    expect(jwt.startsWith("eyJ")).toBe(true);
    const r = classify(`Authorization header:\n\nBearer ${jwt}\n\nexpires tomorrow.`);
    expect(r.flagged).toBe(true);
    expect(r.reasons).toContain("api-token");
    for (const part of jwt.split(".")) expect(r.masked).not.toContain(part);
    expect(r.masked).toContain("expires tomorrow.");
  });

  it("flags and masks a long random-looking token as high-entropy", () => {
    for (const text of [randomToken, `token ${randomToken} end`, `- client secret: \`${randomToken}\``]) {
      const r = classify(text);
      expect(r.flagged, text).toBe(true);
      expect(r.reasons, text).toEqual(["high-entropy"]);
      expect(r.masked).not.toContain(randomToken);
      expect(r.masked).not.toContain(randomToken.slice(8, 24));
    }
    expect(classify(`token ${randomToken} end`).masked).toMatch(/^token .* end$/);
  });

  it("leaves hashes, UUIDs, URLs, paths and long identifiers alone", () => {
    for (const text of [
      "Commit 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08 fixed the fillet.",
      "git checkout 2d8789a4f1c0b6e3d9a7c5e1f3b2a4d6c8e0f1a3",
      "Session id 3f2b8c1e-9d4a-4e7b-8c2d-1a5f6e7d8c9b is in front.",
      "See https://example.com/docs/getting-started/installation-guide/windows-desktop for the steps.",
      "C:\\Users\\Example\\Documents\\Projects\\BracketRedesign\\drawings\\final-revision.dxf",
      "createClipboardCaptureWithInjectedTimersAndForegroundAdapters is the factory.",
      "# Reply\n\nThe bracket needs a 3 mm fillet on every inside corner, and the hole spacing stays at 25 mm.",
    ]) {
      expect(classify(text), text).toEqual({ flagged: false, reasons: [], masked: text });
    }
  });

  it("names each kind once when several are present", () => {
    const r = classify(`${jwt}\n${randomToken}\n${"gh" + "p_" + rnd(36)}`);
    expect(r.flagged).toBe(true);
    expect([...r.reasons].sort()).toEqual(["api-token", "high-entropy"]);
  });
});
