// S14 acceptance (Lydia, written before the code): the device frame's pure parts. Contract: ../../../tickets/S14-CONTRACT.md §1.
import { describe, expect, it } from "vitest";
import { appKey, FRAME_SIZES, FRAMES_KEY, frameFor, frameLayout, loadFrames, saveFrames, setFrame } from "./frames";

const store = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe("S14 appKey", () => {
  it("is the origin plus the first path segment, without a trailing slash", () => {
    expect(appKey("http://localhost:4318/hoard")).toBe("http://localhost:4318/hoard");
    expect(appKey("http://localhost:4318/hoard/")).toBe("http://localhost:4318/hoard");
    expect(appKey("http://localhost:4318/hoard/deep/page.html")).toBe("http://localhost:4318/hoard");
  });
  it("drops query and hash; lowercases the host; drops a default port", () => {
    expect(appKey("http://localhost:4318/hoard/x?a=1#b")).toBe("http://localhost:4318/hoard");
    expect(appKey("HTTP://LocalHost:4318/hoard")).toBe("http://localhost:4318/hoard");
    expect(appKey("https://[host-1]:443/app/")).toBe("https://[host-1]/app");
    expect(appKey("http://[host-1]:80/app")).toBe("http://[host-1]/app");
  });
  it("an app at the root is its origin; another first segment or another port is another app", () => {
    expect(appKey("http://localhost:4318/")).toBe("http://localhost:4318");
    expect(appKey("http://localhost:4318")).toBe("http://localhost:4318");
    expect(appKey("http://localhost:4318/collide/")).not.toBe(appKey("http://localhost:4318/hoard/"));
    expect(appKey("http://localhost:4402/hoard/")).not.toBe(appKey("http://localhost:4318/hoard/"));
  });
  it("is null for anything that is not an http(s) URL", () => {
    for (const bad of ["", "not a url", "pc-2:5900", "ftp://host/x", "javascript:alert(1)", "/hoard/"]) expect(appKey(bad), bad).toBeNull();
  });
});

describe("S14 frames store", () => {
  it("the key and the device sizes are the approved ones", () => {
    expect(FRAMES_KEY).toBe("shatter.frames");
    expect(FRAME_SIZES).toEqual({ phone: { width: 412, height: 915 }, tablet: { width: 834, height: 1194 } });
  });
  it("nothing stored: {} and every app is Fit", () => {
    const f = loadFrames(store());
    expect(f).toEqual({});
    expect(frameFor(f, "http://localhost:4318/hoard")).toBe("fit");
    expect(frameFor(f, null)).toBe("fit");
  });
  it("saves under shatter.frames and reads back", () => {
    const s = store();
    let f = setFrame({}, "http://localhost:4318/hoard", "phone");
    f = setFrame(f, "http://localhost:4318/collide", "tablet");
    saveFrames(f, s);
    expect(JSON.parse(s.m.get("shatter.frames")!)).toEqual({ "http://localhost:4318/hoard": "phone", "http://localhost:4318/collide": "tablet" });
    const back = loadFrames(s);
    expect(frameFor(back, "http://localhost:4318/hoard")).toBe("phone");
    expect(frameFor(back, "http://localhost:4318/collide")).toBe("tablet");
    expect(frameFor(back, "http://localhost:4318/other")).toBe("fit");
  });
  it("setFrame returns a new object and never changes its argument", () => {
    const a = { "http://x.test/a": "phone" as const };
    const b = setFrame(a, "http://x.test/a", "tablet");
    expect(a).toEqual({ "http://x.test/a": "phone" });
    expect(b).not.toBe(a);
    expect(frameFor(b, "http://x.test/a")).toBe("tablet");
  });
  it("bad JSON, a non-object or a throwing storage gives {}", () => {
    expect(loadFrames(store({ "shatter.frames": "{not json" }))).toEqual({});
    for (const v of ["[]", '"phone"', "null", "42", "true"]) expect(loadFrames(store({ "shatter.frames": v })), v).toEqual({});
    expect(loadFrames({ getItem: () => { throw new Error("blocked"); } })).toEqual({});
  });
  it("an entry with an unknown frame is dropped, the others are kept", () => {
    const f = loadFrames(store({ "shatter.frames": JSON.stringify({ "http://x.test/a": "phone", "http://x.test/b": "watch", "http://x.test/c": 3, "http://x.test/d": "fit" }) }));
    expect(frameFor(f, "http://x.test/a")).toBe("phone");
    expect(frameFor(f, "http://x.test/b")).toBe("fit");
    expect(frameFor(f, "http://x.test/c")).toBe("fit");
    expect(Object.keys(f)).not.toContain("http://x.test/b");
    expect(Object.keys(f)).not.toContain("http://x.test/c");
  });
  it("saveFrames never throws when the storage does", () => {
    expect(() => saveFrames({ "http://x.test/a": "phone" }, { setItem: () => { throw new Error("full"); } })).not.toThrow();
  });
});

