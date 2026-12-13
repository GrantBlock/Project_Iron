// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { PROTECTED_REL, displayPath, isProtectedRel, osPath, parseDisplay } from "./pcpaths";

// T4 (Lydia, written before the code): this PC's paths. The Agent works with OS paths under a root (`GET /v1/local/roots`), the
// address bar and the hook show `<pc>:/…` with "/" (README "Prototype layout", prototype `grantsboxx:/Documents`).
// Contract: test/T4-CONTRACT.md section 2.

describe("displayPath(pc, root, osPath)", () => {
  it("shows the path under a POSIX root as <pc>:/…", () => {
    expect(displayPath("pc-1", "/tmp/jolt-root", "/tmp/jolt-root")).toBe("pc-1:/");
    expect(displayPath("pc-1", "/tmp/jolt-root", "/tmp/jolt-root/Documents")).toBe("pc-1:/Documents");
    expect(displayPath("pc-1", "/tmp/jolt-root/", "/tmp/jolt-root/Documents/a b.md")).toBe("pc-1:/Documents/a b.md");
  });

  it("shows a Windows path with / (the drive letter and the case of the root do not matter)", () => {
    expect(displayPath("pc-1", "C:\\Users\\sample", "C:\\Users\\sample")).toBe("pc-1:/");
    expect(displayPath("pc-1", "C:\\Users\\sample", "C:\\Users\\sample\\Documents\\Notes")).toBe("pc-1:/Documents/Notes");
    expect(displayPath("pc-1", "C:\\Users\\sample", "c:\\users\\SAMPLE\\Documents")).toBe("pc-1:/Documents");
  });

  it("is null outside the root, and for a sibling that only starts with the root's name", () => {
    expect(displayPath("pc-1", "/tmp/jolt-root", "/tmp/other")).toBeNull();
    expect(displayPath("pc-1", "/tmp/jolt-root", "/tmp/jolt-root2/x")).toBeNull();
    expect(displayPath("pc-1", "C:\\Users\\sample", "D:\\Users\\sample\\x")).toBeNull();
  });
});

describe("osPath(root, rel)", () => {
  it("joins with the root's own separator", () => {
    expect(osPath("/tmp/jolt-root", "/Documents/a.md")).toBe("/tmp/jolt-root/Documents/a.md");
    expect(osPath("/tmp/jolt-root/", "/Documents")).toBe("/tmp/jolt-root/Documents");
    expect(osPath("C:\\Users\\sample", "/Documents/a.md")).toBe("C:\\Users\\sample\\Documents\\a.md");
  });

  it("the root itself for / and the empty path", () => {
    expect(osPath("/tmp/jolt-root", "/")).toBe("/tmp/jolt-root");
    expect(osPath("/tmp/jolt-root", "")).toBe("/tmp/jolt-root");
  });

  it("refuses .., NUL and backslashes inside the relative path", () => {
    expect(osPath("/tmp/jolt-root", "/../etc")).toBeNull();
    expect(osPath("/tmp/jolt-root", "/a/../../etc")).toBeNull();
    expect(osPath("/tmp/jolt-root", "/a\0b")).toBeNull();
    expect(osPath("/tmp/jolt-root", "/a\\b")).toBeNull();
  });

  it("round-trips with displayPath", () => {
    for (const root of ["/tmp/jolt-root", "C:\\Users\\sample"]) {
      const os = osPath(root, "/Pictures/Screenshots");
      expect(os).not.toBeNull();
      expect(displayPath("pc-1", root, os!)).toBe("pc-1:/Pictures/Screenshots");
    }
  });
});

describe("parseDisplay", () => {
  it("splits <device>:/path", () => {
    expect(parseDisplay("pc-1:/")).toEqual({ device: "pc-1", path: "/" });
    expect(parseDisplay("pc-2:/Documents/Reports")).toEqual({ device: "pc-2", path: "/Documents/Reports" });
  });

  it("is null for a Shared path, a bare path and anything else", () => {
    expect(parseDisplay("netting://shared/")).toBeNull();
    expect(parseDisplay("netting://shared/a")).toBeNull();
    expect(parseDisplay("/Documents")).toBeNull();
    expect(parseDisplay("pc-1:")).toBeNull();
    expect(parseDisplay("")).toBeNull();
  });
});

describe("isProtectedRel (Jolt filters the protected folders again, A)", () => {
  it("lists the three protected folders of SPEC Security, relative to the root", () => {
    expect([...PROTECTED_REL]).toEqual([".ssh", "AppData/Roaming/Microsoft/Credentials", "AppData/Local/Netting Agent"]);
  });

  it("is true for a protected folder and everything below it, ignoring case", () => {
    expect(isProtectedRel("/.ssh")).toBe(true);
    expect(isProtectedRel("/.ssh/id_rsa")).toBe(true);
    expect(isProtectedRel("/.SSH")).toBe(true);
    expect(isProtectedRel("/AppData/Roaming/Microsoft/Credentials")).toBe(true);
    expect(isProtectedRel("/appdata/roaming/microsoft/credentials/x.bin")).toBe(true);
    expect(isProtectedRel("/AppData/Local/Netting Agent/data.db")).toBe(true);
  });

  it("is false for their parents and look-alikes", () => {
    expect(isProtectedRel("/")).toBe(false);
    expect(isProtectedRel("/AppData")).toBe(false);
    expect(isProtectedRel("/AppData/Roaming/Microsoft")).toBe(false);
    expect(isProtectedRel("/AppData/Local")).toBe(false);
    expect(isProtectedRel("/.ssh-notes")).toBe(false);
    expect(isProtectedRel("/Documents/.ssh")).toBe(false);
    expect(isProtectedRel("/AppData/Roaming/Microsoft/Credentials2")).toBe(false);
  });
});
