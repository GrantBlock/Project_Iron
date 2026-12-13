// SPDX-License-Identifier: AGPL-3.0-only
// T4 (Hrongar): the main process's key-file log (J8): pattern and action only.
import { describe, expect, it } from "vitest";
import { checkKeyfileEntry, createKeyfileLog } from "./keyfileLog";

describe("keyfile log", () => {
  it("keeps exactly { at, pattern, action }, oldest first, and hands out copies", () => {
    const log = createKeyfileLog();
    log.report({ at: "2026-12-13T08:00:00.000Z", pattern: ".env", action: "warned" });
    log.report({ at: "2026-12-13T08:00:01.000Z", pattern: ".env", action: "copy-anyway" });
    const a = log.entries();
    expect(a).toEqual([
      { at: "2026-12-13T08:00:00.000Z", pattern: ".env", action: "warned" },
      { at: "2026-12-13T08:00:01.000Z", pattern: ".env", action: "copy-anyway" },
    ]);
    a.pop();
    expect(log.entries()).toHaveLength(2);
  });

  it("refuses a name, a path, content or anything else in an entry", () => {
    const bad = [
      null,
      [],
      { at: "2026-12-13T08:00:00.000Z", pattern: ".env", action: "warned", name: ".env" },
      { at: "2026-12-13T08:00:00.000Z", pattern: "deploy.pem", action: "warned" },
      { at: "2026-12-13T08:00:00.000Z", pattern: "*.pem", action: "copied" },
      { at: "yesterday", pattern: "*.pem", action: "warned" },
      { pattern: "*.pem", action: "warned" },
    ];
    for (const v of bad) expect(() => checkKeyfileEntry(v)).toThrow();
  });
});
