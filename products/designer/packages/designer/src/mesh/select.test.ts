// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { FakeMeshProvider } from "./fake";
import { MeshyProvider } from "./meshy";
import { providerDemoFlags, selectMeshProvider } from "./select";

describe("selectMeshProvider", () => {
  it.each([
    ["missing", {}],
    ["empty", { MESHY_API_KEY: "" }],
    ["blank", { MESHY_API_KEY: "   " }],
    ["the .env.example placeholder", { MESHY_API_KEY: "[Meshy API key]" }],
  ])("uses the fake provider when the key is %s", (_, env) => {
    const provider = selectMeshProvider(env);
    expect(provider).toBeInstanceOf(FakeMeshProvider);
    expect(provider).toMatchObject({ name: "fake", demo: true });
  });

  it("uses Meshy with a real-looking key, and the Anthropic key does not matter", () => {
    const provider = selectMeshProvider({ MESHY_API_KEY: "msy_test_fake_not_a_real_key", ANTHROPIC_API_KEY: "" });
    expect(provider).toBeInstanceOf(MeshyProvider);
    expect(provider).toMatchObject({ name: "meshy", demo: false });
  });

  it("passes options on: fake delay, Meshy fetch", async () => {
    const fake = selectMeshProvider({}, { fake: { delayMs: 0 } });
    expect((await fake.status(await fake.generate({ prompt: "x" }))).state).toBe("succeeded");
    const fetcher = vi.fn(async () => Response.json({ result: "task-1" })) as unknown as typeof fetch;
    const meshy = selectMeshProvider({ MESHY_API_KEY: "msy_test_fake_not_a_real_key" }, { meshy: { fetch: fetcher } });
    expect(await meshy.generate({ prompt: "x" })).toBe("task-1");
    expect(fetcher).toHaveBeenCalledOnce();
  });
});

describe("providerDemoFlags", () => {
  it("flags each provider without a real key", () => {
    expect(providerDemoFlags({})).toEqual({ meshDemo: true, chatDemo: true });
    expect(providerDemoFlags({ MESHY_API_KEY: "[Meshy API key]", ANTHROPIC_API_KEY: "[Anthropic API key]" })).toEqual({ meshDemo: true, chatDemo: true });
    expect(providerDemoFlags({ MESHY_API_KEY: "msy_test_fake", ANTHROPIC_API_KEY: "" })).toEqual({ meshDemo: false, chatDemo: true });
    expect(providerDemoFlags({ MESHY_API_KEY: "", ANTHROPIC_API_KEY: "sk-ant-test-fake" })).toEqual({ meshDemo: true, chatDemo: false });
  });
});
