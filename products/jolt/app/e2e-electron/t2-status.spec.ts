// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { launch } from "./launch";

// T2 acceptance (Lydia, written before the app): Netting status in the Electron app (`xvfb-run -a pnpm e2e:electron`).
// Full contract: test/CONTRACT-TESTS.md. What the app must provide:
//
//   - JOLT_FAKES=1 (unpackaged only; ignored by a packaged app): the main process starts the in-process fake core and
//     fake Agent (test/fakes/fakeCore.ts, fakeAgent.ts, on free ports, the Agent pointed at the core) and points its
//     Agent client (src/native/agentClient.ts) at the fake Agent.
//   - JOLT_E2E=1 + JOLT_FAKES=1: globalThis.__joltMain.fakes = {
//       core:  { url, port, stop(): Promise<void>, start(): Promise<void>, setOnline(deviceId, online) },
//       agent: { url, port, stop(): Promise<void>, start(): Promise<void>, capture(clip, blob?) } }
//     the very objects returned by the fakes' start(). Without JOLT_FAKES=1 there is no `fakes` field; without JOLT_E2E=1
//     there is no __joltMain at all.
//   - preload bridge: window.jolt.netting = {
//       status(): Promise<{ state: "connected" | "connecting" | "unreachable"; coreReachable: boolean }>,
//       onStatus(cb: (s: { state; coreReachable }) => void): () => void  /* returns an unsubscribe function */ }
//     status() answers the current state; onStatus calls cb on every change (not necessarily on subscribe).
//   - the same pill, state().netting and unreachable markers as the browser build (see e2e/t2-status.spec.ts header):
//     data-testid="netting-pill" (text and data-state: connected | connecting | unreachable), __jolt.state().netting,
//     data-testid="sidebar-shared" and "sidebar-devices" with data-offline="true" while unreachable ("false" otherwise),
//     data-testid="location-suffix" with the text "offline" while unreachable.
//   - the Agent client polls GET /v1/status every 2 s and listens to core.status: unreachable within 5 s of the fake core
//     stopping, connected again within 5 s of its start().

type Hooked = { __jolt?: { state?: () => { netting?: string } } };
type Status = { state: string; coreReachable: boolean };
type NettingBridge = { netting?: { status?: () => Promise<Status>; onStatus?: (cb: (s: Status) => void) => unknown } };
type Fake = { url: string; port: number; stop(): Promise<void>; start(): Promise<void> };
type MainHook = { fakes?: { core?: Fake; agent?: Fake } };

const pill = (page: Page): Locator => page.getByTestId("netting-pill");
const netting = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__jolt!.state!().netting);

async function expectState(page: Page, want: "connected" | "unreachable", timeout = 5000) {
  await expect(pill(page)).toHaveAttribute("data-state", want, { timeout });
  await expect(pill(page)).toHaveText(new RegExp(`^\\s*${want}\\s*$`, "i"));
  await expect.poll(() => netting(page), { timeout }).toBe(want);
}

test("with the fakes up the pill says connected, state().netting is connected, the bridge answers", async () => {
  const { app, close } = await launch({ env: { JOLT_FAKES: "1" } });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__jolt?.state === "function");
    await expect(pill(page)).toBeVisible();
    await expectState(page, "connected");
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "false");
    await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "false");
    const shape = await page.evaluate(async () => {
      const n = (window as unknown as { jolt: NettingBridge }).jolt.netting!;
      const s = await n.status!();
      return { status: s, onStatus: typeof n.onStatus, status_fn: typeof n.status };
    });
    expect(shape).toEqual({ status: { state: "connected", coreReachable: true }, onStatus: "function", status_fn: "function" });
    const fakes = await app.evaluate(() => {
      const f = (globalThis as unknown as { __joltMain?: MainHook }).__joltMain?.fakes;
      return { core: f?.core?.url, agent: f?.agent?.url };
    });
    expect(fakes.core).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(fakes.agent).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  } finally {
    await close();
  }
});

test("stopping the fake core shows unreachable within 5 s; starting it again returns to connected within 5 s", async () => {
  const { app, close } = await launch({ env: { JOLT_FAKES: "1" } });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__jolt?.state === "function");
    await expectState(page, "connected");
    // onStatus sees every change, in order.
    await page.evaluate(() => {
      const w = window as unknown as { jolt: { netting: Required<NettingBridge>["netting"] }; __t2seen: string[] };
      w.__t2seen = [];
      w.jolt.netting.onStatus!((s) => w.__t2seen.push(s.state));
    });

    await app.evaluate(() => (globalThis as unknown as { __joltMain: { fakes: { core: Fake } } }).__joltMain.fakes.core.stop());
    await expectState(page, "unreachable", 5000);
    expect(await page.evaluate(() => (window as unknown as { jolt: { netting: { status(): Promise<Status> } } }).jolt.netting.status())).toEqual({
      state: "unreachable",
      coreReachable: false,
    });

    await app.evaluate(() => (globalThis as unknown as { __joltMain: { fakes: { core: Fake } } }).__joltMain.fakes.core.start());
    await expectState(page, "connected", 5000);
    const seen = await page.evaluate(() => (window as unknown as { __t2seen: string[] }).__t2seen);
    expect(seen).toContain("unreachable");
    expect(seen.lastIndexOf("connected")).toBeGreaterThan(seen.indexOf("unreachable"));
    expect(seen.every((s) => ["connected", "connecting", "unreachable"].includes(s))).toBe(true);
  } finally {
    await close();
  }
});

test("while unreachable, Shared and Other devices are marked offline and the location suffix reads offline", async () => {
  const { app, close } = await launch({ env: { JOLT_FAKES: "1" } });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__jolt?.state === "function");
    await expectState(page, "connected");
    await expect(page.getByTestId("location-suffix")).not.toHaveText(/^\s*offline\s*$/);
    await app.evaluate(() => (globalThis as unknown as { __joltMain: { fakes: { core: Fake } } }).__joltMain.fakes.core.stop());
    await expectState(page, "unreachable", 5000);
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("location-suffix")).toHaveText(/^\s*offline\s*$/);
    await app.evaluate(() => (globalThis as unknown as { __joltMain: { fakes: { core: Fake } } }).__joltMain.fakes.core.start());
    await expectState(page, "connected", 5000);
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "false");
    await expect(page.getByTestId("location-suffix")).not.toHaveText(/^\s*offline\s*$/);
  } finally {
    await close();
  }
});

test("the fake controls exist only with JOLT_E2E=1 (and JOLT_FAKES=1 for the fakes)", async () => {
  const withFakesOnly = await launch({ e2e: false, env: { JOLT_FAKES: "1" } });
  try {
    const page = await withFakesOnly.app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__jolt?.state === "function");
    // The fakes still run (the pill connects) but the main process exposes no test hook.
    await expectState(page, "connected");
    expect(await withFakesOnly.app.evaluate(() => typeof (globalThis as unknown as { __joltMain?: unknown }).__joltMain)).toBe("undefined");
  } finally {
    await withFakesOnly.close();
  }
  const e2eOnly = await launch();
  try {
    expect(await e2eOnly.app.evaluate(() => typeof (globalThis as unknown as { __joltMain?: MainHook }).__joltMain?.fakes)).toBe("undefined");
  } finally {
    await e2eOnly.close();
  }
});
