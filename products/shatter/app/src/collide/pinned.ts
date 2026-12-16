// S2 (R14, Frag D23): the Collide version Shatter is built with. Shatter mounts Collide's editor from its source, read only
// (the `@collide/*` alias), so a Collide change reaches Shatter only through a deliberate bump of this literal, in the same
// commit as a full Shatter test run with the new Collide (src/collide/pinned.test.ts fails on any difference).
export const COLLIDE_PIN = { version: "0.1.2" } as const;

/** null when `actual` is exactly the pinned version; else the cause and the fix. No leniency (no "v", no ranges, no spaces). */
export function pinMismatch(pinned: string, actual: string): string | null {
  if (pinned === actual) return null;
  return `Shatter is pinned to version ${pinned} of the markup editor, but products/collide/app/package.json says ${JSON.stringify(actual)}. Bump src/collide/pinned.ts on purpose and run every Shatter suite with it.`;
}
