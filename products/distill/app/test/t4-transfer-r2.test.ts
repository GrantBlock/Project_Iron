// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T4 round 2 (Lydia), review r1 must-fix 1 and should-fix 2 and 4: Share / Make local (`transferNote`) never loses an edit,
// leaves no orphan on the host, keeps the Local source in the Local trash, reads the target back, and refuses a note whose
// `.assets/` it cannot copy whole. Contract: test/T4-CONTRACT.md "Round 2". Written before the code: red until it is built.
import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { createLocalStore } from "../src/store/local";
import { createSharedStore } from "../src/store/shared";
import { transferNote } from "../src/store/transfer";
import type { Store } from "../src/store";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const ROOT = "Shared/Plant";
let dir = "";
let fake: FakeNetting | null = null;
afterEach(async () => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
  await fake?.stop();
  fake = null;
});

async function setup() {
  dir = mkdtempSync(join(tmpdir(), "distill-t4r2-"));
  fake = await startFakeNetting();
  const token = fake.token;
  const local = createLocalStore({ library: { id: "l", root: dir }, fs });
  const shared = createSharedStore({ library: { id: "s", root: ROOT }, baseUrl: fake.url, credentials: { get: async () => token } });
  return { local, shared, fake, dir };
}

/** `store` (the target of a transfer) with a hook run after each `create` that lands; `fail` makes a create throw instead. */
function watched(store: Store, hook: (path: string, n: number) => Promise<void>, fail?: (path: string, n: number) => Error | null): Store {
  let n = 0;
  return new Proxy(store, {
    get(t, k) {
      if (k === "create") {
        return async (path: string, bytes: Uint8Array) => {
          const err = fail?.(path, n + 1);
          if (err) throw err;
          const r = await t.create(path, bytes);
          await hook(path, ++n);
          return r;
        };
      }
      const v = Reflect.get(t, k) as unknown;
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
    },
  });
}

/** Live files on the host (what the tree and a stray `.assets/` would show), not the hidden `.distill/` folder. */
const liveOnHost = (f: FakeNetting) => f.list(ROOT + "/").filter((p) => !p.includes("/.distill/"));
const liveOnDisk = (d: string, rel = ""): string[] =>
  fs
    .readdirSync(join(d, rel), { withFileTypes: true })
    .filter((e) => e.name !== ".distill")
    .flatMap((e) => (e.isDirectory() ? liveOnDisk(d, rel ? `${rel}/${e.name}` : e.name) : [rel ? `${rel}/${e.name}` : e.name]))
    .sort();

async function seedLocal(local: Store, note = "Pump.md", text = "# Pump v1") {
  await local.create(note, enc(text));
  const base = note.replace(/\.md$/, "");
  await local.create(`${base}.assets/a.png`, enc("AAA"));
  await local.create(`${base}.assets/b.png`, enc("BBB"));
}

