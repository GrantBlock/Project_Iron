import { describe, expect, it } from "vitest";
import { demoFlags } from "./server-config";

describe("demoFlags", () => {
  it("is demo for both when the keys are missing", () => {
    expect(demoFlags({})).toEqual({ meshDemo: true, chatDemo: true });
  });

  it("is demo for both with the .env.example placeholders", () => {
    expect(demoFlags({ MESHY_API_KEY: "[Meshy API key]", ANTHROPIC_API_KEY: "[Anthropic API key]" })).toEqual({
      meshDemo: true,
      chatDemo: true,
    });
  });

  it("uses a real provider only for the key that is set", () => {
    expect(demoFlags({ MESHY_API_KEY: "not-a-placeholder", ANTHROPIC_API_KEY: "" })).toEqual({
      meshDemo: false,
      chatDemo: true,
    });
  });
});

describe(".env.example", () => {
  it("holds exactly the two placeholders", async () => {
    const { readFile } = await import("node:fs/promises");
    const text = await readFile(new URL("../.env.example", import.meta.url), "utf8");
    expect(text).toBe("MESHY_API_KEY=[Meshy API key]\nANTHROPIC_API_KEY=[Anthropic API key]\n");
  });
});
