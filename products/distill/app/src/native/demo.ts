// SPDX-License-Identifier: AGPL-3.0-only
// T15: the demo flavour of the packaged app (`pnpm dist:offline:demo`, ISSUES 105; Jolt T10 as the model). Only that build carries the fakes
// (`dist-electron/fakes.cjs`) and the packaged package.json field `distillDemo: true` (electron-builder.demo.cjs `extraMetadata`); it starts them
// only when launched with `--distill-demo` or `DISTILL_DEMO=1`, and the page then shows the "Demo data" badge. A normal packaged build has neither
// the field nor the file, so nothing here can start fakes in it; unpackaged, the demo never turns on.

/** The command-line switch that starts the demo build on its sample data. */
export const DEMO_FLAG = "--distill-demo";
/** The page's query parameter that shows the badge (set only by main.cjs on the main window's start URL). */
export const DEMO_PARAM = "demo";

/** Packaged, a demo build (`distillDemo` exactly `true`) and asked for by `--distill-demo` (exact) or `DISTILL_DEMO=1` (exact). */
export function demoEnabled(isPackaged: boolean, distillDemo: unknown, argv: readonly string[], env: Record<string, string | undefined>): boolean {
  if (!isPackaged || distillDemo !== true) return false;
  return argv.includes(DEMO_FLAG) || env.DISTILL_DEMO === "1";
}

/** The start URL with `?demo=1` only; any other query or hash is dropped. */
export function demoStartUrl(startUrl: string): string {
  const u = new URL(startUrl);
  u.search = "";
  u.hash = "";
  u.searchParams.set(DEMO_PARAM, "1");
  return u.href;
}

/** `distillDemo` of a parsed package.json, or undefined for anything that is not an object. Never throws. */
export function distillDemoOf(pkg: unknown): unknown {
  return pkg !== null && typeof pkg === "object" ? (pkg as { distillDemo?: unknown }).distillDemo : undefined;
}
