// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../src/server";

let core: ReturnType<typeof createCore> | undefined;
afterEach(async () => { await core?.close(); core = undefined; });

async function start(testHook?: boolean) {
  core = createCore({ dataDir: mkdtempSync(join(tmpdir(), "nt-")), port: 0, host: "127.0.0.1", testHook });
  return (await core.listen()).url;
}

describe("__netting test hook", () => {
  it("answers 200 when testHook is true", async () => {
    const url = await start(true);
    expect((await fetch(url + "/__netting/state")).status).toBe(200);
  });
  it("answers 404 when testHook is false", async () => {
    const url = await start(false);
    expect((await fetch(url + "/__netting/state")).status).toBe(404);
  });
  it("answers 404 by default", async () => {
    const url = await start();
    expect((await fetch(url + "/__netting/state")).status).toBe(404);
  });
});
