import { describe, expect, it } from "vitest";
import { modelIdParam } from "./model-id";

describe("modelIdParam", () => {
  it("accepts the local store's ids only", () => {
    expect(modelIdParam("e2e-save-1")).toBe("e2e-save-1");
    expect(modelIdParam("palletizer_frame")).toBe("palletizer_frame");
    expect(modelIdParam(undefined)).toBeUndefined();
    expect(modelIdParam(["a", "b"])).toBeUndefined();
    expect(modelIdParam("")).toBeUndefined();
    expect(modelIdParam("../x")).toBeUndefined();
    expect(modelIdParam("a".repeat(65))).toBeUndefined();
  });
});
