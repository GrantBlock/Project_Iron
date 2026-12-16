// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator, Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import type { Clip } from "../src/contract";
import { expect, test as base } from "./fixture";

// Helpers of the T6 reference spec (Lydia). They use only the roles, names and test ids of test/T6-CONTRACT.md that the
// prototype also has (the shim, `test/T6-proto-shim-additions.js.txt`, adds the test ids to the prototype's DOM at runtime).

const refDir = fileURLToPath(new URL(".", import.meta.url));

export type TypeName = "all" | "text" | "images" | "code";

/** `window.__jolt.state().clips` (test/T6-CONTRACT.md section 2), on both targets. */
export interface T6State {
  clips: { count: number; filter: TypeName };
  columns: { open: "expanded" | "collapsed"; clipboard: "expanded" | "collapsed" };
}
export const stateT6 = (page: Page): Promise<T6State> => page.evaluate(() => (window as unknown as { __jolt: { state(): T6State } }).__jolt.state());

export const panel = (page: Page): Locator => page.getByTestId("col-clipboard");
export const rows = (page: Page): Locator => panel(page).getByTestId("clip-row");
export const section = (page: Page, which: "pinned" | "recent"): Locator => panel(page).locator(`[data-testid="clip-section"][data-section="${which}"]`);
export const filterButton = (page: Page, name: "All" | "Text" | "Images" | "Code"): Locator => panel(page).getByTestId("clip-filters").getByRole("button", { name, exact: true });

/** The prototype's sample counts are its own; the app target is fed by this fake Agent (a few clips of each kind). */
const HASH = "0".repeat(64);
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
function clip(id: string, minutesAgo: number, o: Partial<Clip>): Clip {
  const content = o.content;
  return {
    id,
    deviceId: "dev-1",
    sourceApp: "other-app",
    capturedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    type: "text",
    preview: content ?? "",
    size: content?.length ?? PNG.length,
    sha256: HASH,
    filter: { status: "clean" },
    ...o,
  };
}
export const APP_SEED: { clip: Clip; blob?: Uint8Array }[] = [
  { clip: clip("ref-text", 2, { content: "tailscale up --login-server https://netting.home:443", sourceApp: "other-app" }) },
  { clip: clip("ref-md", 14, { type: "markdown", content: "## Picker rules\n- Collide Recent: md and snips", deviceId: "dev-2", sourceApp: "claude-code" }) },
  { clip: clip("ref-img", 38, { type: "image", blobRef: "ref-img-blob", deviceId: "dev-3", sourceApp: "other-app" }), blob: PNG },
  { clip: clip("ref-code", 62, { content: 'const accept = host === "frag" ? ["image/*"] : ["text/markdown", "image/png"];', deviceId: "dev-2", sourceApp: "other-app" }) },
  { clip: clip("ref-text2", 125, { content: "Jolt flame #E25822", sourceApp: "shatter" }) },
  // R2-5: v2's This PC also holds a blocked stub (Delete only); the app's Agent holds one too.
  { clip: clip("ref-stub", 90, { size: 0, preview: "", filter: { status: "blocked", reason: "os-private" }, sourceApp: "other-app" }) },
];

interface Fixtures {
  /** Load the target with clips in it: the prototype's own sample clips, or the app on its own fake Agent holding APP_SEED. */
  openClips: () => Promise<void>;
}

export const test = base.extend<Fixtures>({
  openClips: async ({ page, target, targetUrl }, use) => {
    const stops: (() => Promise<void>)[] = [];
    await use(async () => {
      if (target === "prototype") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.goto(targetUrl);
      } else {
        // The harness's shared fakes (global-setup.ts) have no way to seed clips from a spec, so this test runs its own pair.
        const { start: startCore } = await import("../test/fakes/fakeCore");
        const { start: startAgent } = await import("../test/fakes/fakeAgent");
        const core = await startCore({});
        const agent = await startAgent({ coreUrl: core.url });
        stops.push(() => agent.stop(), () => core.stop());
        for (const s of APP_SEED) await agent.capture(s.clip, s.blob);
        const url = new URL(targetUrl);
        url.searchParams.set("agent", agent.url);
        await page.goto(url.toString());
      }
      await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
      await page.getByTestId("collapse-clipboard").waitFor({ state: "attached" });
      // the panel has its rows (the app gets them from the Agent a moment after it starts)
      await expect.poll(async () => (await stateT6(page)).clips.count, { message: "clips in the panel" }).toBeGreaterThan(0);
    });
    for (const stop of stops.reverse()) await stop().catch(() => undefined);
  },
});

export { expect };
