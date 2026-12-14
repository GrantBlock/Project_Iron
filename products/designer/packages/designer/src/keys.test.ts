import { describe, expect, it } from "vitest";
import { isPlaceholderKey } from "./keys";

describe("isPlaceholderKey", () => {
  it.each([undefined, null, "", "   ", "[Meshy API key]", "[Anthropic API key]", " [anything] "])(
    "treats %j as a placeholder",
    (value) => expect(isPlaceholderKey(value)).toBe(true),
  );

  it.each(["msy_abc123", "sk-ant-test-not-real"])("treats %j as a real key", (value) =>
    expect(isPlaceholderKey(value)).toBe(false),
  );
});
