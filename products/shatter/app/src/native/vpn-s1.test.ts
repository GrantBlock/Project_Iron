// @vitest-environment node
// S1 acceptance (Lydia, written before the code): the VPN service in main passes the saved Headscale server to `up`.
//   createVpnService({ ..., headscaleUrl?: () => string })  -> createTailscale({ ..., headscaleUrl }).
//   main.cjs wires it as () => settings.get().headscaleUrl (Hrongar). Connect then runs `up --login-server <url>`.
import * as fs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Exec } from "./adapters/tailscale";
import { createVpnService } from "./vpn";

const dirs: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const STOPPED = JSON.stringify({ BackendState: "Stopped", Self: { HostName: "pc-1", TailscaleIPs: ["100.64.0.1"], Online: false, OS: "linux" }, Peer: null });

function service(headscaleUrl?: () => string) {
  const dir = mkdtempSync(path.join(tmpdir(), "shatter-s1-"));
  dirs.push(dir);
  const calls: string[][] = [];
  const exec: Exec = async (_cmd, args) => {
    calls.push(args);
    return { stdout: args[0] === "status" ? STOPPED : "", stderr: "", code: 0 };
  };
  const svc = createVpnService({
    exec,
    env: {},
    packaged: true,
    onChange: () => undefined,
    hostConfig: { fs, path, userData: () => dir },
    applyBind: async () => undefined,
    ...(headscaleUrl ? { headscaleUrl } : {}),
  });
  return { svc, calls };
}
const ups = (calls: string[][]) => calls.filter((a) => a[0] === "up");

describe("S1 createVpnService passes the Headscale server", () => {
  it("connect with a saved URL runs up --login-server <url>", async () => {
    const { svc, calls } = service(() => "https://headscale.example.test");
    await svc.connect();
    expect(ups(calls)).toEqual([["up", "--login-server", "https://headscale.example.test"]]);
    svc.stop();
  });

  it("connect with an empty value runs exactly [\"up\"]", async () => {
    const { svc, calls } = service(() => "");
    await svc.connect();
    expect(ups(calls)).toEqual([["up"]]);
    svc.stop();
  });

  it("without the dep: exactly [\"up\"] (T3 behaviour)", async () => {
    const { svc, calls } = service();
    await svc.connect();
    expect(ups(calls)).toEqual([["up"]]);
    svc.stop();
  });

  it("disconnect never gets the flag", async () => {
    const { svc, calls } = service(() => "https://headscale.example.test");
    await svc.disconnect();
    expect(calls.filter((a) => a[0] === "down")).toEqual([["down"]]);
    svc.stop();
  });
});
