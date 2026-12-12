// T8a (Hrongar): the package's inline Frag mark carries the design file's path data unchanged (never redrawn).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FRAG_MARK_PATH } from "./FragMark";

describe("packages/frag FragMark", () => {
  it("is the path of products/frag/design/icons/frag-mark.svg, verbatim", () => {
    const svg = readFileSync(resolve(__dirname, "../../products/frag/design/icons/frag-mark.svg"), "utf8");
    expect(/\sd="([^"]+)"/.exec(svg)?.[1]).toBe(FRAG_MARK_PATH);
  });
});
