// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { DEMO_FLAG, DEMO_PARAM, demoEnabled, demoStartUrl, distillDemoOf } from "../src/native/demo";
import { showDemoBadge } from "../src/shell/demo";

// T15 acceptance (Lydia, before the build): the demo flavour's gating, as Jolt's T10 (src/native/demo.test.ts) with Distill's names. Fakes run in a packaged app only when it is the demo build
// (`distillDemo: true` in the packaged package.json) AND it is launched with --distill-demo or DISTILL_DEMO=1. Contract: test/T15-CONTRACT.md.
describe("demoEnabled", () => {
  it("the switch is --distill-demo and the page parameter is demo", () => {
    expect(DEMO_FLAG).toBe("--distill-demo");
    expect(DEMO_PARAM).toBe("demo");
  });
  it("is true only packaged, in the demo build, with --distill-demo or DISTILL_DEMO=1", () => {
    expect(demoEnabled(true, true, ["distill", DEMO_FLAG], {})).toBe(true);
    expect(demoEnabled(true, true, ["distill"], { DISTILL_DEMO: "1" })).toBe(true);
  });
  it("is false in a normal packaged build, whatever the switch or env", () => {
    expect(demoEnabled(true, undefined, ["distill", DEMO_FLAG], { DISTILL_DEMO: "1" })).toBe(false);
    expect(demoEnabled(true, false, ["distill", DEMO_FLAG], {})).toBe(false);
    expect(demoEnabled(true, "true", ["distill", DEMO_FLAG], {})).toBe(false);
    expect(demoEnabled(true, 1, ["distill"], { DISTILL_DEMO: "1" })).toBe(false);
  });
  it("is false in the demo build without the switch, or with a near miss", () => {
    expect(demoEnabled(true, true, ["distill"], {})).toBe(false);
    expect(demoEnabled(true, true, ["distill", "--distill-demo=1", "--Distill-Demo", "distill-demo"], {})).toBe(false);
    expect(demoEnabled(true, true, ["distill"], { DISTILL_DEMO: "yes" })).toBe(false);
    expect(demoEnabled(true, true, ["distill"], { DISTILL_DEMO: "true" })).toBe(false);
    expect(demoEnabled(true, true, ["distill"], { DISTILL_E2E: "1", DISTILL_NETTING_URL: "http://127.0.0.1:1" })).toBe(false);
  });
  it("is false unpackaged: the demo never turns on in development, and the test hook variables never turn it on", () => {
    expect(demoEnabled(false, true, ["electron", ".", DEMO_FLAG], { DISTILL_DEMO: "1" })).toBe(false);
    expect(demoEnabled(false, true, ["electron", "."], { DISTILL_E2E: "1" })).toBe(false);
  });
});

describe("demo start URL, package field and badge", () => {
  it("adds only ?demo=1 to the start URL", () => {
    expect(demoStartUrl("distill://app/")).toBe("distill://app/?demo=1");
    expect(demoStartUrl("distill://app/?x=y#z")).toBe("distill://app/?demo=1");
  });
  it("reads distillDemo from a parsed package.json and never throws", () => {
    expect(distillDemoOf({ distillDemo: true })).toBe(true);
    expect(distillDemoOf({ name: "distill" })).toBeUndefined();
    expect(distillDemoOf(null)).toBeUndefined();
    expect(distillDemoOf("distillDemo")).toBeUndefined();
  });
  it("shows the badge only in the desktop app (a bridge) with demo=1", () => {
    expect(showDemoBadge("?demo=1", true)).toBe(true);
    expect(showDemoBadge("?demo=1", false)).toBe(false);
    expect(showDemoBadge("", true)).toBe(false);
    expect(showDemoBadge("?demo=0", true)).toBe(false);
    expect(showDemoBadge("?demo=yes", true)).toBe(false);
  });
});
