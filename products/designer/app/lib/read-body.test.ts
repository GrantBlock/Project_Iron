import { describe, expect, it } from "vitest";
import { declaredLength, readBodyCapped } from "./read-body";

const streamOf = (...chunks: number[][]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new Uint8Array(chunk));
      controller.close();
    },
  });

describe("readBodyCapped", () => {
  it("joins the chunks of a body within the limit", async () => {
    expect(await readBodyCapped(streamOf([1, 2], [3], [4, 5]), 5)).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
  });

  it("returns null once the body passes the limit", async () => {
    expect(await readBodyCapped(streamOf([1, 2], [3], [4, 5]), 4)).toBeNull();
  });

  it("gives an empty body for no body", async () => {
    expect(await readBodyCapped(null, 4)).toEqual(new Uint8Array());
  });
});

describe("declaredLength", () => {
  it.each([
    ["10", 10],
    [" 7 ", 7],
    [null, null],
    ["", null],
    ["abc", null],
    ["-1", null],
    ["1e9", null],
    ["1.5", null],
  ])("%j → %j", (header, expected) => expect(declaredLength(header)).toBe(expected));
});
