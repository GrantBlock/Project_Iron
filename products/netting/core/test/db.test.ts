// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../src/server";
import { openDb } from "../src/db";

let core: ReturnType<typeof createCore> | undefined;
afterEach(async () => { await core?.close(); core = undefined; });

describe("core sqlite", () => {
  it("creates netting.db with meta.schema_version on start", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "nt-"));
    core = createCore({ dataDir, port: 0, host: "127.0.0.1" });
    await core.listen();
    const file = join(dataDir, "netting.db");
    expect(existsSync(file)).toBe(true);
    const db = openDb(file);
    const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string } | undefined;
    expect(row).toBeDefined();
    expect(Number(row!.value)).toBeGreaterThanOrEqual(1);
    db.close();
  });

  it("openDb opens a fresh file", () => {
    const db = openDb(join(mkdtempSync(join(tmpdir(), "nt-")), "x.db"));
    db.exec("CREATE TABLE t (a)");
    db.close();
  });
});