describe("source changed during the transfer (review r1 must-fix 1)", () => {
  // A: the target is rolled back (note and attachments), the source is untouched and keeps the newer text; the error is
  // `invalid` and says the note changed. Never a purge, never an older text over a newer one.
  it.each([
    ["after the first attachment landed", 1],
    ["after the last attachment landed", 2],
    ["after the note itself landed", 3],
  ] as const)("Local to Shared: an edit %s stops the transfer: the source keeps the newer text and all its files, the host is back to nothing", async (_n, after) => {
    const { local, shared, fake } = await setup();
    await seedLocal(local);
    const target = watched(shared, async (_p, n) => {
      if (n !== after) return;
      const { rev } = await local.read("Pump.md");
      const r = await local.write("Pump.md", enc("# Pump v2 typed during the transfer"), { baseRev: rev });
      expect(r.ok).toBe(true);
    });
    await expect(transferNote(local, "Pump.md", target, "Pump.md", { source: "trash" })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/changed/i) });
    expect(dec((await local.read("Pump.md")).bytes)).toBe("# Pump v2 typed during the transfer");
    expect(dec((await local.read("Pump.assets/a.png")).bytes)).toBe("AAA");
    expect(dec((await local.read("Pump.assets/b.png")).bytes)).toBe("BBB");
    expect(await local.listTrash()).toEqual([]);
    expect(liveOnHost(fake)).toEqual([]);
    expect(await shared.list("")).toEqual([]);
    expect(await shared.listTrash()).toEqual([]);
    // Nothing is stuck: the same Share, with no edit in between, works.
    await expect(transferNote(local, "Pump.md", shared, "Pump.md", { source: "trash" })).resolves.toEqual({ path: "Pump.md" });
    expect(dec(fake.read(`${ROOT}/Pump.md`)!)).toBe("# Pump v2 typed during the transfer");
  });

  it("an attachment edited during the transfer stops it the same way (nothing of the source is lost)", async () => {
    const { local, shared, fake } = await setup();
    await seedLocal(local);
    const target = watched(shared, async (_p, n) => {
      if (n !== 1) return;
      const { rev } = await local.read("Pump.assets/a.png");
      await local.write("Pump.assets/a.png", enc("AAA edited"), { baseRev: rev });
    });
    await expect(transferNote(local, "Pump.md", target, "Pump.md", { source: "trash" })).rejects.toMatchObject({ code: "invalid" });
    expect(dec((await local.read("Pump.assets/a.png")).bytes)).toBe("AAA edited");
    expect(dec((await local.read("Pump.md")).bytes)).toBe("# Pump v1");
    expect(await local.listTrash()).toEqual([]);
    expect(liveOnHost(fake)).toEqual([]);
    expect(await shared.listTrash()).toEqual([]);
  });

  it("Make local: an edit on the host during the transfer stops it; the host copy keeps the newer text and is not set aside", async () => {
    const { local, shared, fake } = await setup();
    fake.seed(`${ROOT}/Spec.md`, "# Spec v1");
    fake.seed(`${ROOT}/Spec.assets/c.png`, "CCC");
    const target = watched(local, async (_p, n) => {
      if (n !== 1) return;
      const { rev } = await shared.read("Spec.md");
      const r = await shared.write("Spec.md", enc("# Spec v2 from a colleague"), { baseRev: rev });
      expect(r.ok).toBe(true);
    });
    await expect(transferNote(shared, "Spec.md", target, "Spec.md", { source: "set-aside", date: "2026-12-13" })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/changed/i) });
    expect(dec(fake.read(`${ROOT}/Spec.md`)!)).toBe("# Spec v2 from a colleague");
    expect(dec(fake.read(`${ROOT}/Spec.assets/c.png`)!)).toBe("CCC");
    expect(fake.list(ROOT + "/.distill/transferred")).toEqual([]);
    expect(liveOnDisk(dir)).toEqual([]);
    expect(await local.listTrash()).toEqual([]);
  });
});

