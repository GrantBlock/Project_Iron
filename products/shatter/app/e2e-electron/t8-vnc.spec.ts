import { expect, test, type Page } from "@playwright/test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./launch";

// T8 acceptance (Lydia, written before the code): the real chain in Electron (`xvfb-run -a pnpm e2e:electron`):
// noVNC in the window → the host's bridge in the main process → the VNC server the Shatter helper starts.
//
// TWO SERVERS (A), because UltraVNC is Windows-only and the cloud box has a virtual screen:
//   1. The helper's own server, with the FAKE: env SHATTER_VNC_BIN points to a wrapper that runs
//      tests/fixtures/fake-rfb.mjs (an RFB 3.8 server; read its header) in place of UltraVNC. This is what the ticket's
//      "Disconnect stops the helper's fake VNC server" and "View only: no key or pointer event reaches the server;
//      Control: they do" need, because the fake logs every key and pointer event it receives and its own start and exit
//      (env SHATTER_FAKE_VNC_LOG). The mesh address comes from the fake Tailscale CLI of T3 (tests/fixtures/fake-tailscale.mjs:
//      pc-1 = 100.64.0.1); the fake really listens on 127.0.0.1 (env SHATTER_FAKE_VNC_LISTEN) because 100.64.0.1 does not
//      exist here, and logs the address it was asked to bind.
//   2. A REAL x11vnc (installed in the cloud box with `apt-get install -y x11vnc`) on the display xvfb-run gives the app:
//      the frame is the app's own window. Skipped (with the reason) only where x11vnc or a display is missing. The helper
//      does not start for it: a port that already answers is only connected to, and Disconnect never stops it.
//
// What the app must provide (the UI and hook are those of e2e/t8-vnc.spec.ts, reference/HOOK.md "Fields added in T8"):
//   - The Shatter host's server (port in settings.json, T2) also answers the bridge: WebSocket upgrade `/vnc?target=host:port`
//     (src/native/vnc/bridge.ts); the renderer gets its URL from the preload bridge. `allow` (A): the target is this PC
//     (127.0.0.1 / localhost / own mesh address or node name) or one of the mesh's nodes.
//   - Opening a vnc shortcut whose host is this PC and whose port does not answer asks the helper (src/native/helper) to
//     start the VNC server on the mesh address: needs the mesh VPN connected, else an alert whose text mentions the VPN and
//     nothing is started (D18). The helper's password is generated, kept in Credential Manager (here the fake file of env
//     SHATTER_FAKE_CREDENTIALS, a JSON object { "Shatter VNC": <password> }) and given to the server in env
//     SHATTER_VNC_PASSWORD; it is never written to any Shatter file.
//   - Disconnect (session bar) closes the view and stops the helper's server when it started it (SIGTERM; the process
//     exits and the port refuses); a server the helper did not start is left running.

type Hooked = { __shatter?: { state?: () => { vnc: { state: string; frames: number; viewOnly: boolean; target: string | null }; viewer: { mode: string } } } };
type LogLine = { type: string; bind?: string; port?: number; listen?: string; hasPassword?: boolean; pid?: number; down?: boolean; key?: number; mask?: number; x?: number; y?: number };

const fixtures = fileURLToPath(new URL("../tests/fixtures/", import.meta.url));
const freePort = () => 40000 + Math.floor(Math.random() * 20000);
test.skip(process.platform === "win32", "the wrappers are POSIX sh scripts; Windows uses UltraVNC (TESTER-NOTES)");

