// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { DEFAULT_DENYLIST, filterClip } from "../src/index";
import { POSITIVES } from "./cases";
import { gen, leaksSubstring } from "./generate";

const MIB = 1024 * 1024;
const secretToken = () => gen("GITHUB_TOKEN", 7).text;
const base = { type: "text" as const, sourceApp: "other-app" };

describe("results never contain the clip text or the secret", () => {
  for (const p of POSITIVES) {
    it(`${p.rule}: ${p.name}`, () => {
      const result = filterClip({ type: p.type ?? "text", text: p.text, sourceApp: "other-app" });
      const json = JSON.stringify(result);
      expect(json).not.toContain(p.text);
      if (p.secret) {
        expect(leaksSubstring(json, p.secret), "a 6+ character piece of the secret is in the result").toBe(false);
        expect(leaksSubstring(json, p.secret.replace(/[\s-]/g, "")), "digits without separators").toBe(false);
      }
      expect(Object.keys(result).sort()).toEqual(["reason", "rule", "status"]);
    });
  }

  it("blocked results do not contain the clip text either", () => {
    const text = `ordinary clipboard content with a secret ${secretToken()} inside`;
    for (const input of [
      { ...base, text, osFlags: { excludeFromMonitor: true } },
      { ...base, text, processName: "keepassxc.exe" },
      { ...base, text, size: 99 * MIB },
    ]) {
      const json = JSON.stringify(filterClip(input));
      expect(leaksSubstring(json, text)).toBe(false);
      expect(leaksSubstring(json, secretToken())).toBe(false);
    }
  });

  it("a clean result is exactly { status: 'clean' }", () => {
    const result = filterClip({ ...base, text: "nothing secret here" });
    expect(result).toEqual({ status: "clean" });
    expect(Object.keys(result)).toEqual(["status"]);
  });

  it("only the documented keys appear on any result", () => {
    const inputs = [
      { ...base, text: "hello" },
      { ...base, text: secretToken() },
      { ...base, text: "x", osFlags: { canUploadToCloud: false } },
      { ...base, text: "x", processName: "bitwarden.exe" },
      { ...base, text: "x".repeat(50) },
    ];
    for (const input of inputs) {
      for (const key of Object.keys(filterClip(input, { maxBytes: 40 }))) expect(["status", "reason", "rule"]).toContain(key);
    }
  });
});

describe("Windows private flags (os-private)", () => {
  const blocked = { status: "blocked", reason: "os-private" };

  it("excludeFromMonitor blocks", () => {
    expect(filterClip({ ...base, text: "hi", osFlags: { excludeFromMonitor: true } })).toEqual(blocked);
  });
  it("canIncludeInHistory = false blocks", () => {
    expect(filterClip({ ...base, text: "hi", osFlags: { canIncludeInHistory: false } })).toEqual(blocked);
  });
  it("canUploadToCloud = false blocks", () => {
    expect(filterClip({ ...base, text: "hi", osFlags: { canUploadToCloud: false } })).toEqual(blocked);
  });
  it("blocks every clip type, including images, files and snips", () => {
    for (const type of ["text", "markdown", "image", "file", "snip"] as const) {
      expect(filterClip({ type, sourceApp: "other-app", osFlags: { excludeFromMonitor: true } })).toEqual(blocked);
    }
  });
  it("permissive or absent flags do not block", () => {
    expect(filterClip({ ...base, text: "hi", osFlags: {} })).toEqual({ status: "clean" });
    expect(
      filterClip({ ...base, text: "hi", osFlags: { excludeFromMonitor: false, canIncludeInHistory: true, canUploadToCloud: true } }),
    ).toEqual({ status: "clean" });
  });
});