describe("a host that goes down or fails mid-transfer (review r1 should-fix 2)", () => {
  it("host down after the first attachment: the transfer fails as `offline`, the source is untouched, and once the host is back a retry succeeds with nothing doubled in the Shared Trash", async () => {
    const { local, shared, fake } = await setup();
    await seedLocal(local);
    const target = watched(shared, async (_p, n) => {
      if (n === 1) fake.setOffline(true);
    });
    await expect(transferNote(local, "Pump.md", target, "Pump.md", { source: "trash" })).rejects.toMatchObject({ code: "offline" });
    expect(dec((await local.read("Pump.md")).bytes)).toBe("# Pump v1");
    expect(dec((await local.read("Pump.assets/b.png")).bytes)).toBe("BBB");
    expect(await local.listTrash()).toEqual([]);
    fake.setOffline(false);
    await expect(transferNote(local, "Pump.md", shared, "Pump.md", { source: "trash" })).resolves.toEqual({ path: "Pump.md" });
    expect(dec(fake.read(`${ROOT}/Pump.md`)!)).toBe("# Pump v1");
    expect(dec(fake.read(`${ROOT}/Pump.assets/a.png`)!)).toBe("AAA");
    expect(dec(fake.read(`${ROOT}/Pump.assets/b.png`)!)).toBe("BBB");
    expect(liveOnHost(fake).sort()).toEqual([`${ROOT}/Pump.assets/a.png`, `${ROOT}/Pump.assets/b.png`, `${ROOT}/Pump.md`]);
    expect(await shared.listTrash()).toEqual([]);
  });

  it("the note's own create fails on a live host: no orphan `.assets/` stays live, nothing shows in the Shared Trash, and a retry works", async () => {
    const { local, shared, fake } = await setup();
    await seedLocal(local);
    const target = watched(
      shared,
      async () => undefined,
      (p) => (p === "Pump.md" ? new Error("disk full on the host") : null),
    );
    await expect(transferNote(local, "Pump.md", target, "Pump.md", { source: "trash" })).rejects.toThrow(/disk full/);
    expect(liveOnHost(fake)).toEqual([]);
    expect(await shared.list("")).toEqual([]);
    expect(await shared.listTrash()).toEqual([]);
    expect(dec((await local.read("Pump.md")).bytes)).toBe("# Pump v1");
    await expect(transferNote(local, "Pump.md", shared, "Pump.md", { source: "trash" })).resolves.toEqual({ path: "Pump.md" });
  });

  it("an `.assets/` left on the host by an earlier failure, with the same bytes and no note, does not block the retry", async () => {
    const { local, shared, fake } = await setup();
    await seedLocal(local);
    fake.seed(`${ROOT}/Pump.assets/a.png`, "AAA");
    await expect(transferNote(local, "Pump.md", shared, "Pump.md", { source: "trash" })).resolves.toEqual({ path: "Pump.md" });
    expect(dec(fake.read(`${ROOT}/Pump.assets/a.png`)!)).toBe("AAA");
    expect(dec(fake.read(`${ROOT}/Pump.assets/b.png`)!)).toBe("BBB");
    expect(dec(fake.read(`${ROOT}/Pump.md`)!)).toBe("# Pump v1");
  });

  it("a stray `.assets/` file with other bytes is never overwritten: the transfer is refused as `exists` naming the assets folder, nothing else changes", async () => {
    const { local, shared, fake } = await setup();
    await seedLocal(local);
    fake.seed(`${ROOT}/Pump.assets/a.png`, "someone else's picture");
    const before = liveOnHost(fake);
    await expect(transferNote(local, "Pump.md", shared, "Pump.md", { source: "trash" })).rejects.toMatchObject({ code: "exists", message: expect.stringContaining("Pump.assets") });
    expect(liveOnHost(fake)).toEqual(before);
    expect(dec(fake.read(`${ROOT}/Pump.assets/a.png`)!)).toBe("someone else's picture");
    expect(dec((await local.read("Pump.md")).bytes)).toBe("# Pump v1");
    expect(await local.listTrash()).toEqual([]);
  });
});

