import { expect, test, type Page } from "@playwright/test";
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./launch";

// T3 acceptance (Lydia, written before the code): the Electron app drives the Tailscale CLI
// (`xvfb-run -a pnpm e2e:electron`), here the fake CLI tests/fixtures/fake-tailscale.mjs.
//
// What the app must provide:
//   - The main process finds the CLI through env SHATTER_TAILSCALE_BIN (A) when set, else `tailscale` on PATH
//     (src/native/adapters/tailscale.ts, tailscaleBin), runs it without a shell (execFile), and runs the watcher
//     (src/native/vpnWatcher.ts, poll every 2 s) in the main process; the window gets the snapshot over IPC and
//     Connect / Disconnect go back over IPC to up() / down() (bridge channels are Hrongar's choice; add them to
//     bridge.ts and preload.cjs).
//   - The same UI and hook as e2e/t3-vpn.spec.ts: header role="status" named "Mesh VPN" with text
//     Off | Connecting | Connected | Dropped | Not installed and data-state; left panel (data-testid="sidebar") button
//     "Connect" / "Disconnect"; list named "Nodes"; __shatter.state().vpn = { state, self, nodes: [{ name, address, online }] }.
//   - No browser fake in Electron: window.__shatterFake is undefined.
//   - A missing CLI shows "Not installed" and a fix message that says to install Tailscale, visible in the window.
//
// The fake reads its state file from env SHATTER_FAKE_TAILSCALE_STATE (passed to the app, inherited by the CLI).
// SHATTER_TAILSCALE_BIN points to a small wrapper that runs the fake with this Node (a POSIX sh script; Windows
// is checked by hand with real Tailscale, TESTER-NOTES).

type Vpn = { state: string; self: { name: string; address: string; online: boolean } | null; nodes: { name: string; address: string; online: boolean }[] };
type W = { __shatter?: { state?: () => { vpn?: Vpn } }; __shatterFake?: unknown };

const fixtures = fileURLToPath(new URL("../tests/fixtures/", import.meta.url));
const LABEL: Record<string, string> = { off: "Off", connecting: "Connecting", connected: "Connected", dropped: "Dropped", "not-installed": "Not installed" };

test.skip(process.platform === "win32", "the fake CLI wrapper is a POSIX sh script; Windows uses real Tailscale (TESTER-NOTES)");

function fakeCli() {
  const dir = mkdtempSync(join(tmpdir(), "shatter-t3-cli-"));
  const stateFile = join(dir, "state.json");
  copyFileSync(join(fixtures, "tailscale", "state-stopped.json"), stateFile);
  const bin = join(dir, "tailscale");
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${join(fixtures, "fake-tailscale.mjs")}" "$@"\n`);
  chmodSync(bin, 0o755);
  return {
    bin,
    stateFile,
    read: () => JSON.parse(readFileSync(stateFile, "utf8")) as { backend: string },
    write: (patch: Record<string, unknown>) => writeFileSync(stateFile, JSON.stringify({ ...JSON.parse(readFileSync(stateFile, "utf8")), ...patch })),
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

const vpn = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!().vpn);
const light = (page: Page) => page.getByRole("banner").getByRole("status", { name: "Mesh VPN" });
const sidebar = (page: Page) => page.getByTestId("sidebar");

async function expectState(page: Page, state: string, timeout = 5000) {
  await expect(light(page)).toHaveText(new RegExp(`^\\s*${LABEL[state]}\\s*$`), { timeout });
  await expect(light(page)).toHaveAttribute("data-state", state);
  await expect.poll(async () => (await vpn(page))?.state, { timeout }).toBe(state);
}

async function ready(page: Page) {
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
}

test("with the fake CLI: off → Connect → connected, Nodes shows the fake peers; a drop shows; Disconnect → off", async () => {
  const cli = fakeCli();
  const { app, close } = await launch({ env: { SHATTER_TAILSCALE_BIN: cli.bin, SHATTER_FAKE_TAILSCALE_STATE: cli.stateFile } });
  try {
    const page = await app.firstWindow();
    await ready(page);
    expect(await page.evaluate(() => typeof (window as unknown as W).__shatterFake)).toBe("undefined");
    await expectState(page, "off");

    await sidebar(page).getByRole("button", { name: "Connect", exact: true }).click();
    await expectState(page, "connected", 5000);
    expect(cli.read().backend).toBe("Running");

    const items = sidebar(page).getByRole("list", { name: "Nodes" }).getByRole("listitem");
    await expect(items).toHaveCount(3);
    const texts = (await items.allTextContents()).map((t) => t.replace(/\s+/g, " "));
    expect(texts[0]).toContain("pc-1");
    expect(texts[1]).toContain("pc-2");
    expect(texts[1]).toMatch(/\bonline\b/i);
    expect(texts[2]).toContain("pc-3");
    expect(texts[2]).toMatch(/\boffline\b/i);
    expect(await vpn(page)).toEqual({
      state: "connected",
      self: { name: "pc-1", address: "100.64.0.1", online: true },
      nodes: [
        { name: "pc-1", address: "100.64.0.1", online: true },
        { name: "pc-2", address: "100.64.0.2", online: true },
        { name: "pc-3", address: "100.64.0.3", online: false },
      ],
    });

    // The route drops outside Shatter: shown within 5 s.
    cli.write({ backend: "Stopped" });
    await expectState(page, "dropped", 5000);

    await sidebar(page).getByRole("button", { name: "Disconnect", exact: true }).click();
    await expectState(page, "off");
    expect(cli.read().backend).toBe("Stopped");
  } finally {
    await close();
    cli.remove();
  }
});

test("a missing CLI shows Not installed with a fix message", async () => {
  const dir = mkdtempSync(join(tmpdir(), "shatter-t3-none-"));
  const { app, close } = await launch({ env: { SHATTER_TAILSCALE_BIN: join(dir, "no-such-tailscale") } });
  try {
    const page = await app.firstWindow();
    await ready(page);
    await expectState(page, "not-installed");
    await expect(page.getByText(/install tailscale/i).first()).toBeVisible();
    expect(await vpn(page)).toEqual({ state: "not-installed", self: null, nodes: [] });
  } finally {
    await close();
    rmSync(dir, { recursive: true, force: true });
  }
});
