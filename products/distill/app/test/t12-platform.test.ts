// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, it } from "vitest";
import { desktop } from "../src/platform/desktop";
import { web } from "../src/platform/web";

// T12 acceptance (Lydia, before the code): the pen is offered only where the bridge declares it (`window.distill.ink`, test/T12-CONTRACT.md "Platform and bridge"),
// so every older fake bridge keeps its disabled `Draw with pen` button (T5 and T9 tests). The drawing itself is saved through `platform.store`, nothing new.
type Bridge = Record<string, unknown>;
const set = (b: Bridge | undefined) => Object.defineProperty(window, "distill", { value: b, configurable: true, writable: true });
afterEach(() => set(undefined));

describe("platform.ink", () => {
  it("exists on both platforms", () => {
    for (const p of [desktop, web]) expect(typeof p.ink?.status).toBe("function");
  });
  it("status is { available: true } when the bridge has an ink member of version 1", async () => {
    set({ ink: { version: 1 } });
    expect(await desktop.ink.status()).toEqual({ available: true });
  });
  it("no ink member (the web build, the browser tests' older fake bridges), a wrong version or a wrong shape: { available: false }, never a throw", async () => {
    set({});
    expect(await desktop.ink.status()).toEqual({ available: false });
    for (const bad of [null, "yes", 1, {}, { version: 2 }, { version: "1" }]) {
      set({ ink: bad });
      expect(await desktop.ink.status(), JSON.stringify(bad)).toEqual({ available: false });
    }
    set(undefined);
    expect(await web.ink.status()).toEqual({ available: false });
  });
});