describe("S14 frameLayout (scale math)", () => {
  it("Fit has no layout: the view fills the area as today", () => {
    expect(frameLayout({ width: 1000, height: 700 }, "fit")).toBeNull();
  });
  it("a big area shows the device at 1:1, centred, never upscaled", () => {
    const l = frameLayout({ width: 2000, height: 1600 }, "phone")!;
    expect(l).toEqual({ width: 412, height: 915, scale: 1, left: (2000 - 412) / 2, top: (1600 - 915) / 2 });
    const t = frameLayout({ width: 3000, height: 2000 }, "tablet")!;
    expect(t.scale).toBe(1);
    expect([t.width, t.height]).toEqual([834, 1194]);
  });
  it("a small area scales the whole frame down to fit inside it (the page keeps the device width)", () => {
    for (const area of [{ width: 1000, height: 700 }, { width: 300, height: 900 }, { width: 390, height: 500 }, { width: 800, height: 400 }]) {
      for (const frame of ["phone", "tablet"] as const) {
        const l = frameLayout(area, frame)!;
        const d = FRAME_SIZES[frame];
        expect([l.width, l.height], `${frame} ${area.width}x${area.height}`).toEqual([d.width, d.height]);
        expect(l.scale).toBeGreaterThan(0);
        expect(l.scale).toBeLessThanOrEqual(1);
        expect(l.width * l.scale).toBeLessThanOrEqual(area.width + 1e-6);
        expect(l.height * l.scale).toBeLessThanOrEqual(area.height + 1e-6);
        // as large as it can be: one side touches the area
        const touches = Math.abs(l.width * l.scale - area.width) < 1e-6 || Math.abs(l.height * l.scale - area.height) < 1e-6 || l.scale === 1;
        expect(touches).toBe(true);
        expect(l.left).toBeCloseTo((area.width - l.width * l.scale) / 2, 6);
        expect(l.top).toBeCloseTo((area.height - l.height * l.scale) / 2, 6);
        expect(l.left).toBeGreaterThanOrEqual(-1e-6);
        expect(l.top).toBeGreaterThanOrEqual(-1e-6);
      }
    }
  });
  it("the height decides when the area is wide and short, the width when it is narrow and tall", () => {
    expect(frameLayout({ width: 2000, height: 457.5 }, "phone")!.scale).toBeCloseTo(0.5, 6);
    expect(frameLayout({ width: 206, height: 5000 }, "phone")!.scale).toBeCloseTo(0.5, 6);
  });
  it("an empty area gives scale 0 and no NaN", () => {
    for (const area of [{ width: 0, height: 0 }, { width: 500, height: 0 }, { width: 0, height: 500 }]) {
      const l = frameLayout(area, "tablet")!;
      expect(l.scale).toBe(0);
      for (const v of [l.width, l.height, l.scale, l.left, l.top]) expect(Number.isFinite(v)).toBe(true);
    }
  });
});
