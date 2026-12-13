import { expect, test, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./launch";

// T9 acceptance (Lydia, written before the code): the real scan and the `shatter open-port` command against the
// running Electron app (`xvfb-run -a pnpm e2e:electron`). The UI flows are in e2e/t9-open-port.spec.ts.
//
// What the app must provide (A, main process; each env is read only with SHATTER_E2E=1, ignored by a packaged app):
//   - The scanner (src/native/ports/scanner.ts) runs in the main process over node:net, asked through the preload bridge.
//     It checks the node against the mesh (T3: fake Tailscale CLI, pc-1 = Self 100.64.0.1, pc-2, pc-3), as in the unit tests.
//   - SHATTER_SCAN_HOSTS = JSON { "<node name>": "<address to connect to>" }: the scanner still checks the node's own
//     (tailnet) address, then connects to this address instead (the cloud box has no 100.64.x addresses). Here pc-1 →
//     127.0.0.1, pc-2 → 127.0.0.2, pc-3 → 127.0.0.3 (all loopback).
//   - SHATTER_SCAN_PORTS = JSON number[]: the ports a scan tries instead of the common list (the local test servers listen
//     on free ports, not on 5900).
//   - SHATTER_LOCAL_PORT: the local port of T6 (127.0.0.1:3601 by default) is this port, so the CLI test needs no free 3601.
//   - The local port's `openPort` is wired (T6 answered 501): POST /open-port { node, port } opens the PortConnection in
//     the ACTIVE session and answers 202; with no session in front it answers 409 { error } whose text says "session"
//     (the CLI then exits 1 and prints it); a node that is not a node of the mesh answers 404 { error } (the CLI exits 1).
//   - UI and hook as in e2e/t9-open-port.spec.ts (reference/HOOK.md, "Fields added in T9").
type Hooked = {
  __shatter?: {
    state?: () => { vpn: { state: string }; portConnections: { node: string; port: number; kind: string; target: string }[]; openPort: { scanned: { node: string; ports: number[] }[] } };
  };
};
const appDir = fileURLToPath(new URL("..", import.meta.url));
const fixtures = join(appDir, "tests", "fixtures");
test.skip(process.platform === "win32", "the wrappers are POSIX sh scripts");
const base = 40000 + Math.floor(Math.random() * 15000);
const P = [base, base + 1, base + 2, base + 3];
const LOCAL = base + 20;

function rig() {
  const dir = mkdtempSync(join(tmpdir(), "shatter-t9-"));
  const stateFile = join(dir, "state.json");
  copyFileSync(join(fixtures, "tailscale", "state-stopped.json"), stateFile);
  const st = JSON.parse(readFileSync(stateFile, "utf8")) as { peers: { online: boolean }[] };
  for (const p of st.peers) p.online = true; // all 3 nodes online
  writeFileSync(stateFile, JSON.stringify(st));
  const tailscale = join(dir, "tailscale");
  writeFileSync(tailscale, `#!/bin/sh\nexec "${process.execPath}" "${join(fixtures, "fake-tailscale.mjs")}" "$@"\n`);
  chmodSync(tailscale, 0o755);
  return {
    dir,
    env: {
      SHATTER_TAILSCALE_BIN: tailscale,
      SHATTER_FAKE_TAILSCALE_STATE: stateFile,
      SHATTER_SCAN_HOSTS: JSON.stringify({ "pc-1": "127.0.0.1", "pc-2": "127.0.0.2", "pc-3": "127.0.0.3" }),
      SHATTER_SCAN_PORTS: JSON.stringify(P),
      SHATTER_LOCAL_PORT: String(LOCAL),
    },
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}
const listen = (host: string, port: number) =>
  new Promise<Server>((resolve, reject) => {
    const s = createServer((c) => c.destroy());
    s.once("error", reject);
    s.listen(port, host, () => resolve(s));
  });
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__shatter!.state!());
const shatter = (args: string[]) =>
  spawnSync(process.execPath, [join(appDir, "bin", "shatter.mjs"), ...args], { env: { ...process.env, SHATTER_LOCAL_PORT: String(LOCAL) }, encoding: "utf8", timeout: 15_000 });

test("Open port lists 3 nodes and their open ports from local test servers; scanning is on request only", async () => {
  const r = rig();
  // pc-1 (127.0.0.1): P0. pc-2 (127.0.0.2): P1 and P2. pc-3 (127.0.0.3): nothing.
  const servers: Server[] = [];
  const { app, close } = await launch({ isolateHome: true, env: r.env, settings: (h) => ({ mode: "host", port: 40000 + Math.floor(Math.random() * 15000), host: "", saveLocation: join(h, "sessions") }) });
  try {
    servers.push(await listen("127.0.0.1", P[0]), await listen("127.0.0.2", P[1]), await listen("127.0.0.2", P[2]));
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
    await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
    await page.getByTestId("sidebar").getByRole("button", { name: "Connect", exact: true }).click();
    await expect.poll(async () => (await state(page)).vpn.state, { timeout: 10_000 }).toBe("connected");
    await page.getByTestId("sidebar").getByRole("button", { name: "Open port", exact: true }).click();
    const dlg = page.getByRole("dialog", { name: "Open port", exact: true });
    const rows = dlg.getByRole("list", { name: "Port nodes", exact: true }).getByRole("listitem");
    await expect(rows).toHaveCount(3);
    await page.waitForTimeout(1500);
    expect((await state(page)).openPort.scanned).toEqual([]); // nothing scanned by itself

    for (const n of ["pc-1", "pc-2", "pc-3"]) await dlg.getByRole("button", { name: `Scan ${n}`, exact: true }).click();
    await expect.poll(async () => (await state(page)).openPort.scanned.length, { timeout: 15_000 }).toBe(3);
    const scanned = Object.fromEntries((await state(page)).openPort.scanned.map((s) => [s.node, s.ports]));
    expect(scanned).toEqual({ "pc-1": [P[0]], "pc-2": [P[1], P[2]], "pc-3": [] });
    await expect(dlg.getByRole("list", { name: "Ports of pc-2", exact: true }).getByRole("button")).toHaveCount(2);
    await expect(rows.nth(2)).toContainText("No open ports");
  } finally {
    await close();
    await Promise.all(servers.map((s) => new Promise((res) => s.close(res))));
    r.remove();
  }
});

test("`shatter open-port <node>:<port>` opens it in the running app's active session; no session or an unknown node fails clearly", async () => {
  const r = rig();
  const { app, close } = await launch({ isolateHome: true, env: r.env, settings: (h) => ({ mode: "host", port: 40000 + Math.floor(Math.random() * 15000), host: "", saveLocation: join(h, "sessions") }) });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
    await page.getByTestId("sidebar").getByRole("button", { name: "Connect", exact: true }).click();
    await expect.poll(async () => (await state(page)).vpn.state, { timeout: 10_000 }).toBe("connected");

    // No session in front yet.
    const none = shatter(["open-port", "pc-2:8080"]);
    expect(none.status, none.stderr).toBe(1);
    expect(none.stderr).toMatch(/session/i);
    expect((await state(page)).portConnections).toEqual([]);

    await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
    const bad = shatter(["open-port", "example-host:8080"]);
    expect(bad.status, bad.stderr).toBe(1);
    expect(bad.stderr).toMatch(/node|tailnet/i);
    expect(bad.stderr).not.toMatch(/not available yet/i);

    const ok = shatter(["open-port", "pc-2:8080"]);
    expect(ok.status, ok.stderr).toBe(0);
    await expect.poll(async () => (await state(page)).portConnections, { timeout: 10_000 }).toEqual([{ node: "pc-2", port: 8080, kind: "web", target: "http://pc-2:8080" }]);
    await expect(page.getByRole("region", { name: "Viewing area", exact: true }).getByTestId("web-view")).toHaveAttribute("src", "http://pc-2:8080");

    // A vnc port goes to T8's view (the connection may fail here, there is no server; the view and the target are what count).
    const vnc = shatter(["open-port", "pc-3:5901"]);
    expect(vnc.status, vnc.stderr).toBe(0);
    await expect(page.getByTestId("vnc-view")).toBeVisible({ timeout: 10_000 });
    expect((await state(page)).portConnections.map((c) => `${c.kind}:${c.target}`)).toEqual(["web:http://pc-2:8080", "vnc:pc-3:5901"]);
  } finally {
    await close();
    r.remove();
  }
});
