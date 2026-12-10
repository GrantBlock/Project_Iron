import { test as base, expect, type Browser, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";

/**
 * Target-agnostic fixture. The page under test comes from
 *   DESIGNER_TARGET_URL   (default: the prototype's file:// URL, frame model; see README)
 *   DESIGNER_TARGET_NAME  (default "prototype"; names the screenshot folder)
 *   DESIGNER_SHOTS_DIR    (default reference/shots/<target>/)
 */
const here = path.resolve(__dirname, "..");
// ?project=frame: an id with no cell render, so the prototype shows its own
// palletizer frame model (6 parts, 3 versions) instead of loading the cell
// render from unpkg.com (README, "Which prototype model").
export const PROTOTYPE_URL =
  pathToFileURL(path.resolve(here, "../prototype/exports/P08-3d-viewer/index.html")).href + "?project=frame";
export const TARGET_URL = process.env.DESIGNER_TARGET_URL || PROTOTYPE_URL;
export const TARGET_NAME = process.env.DESIGNER_TARGET_NAME || "prototype";
export const SHOTS_DIR = process.env.DESIGNER_SHOTS_DIR || path.join(here, "shots", TARGET_NAME);

export const DESKTOP = { width: 1440, height: 860 };
export const PHONE = { width: 400, height: 800 };
/** A phone: 400x800, touch, coarse pointer. */
export const PHONE_CONTEXT = { viewport: PHONE, isMobile: true, hasTouch: true };

export type Msg = { role: "user" | "assistant"; text: string };
export type Part = { name: string; bodies: number; shown: boolean };
export type DesignerState = {
  version: string;
  versions: string[];
  parts: Part[];
  selected: string | null;
  hidden: string[];
  view: "iso" | "front" | "top" | "right" | null;
  display: "shaded" | "wire";
  camera: { yaw: number; pitch: number } | null;
  tab: "chat" | "parts" | "details";
  details: { title: string; rows: Record<string, string> };
  messages: Msg[];
  busy: boolean;
  phone: boolean;
  canvas: { width: number; height: number } | null;
};

/** The sample design the specs assume (prototype frame model). */
export const PARTS: Part[] = [
  { name: "Frame", bodies: 10, shown: true },
  { name: "Roller bed", bodies: 14, shown: true },
  { name: "Guard rails", bodies: 8, shown: true },
  { name: "Gearbox", bodies: 1, shown: true },
  { name: "Drive motor", bodies: 1, shown: true },
  { name: "Control box", bodies: 1, shown: true },
];
export const VERSIONS = ["Original", "Alternative A", "Alternative B"];

async function open(page: Page) {
  await page.goto(TARGET_URL);
  // Setup gate: fail fast and readably when the target does not load its design.
  await page
    .waitForFunction(
      () => {
        const d = (window as any).__designer;
        return !!d && d.state().parts.length > 0;
      },
      undefined,
      { timeout: 10_000 },
    )
    .catch((e) => {
      throw new Error(`design did not load: no parts in __designer.state() after 10 s at ${TARGET_URL}\n${e}`);
    });
}

export const test = base.extend<{ designer: Page }>({
  designer: async ({ page }, use) => {
    await open(page);
    await use(page);
  },
});
export { expect };

export const state = (page: Page): Promise<DesignerState> =>
  page.evaluate(() => (window as any).__designer.state());

/** Polls one field of the hook state. */
export const poll = <T>(page: Page, pick: (s: DesignerState) => T, timeout = 5000) =>
  expect.poll(async () => pick(await state(page)), { timeout });

/**
 * Screenshots at 1440x860 (desktop context) and 400x800 (phone context: touch,
 * coarse pointer). Each size opens the target fresh and runs `setup` first, so
 * the phone shot shows the real phone layout, not a squeezed desktop.
 */
export async function shots(browser: Browser, name: string, setup: (page: Page) => Promise<void> = async () => {}) {
  mkdirSync(SHOTS_DIR, { recursive: true });
  for (const [tag, opts] of [
    ["1440x860", { viewport: DESKTOP }],
    ["400x800", PHONE_CONTEXT],
  ] as const) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    await open(page);
    await setup(page);
    await page.waitForTimeout(400); // camera animations finish
    await page.screenshot({ path: path.join(SHOTS_DIR, `${name}-${tag}.png`) });
    await ctx.close();
  }
}

/* ---- the selector contract (README) ---- */
export const sidebar = (page: Page) => page.getByRole("complementary", { name: "Sidebar" });
export const panel = (page: Page) => page.getByRole("complementary", { name: "Designer" });
export const view3d = (page: Page) => page.getByRole("img", { name: /^3D model/ });
export const versionStrip = (page: Page) => page.getByRole("group", { name: "Versions" });
export const versionChip = (page: Page, name: string) =>
  versionStrip(page).getByRole("button", { name: new RegExp(`^${name}\\b`) });
export const viewBtn = (page: Page, name: "Iso" | "Front" | "Top" | "Right") =>
  page.getByRole("group", { name: "Standard views" }).getByRole("button", { name, exact: true });
export const displayBtn = (page: Page, name: "Shaded" | "Wire") =>
  page.getByRole("group", { name: "Display" }).getByRole("button", { name, exact: true });
export const fitBtn = (page: Page) => page.getByRole("button", { name: "Fit to view" });
export const tabBtn = (page: Page, name: "Chat" | "Parts" | "Details") =>
  page.getByRole("group", { name: "Panel" }).getByRole("button", { name, exact: true });
/** A part row in the Parts tab (a pressable row whose name starts with the part name). */
export const partRow = (page: Page, name: string) =>
  panel(page).getByRole("button", { name: new RegExp(`^${name}\\b`) });
export const eyeBtn = (page: Page, verb: "Hide" | "Show", name: string) =>
  panel(page).getByRole("button", { name: `${verb} ${name}`, exact: true });
export const chatLog = (page: Page) => page.getByRole("log", { name: "Design chat" });
/** Desktop composer (in the Chat tab). */
export const composer = (page: Page) => panel(page).getByRole("textbox", { name: "Describe a change" });
export const sendBtn = (page: Page) => panel(page).getByRole("button", { name: "Send" });
/** Phone composer (the dock at the bottom). */
export const dockInput = (page: Page) => page.getByRole("textbox", { name: "Ask about this model" });
/** On a phone the only visible Send button is the dock's. */
export const dockSend = (page: Page) => page.getByRole("button", { name: "Send" }).filter({ visible: true });

/** PNG of the 3D view area, to compare before / after. */
export const viewImage = (page: Page) => view3d(page).screenshot({ animations: "disabled" });

/** Waits until the camera stops moving (two equal readings 150 ms apart). */
export async function settle(page: Page) {
  let last = JSON.stringify((await state(page)).camera);
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const now = JSON.stringify((await state(page)).camera);
    if (now === last) return;
    last = now;
  }
}
