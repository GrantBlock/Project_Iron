// SPDX-License-Identifier: AGPL-3.0-only
// Regression (B02 retest): `pnpm fake` must run under Node's type stripping, so no enums,
// namespaces or parameter properties in fake/ or the model code it imports.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const appDir = fileURLToPath(new URL("..", import.meta.url));

describe("pnpm fake under --experimental-strip-types", () => {
  it("starts, prints its URL and serves", async () => {
    const child = spawn(
      process.execPath,
      ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "fake/cli.ts"],
      { cwd: appDir, env: { ...process.env, BURST_FAKE_PORT: "0" }, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    try {
      const url = await new Promise<string>((resolve, reject) => {
        let out = "";
        child.stdout.on("data", (d: Buffer) => {
          out += d.toString();
          const m = /on (http:\/\/\S+)/.exec(out);
          if (m) resolve(m[1]);
        });
        child.on("exit", (code) => reject(new Error(`fake exited ${code}: ${stderr}`)));
        setTimeout(() => reject(new Error(`timeout; stderr: ${stderr}`)), 10_000);
      });
      const res = await fetch(`${url}/api/runs`, { headers: { authorization: "Bearer test-token" } });
      expect(res.status).toBe(200);
      const unauth = await fetch(`${url}/api/runs`);
      expect(unauth.status).toBe(401);
    } finally {
      child.kill("SIGTERM");
    }
  }, 15_000);
});
