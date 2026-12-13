// SPDX-License-Identifier: AGPL-3.0-only
// T9 (Coder): the page's copy of the default denylist is the clip filter's own list.
import { describe, expect, it } from "vitest";
import { DEFAULT_DENYLIST as FILTER_LIST } from "../../../clip-filter/src/denylist";
import { DEFAULT_DENYLIST, isDefaultApp, withDefaults } from "./denylist";

describe("default denylist", () => {
  it("is the clip filter's list, in its order", () => expect([...DEFAULT_DENYLIST]).toEqual([...FILTER_LIST]));
  it("isDefaultApp compares trimmed and case-insensitively", () => {
    expect(isDefaultApp(" keepassxc.EXE ")).toBe(true);
    expect(isDefaultApp("t9-tool.exe")).toBe(false);
  });
  it("withDefaults adds the missing defaults at the end and keeps the rest", () => {
    const out = withDefaults(["t9-a.exe", "keepassxc.exe"]);
    expect(out.slice(0, 2)).toEqual(["t9-a.exe", "keepassxc.exe"]);
    expect(out.filter((n) => n.toLowerCase() === "keepassxc.exe")).toHaveLength(1);
    expect(out).toHaveLength(DEFAULT_DENYLIST.length + 1);
  });
});

describe("checkDenylist (main process)", () => {
  it("lets an entry the Agent already holds through as it is; new names must meet the editor's rule", async () => {
    const { checkDenylist } = await import("./agentApi");
    expect(checkDenylist(["legacy/tool.exe"], ["LEGACY/tool.exe"])[0]).toBe("legacy/tool.exe");
    expect(() => checkDenylist(["new/tool.exe"], [])).toThrow();
    expect(() => checkDenylist(["x.exe", "X.EXE"], ["x.exe"])).toThrow(/already/);
  });
});
