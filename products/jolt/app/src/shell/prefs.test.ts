// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { applyTheme, defaultPrefs, groundInUse, loadPrefs, PREF_KEYS, resolveTheme, savePref } from "./prefs";

const memory = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe("prefs", () => {
  it("defaults to Aura Lichen", () => {
    expect(defaultPrefs).toEqual({ theme: "aura", aura: "lichen" });
    expect(loadPrefs(memory())).toEqual({ theme: "aura", aura: "lichen" });
    expect(loadPrefs(null)).toEqual({ theme: "aura", aura: "lichen" });
  });

  it("reads jolt.theme and jolt.aura and ignores bad values", () => {
    expect(PREF_KEYS).toEqual({ theme: "jolt.theme", aura: "jolt.aura" });
    expect(loadPrefs(memory({ "jolt.theme": "dark", "jolt.aura": "sage" }))).toEqual({ theme: "dark", aura: "sage" });
    expect(loadPrefs(memory({ "jolt.theme": "neon", "jolt.aura": "x" }))).toEqual({ theme: "aura", aura: "lichen" });
    const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(loadPrefs(throwing)).toEqual(defaultPrefs);
    expect(savePref("theme", "light", throwing)).toBe(false);
  });

  it("saves under the jolt keys", () => {
    const s = memory();
    expect(savePref("theme", "light", s)).toBe(true);
    expect(savePref("aura", "moss", s)).toBe(true);
    expect(Object.fromEntries(s.m)).toEqual({ "jolt.theme": "light", "jolt.aura": "moss" });
    expect(savePref("theme", "dark", null)).toBe(false);
  });

  it("resolves system and puts the look on <html>", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("aura");
    expect(groundInUse("system", "lichen", false)).toBe("paper");
    expect(groundInUse("light", "lichen", false)).toBeNull();
    const root = document.createElement("html");
    applyTheme("aura", "lichen", root, false);
    expect([root.dataset.appTheme, root.dataset.auraTheme]).toEqual(["aura", "lichen"]);
    applyTheme("dark", "lichen", root, false);
    expect([root.dataset.appTheme, root.dataset.auraTheme]).toEqual(["dark", undefined]);
  });
});