function rig() {
  const dir = mkdtempSync(join(tmpdir(), "shatter-t8-"));
  const stateFile = join(dir, "state.json");
  copyFileSync(join(fixtures, "tailscale", "state-stopped.json"), stateFile);
  const tailscale = join(dir, "tailscale");
  writeFileSync(tailscale, `#!/bin/sh\nexec "${process.execPath}" "${join(fixtures, "fake-tailscale.mjs")}" "$@"\n`);
  const vncBin = join(dir, "fake-vnc");
  writeFileSync(vncBin, `#!/bin/sh\nexec "${process.execPath}" "${join(fixtures, "fake-rfb.mjs")}" "$@"\n`);
  chmodSync(tailscale, 0o755);
  chmodSync(vncBin, 0o755);
  const log = join(dir, "vnc.log");
  const creds = join(dir, "credentials.json");
  return {
    dir,
    log,
    creds,
    env: {
      SHATTER_TAILSCALE_BIN: tailscale,
      SHATTER_FAKE_TAILSCALE_STATE: stateFile,
      SHATTER_VNC_BIN: vncBin,
      SHATTER_FAKE_VNC_LOG: log,
      SHATTER_FAKE_VNC_LISTEN: "127.0.0.1",
      SHATTER_FAKE_CREDENTIALS: creds,
    },
    lines: (): LogLine[] => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as LogLine) : []),
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}
const answers = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = connect(port, "127.0.0.1", () => {
      s.destroy();
      resolve(true);
    });
    s.on("error", () => resolve(false));
  });
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function ready(page: Page) {
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
}
const vncState = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__shatter!.state!().vnc);
const bar = (page: Page) => page.getByRole("region", { name: "Viewing area", exact: true }).getByRole("toolbar", { name: "Session bar", exact: true });
const btn = (page: Page, name: string) => bar(page).getByRole("button", { name, exact: true });
async function newSessionWithVnc(page: Page, target: string) {
  await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
  const region = page.getByRole("region", { name: "Shortcuts", exact: true });
  await region.getByRole("button", { name: "Add shortcut", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Add shortcut", exact: true });
  await dlg.getByRole("textbox", { name: "Label", exact: true }).fill("Local VNC");
  await dlg.getByRole("combobox", { name: "Type", exact: true }).selectOption("vnc");
  await dlg.getByRole("textbox", { name: "Target", exact: true }).fill(target);
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
}
const openShortcut = (page: Page) => page.getByRole("region", { name: "Shortcuts", exact: true }).getByRole("button", { name: "Local VNC", exact: true }).click();
const canvasPixels = (page: Page) =>
  page.getByTestId("vnc-view").locator("canvas").first().evaluate((c: HTMLCanvasElement) => {
    const g = c.getContext("2d")!;
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4 * 7) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    return { w: c.width, h: c.height, distinct: seen.size };
  });
function filesUnder(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    const st = statSync(p, { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) {
      if (n !== "Cache" && n !== "Code Cache" && n !== "GPUCache" && n !== "node_modules") filesUnder(p, out);
    } else if (st.size < 5_000_000) out.push(p);
  }
  return out;
}

test("helper + bridge + noVNC with the fake server: frame, View only blocks input, Control passes it, Disconnect stops the server", async () => {
  const r = rig();
  const port = freePort();
  const { app, home, close } = await launch({ isolateHome: true, env: r.env, settings: (h) => ({ mode: "host", port: freePort(), host: "", saveLocation: join(h, "sessions") }) });
  try {
    const page = await app.firstWindow();
    await ready(page);
    await page.getByTestId("sidebar").getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page.getByRole("banner").getByRole("status", { name: "Mesh VPN" })).toHaveAttribute("data-state", "connected", { timeout: 8000 });
    await newSessionWithVnc(page, `127.0.0.1:${port}`);
    expect(await answers(port)).toBe(false);

    await openShortcut(page);
    await expect(page.getByTestId("vnc-view")).toBeVisible();
    await expect.poll(async () => (await vncState(page)).state, { timeout: 20_000 }).toBe("connected");

    // The helper started the (fake) server on the MESH address and gave it a password it keeps in the credential store.
    const start = r.lines().find((l) => l.type === "start")!;
    expect(start).toMatchObject({ bind: "100.64.0.1", port, hasPassword: true });
    const pid = start.pid!;
    expect(alive(pid)).toBe(true);
    const secret = (JSON.parse(readFileSync(r.creds, "utf8")) as Record<string, string>)["Shatter VNC"];
    expect(secret.length).toBeGreaterThanOrEqual(12);

    // A frame is drawn through the bridge: the canvas is not blank (left red, right blue).
    const px = await canvasPixels(page);
    expect([px.w, px.h]).toEqual([320, 240]);
    expect(px.distinct).toBeGreaterThanOrEqual(2);
    expect((await vncState(page)).frames).toBeGreaterThanOrEqual(1);

    // View only (the default): no key or pointer event reaches the server.
    await expect(btn(page, "View only")).toHaveAttribute("aria-pressed", "true");
    const box = (await page.getByTestId("vnc-view").locator("canvas").first().boundingBox())!;
    const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.click(c.x, c.y);
    await page.keyboard.press("a");
    await page.waitForTimeout(800);
    expect(r.lines().filter((l) => l.type === "key" || l.type === "pointer")).toEqual([]);

    // Control: they do.
    await btn(page, "Control").click();
    await expect(page.getByTestId("control-frame")).toBeVisible();
    await page.mouse.click(c.x, c.y);
    await page.keyboard.press("a");
    await expect.poll(() => r.lines().some((l) => l.type === "pointer" && ((l.mask ?? 0) & 1) === 1)).toBe(true);
    await expect.poll(() => r.lines().filter((l) => l.type === "key").map((l) => [l.down, l.key])).toEqual([[true, 0x61], [false, 0x61]]);
    await btn(page, "Send keys").click();
    await expect.poll(() => r.lines().filter((l) => l.type === "key" && l.key === 0xffff).length).toBe(2);

    // The password is nowhere in Shatter's files (user data, the save location, the home folder), only in the credential store.
    const leaks = filesUnder(home).filter((f) => f !== r.creds && readFileSync(f).includes(secret));
    expect(leaks).toEqual([]);

    // Disconnect stops the helper's fake server.
    await btn(page, "Disconnect").click();
    await expect(page.getByTestId("vnc-view")).toHaveCount(0);
    await expect.poll(() => r.lines().some((l) => l.type === "exit"), { timeout: 8000 }).toBe(true);
    await expect.poll(() => alive(pid), { timeout: 8000 }).toBe(false);
    expect(await answers(port)).toBe(false);
    expect((await vncState(page)).state).toBe("none");
  } finally {
    await close();
    r.remove();
  }
});

