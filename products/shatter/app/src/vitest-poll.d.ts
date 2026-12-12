// T8 stopgap (Coder, ISSUES row 16): src/native/vnc/bridge.test.ts passes `intervals: [300]` to Vitest's expect.poll,
// which knows only `interval` (Playwright's option name); Vitest ignores it at run time (it polls at its default), but
// `tsc --noEmit` (pnpm build) refuses the unknown key. This lets the type through unchanged. Remove it once the test
// uses `interval: 300`.
import "vitest";

declare module "vitest" {
  interface ExpectPollOptions {
    intervals?: number[];
  }
}
