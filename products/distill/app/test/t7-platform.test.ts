// SPDX-License-Identifier: AGPL-3.0-only
// T7 acceptance (Lydia, before the code): `platform.searchCache` over the preload bridge, and the web stub. The main-process half is test/t7-cache.test.ts.
// Contract: test/T7-CONTRACT.md "The cache".
import { afterEach, describe, expect, it } from "vitest";
import { desktop } from "../src/platform/desktop";
import { web } from "../src/platform/web";

describe("platform: searchCache", () => {
  const set = (b: unknown) => Object.defineProperty(window, "distill", { value: b, configurable: true, writable: true });
  afterEach(() => set(undefined));
  it("desktop.searchCache calls the bridge's searchCache.load / save and checks the answer is a string or null", async () => {
    const saved: string[] = [];
    set({ searchCache: { load: async () => "cached text", save: async (t: string) => void saved.push(t) } });
    expect(await desktop.searchCache.load()).toBe("cached text");
    await desktop.searchCache.save("new text");
    expect(saved).toEqual(["new text"]);
    set({ searchCache: { load: async () => null, save: async () => undefined } });
    expect(await desktop.searchCache.load()).toBeNull();
    set({ searchCache: { load: async () => 42, save: async () => undefined } });
    await expect(desktop.searchCache.load()).rejects.toBeTruthy();
  });
  it("a bridge with no searchCache member (the browser tests' fakes) means no cache: load answers null, save does nothing and does not throw", async () => {
    set({});
    expect(await desktop.searchCache.load()).toBeNull();
    await expect(desktop.searchCache.save("x")).resolves.toBeUndefined();
  });
  it("the web stub says not available on web, as the rest of it", async () => {
    await expect(web.searchCache.load()).rejects.toThrow(/not available on web/);
    await expect(web.searchCache.save("x")).rejects.toThrow(/not available on web/);
  });
});
