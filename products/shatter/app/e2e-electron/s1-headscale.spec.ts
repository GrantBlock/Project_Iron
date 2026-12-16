import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// S1 acceptance (Lydia, written before the code): the Headscale server address in Settings, passed to the Tailscale client on
// Connect (`xvfb-run -a pnpm e2e:electron`), with the T3 fake CLI tests/fixtures/fake-tailscale.mjs. Contract: tickets/S1-CONTRACT.md.
//
// What the app must provide:
//   - Settings tab (left panel, button "Settings"): a text input named "Headscale server" in the Settings card, the Settings bar's
//     Save stores it as `headscaleUrl` in settings.json (user-data folder); an invalid value shows an alert and disables Save.
//   - Connect (left panel button "Connect") runs the CLI with exactly ["up", "--login-server", "<url>"] when set, ["up"] when empty.
//   - The value is read again after a restart (same user-data folder).
// The fake CLI appends every call's argv as one JSON array per line to env SHATTER_FAKE_TAILSCALE_LOG (fixture extension for S1).

const fixtures = fileURLToPath(new URL("../tests/fixtures/", import.meta.url));
const appDir = fileURLToPath(new URL("..", import.meta.url));
const rootOnLinux = process.platform === "linux" && process.getuid?.() === 0;
const URL1 = "https://headscale.example.test";

test.skip(process.platform === "win32", "the fake CLI wrapper is a POSIX sh script; Windows uses real Tailscale (TESTER-NOTES)");

function fakeCli() {
  const dir = mkdtempSync(join(tmpdir(), "shatter-s1-cli-"));
  const stateFile = join(dir, "state.json");
  const log = join(dir, "argv.log");
  copyFileSync(join(fixtures, "tailscale", "state-stopped.json"), stateFile);
  const bin = join(dir, "tailscale");
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${join(fixtures, "fake-tailscale.mjs")}" "$@"\n`);
  chmodSync(bin, 0o755);
  return {
    bin,
    stateFile,
    log,
    /** argv of every `up` call so far */
    ups: () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) : []).filter((a) => a[0] === "up"),
    setBackend: (backend: string) => writeFileSync(stateFile, JSON.stringify({ ...JSON.parse(readFileSync(stateFile, "utf8")), backend })),
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

interface Booted {
  app: ElectronApplication;
  page: Page;
  stop(): Promise<void>;
}
/** Starts the app on a given user-data folder (the same folder again = a restart). */
async function boot(userData: string, cli: ReturnType<typeof fakeCli>): Promise<Booted> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== "SHATTER_DEV_URL") env[k] = v;
  Object.assign(env, { SHATTER_E2E: "1", SHATTER_TAILSCALE_BIN: cli.bin, SHATTER_FAKE_TAILSCALE_STATE: cli.stateFile, SHATTER_FAKE_TAILSCALE_LOG: cli.log });
  const args = [appDir, `--user-data-dir=${userData}`];
  if (rootOnLinux) args.push("--no-sandbox");
  const app = await electron.launch({ args, env });
  const page = await app.firstWindow();
  await page.waitForFunction(() => typeof (window as unknown as { __shatter?: { state?: unknown } }).__shatter?.state === "function");
  return { app, page, stop: () => app.close().catch(() => undefined) };
}

const sessionsPane = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const settings = (page: Page) => page.getByTestId("settings");
const field = (page: Page) => settings(page).getByRole("textbox", { name: "Headscale server", exact: true });
const saveBtn = (page: Page) => settings(page).getByRole("button", { name: "Save", exact: true });
const openSettings = async (page: Page) => {
  await sessionsPane(page).getByRole("button", { name: "Settings", exact: true }).click();
  await expect(settings(page)).toBeVisible();
};
const closeSettings = (page: Page) => settings(page).getByRole("button", { name: "Close", exact: true }).click();
const light = (page: Page) => page.getByRole("banner").getByRole("status", { name: "Mesh VPN" });
const connect = (page: Page) => page.getByTestId("sidebar").getByRole("button", { name: "Connect", exact: true }).click();
const disconnect = (page: Page) => page.getByTestId("sidebar").getByRole("button", { name: "Disconnect", exact: true }).click();

async function setField(page: Page, value: string) {
  await openSettings(page);
  await field(page).fill(value);
  await saveBtn(page).click();
  await expect(saveBtn(page)).toBeDisabled();
  await closeSettings(page);
}

