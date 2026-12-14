// SPDX-License-Identifier: AGPL-3.0-only
// The two things every reference spec runs against (modelled on Collide's reference/targets.ts).
export type Target = "prototype" | "app";

export interface RefOptions {
  /** Which one this Playwright project drives. */
  target: Target;
  /** Where it is: the prototype's file:// address, or the app's http address. */
  targetUrl: string;
}

/** The app as built by `vite build`, served by `vite preview`. */
export const APP_PORT = 4173;

/** Everything the harness writes (gitignored), relative to the app folder. */
export const OUT_DIR = "reference-out";