test("without the mesh VPN the helper does not start a server, and the user is told why (D18)", async () => {
  const r = rig();
  const port = freePort();
  const { app, close } = await launch({ isolateHome: true, env: r.env, settings: (h) => ({ mode: "host", port: freePort(), host: "", saveLocation: join(h, "sessions") }) });
  try {
    const page = await app.firstWindow();
    await ready(page);
    await expect(page.getByRole("banner").getByRole("status", { name: "Mesh VPN" })).toHaveAttribute("data-state", "off", { timeout: 8000 });
    await newSessionWithVnc(page, `127.0.0.1:${port}`);
    await openShortcut(page);
    await expect(page.getByRole("alert").filter({ hasText: /vpn|mesh/i })).toBeVisible({ timeout: 8000 });
    expect(r.lines()).toEqual([]);
    expect(await answers(port)).toBe(false);
    expect((await vncState(page)).state).not.toBe("connected");
  } finally {
    await close();
    r.remove();
  }
});

const haveX11vnc = spawnSync("which", ["x11vnc"]).status === 0;
test("a REAL x11vnc through the bridge: a non-blank frame is drawn, and Disconnect leaves that server running", async () => {
  test.skip(!haveX11vnc, "x11vnc is not installed (apt-get install -y x11vnc)");
  test.skip(!process.env.DISPLAY, "no display: run with xvfb-run -a");
  const r = rig();
  const port = freePort();
  let vnc: ChildProcess | undefined;
  const { app, close } = await launch({ isolateHome: true, env: r.env, settings: (h) => ({ mode: "host", port: freePort(), host: "", saveLocation: join(h, "sessions") }) });
  try {
    vnc = spawn("x11vnc", ["-display", process.env.DISPLAY!, "-rfbport", String(port), "-localhost", "-nopw", "-forever", "-shared", "-noxdamage"], { stdio: "ignore" });
    await expect.poll(() => answers(port), { timeout: 20_000, intervals: [300] }).toBe(true);
    const page = await app.firstWindow();
    await ready(page);
    await newSessionWithVnc(page, `127.0.0.1:${port}`);
    await openShortcut(page);
    await expect(page.getByTestId("vnc-view")).toBeVisible();
    await expect.poll(async () => (await vncState(page)).state, { timeout: 30_000 }).toBe("connected");
    // The helper was not asked: the port already answered (no fake server started, no VPN needed).
    expect(r.lines()).toEqual([]);
    await expect.poll(async () => (await canvasPixels(page)).distinct, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
    const px = await canvasPixels(page);
    expect(px.w).toBeGreaterThan(100);
    expect(px.h).toBeGreaterThan(100);

    await btn(page, "Disconnect").click();
    await expect(page.getByTestId("vnc-view")).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(await answers(port)).toBe(true); // not started by the helper, so not stopped by it
  } finally {
    vnc?.kill("SIGKILL");
    await close();
    r.remove();
  }
});