test("Settings shows the empty field with its placeholder and hint; an invalid value shows an error and disables Save", async () => {
  const cli = fakeCli();
  const userData = mkdtempSync(join(tmpdir(), "shatter-s1-ud-"));
  const b = await boot(userData, cli);
  try {
    await openSettings(b.page);
    await expect(field(b.page)).toHaveValue("");
    await expect(field(b.page)).toHaveAttribute("placeholder", "[headscale-url]");
    await expect(settings(b.page).getByText("Leave empty to use the Tailscale client's current server.")).toBeVisible();
    await expect(saveBtn(b.page)).toBeDisabled();

    for (const bad of ["https://user:pw@headscale.example.test", "ftp://headscale.example.test", "headscale.example.test"]) {
      await field(b.page).fill(bad);
      await expect(settings(b.page).getByRole("alert")).toBeVisible();
      await expect(saveBtn(b.page)).toBeDisabled();
    }
    await field(b.page).fill(URL1);
    await expect(settings(b.page).getByRole("alert")).toHaveCount(0);
    await expect(saveBtn(b.page)).toBeEnabled();
  } finally {
    await b.stop();
    cli.remove();
    rmSync(userData, { recursive: true, force: true });
  }
});

test("set, Save, Connect: the fake CLI got --login-server <url>; restart keeps it; clear, Connect: the fake got a plain up", async () => {
  const cli = fakeCli();
  const userData = mkdtempSync(join(tmpdir(), "shatter-s1-ud-"));
  let b: Booted | null = null;
  let again: Booted | null = null;
  try {
    b = await boot(userData, cli);
    await expect(light(b.page)).toHaveAttribute("data-state", "off");

    // 1. Set, Save, Connect.
    await setField(b.page, URL1);
    expect(JSON.parse(readFileSync(join(userData, "settings.json"), "utf8")).headscaleUrl).toBe(URL1);
    expect(cli.ups()).toEqual([]);
    await connect(b.page);
    await expect(light(b.page)).toHaveAttribute("data-state", "connected", { timeout: 8000 });
    expect(cli.ups()).toEqual([["up", "--login-server", URL1]]);
    await disconnect(b.page);
    await expect(light(b.page)).toHaveAttribute("data-state", "off", { timeout: 8000 });
    expect(cli.ups()).toHaveLength(1); // down is unchanged and adds no `up`

    // 2. Restart (same user-data folder): the value is still there and is used.
    await b.stop();
    b = null;
    cli.setBackend("Stopped");
    again = await boot(userData, cli);
    await openSettings(again.page);
    await expect(field(again.page)).toHaveValue(URL1);
    await closeSettings(again.page);
    await connect(again.page);
    await expect(light(again.page)).toHaveAttribute("data-state", "connected", { timeout: 8000 });
    expect(cli.ups()).toEqual([["up", "--login-server", URL1], ["up", "--login-server", URL1]]);
    await disconnect(again.page);
    await expect(light(again.page)).toHaveAttribute("data-state", "off", { timeout: 8000 });

    // 3. Clear it: Connect runs a plain `up`, argv identical to T3's.
    await setField(again.page, "");
    expect(JSON.parse(readFileSync(join(userData, "settings.json"), "utf8")).headscaleUrl).toBe("");
    await connect(again.page);
    await expect(light(again.page)).toHaveAttribute("data-state", "connected", { timeout: 8000 });
    expect(cli.ups().at(-1)).toEqual(["up"]);
    expect(cli.ups()).toHaveLength(3);
  } finally {
    await b?.stop();
    await again?.stop();
    cli.remove();
    rmSync(userData, { recursive: true, force: true });
  }
});

test("a bad value written into settings.json by hand reads as empty: Connect runs a plain up and the field is empty", async () => {
  const cli = fakeCli();
  const userData = mkdtempSync(join(tmpdir(), "shatter-s1-ud-"));
  writeFileSync(join(userData, "settings.json"), `${JSON.stringify({ mode: "host", port: 3600, host: "", saveLocation: "", headscaleUrl: "https://user:pw@headscale.example.test" })}\n`);
  const b = await boot(userData, cli);
  try {
    await openSettings(b.page);
    await expect(field(b.page)).toHaveValue("");
    await closeSettings(b.page);
    await connect(b.page);
    await expect(light(b.page)).toHaveAttribute("data-state", "connected", { timeout: 8000 });
    expect(cli.ups()).toEqual([["up"]]);
    expect(readFileSync(join(cli.log), "utf8")).not.toContain("user:pw");
  } finally {
    await b.stop();
    cli.remove();
    rmSync(userData, { recursive: true, force: true });
  }
});