describe("the Local source goes to the Local trash, after the target is read back (review r1 should-fix 4, Planner (A) a)", () => {
  it("Share with `source: \"trash\"`: the note and its .assets/ are in the Local trash (restorable), not purged, and gone from the tree", async () => {
    const { local, shared, fake } = await setup();
    await local.create("A/Pump.md", enc("# Pump"));
    await local.create("A/Pump.assets/pic.png", enc("PNG"));
    await expect(transferNote(local, "A/Pump.md", shared, "Pump.md", { source: "trash" })).resolves.toEqual({ path: "Pump.md" });
    expect(dec(fake.read(`${ROOT}/Pump.md`)!)).toBe("# Pump");
    expect(dec(fake.read(`${ROOT}/Pump.assets/pic.png`)!)).toBe("PNG");
    await expect(local.read("A/Pump.md")).rejects.toMatchObject({ code: "not-found" });
    const trash = await local.listTrash();
    expect(trash.map((t) => t.originalPath)).toEqual(["A/Pump.md"]);
    const restored = await local.restore(trash[0].trashPath);
    expect(restored.path).toBe("A/Pump.md");
    expect(dec((await local.read("A/Pump.md")).bytes)).toBe("# Pump");
    expect(dec((await local.read("A/Pump.assets/pic.png")).bytes)).toBe("PNG");
    expect(await local.listTrash()).toEqual([]);
  });

  it("the option `source: \"purge\"` keeps its earlier meaning (Hrongar's unit test still holds)", async () => {
    const { local, shared } = await setup();
    await local.create("Pump.md", enc("# Pump"));
    await transferNote(local, "Pump.md", shared, "Pump.md", { source: "purge" });
    expect(await local.listTrash()).toEqual([]);
  });

  it.each([
    ["the note", "Pump.md"],
    ["an attachment", "Pump.assets/a.png"],
  ] as const)("when the target holds other bytes for %s than the source, the transfer is refused: source untouched and not in the trash, the target rolled back", async (_n, which) => {
    const { local, shared, fake } = await setup();
    await seedLocal(local);
    // A target that reports success but stores something else.
    const lying = new Proxy(shared, {
      get(t, k) {
        if (k === "create") return async (p: string, b: Uint8Array) => t.create(p, p === which ? enc("garbled") : b);
        const v = Reflect.get(t, k) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    });
    await expect(transferNote(local, "Pump.md", lying, "Pump.md", { source: "trash" })).rejects.toMatchObject({ code: "invalid" });
    expect(dec((await local.read("Pump.md")).bytes)).toBe("# Pump v1");
    expect(dec((await local.read("Pump.assets/a.png")).bytes)).toBe("AAA");
    expect(await local.listTrash()).toEqual([]);
    expect(liveOnHost(fake)).toEqual([]);
    expect(await shared.listTrash()).toEqual([]);
  });
});

describe("a note whose .assets/ cannot be copied whole is refused (review r1 should-fix 4, Planner (A) b)", () => {
  it("a symlink in .assets/: `bad-path`, no transfer, the source (and the link) untouched, the host empty", async () => {
    const { local, shared, fake, dir } = await setup();
    await seedLocal(local);
    writeFileSync(join(dir, "outside.txt"), "not part of the note");
    symlinkSync(join(dir, "outside.txt"), join(dir, "Pump.assets", "link.png"));
    const before = liveOnDisk(dir);
    await expect(transferNote(local, "Pump.md", shared, "Pump.md", { source: "trash" })).rejects.toMatchObject({ code: "bad-path" });
    expect(liveOnDisk(dir)).toEqual(before);
    expect(fs.lstatSync(join(dir, "Pump.assets", "link.png")).isSymbolicLink()).toBe(true);
    expect(await local.listTrash()).toEqual([]);
    expect(liveOnHost(fake)).toEqual([]);
    expect(await shared.listTrash()).toEqual([]);
  });

  it("a symlinked folder in .assets/ is refused the same way", async () => {
    const { local, shared, fake, dir } = await setup();
    await seedLocal(local);
    mkdirSync(join(dir, "elsewhere"));
    writeFileSync(join(dir, "elsewhere", "x.png"), "x");
    symlinkSync(join(dir, "elsewhere"), join(dir, "Pump.assets", "folder"));
    await expect(transferNote(local, "Pump.md", shared, "Pump.md", { source: "trash" })).rejects.toMatchObject({ code: "bad-path" });
    expect(fs.lstatSync(join(dir, "Pump.assets", "folder")).isSymbolicLink()).toBe(true);
    expect(liveOnHost(fake)).toEqual([]);
    expect(dec((await local.read("Pump.md")).bytes)).toBe("# Pump v1");
  });

  it("folders nested deeper than the 32-level cap: `bad-path`, nothing copied, nothing removed; a modest depth still transfers", async () => {
    const { local, shared, fake, dir } = await setup();
    await seedLocal(local);
    const deep = Array.from({ length: 34 }, () => "d").join("/");
    mkdirSync(join(dir, "Pump.assets", deep), { recursive: true });
    writeFileSync(join(dir, "Pump.assets", deep, "bottom.png"), "bottom");
    const before = liveOnDisk(dir);
    await expect(transferNote(local, "Pump.md", shared, "Pump.md", { source: "trash" })).rejects.toMatchObject({ code: "bad-path" });
    expect(liveOnDisk(dir)).toEqual(before);
    expect(await local.listTrash()).toEqual([]);
    expect(liveOnHost(fake)).toEqual([]);
    // A note with a few levels of attachments is fine.
    await local.create("Shallow.md", enc("# Shallow"));
    mkdirSync(join(dir, "Shallow.assets", "x", "y", "z"), { recursive: true });
    writeFileSync(join(dir, "Shallow.assets", "x", "y", "z", "p.png"), "p");
    await expect(transferNote(local, "Shallow.md", shared, "Shallow.md", { source: "trash" })).resolves.toEqual({ path: "Shallow.md" });
    expect(dec(fake.read(`${ROOT}/Shallow.assets/x/y/z/p.png`)!)).toBe("p");
  });
});
