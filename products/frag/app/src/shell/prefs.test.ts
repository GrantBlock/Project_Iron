import { afterEach, describe, expect, it, vi } from "vitest";
import { applyTheme, defaultPrefs, loadPrefs, readSettings, resolveTheme, savePref, validPort } from "./prefs";

const fake = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

/** A computer that asks for light or dark (jsdom has no matchMedia). */
const computer = (dark: boolean) =>
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("dark") ? dark : !dark, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
afterEach(() => vi.unstubAllGlobals());

describe("shell prefs", () => {
  it("nothing stored, or no storage at all: the defaults (Aura Lichen, Frag host on port 3700)", () => {
    expect(loadPrefs(fake())).toEqual(defaultPrefs);
    expect(loadPrefs(null)).toEqual(defaultPrefs);
    expect(defaultPrefs).toEqual({ theme: "aura", aura: "lichen", settings: { mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "", retentionDays: 7 } });
  });

  it("each choice is remembered under the frag.* keys and read back", () => {
    const s = fake();
    savePref("theme", "dark", s);
    savePref("aura", "cobalt", s);
    savePref("settings", { mode: "connected", port: 3611, host: "[host-pc]", nettingHost: "", claudePath: "", retentionDays: 7 }, s);
    expect([...s.m.keys()].sort()).toEqual(["frag.aura", "frag.settings", "frag.theme"]);
    expect(s.m.get("frag.theme")).toBe("dark");
    expect(loadPrefs(s)).toEqual({ theme: "dark", aura: "cobalt", settings: { mode: "connected", port: 3611, host: "[host-pc]", nettingHost: "", claudePath: "", retentionDays: 7 } });
  });

  it("values that are not a choice fall back to the default", () => {
    const s = fake({ "frag.theme": "neon", "frag.aura": "mud", "frag.settings": "{not json" });
    expect(loadPrefs(s)).toEqual(defaultPrefs);
    expect(loadPrefs(fake({ "frag.settings": '{"mode":"server","port":70000,"host":5}' })).settings).toEqual(defaultPrefs.settings);
    expect(loadPrefs(fake({ "frag.settings": '{"mode":"connected","port":"3700"}' })).settings).toEqual({ mode: "connected", port: 3700, host: "", nettingHost: "", claudePath: "", retentionDays: 7 });
  });

  it("validPort and readSettings", () => {
    expect([validPort(1), validPort(65535), validPort("3700"), validPort(" 80 ")]).toEqual([1, 65535, 3700, 80]);
    for (const bad of [0, 65536, 3.5, -1, "36a", "", null, undefined, {}]) expect(validPort(bad), String(bad)).toBeNull();
    expect(readSettings(null)).toEqual(defaultPrefs.settings);
    expect(readSettings({ mode: "connected" })).toEqual({ mode: "connected", port: 3700, host: "", nettingHost: "", claudePath: "", retentionDays: 7 });
  });

  it("storage that throws is not an error: the choice still applies this session", () => {
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } };
    expect(loadPrefs(broken)).toEqual(defaultPrefs);
    expect(savePref("theme", "dark", broken)).toBe(false);
    expect(savePref("theme", "dark", null)).toBe(false);
  });

  it("system follows the computer: Paper (the Aura look) or Dark (T52: was Light or Dark)", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("aura");
    expect(resolveTheme("aura", true)).toBe("aura");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("the theme goes on the root element; the Aura ground only with Aura", () => {
    const root = document.createElement("html");
    applyTheme("aura", "moss", root);
    expect(root.dataset).toMatchObject({ appTheme: "aura", auraTheme: "moss" });
    applyTheme("dark", "moss", root);
    expect(root.dataset.appTheme).toBe("dark");
    expect(root.dataset.auraTheme).toBeUndefined();
  });

  it("T52: Paper is the Aura paper ground: applyTheme('aura', 'paper') sets data-app-theme=aura and data-aura-theme=paper", () => {
    const root = document.createElement("html");
    applyTheme("aura", "paper", root);
    expect(root.dataset).toMatchObject({ appTheme: "aura", auraTheme: "paper" });
  });

  it("T52: Match system on a light computer gives the same Paper look; on a dark computer, Dark", () => {
    const root = document.createElement("html");
    computer(false);
    applyTheme("system", "sage", root);
    expect(root.dataset).toMatchObject({ appTheme: "aura", auraTheme: "paper" });
    computer(true);
    applyTheme("system", "sage", root);
    expect(root.dataset.appTheme).toBe("dark");
    expect(root.dataset.auraTheme).toBeUndefined();
  });

  it("T52: Match system on a light computer ignores the remembered Aura ground", () => {
    const root = document.createElement("html");
    computer(false);
    applyTheme("system", "cobalt", root);
    expect(root.dataset).toMatchObject({ appTheme: "aura", auraTheme: "paper" });
  });

  it("T52: Match system never resolves to the old Light", () => {
    expect(resolveTheme("system", false)).not.toBe("light");
    expect(resolveTheme("system", true)).not.toBe("light");
  });

  it("T52: a stored frag.theme = light still works: loaded as light and applied with the old Light styles", () => {
    expect(loadPrefs(fake({ "frag.theme": "light" })).theme).toBe("light");
    const root = document.createElement("html");
    computer(true);
    applyTheme("light", "paper", root);
    expect(root.dataset.appTheme).toBe("light");
    expect(root.dataset.auraTheme).toBeUndefined();
  });
});
