// SPDX-License-Identifier: AGPL-3.0-only
// The two things every reference spec runs against (modelled on Collide's reference/targets.ts).
export type Target = "design" | "app";

export interface RefOptions {
  /** Which one this Playwright project drives. */
  target: Target;
  /** Where it is: the design screen's http address, or the app's http address. */
  targetUrl: string;
}

/** The app as built by `vite build`, served by `vite preview`. */
export const APP_PORT = 4173;

/**
 * The design screens, served read only over http from products/netting/desktop (the folder that holds `os/` and
 * `apps/distill/`). Over file:// the design's <dc-import> pieces (LeftNav, TabBar, RightPanel, StatusBar) fail to load
 * ("Failed to fetch") and only the editor body renders, so the harness must serve it. The page is
 * `/apps/distill/Main.dc.html`.
 */
export const DESIGN_PORT = 4180;
export const DESIGN_PATH = "/apps/distill/Main.dc.html";

/** Everything the harness writes (gitignored), relative to the app folder. */
export const OUT_DIR = "reference-out";
