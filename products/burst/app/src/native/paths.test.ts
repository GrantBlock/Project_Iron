// SPDX-License-Identifier: AGPL-3.0-only
import path from "node:path";
import { describe, expect, it } from "vitest";
import { distFileFor, fileUrlInside, isInside } from "./paths";

const W = path.win32;
const P = path.posix;
const WROOT = "C:\\Users\\a\\AppData\\Local\\Programs\\Burst\\resources\\app.asar\\dist";
const PROOT = "/opt/Burst/resources/app.asar/dist";

describe("isInside (win32)", () => {
  it("accepts files inside, case-insensitively", () => {
    expect(isInside(WROOT, `${WROOT}\\index.html`, W)).toBe(true);
    expect(isInside(WROOT, "c:\\users\\A\\appdata\\local\\programs\\burst\\resources\\app.asar\\DIST\\assets\\x.js", W)).toBe(true);
    expect(isInside(WROOT, "C:/Users/a/AppData/Local/Programs/Burst/resources/app.asar/dist/a.css", W)).toBe(true);
  });
  it("rejects the root itself, outside, .., a sibling prefix, other drives and UNC", () => {
    expect(isInside(WROOT, WROOT, W)).toBe(false);
    expect(isInside(WROOT, "C:\\Windows\\win.ini", W)).toBe(false);
    expect(isInside(WROOT, `${WROOT}\\..\\main.js`, W)).toBe(false);
    expect(isInside(WROOT, `${WROOT}\\assets\\..\\..\\x`, W)).toBe(false);
    expect(isInside(WROOT, `${WROOT}-evil\\x`, W)).toBe(false);
    expect(isInside(WROOT, "D:\\Users\\a\\AppData\\Local\\Programs\\Burst\\resources\\app.asar\\dist\\x", W)).toBe(false);
    expect(isInside(WROOT, "\\\\server\\share\\dist\\x", W)).toBe(false);
  });
  it("accepts a file inside a UNC root", () => {
    expect(isInside("\\\\server\\share\\Burst\\dist", "\\\\SERVER\\share\\burst\\dist\\index.html", W)).toBe(true);
    expect(isInside("\\\\server\\share\\Burst\\dist", "\\\\other\\share\\Burst\\dist\\index.html", W)).toBe(false);
  });
});

describe("isInside (posix)", () => {
  it("accepts files inside, case-sensitively", () => {
    expect(isInside(PROOT, `${PROOT}/index.html`, P)).toBe(true);
    expect(isInside(PROOT, `${PROOT}/assets/x.js`, P)).toBe(true);
    expect(isInside(PROOT, "/opt/burst/resources/app.asar/dist/index.html", P)).toBe(false);
  });
  it("rejects the root, outside, .. and a sibling prefix", () => {
    expect(isInside(PROOT, PROOT, P)).toBe(false);
    expect(isInside(PROOT, "/etc/passwd", P)).toBe(false);
    expect(isInside(PROOT, `${PROOT}/../main.js`, P)).toBe(false);
    expect(isInside(PROOT, `${PROOT}-evil/x`, P)).toBe(false);
  });
  it("keeps a file whose name starts with .. inside", () => {
    expect(isInside(PROOT, `${PROOT}/..x`, P)).toBe(true);
  });
});

describe("fileUrlInside", () => {
  it("win32: the drive-letter URL that pathToFileURL makes is inside (review r1 must-fix)", () => {
    expect(fileUrlInside("file:///C:/Users/a/AppData/Local/Programs/Burst/resources/app.asar/dist/index.html", WROOT, W)).toBe(true);
    expect(fileUrlInside("file:///c:/users/a/appdata/local/programs/burst/resources/app.asar/dist/assets/x%20y.js", WROOT, W)).toBe(true);
  });
  it("win32: rejects outside, .., other drive and UNC", () => {
    expect(fileUrlInside("file:///C:/Windows/win.ini", WROOT, W)).toBe(false);
    expect(fileUrlInside("file:///C:/Users/a/AppData/Local/Programs/Burst/resources/app.asar/dist/%2e%2e/main.js", WROOT, W)).toBe(false);
    expect(fileUrlInside("file:///D:/Users/a/AppData/Local/Programs/Burst/resources/app.asar/dist/index.html", WROOT, W)).toBe(false);
    expect(fileUrlInside("file://server/share/dist/index.html", WROOT, W)).toBe(false);
  });
  it("posix: inside, outside, .., a host and a non-file URL", () => {
    expect(fileUrlInside(`file://${PROOT}/index.html`, PROOT, P)).toBe(true);
    expect(fileUrlInside("file:///etc/passwd", PROOT, P)).toBe(false);
    expect(fileUrlInside(`file://${PROOT}/%2e%2e/main.js`, PROOT, P)).toBe(false);
    expect(fileUrlInside(`file://server${PROOT}/index.html`, PROOT, P)).toBe(false);
    expect(fileUrlInside(`https://example.com${PROOT}/index.html`, PROOT, P)).toBe(false);
    expect(fileUrlInside("not a url", PROOT, P)).toBe(false);
  });
});

describe("distFileFor", () => {
  it("maps / to index.html and paths into the root", () => {
    expect(distFileFor("burst://app/", PROOT, P)).toBe(`${PROOT}/index.html`);
    expect(distFileFor("burst://app/assets/x.js", PROOT, P)).toBe(`${PROOT}/assets/x.js`);
    expect(distFileFor("burst://app/", WROOT, W)).toBe(`${WROOT}\\index.html`);
    expect(distFileFor("burst://app/assets/x.js", WROOT, W)).toBe(`${WROOT}\\assets\\x.js`);
  });
  it("rejects encoded .., absolute and other-drive paths", () => {
    // The URL parser already folds a leading %2e%2e segment at the root, so it stays inside.
    expect(distFileFor("burst://app/%2e%2e/main.js", PROOT, P)).toBe(`${PROOT}/main.js`);
    expect(distFileFor("burst://app/assets/%2e%2e%2f%2e%2e%2fmain.js", PROOT, P)).toBeNull();
    expect(distFileFor("burst://app/..%5cmain.js", WROOT, W)).toBeNull();
    expect(distFileFor("burst://app/D:/x.js", WROOT, W)).toBeNull();
    expect(distFileFor("burst://app/%5c%5cserver%5cshare%5cx", WROOT, W)).toBeNull();
    expect(distFileFor("%%%", PROOT, P)).toBeNull();
  });
});
