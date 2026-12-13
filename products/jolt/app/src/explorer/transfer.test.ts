// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { decideDrag, decidePaste, dropCheck, sideOf, warnsKeyFiles, type Side } from "./transfer";

// T4 (Lydia, written before the code): copy or move? SPEC screen 2: "Drag across copies by default. Shift+drag moves, and a
// move always asks before it removes the original (A)", ticket T4 item 3: "Within one side, drag moves", Other devices are
// folders of other PCs, read only in Run 1 (A, contract section 4). Contract: test/T4-CONTRACT.md section 4 and 6.

describe("sideOf", () => {
  it("tells Shared, this PC and another device from the path shown in the address bar", () => {
    expect(sideOf("netting://shared/", "pc-1")).toBe("shared");
    expect(sideOf("netting://shared/Projects/Jolt", "pc-1")).toBe("shared");
    expect(sideOf("pc-1:/", "pc-1")).toBe("pc");
    expect(sideOf("pc-1:/Documents/Notes", "pc-1")).toBe("pc");
    expect(sideOf("pc-2:/Documents", "pc-1")).toBe("device");
    expect(sideOf("pc-3:/", "pc-1")).toBe("device");
  });

  it("is null for anything else", () => {
    expect(sideOf("", "pc-1")).toBeNull();
    expect(sideOf("/Documents", "pc-1")).toBeNull();
    expect(sideOf("C:\\Users\\sample", "pc-1")).toBeNull();
    expect(sideOf("https://example.test/x", "pc-1")).toBeNull();
  });

  it("does not mix a device named like a prefix of this PC", () => {
    expect(sideOf("pc-10:/x", "pc-1")).toBe("device");
    expect(sideOf("pc-1:/x", "pc-10")).toBe("device");
  });
});

describe("decideDrag: across the two sides", () => {
  it("copies by default, with no question", () => {
    expect(decideDrag({ source: "pc", target: "shared", shift: false })).toEqual({ action: "copy", confirm: false });
    expect(decideDrag({ source: "shared", target: "pc", shift: false })).toEqual({ action: "copy", confirm: false });
  });

  it("moves with Shift, and always asks first", () => {
    expect(decideDrag({ source: "pc", target: "shared", shift: true })).toEqual({ action: "move", confirm: true });
    expect(decideDrag({ source: "shared", target: "pc", shift: true })).toEqual({ action: "move", confirm: true });
  });
});

describe("decideDrag: within one side", () => {
  it("moves, with or without Shift, and asks nothing (nothing is lost: the item only changes folder)", () => {
    for (const side of ["pc", "shared"] as const) {
      for (const shift of [false, true]) {
        expect(decideDrag({ source: side, target: side, shift })).toEqual({ action: "move", confirm: false });
      }
    }
  });
});

describe("decideDrag: Other devices are read only", () => {
  it("copies from a device to this PC or Shared", () => {
    expect(decideDrag({ source: "device", target: "pc", shift: false })).toEqual({ action: "copy", confirm: false });
    expect(decideDrag({ source: "device", target: "shared", shift: false })).toEqual({ action: "copy", confirm: false });
  });

  it("refuses Shift (the original is on another PC), and every drop onto a device", () => {
    const refused = { action: "refuse", confirm: false, reason: "read-only" };
    expect(decideDrag({ source: "device", target: "pc", shift: true })).toEqual(refused);
    expect(decideDrag({ source: "device", target: "shared", shift: true })).toEqual(refused);
    for (const source of ["pc", "shared", "device"] as const) {
      for (const shift of [false, true]) expect(decideDrag({ source, target: "device", shift })).toEqual(refused);
    }
  });
});

describe("decidePaste: Copy/Paste and Cut/Paste (the toolbar)", () => {
  it("Copy then Paste copies, on one side and across, with no question", () => {
    const sides: Side[] = ["pc", "shared"];
    for (const source of sides) for (const target of sides) expect(decidePaste({ source, target, cut: false })).toEqual({ action: "copy", confirm: false });
  });

  it("Cut then Paste moves; across the sides it asks first", () => {
    expect(decidePaste({ source: "pc", target: "pc", cut: true })).toEqual({ action: "move", confirm: false });
    expect(decidePaste({ source: "shared", target: "shared", cut: true })).toEqual({ action: "move", confirm: false });
    expect(decidePaste({ source: "pc", target: "shared", cut: true })).toEqual({ action: "move", confirm: true });
    expect(decidePaste({ source: "shared", target: "pc", cut: true })).toEqual({ action: "move", confirm: true });
  });

  it("a device is a source for Copy only, and never a target", () => {
    expect(decidePaste({ source: "device", target: "pc", cut: false })).toEqual({ action: "copy", confirm: false });
    expect(decidePaste({ source: "device", target: "shared", cut: false })).toEqual({ action: "copy", confirm: false });
    expect(decidePaste({ source: "device", target: "pc", cut: true }).action).toBe("refuse");
    expect(decidePaste({ source: "pc", target: "device", cut: false }).action).toBe("refuse");
    expect(decidePaste({ source: "shared", target: "device", cut: true }).action).toBe("refuse");
  });
});

describe("warnsKeyFiles (J8)", () => {
  it("only when something is copied or moved INTO Shared from outside it", () => {
    expect(warnsKeyFiles("pc", "shared")).toBe(true);
    expect(warnsKeyFiles("device", "shared")).toBe(true);
    expect(warnsKeyFiles("shared", "shared")).toBe(false);
    expect(warnsKeyFiles("shared", "pc")).toBe(false);
    expect(warnsKeyFiles("pc", "pc")).toBe(false);
    expect(warnsKeyFiles("device", "pc")).toBe(false);
  });
});

describe("dropCheck: a drop that does nothing or cannot work (same side)", () => {
  const file = (path: string) => ({ path, kind: "file" as const });
  const folder = (path: string) => ({ path, kind: "folder" as const });

  it("is ok for another folder", () => {
    expect(dropCheck([file("pc-1:/a/x.txt")], "pc-1:/b")).toBe("ok");
    expect(dropCheck([file("pc-1:/a/x.txt"), folder("pc-1:/a/sub")], "pc-1:/a/other")).toBe("ok");
  });

  it("is a no-op when every item is already in the target folder", () => {
    expect(dropCheck([file("pc-1:/a/x.txt")], "pc-1:/a")).toBe("same-folder");
    expect(dropCheck([file("pc-1:/a/x.txt"), file("pc-1:/a/y.txt")], "pc-1:/a")).toBe("same-folder");
    expect(dropCheck([file("netting://shared/a/x.txt")], "netting://shared/a")).toBe("same-folder");
  });

  it("is ok when only some items are already there (the others move)", () => {
    expect(dropCheck([file("pc-1:/a/x.txt"), file("pc-1:/b/y.txt")], "pc-1:/a")).toBe("ok");
  });

  it("refuses a folder dropped into itself or into its own subfolder, but not into a folder whose name only starts the same", () => {
    expect(dropCheck([folder("pc-1:/a/sub")], "pc-1:/a/sub")).toBe("into-itself");
    expect(dropCheck([folder("pc-1:/a/sub")], "pc-1:/a/sub/deeper/still")).toBe("into-itself");
    expect(dropCheck([folder("pc-1:/a/sub")], "pc-1:/a/sub2")).toBe("ok");
    // a file path that is a prefix is not a folder: never "into-itself"
    expect(dropCheck([file("pc-1:/a/sub")], "pc-1:/a/sub/x")).toBe("ok");
  });

  it("an empty drop is a no-op", () => {
    expect(dropCheck([], "pc-1:/a")).toBe("same-folder");
  });
});
