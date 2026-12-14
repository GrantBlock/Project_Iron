// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../src/server";

let core: ReturnType<typeof createCore> | undefined;
afterEach(async () => { await core?.close(); core = undefined; });

describe("core health", () => {
  it("answers GET /api/v1/health", async () => {
    core = createCore({ dataDir: mkdtempSync(join(tmpdir(), "nt-")), port: 0, host: "127.0.0.1" });
    const { url } = await core.listen();
    const res = await fetch(url + "/api/v1/health");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(typeof body.version).toBe("string");
    expect(typeof body.uptimeS).toBe("number");
    expect(body.uptimeS).toBeGreaterThanOrEqual(0);
  });
});
