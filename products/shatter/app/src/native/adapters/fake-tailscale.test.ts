// @vitest-environment node
// T3 acceptance (Lydia): the fake CLI (tests/fixtures/fake-tailscale.mjs) runs through the real adapter
// (src/native/adapters/tailscale.ts, see tailscale.test.ts for its contract) with a real exec (child_process,
// node running the fake). This proves the fake speaks `tailscale status --json` and that the adapter handles it,
// which the Electron e2e (e2e-electron/t3-vpn.spec.ts) relies on.
import { execFile } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTailscale, type Exec } from "./tailscale";

const fixtures = fileURLToPath(new URL("../../../tests/fixtures/", import.meta.url));
const FAKE = join(fixtures, "fake-tailscale.mjs");

let dir = "";
let stateFile = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "shatter-t3-"));
  stateFile = join(dir, "state.json");
  copyFileSync(join(fixtures, "tailscale", "state-stopped.json"), stateFile);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A real exec: `node fake-tailscale.mjs <args>` with the state file in env (cmd is ignored: it is the fake). */
const exec: Exec = (_cmd, args) =>
  new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [FAKE, ...args],
      { env: { ...process.env, SHATTER_FAKE_TAILSCALE_STATE: stateFile } },
      (err, stdout, stderr) => {
        if (err && typeof err.code !== "number") return reject(err);
        resolve({ stdout, stderr, code: err ? Number(err.code) : 0 });
      },
    );
  });
const backend = () => JSON.parse(readFileSync(stateFile, "utf8")).backend;

describe("fake tailscale CLI through the adapter", () => {
  it("is an executable node script", () => {
    expect(readFileSync(FAKE, "utf8").startsWith("#!/usr/bin/env node")).toBe(true);
    if (process.platform !== "win32") expect(statSync(FAKE).mode & 0o111).not.toBe(0);
  });

  it("stopped → off; up → connected with 3 nodes; down → off", async () => {
    const ts = createTailscale({ exec, bin: "fake" });
    expect((await ts.status()).state).toBe("off");
    await ts.up();
    expect(backend()).toBe("Running");
    const r = await ts.status();
    expect(r.state).toBe("connected");
    expect(r.nodes.map((n) => [n.name, n.address, n.online, n.self])).toEqual([
      ["pc-1", "100.64.0.1", true, true],
      ["pc-2", "100.64.0.2", true, false],
      ["pc-3", "100.64.0.3", false, false],
    ]);
    await ts.down();
    expect(backend()).toBe("Stopped");
    expect((await ts.status()).state).toBe("off");
  });

  it("a broken daemon (statusFails) makes status reject", async () => {
    writeFileSync(stateFile, JSON.stringify({ ...JSON.parse(readFileSync(stateFile, "utf8")), backend: "Running", statusFails: true }));
    await expect(createTailscale({ exec, bin: "fake" }).status()).rejects.toThrow();
  });

  it("refuses arguments Shatter must never pass to up (e.g. an auth key)", async () => {
    const r = await exec("fake", ["up", "--authkey=tskey-placeholder"]);
    expect(r.code).toBe(2);
    expect(backend()).toBe("Stopped");
  });
});
