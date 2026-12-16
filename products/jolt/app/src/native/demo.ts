// SPDX-License-Identifier: AGPL-3.0-only
// T10: the demo flavour of the packaged app (`pnpm dist:offline:demo`, ISSUES 26). Only that build carries the fakes
// (`dist-electron/fakes.cjs`) and the packaged package.json field `joltDemo: true` (electron-builder.demo.cjs
// `extraMetadata`); it starts them only when launched with `--jolt-demo` or `JOLT_DEMO=1`, and the page then shows the
// "Demo data" badge. A normal packaged build (`pnpm dist`, `pnpm dist:offline`) has neither the field nor the file, so
// nothing here can start fakes in it. Unpackaged, JOLT_FAKES=1 stays the way (shell.ts fakesEnabled).

import { httpCoreControl, type CoreControl } from "../shell/offlineSwitch";

/** The command-line switch that starts the demo build on its fake Netting. */
export const DEMO_FLAG = "--jolt-demo";
/** The page's query parameter that shows the badge (set only by main.cjs on the main window's start URL). */
export const DEMO_PARAM = "demo";

/**
 * Whether this run is a demo: packaged, a demo build (`joltDemo` is exactly `true` in the packaged package.json) and
 * asked for by `--jolt-demo` (exact argument) or `JOLT_DEMO=1` (exact value). Anything else is false.
 */
export function demoEnabled(
  isPackaged: boolean,
  joltDemo: unknown,
  argv: readonly string[],
  env: Record<string, string | undefined>,
): boolean {
  if (!isPackaged || joltDemo !== true) return false;
  return argv.includes(DEMO_FLAG) || env.JOLT_DEMO === "1";
}

/** The main window's start URL with `?demo=1` (the badge); any other query or hash is dropped. */
export function demoStartUrl(startUrl: string): string {
  const u = new URL(startUrl);
  u.search = "";
  u.hash = "";
  u.searchParams.set(DEMO_PARAM, "1");
  return u.href;
}

/** `joltDemo` of a parsed package.json, or undefined for anything that is not an object. Never throws. */
export function joltDemoOf(pkg: unknown): unknown {
  return pkg !== null && typeof pkg === "object" ? (pkg as { joltDemo?: unknown }).joltDemo : undefined;
}

/**
 * T12 (ISSUES 26): the user-data folder name. "Jolt Demo" for the packaged demo flavour (`joltDemo` exactly `true`),
 * whether or not it was launched with the switch, so the demo never reads or writes the real app's settings, cache or
 * tokens; "Jolt" otherwise (also unpackaged). `argv` and `env` are taken for symmetry with `demoEnabled` and ignored.
 */
export function userDataName(o: {
  packaged: boolean;
  joltDemo: unknown;
  argv: readonly string[];
  env: Record<string, string | undefined>;
}): "Jolt Demo" | "Jolt" {
  return o.packaged === true && o.joltDemo === true ? "Jolt Demo" : "Jolt";
}

/**
 * R2-7: the main process's control of the "Netting offline" demo switch (window.jolt.demo): the in-process fake Agent's
 * demo-only route `/v1/test/core-online` (test/R2-7-CONTRACT.md section 3). main.cjs makes it only when the fakes run.
 */
export function createDemoControl(o: { fetch: typeof fetch; fakeAgentUrl: string }): CoreControl {
  return httpCoreControl({ fetch: o.fetch, agentUrl: o.fakeAgentUrl });
}