describe("app denylist (app-denylist)", () => {
  const blocked = { status: "blocked", reason: "app-denylist" };

  it("DEFAULT_DENYLIST has password managers and the Windows Credential UI", () => {
    const names = DEFAULT_DENYLIST.map((n) => n.toLowerCase());
    for (const required of ["keepassxc.exe", "1password.exe", "bitwarden.exe", "credentialuibroker.exe"]) {
      expect(names, required).toContain(required);
    }
  });

  it("DEFAULT_DENYLIST is a list of non-empty strings", () => {
    expect(Array.isArray(DEFAULT_DENYLIST)).toBe(true);
    for (const n of DEFAULT_DENYLIST) {
      expect(typeof n).toBe("string");
      expect(n.trim().length).toBeGreaterThan(0);
    }
  });

  it("blocks every default entry, whatever the letter case", () => {
    for (const name of DEFAULT_DENYLIST) {
      expect(filterClip({ ...base, text: "hi", processName: name })).toEqual(blocked);
      expect(filterClip({ ...base, text: "hi", processName: name.toUpperCase() })).toEqual(blocked);
      expect(filterClip({ ...base, text: "hi", processName: name.toLowerCase() })).toEqual(blocked);
    }
  });

  it("matches mixed case like KeePassXC.EXE", () => {
    expect(filterClip({ ...base, text: "hi", processName: "KeePassXC.EXE" })).toEqual(blocked);
    expect(filterClip({ ...base, text: "hi", processName: "CredentialUIBroker.exe" })).toEqual(blocked);
  });

  it("blocks non-text clips from a denylisted app", () => {
    expect(filterClip({ type: "image", sourceApp: "other-app", processName: "1password.exe", size: 100 })).toEqual(blocked);
  });

  it("an unlisted process, or none, is not blocked", () => {
    expect(filterClip({ ...base, text: "hi", processName: "notepad.exe" })).toEqual({ status: "clean" });
    expect(filterClip({ ...base, text: "hi" })).toEqual({ status: "clean" });
  });

  it("settings.denylist adds to the defaults, case-insensitively", () => {
    const settings = { denylist: ["Secret-Tool.exe"] };
    expect(filterClip({ ...base, text: "hi", processName: "secret-tool.EXE" }, settings)).toEqual(blocked);
    expect(filterClip({ ...base, text: "hi", processName: "bitwarden.exe" }, settings)).toEqual(blocked);
    expect(filterClip({ ...base, text: "hi", processName: "secret-tool.exe" })).toEqual({ status: "clean" });
  });

  it("an empty settings.denylist keeps the defaults", () => {
    expect(filterClip({ ...base, text: "hi", processName: "keepassxc.exe" }, { denylist: [] })).toEqual(blocked);
  });

  it("does not mutate DEFAULT_DENYLIST", () => {
    const before = [...DEFAULT_DENYLIST];
    filterClip({ ...base, text: "hi", processName: "x.exe" }, { denylist: ["added.exe"] });
    expect([...DEFAULT_DENYLIST]).toEqual(before);
  });

  it("sourceApp alone never triggers the denylist (only the process name does)", () => {
    expect(filterClip({ type: "text", text: "hi", sourceApp: "keepassxc.exe" })).toEqual({ status: "clean" });
  });
});

describe("size limit (size-limit)", () => {
  const blocked = { status: "blocked", reason: "size-limit" };

  it("blocks text over maxBytes and keeps text at maxBytes", () => {
    expect(filterClip({ ...base, text: "x".repeat(101) }, { maxBytes: 100 })).toEqual(blocked);
    expect(filterClip({ ...base, text: "x".repeat(100) }, { maxBytes: 100 })).toEqual({ status: "clean" });
  });

  it("counts UTF-8 bytes, not characters", () => {
    expect(filterClip({ ...base, text: "é".repeat(60) }, { maxBytes: 100 })).toEqual(blocked);
    expect(filterClip({ ...base, text: "é".repeat(50) }, { maxBytes: 100 })).toEqual({ status: "clean" });
  });

  it("uses input.size for clips with no text (image, file, snip)", () => {
    for (const type of ["image", "file", "snip"] as const) {
      expect(filterClip({ type, sourceApp: "other-app", size: 2_000_000 }, { maxBytes: 1_000_000 })).toEqual(blocked);
      expect(filterClip({ type, sourceApp: "other-app", size: 1_000_000 }, { maxBytes: 1_000_000 })).toEqual({ status: "clean" });
    }
  });

  it("the default limit (A: 10 MB) lets 1 MiB through and blocks 20 MiB", () => {
    expect(filterClip({ type: "image", sourceApp: "other-app", size: 1 * MIB })).toEqual({ status: "clean" });
    expect(filterClip({ type: "image", sourceApp: "other-app", size: 20 * MIB })).toEqual(blocked);
  });

  it("blocked size-limit carries no rule", () => {
    expect(filterClip({ ...base, text: "x".repeat(200) }, { maxBytes: 100 })).not.toHaveProperty("rule");
  });
});

