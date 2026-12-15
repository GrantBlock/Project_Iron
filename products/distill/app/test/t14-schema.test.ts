// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CLAUDE_ACCOUNT, NETTING_ACCOUNT, SETTINGS_FILE, defaultSettings, parseSettings } from "../src/settings/schema";
import { AURA_GROUNDS } from "../src/shell/prefs";
import { CHANGED, CLAUDE_ACCOUNT as CLAUDE_ACCOUNT_EXPECTED, DEFAULTS, NETTING_ACCOUNT as NETTING_ACCOUNT_EXPECTED, clone } from "./t14-fixtures";

// T14 acceptance (Lydia, before the code): the settings schema, `src/settings/schema.ts`. Contract: test/T14-CONTRACT.md "The schema".
// Settings are per device, zod-checked, strict (no unknown key, no missing key: no backwards compatibility, Grant 2026-12-13), and hold no secret.
const bad = (mutate: (s: Record<string, any>) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const s = clone(DEFAULTS) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  mutate(s);
  return parseSettings(s);
};
const fields = (r: ReturnType<typeof parseSettings>) => (r.ok ? [] : r.errors.map((e) => e.field).sort());

describe("names", () => {
  it("the file and the two credential accounts", () => {
    expect(SETTINGS_FILE).toBe("settings.json");
    expect(CLAUDE_ACCOUNT).toBe(CLAUDE_ACCOUNT_EXPECTED);
    expect(NETTING_ACCOUNT).toBe(NETTING_ACCOUNT_EXPECTED);
  });
});

describe("defaults", () => {
  it("a new device has exactly these settings, and they pass their own schema", () => {
    expect(defaultSettings).toEqual(DEFAULTS);
    const r = parseSettings(clone(defaultSettings));
    expect(r.ok).toBe(true);
    expect(r.ok && r.settings).toEqual(DEFAULTS);
  });

  it("the default scope is Shared (SPEC, Settings) and the default theme is System with the Sage ground (ISSUES 5)", () => {
    expect(defaultSettings.defaultScope).toBe("shared");
    expect(defaultSettings.theme).toEqual({ mode: "system", aura: "sage" });
  });

  it("the changed set used by the e2e tests is itself valid, and differs from the defaults in every single setting", () => {
    const r = parseSettings(clone(CHANGED));
    expect(r.ok).toBe(true);
    const flat = (o: unknown, p = ""): [string, unknown][] => (o && typeof o === "object" ? Object.entries(o).flatMap(([k, v]) => flat(v, p ? `${p}.${k}` : k)) : [[p, o]]);
    const d = new Map(flat(DEFAULTS));
    for (const [k, v] of flat(CHANGED)) if (k !== "version") expect(v, k).not.toEqual(d.get(k));
  });

  it("no setting is called key, token, secret, password or credential: nothing in the file can hold one", () => {
    const names = (o: unknown): string[] => (o && typeof o === "object" ? Object.entries(o).flatMap(([k, v]) => [k, ...names(v)]) : []);
    for (const n of names(defaultSettings)) expect(n).not.toMatch(/key|token|secret|password|credential/i);
  });
});

