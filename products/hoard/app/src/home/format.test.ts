import { describe, expect, it } from "vitest";
import { asOfTime, chipState, diskSize, extOf, lastSeenText, whenText } from "./format";

describe("H4 format helpers", () => {
  it("chipState: online gold, relayed amber, offline grey; cached is always offline", () => {
    expect(chipState({ online: true, path: "direct" }, false)).toBe("online");
    expect(chipState({ online: true, path: "relayed" }, false)).toBe("relayed");
    expect(chipState({ online: false, path: "relayed" }, false)).toBe("offline");
    expect(chipState({ online: true, path: "direct" }, true)).toBe("offline");
  });

  it("diskSize: binary units, one decimal at most", () => {
    expect(diskSize(53_687_091_200)).toBe("50 GB");
    expect(diskSize(412_316_860_416)).toBe("384 GB");
    expect(diskSize(1536)).toBe("1.5 KB");
    expect(diskSize(0)).toBe("0 B");
    expect(diskSize(-5)).toBe("0 B");
  });

  it("asOfTime: hours and minutes on the locale clock", () => {
    expect(asOfTime(new Date(2030, 0, 2, 9, 5).getTime())).toMatch(/\b9:05\b/);
    expect(asOfTime(null)).toMatch(/\d{1,2}:\d{2}/);
  });

  it("whenText: the time today, a date on other days, the year in other years", () => {
    const now = new Date(2030, 5, 10, 12, 0);
    expect(whenText(new Date(2030, 5, 10, 8, 30).toISOString(), now)).toMatch(/8:30/);
    const earlier = whenText(new Date(2030, 4, 3, 8, 30).toISOString(), now);
    expect(earlier).not.toMatch(/8:30/);
    expect(earlier).toMatch(/3/);
    expect(whenText(new Date(2028, 4, 3).toISOString(), now)).toMatch(/2028/);
    expect(whenText("not a date", now)).toBe("");
  });

  it("lastSeenText: never for null or a bad value", () => {
    expect(lastSeenText(null)).toBe("never");
    expect(lastSeenText("nope")).toBe("never");
    expect(lastSeenText("2030-01-02T09:05:00.000Z")).toMatch(/\d/);
  });

  it("extOf", () => {
    expect(extOf("notes.md")).toBe("MD");
    expect(extOf("photo.JPEG")).toBe("JPEG");
    expect(extOf("README")).toBe("FILE");
  });
});
