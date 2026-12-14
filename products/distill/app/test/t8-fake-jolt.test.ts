// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createFakeJolt } from "./fake-jolt";
import type { ConflictRequest } from "../src/sync/types";
import { merge3 } from "../src/sync/merge";

// T8 acceptance (Lydia, before the code): the fake Jolt (`test/fake-jolt/index.ts`), the scripted stand-in for `jolt.resolveConflict`
// (ISSUES 8). The Coder writes it; this file is its definition. Contract: test/T8-CONTRACT.md "Fake Jolt".
const BASE = "# Plan\n\nOrder strip.\n\nBook window.\n\nTarget 38.\n";
const MINE = BASE.replace("Order strip.", "Order strip, 30 ft.").replace("Target 38.", "Target 42.");
const THEIRS = BASE.replace("Book window.", "Book window Dec 28.").replace("Target 38.", "Target 36.");
const req = (over: Partial<ConflictRequest> = {}): ConflictRequest => ({
  library: "lib-shared",
  libraryName: "Plant",
  path: "Conveyor retrofit.md",
  mine: MINE,
  theirs: THEIRS,
  base: BASE,
  baseRev: "r1",
  theirsRev: "r2",
  theirsPC: "pc-2",
  thisPC: "pc-1",
  suggestedCopyPath: "Conveyor retrofit (copy from pc-1 2026-12-14).md",
  ...over,
});

describe("fake Jolt", () => {
  it("answers copy with the suggested copy path, overwrite with overwrite, close with null", async () => {
    const j = createFakeJolt();
    j.answer("copy", "overwrite", "close");
    expect(await j.resolveConflict(req())).toEqual({ choice: "copy", copyPath: "Conveyor retrofit (copy from pc-1 2026-12-14).md" });
    expect(await j.resolveConflict(req())).toEqual({ choice: "overwrite" });
    expect(await j.resolveConflict(req())).toBeNull();
  });

  it("answers merge with the merge library's text: the picks decide the overlaps (default theirs), non-overlapping changes are in", async () => {
    const j = createFakeJolt();
    j.answer({ choice: "merge", picks: ["mine"] }, { choice: "merge" }, { choice: "merge", picks: ["both"] });
    const r = merge3(BASE, MINE, THEIRS);
    expect(r.overlaps).toBe(1);
    expect(await j.resolveConflict(req())).toEqual({ choice: "merge", text: r.text(["mine"]) });
    expect(await j.resolveConflict(req())).toEqual({ choice: "merge", text: r.text() });
    expect(await j.resolveConflict(req())).toEqual({ choice: "merge", text: r.text(["both"]) });
    expect(r.text(["mine"])).toContain("Book window Dec 28.");
  });

  it("with an unknown base (null) it merges two-way: a pick of mine gives exactly mine", async () => {
    const j = createFakeJolt();
    j.answer({ choice: "merge", picks: ["mine", "mine", "mine", "mine"] });
    expect(await j.resolveConflict(req({ base: null }))).toEqual({ choice: "merge", text: MINE });
  });

  it("an answer can be a function of the request", async () => {
    const j = createFakeJolt();
    j.answer((r) => (r.path.startsWith("Conveyor") ? "overwrite" : "close"));
    expect(await j.resolveConflict(req())).toEqual({ choice: "overwrite" });
  });

  it("records every request, in order, as copies; the answers are used once each, in order", async () => {
    const j = createFakeJolt();
    j.answer("close", "copy");
    const a = req();
    await j.resolveConflict(a);
    await j.resolveConflict(req({ path: "Other.md", suggestedCopyPath: "Other (copy from pc-1 2026-12-14).md" }));
    expect(j.calls.map((c) => c.path)).toEqual(["Conveyor retrofit.md", "Other.md"]);
    a.path = "changed after the call";
    expect(j.calls[0].path).toBe("Conveyor retrofit.md");
  });

  it("a call with no answer scripted rejects (a test never hangs on it) and is still recorded", async () => {
    const j = createFakeJolt();
    await expect(j.resolveConflict(req())).rejects.toThrow(/no answer/i);
    expect(j.calls).toHaveLength(1);
  });
});
