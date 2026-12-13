// @vitest-environment node
// T2 acceptance (Lydia, written before the code): the access password of the Shatter host, kept as a salted hash.
//
// What the app must provide — module `src/native/host/access.ts`:
//   hashPassword(password: string, crypto: typeof import("node:crypto")): string
//     a salted hash (a new random salt each call) as one string, never containing the password; throws for "".
//   verifyPassword(password: string, stored: string, crypto: typeof import("node:crypto")): boolean
//     true only for the password that made `stored`; false (never throws) for any other string or a malformed `stored`.
// The hash is what the host keeps in the user-data folder (%APPDATA%/Shatter/); Shatter files never hold it.
import * as crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./access";

describe("access password", () => {
  it("is stored as a salted hash and verified", () => {
    const a = hashPassword("correct horse", crypto);
    const b = hashPassword("correct horse", crypto);
    expect(typeof a).toBe("string");
    expect(a).not.toContain("correct horse");
    expect(a).not.toBe(b);
    expect(verifyPassword("correct horse", a, crypto)).toBe(true);
    expect(verifyPassword("correct horse", b, crypto)).toBe(true);
    for (const wrong of ["", "correct", "correct horse ", "Correct horse"]) expect(verifyPassword(wrong, a, crypto), wrong).toBe(false);
    for (const broken of ["", "nonsense", "a:b:c"]) expect(verifyPassword("correct horse", broken, crypto), broken).toBe(false);
    expect(() => hashPassword("", crypto)).toThrow();
  });
});
