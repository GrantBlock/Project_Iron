// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { WEB_BRIDGE_MEMBERS } from "../src/web/bridge";

// T13 review r1 (Farengar's suggestion): the web bridge runs the desktop's main-process modules in the page. What a script on the page can reach through it is the list below and
// nothing else, so a later channel cannot become reachable by accident: adding a member means changing this test on purpose. (A) the list is sorted and exported as
// `WEB_BRIDGE_MEMBERS` from src/web/bridge.ts, and `state().web.bridge` shows the real object's keys (the browser spec compares them).
describe("the web bridge exposes only its listed members", () => {
  it("store, watch, sync, ink, ai, info and libraries; nothing for settings, library admin, integrations, the search cache, Jolt or flush-by-main", () => {
    expect([...WEB_BRIDGE_MEMBERS]).toEqual(["ai", "info", "ink", "libraries", "store", "sync", "watch"]);
  });
  it("the list is frozen (a test or a script cannot add to it)", () => {
    expect(Array.isArray(WEB_BRIDGE_MEMBERS) && Object.isFrozen(WEB_BRIDGE_MEMBERS)).toBe(true);
  });
});