describe("extra patterns (settings.extraPatterns)", () => {
  const extra = { extraPatterns: [{ id: "project-codename", pattern: "ZEPHYR-\\d{4}" }] };

  it("a match is masked with the pattern's own id", () => {
    expect(filterClip({ ...base, text: "launch ZEPHYR-1234 next week" }, extra)).toEqual({
      status: "masked",
      reason: "secret-pattern",
      rule: "project-codename",
    });
  });

  it("no match stays clean", () => {
    expect(filterClip({ ...base, text: "launch ZEPHYR next week" }, extra)).toEqual({ status: "clean" });
  });

  it("the result still never contains the matched text", () => {
    const json = JSON.stringify(filterClip({ ...base, text: "launch ZEPHYR-1234 next week" }, extra));
    expect(json).not.toContain("ZEPHYR-1234");
    expect(json).not.toContain("launch");
  });

  it("built-in rules come first when both match", () => {
    const token = secretToken();
    const settings = { extraPatterns: [{ id: "mine", pattern: "ghp_\\w+" }] };
    expect(filterClip({ ...base, text: token }, settings).rule).toBe("github-token");
  });

  it("the first matching extra pattern wins, in the order given", () => {
    const settings = {
      extraPatterns: [
        { id: "first", pattern: "ZEPHYR" },
        { id: "second", pattern: "ZEPHYR-\\d{4}" },
      ],
    };
    expect(filterClip({ ...base, text: "ZEPHYR-1234" }, settings).rule).toBe("first");
  });

  it("an invalid pattern is ignored, never thrown (A)", () => {
    const settings = { extraPatterns: [{ id: "broken", pattern: "(" }, { id: "ok", pattern: "ZEPHYR-\\d{4}" }] };
    expect(() => filterClip({ ...base, text: "ZEPHYR-1234" }, settings)).not.toThrow();
    expect(filterClip({ ...base, text: "ZEPHYR-1234" }, settings).rule).toBe("ok");
    expect(filterClip({ ...base, text: "plain" }, settings)).toEqual({ status: "clean" });
  });

  it("empty extraPatterns changes nothing", () => {
    expect(filterClip({ ...base, text: "plain" }, { extraPatterns: [] })).toEqual({ status: "clean" });
  });

  it("extra patterns only scan text and markdown clips", () => {
    expect(filterClip({ type: "image", text: "ZEPHYR-1234", sourceApp: "other-app", size: 5 }, extra)).toEqual({ status: "clean" });
    expect(filterClip({ type: "markdown", text: "ZEPHYR-1234", sourceApp: "other-app" }, extra).rule).toBe("project-codename");
  });
});

describe("precedence: os-private > app-denylist > size-limit > secret-pattern", () => {
  const text = `${secretToken()} ${"x".repeat(200)}`;
  const settings = { maxBytes: 100 };

  it("everything at once: os-private", () => {
    expect(filterClip({ ...base, text, processName: "keepassxc.exe", osFlags: { excludeFromMonitor: true } }, settings)).toEqual({
      status: "blocked",
      reason: "os-private",
    });
  });
  it("denylisted app, too big, with a secret: app-denylist", () => {
    expect(filterClip({ ...base, text, processName: "keepassxc.exe" }, settings)).toEqual({ status: "blocked", reason: "app-denylist" });
  });
  it("too big, with a secret: size-limit", () => {
    expect(filterClip({ ...base, text }, settings)).toEqual({ status: "blocked", reason: "size-limit" });
  });
  it("a secret alone: masked secret-pattern", () => {
    expect(filterClip({ ...base, text: secretToken() }, settings)).toEqual({
      status: "masked",
      reason: "secret-pattern",
      rule: "github-token",
    });
  });
  it("os-private beats a denylisted app on its own", () => {
    expect(filterClip({ ...base, text: "hi", processName: "bitwarden.exe", osFlags: { canUploadToCloud: false } })).toEqual({
      status: "blocked",
      reason: "os-private",
    });
  });
  it("a denylisted app beats a secret on its own", () => {
    expect(filterClip({ ...base, text: secretToken(), processName: "bitwarden.exe" })).toEqual({ status: "blocked", reason: "app-denylist" });
  });
});
