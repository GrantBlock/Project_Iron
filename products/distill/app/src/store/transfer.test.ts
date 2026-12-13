// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// Coder's unit tests (Hrongar, T4) for Share / Make local between two stores: Local to Shared (fake Netting) and back.
import * as fs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startFakeNetting, type FakeNetting } from "../../test/fake-netting";
import { createLocalStore } from "./local";
import { createSharedStore } from "./shared";
import { transferNote } from "./transfer";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
let dir = "";
let fake: FakeNetting | null = null;
afterEach(async () => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  await fake?.stop();
  fake = null;
});

async function setup() {
  dir = mkdtempSync(join(tmpdir(), "distill-transfer-"));
  fake = await startFakeNetting();
  const token = fake.token;
  const local = createLocalStore({ library: { id: "l", root: dir }, fs });
  const shared = createSharedStore({ library: { id: "s", root: "Shared/Plant" }, baseUrl: fake.url, credentials: { get: async () => token } });
  return { local, shared, fake };
}

describe("transferNote", () => {
  it("Share: note and .assets/ land on the host, the Local copy is gone (not left in the trash)", async () => {
    const { local, shared, fake } = await setup();
    await local.create("A/Pump.md", enc("# Pump"));
    await local.create("A/Pump.assets/pic.png", enc("PNG"));
    expect(await transferNote(local, "A/Pump.md", shared, "Pump.md", { source: "purge" })).toEqual({ path: "Pump.md" });
    expect(dec(fake.read("Shared/Plant/Pump.md")!)).toBe("# Pump");
    expect(dec(fake.read("Shared/Plant/Pump.assets/pic.png")!)).toBe("PNG");
    expect(fs.existsSync(join(dir, "A", "Pump.md"))).toBe(false);
    expect(fs.existsSync(join(dir, "A", "Pump.assets"))).toBe(false);
    expect(await local.listTrash()).toEqual([]);
  });

  it("Make local: the host copy is set aside (not in the tree, not in the trash); a taken target changes nothing", async () => {
    const { local, shared, fake } = await setup();
    fake.seed("Shared/Plant/Spec.md", "# Spec");
    fake.seed("Shared/Plant/Spec.assets/c.png", "C");
    await local.create("Spec.md", enc("mine"));
    await expect(transferNote(shared, "Spec.md", local, "Spec.md", { source: "set-aside" })).rejects.toMatchObject({ code: "exists" });
    expect(dec(fake.read("Shared/Plant/Spec.md")!)).toBe("# Spec");
    expect(dec((await local.read("Spec.md")).bytes)).toBe("mine");
    await transferNote(shared, "Spec.md", local, "Old/Spec.md", { source: "set-aside", date: "2026-12-13" });
    expect(dec((await local.read("Old/Spec.md")).bytes)).toBe("# Spec");
    expect(dec((await local.read("Old/Spec.assets/c.png")).bytes)).toBe("C");
    expect((await shared.list("")).map((e) => e.name)).toEqual([]);
    expect(await shared.listTrash()).toEqual([]);
    expect(fake.read("Shared/Plant/.distill/transferred/2026-12-13/Spec.md")).not.toBeNull();
  });

  it("a save that lands just before the source leaves puts it back: the newer text stays in the source, the target is rolled back", async () => {
    const { local, shared, fake } = await setup();
    await local.create("Pump.md", enc("# v1"));
    // The save slips in after the last check, right before `delete` (the IPC of another window, say).
    const racing = new Proxy(local, {
      get(t, k) {
        if (k === "delete")
          return async (p: string) => {
            const { rev } = await t.read(p);
            await t.write(p, enc("# v2"), { baseRev: rev });
            return t.delete(p);
          };
        const v = Reflect.get(t, k) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    });
    await expect(transferNote(racing, "Pump.md", shared, "Pump.md", { source: "trash" })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/changed/) });
    expect(dec((await local.read("Pump.md")).bytes)).toBe("# v2");
    expect(await local.listTrash()).toEqual([]);
    expect(fake.list("Shared/Plant/").filter((p) => !p.includes("/.distill/"))).toEqual([]);
  });
});
