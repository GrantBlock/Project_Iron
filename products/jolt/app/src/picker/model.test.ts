// SPDX-License-Identifier: AGPL-3.0-only
// T8 (Hrongar), trimmed in R2-3 (Lydia; Grant-approved, tickets/T13.md, ISSUES 29): the request flow's pure rules only. The Picker
// page's own model (window titles, cards, card meta, selection line, pins as cards, ok results) goes with the picker window; the save
// name rule is `safeFileName` (src/clipboard/saveName.test.ts) and the request bar texts are in requests.test.ts.
import { describe, expect, it } from "vitest";
import { accepts, cancelledResult, clipMime, hostLabel, mimeMatches, sourcesOf } from "./model";
import { safeFileName } from "../clipboard/saveName";
import * as model from "./model";

describe("request model", () => {
  it("accept globs: */*, type/*, exact; empty takes everything", () => {
    expect(mimeMatches("*/*", "text/plain")).toBe(true);
    expect(mimeMatches("image/*", "image/png")).toBe(true);
    expect(mimeMatches("image/*", "imagex/png")).toBe(false);
    expect(mimeMatches("text/markdown", "text/markdown")).toBe(true);
    expect(mimeMatches("text/markdown", "text/plain")).toBe(false);
    expect(accepts([], "application/zip")).toBe(true);
    expect(accepts(["text/markdown", "image/png"], "image/png")).toBe(true);
  });

  it("clips count as image/png, text/plain, text/markdown or octet-stream", () => {
    expect(clipMime("image")).toBe("image/png");
    expect(clipMime("snip")).toBe("image/png");
    expect(clipMime("text")).toBe("text/plain");
    expect(clipMime("markdown")).toBe("text/markdown");
    expect(clipMime("file")).toBe("application/octet-stream");
  });

  it("the host's name, a cancelled answer, the sources in the host's order without repeats", () => {
    expect(hostLabel("frag")).toBe("Frag");
    expect(hostLabel("collide")).toBe("Collide");
    expect(hostLabel("shatter")).toBe("Shatter");
    expect(cancelledResult("r-1")).toEqual({ requestId: "r-1", status: "cancelled" });
    expect(sourcesOf({ sources: ["shared", "recent", "shared"] })).toEqual(["shared", "recent"]);
    expect(sourcesOf({ sources: [] })).toEqual(["recent", "clipboard", "local", "shared"]);
  });

  it("no window titles any more (R2-3): the picker window is gone for every mode", () => {
    expect(model).not.toHaveProperty("pickerTitle");
    expect(model).not.toHaveProperty("saveNameOk");
  });

  it("save names are checked by safeFileName: not empty, no slash or backslash, not . or .., no device names", () => {
    for (const bad of ["", "  ", "a/b", "a\\b", ".", "..", "con.txt", "NUL", "com1.log", "x.txt:s", "name.", "name ", "a\u0000b", "a*b", "a\u202eb.txt"]) expect(safeFileName(bad), bad).toBe(false);
    for (const good of ["snip (2).png", "console.txt", "com10.txt", "a.b.txt", "Résumé.md"]) expect(safeFileName(good), good).toBe(true);
  });
});