describe("values", () => {
  it("accepts every allowed value", () => {
    for (const v of ["local", "shared"]) expect(bad((s) => (s.defaultScope = v)).ok, v).toBe(true);
    for (const v of ["narrow", "normal", "wide"]) expect(bad((s) => (s.editor.lineWidth = v)).ok, v).toBe(true);
    for (const v of [12, 15, 24]) expect(bad((s) => (s.editor.fontSize = v)).ok, String(v)).toBe(true);
    for (const v of ["pen", "highlighter", "eraser", "lasso"]) expect(bad((s) => (s.pen.defaultTool = v)).ok, v).toBe(true);
    for (const v of ["system", "light", "dark", "aura"]) expect(bad((s) => (s.theme.mode = v)).ok, v).toBe(true);
    for (const v of AURA_GROUNDS) expect(bad((s) => (s.theme.aura = v)).ok, v).toBe(true);
    for (const v of [true, false]) {
      expect(bad((s) => (s.editor.sourceByDefault = v)).ok).toBe(true);
      expect(bad((s) => (s.editor.spellcheck = v)).ok).toBe(true);
      expect(bad((s) => (s.pen.pressure = v)).ok).toBe(true);
      expect(bad((s) => (s.claudeConnection.enabled = v)).ok).toBe(true);
    }
  });

  it("refuses a value outside its set, and names the field as a dotted path", () => {
    expect(fields(bad((s) => (s.defaultScope = "everywhere")))).toEqual(["defaultScope"]);
    expect(fields(bad((s) => (s.editor.lineWidth = "huge")))).toEqual(["editor.lineWidth"]);
    expect(fields(bad((s) => (s.pen.defaultTool = "brush")))).toEqual(["pen.defaultTool"]);
    expect(fields(bad((s) => (s.theme.mode = "sepia")))).toEqual(["theme.mode"]);
    expect(fields(bad((s) => (s.theme.aura = "neon")))).toEqual(["theme.aura"]);
  });

  it("font size is a whole number from 12 to 24", () => {
    for (const v of [11, 25, 0, -1, 15.5, "15", null, NaN]) expect(fields(bad((s) => (s.editor.fontSize = v))), String(v)).toEqual(["editor.fontSize"]);
  });

  it("the other flags are real booleans, not strings or numbers", () => {
    expect(fields(bad((s) => (s.editor.spellcheck = "true")))).toEqual(["editor.spellcheck"]);
    expect(fields(bad((s) => (s.pen.pressure = 1)))).toEqual(["pen.pressure"]);
    expect(fields(bad((s) => (s.editor.sourceByDefault = null)))).toEqual(["editor.sourceByDefault"]);
  });

  it("several wrong values are all reported, not only the first", () => {
    const r = bad((s) => {
      s.editor.fontSize = 99;
      s.pen.defaultTool = "brush";
      s.theme.mode = "sepia";
    });
    expect(fields(r)).toEqual(["editor.fontSize", "pen.defaultTool", "theme.mode"]);
    expect(!r.ok && r.errors.every((e) => typeof e.message === "string" && e.message.length > 0)).toBe(true);
  });
});

describe("the Netting host address", () => {
  const host = (v: unknown) => bad((s) => (s.netting.host = v));
  it("empty (no host yet), a host name, a host name with a port, or an https address with a host and a port", () => {
    for (const v of ["", "netting-host.example", "netting-host.example:8443", "https://netting-host.example", "https://netting-host.example:8443", "plant-1.example.net"]) expect(host(v).ok, v).toBe(true);
  });
  it("refuses a path or query, a user name or password, a space, a plain http address, a bad port, brackets and a too long name", () => {
    for (const v of ["https://netting-host.example/v1", "https://netting-host.example/?t=abc", "user:pw@netting-host.example", "https://user@netting-host.example", "netting host", "http://netting-host.example", "netting-host.example:0", "netting-host.example:70000", "netting-host.example:", "[netting-host]", "a".repeat(254), 8443, null]) {
      expect(fields(host(v)), String(v)).toEqual(["netting.host"]);
    }
  });
});

describe("strict shape", () => {
  it("an unknown key anywhere is refused (a secret would have no place to hide)", () => {
    expect(fields(bad((s) => (s.extra = 1)))).toEqual(["extra"]);
    expect(fields(bad((s) => (s.editor.apiKey = "x")))).toEqual(["editor.apiKey"]);
    expect(fields(bad((s) => (s.claudeConnection.key = "FAKE")))).toEqual(["claudeConnection.key"]);
    expect(fields(bad((s) => (s.netting.token = "FAKE")))).toEqual(["netting.token"]);
  });
  it("a missing key is refused too, and so is another version (no backwards compatibility)", () => {
    expect(fields(bad((s) => delete s.pen))).toContain("pen");
    expect(fields(bad((s) => delete s.editor.fontSize))).toContain("editor.fontSize");
    expect(fields(bad((s) => (s.version = 2)))).toEqual(["version"]);
    expect(fields(bad((s) => delete s.version))).toContain("version");
  });
  it("anything that is not an object is refused with at least one error", () => {
    for (const v of [null, undefined, [], "settings", 5, true]) {
      const r = parseSettings(v);
      expect(r.ok, String(v)).toBe(false);
      expect(!r.ok && r.errors.length).toBeGreaterThan(0);
    }
  });
  it("parse returns a new object: changing it never changes the defaults", () => {
    const r = parseSettings(clone(DEFAULTS));
    if (!r.ok) throw new Error("defaults failed");
    r.settings.editor.fontSize = 20;
    expect(defaultSettings.editor.fontSize).toBe(15);
  });
});
