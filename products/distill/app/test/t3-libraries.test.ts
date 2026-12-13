// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as nodeFs from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createLibraries } from "../src/native/libraries";
import { createLocalStore } from "../src/store";
import { cleanTmps, copyVault, enc, FIXED_NOW, makeHarness, tmpDir, treeHash } from "./t3-helpers";

// T3 acceptance (Lydia): libraries, Obsidian vault detection, .obsidian/ byte-identical, no-host mode. test/T3-CONTRACT.md.
afterEach(cleanTmps);

const libs = (settingsDir = tmpDir()) => ({ settingsDir, api: createLibraries({ fs: nodeFs, settingsDir }) });

describe("libraries", () => {
  it("add, list, remove; remove leaves the files", async () => {
    const { api } = libs();
    const root = tmpDir();
    nodeFs.writeFileSync(join(root, "A.md"), "a");
    const lib = await api.add({ name: "Home", root, scope: "local" });
    expect(lib).toMatchObject({ name: "Home", root, scope: "local", isObsidianVault: false });
    expect(typeof lib.id).toBe("string");
    expect(await api.list()).toEqual([lib]);
    await api.remove(lib.id);
    expect(await api.list()).toEqual([]);
    expect(nodeFs.readFileSync(join(root, "A.md"), "utf8")).toBe("a");
  });

  it("several libraries of each scope are allowed; ids are unique", async () => {
    const { api } = libs();
    const a = await api.add({ name: "L1", root: tmpDir(), scope: "local" });
    const b = await api.add({ name: "L2", root: tmpDir(), scope: "local" });
    const c = await api.add({ name: "S1", root: "Shared/Plant", scope: "shared" });
    const d = await api.add({ name: "S2", root: "Shared/Office", scope: "shared" });
    expect(new Set([a.id, b.id, c.id, d.id]).size).toBe(4);
    expect((await api.list()).map((l) => l.name)).toEqual(["L1", "L2", "S1", "S2"]);
  });

  it("the list is kept in per-device settings and survives a restart", async () => {
    const settingsDir = tmpDir();
    const first = createLibraries({ fs: nodeFs, settingsDir });
    const lib = await first.add({ name: "Home", root: tmpDir(), scope: "local" });
    const second = createLibraries({ fs: nodeFs, settingsDir });
    expect(await second.list()).toEqual([lib]);
    expect(nodeFs.existsSync(join(settingsDir, "libraries.json"))).toBe(true);
  });

  it("a Local root that does not exist, or the same root twice, is refused", async () => {
    const { api } = libs();
    await expect(api.add({ name: "X", root: join(tmpDir(), "nope"), scope: "local" })).rejects.toMatchObject({ code: "not-found" });
    const root = tmpDir();
    await api.add({ name: "A", root, scope: "local" });
    await expect(api.add({ name: "B", root, scope: "local" })).rejects.toMatchObject({ code: "duplicate" });
  });

  it("a corrupt settings file lists no libraries instead of throwing", async () => {
    const settingsDir = tmpDir();
    nodeFs.writeFileSync(join(settingsDir, "libraries.json"), "{not json");
    expect(await createLibraries({ fs: nodeFs, settingsDir }).list()).toEqual([]);
  });

  it("a folder with .obsidian/ is flagged as an Obsidian vault; the flag is false without it", async () => {
    const { api } = libs();
    const vault = copyVault();
    const plain = tmpDir();
    expect((await api.add({ name: "Vault", root: vault, scope: "local" })).isObsidianVault).toBe(true);
    expect((await api.add({ name: "Plain", root: plain, scope: "local" })).isObsidianVault).toBe(false);
  });

  it("adding a library never writes .obsidian/; it may create .distill/library.json", async () => {
    const { api } = libs();
    const vault = copyVault();
    const before = treeHash(join(vault, ".obsidian"));
    await api.add({ name: "Vault", root: vault, scope: "local" });
    expect(treeHash(join(vault, ".obsidian"))).toBe(before);
    const plain = tmpDir();
    await api.add({ name: "Plain", root: plain, scope: "local" });
    expect(nodeFs.existsSync(join(plain, ".obsidian"))).toBe(false);
    expect(nodeFs.existsSync(join(plain, ".distill", "library.json"))).toBe(true);
    expect(() => JSON.parse(nodeFs.readFileSync(join(plain, ".distill", "library.json"), "utf8"))).not.toThrow();
  });
});

describe("the invented Obsidian vault", () => {
  it("list never returns .obsidian/ or .distill/ and shows the vault's notes", async () => {
    const vault = copyVault();
    const store = createLocalStore({ library: { id: "v", root: vault }, fs: nodeFs, now: () => FIXED_NOW, debounceMs: 50 });
    const walk = async (folder: string, acc: string[]): Promise<string[]> => {
      for (const e of await store.list(folder)) {
        acc.push(e.path);
        if (e.kind === "dir") await walk(e.path, acc);
      }
      return acc;
    };
    const all = await walk("", []);
    expect(all.filter((p) => /(^|\/)\.(obsidian|distill)(\/|$)/.test(p))).toEqual([]);
    expect(all.filter((p) => p.endsWith(".md")).length).toBe(50);
    await store.close();
  });

  it(".obsidian/ is byte-identical after a session of CRUD", async () => {
    const vault = copyVault();
    const before = treeHash(join(vault, ".obsidian"));
    const store = createLocalStore({ library: { id: "v", root: vault }, fs: nodeFs, now: () => FIXED_NOW, debounceMs: 50 });
    // The vault has no note at its root: walk into folders for the first note.
    const findFirst = async (dir: string): Promise<{ path: string } | undefined> => {
      const entries = await store.list(dir);
      const note = entries.find((e) => e.kind === "file" && e.name.endsWith(".md"));
      if (note) return note;
      for (const e of entries.filter((x) => x.kind !== "file")) {
        const hit = await findFirst(e.path);
        if (hit) return hit;
      }
      return undefined;
    };
    const first = (await findFirst(""))!;
    expect(first).toBeDefined();
    const r = await store.read(first.path);
    await store.write(first.path, enc("edited by the test\n"), { baseRev: r.rev });
    await store.create("New note.md", enc("new"));
    await store.create("New note.assets/p.png", enc("P"));
    await store.mkdir("Fresh");
    await store.move("New note.md", "Fresh/New note.md");
    await store.rename("Fresh/New note.md", "Renamed.md");
    const d = await store.delete("Fresh/Renamed.md");
    await store.restore(d.trashPath);
    await store.delete("Fresh/Renamed.md");
    await store.close();
    expect(treeHash(join(vault, ".obsidian"))).toBe(before);
    expect(nodeFs.existsSync(join(vault, ".distill", "trash"))).toBe(true);
  });
});

describe("no-host mode", () => {
  it("a Shared store with no base URL reports no-host and rejects every call with code no-host (never throws synchronously)", async () => {
    const { createSharedStore } = await import("../src/store");
    const store = createSharedStore({ library: { id: "s", root: "Shared/Plant" }, baseUrl: null, credentials: { get: async () => null }, now: () => FIXED_NOW });
    expect(await store.status()).toBe("no-host");
    await expect(store.list("")).rejects.toMatchObject({ code: "no-host" });
    await expect(store.read("A.md")).rejects.toMatchObject({ code: "no-host" });
    await expect(store.create("A.md", enc("x"))).rejects.toMatchObject({ code: "no-host" });
    const w = store.watch(() => undefined);
    await expect(w.ready).resolves.toBeUndefined();
    w.close();
    await store.close();
  });

  it("a Local store works with no host at all", async () => {
    const h = await makeHarness("local");
    await h.store.create("A.md", enc("a"));
    expect(await h.store.status()).toBe("local");
    expect((await h.store.list("")).map((e) => e.name)).toEqual(["A.md"]);
    await h.close();
  });
});

describe("offline and back (Shared)", () => {
  it("calls reject with code offline while the fake host is offline, status follows, nothing is lost, and it recovers", async () => {
    const h = await makeHarness("shared");
    await h.store.create("A.md", enc("a"));
    expect(await h.store.status()).toBe("online");
    h.fake!.setOffline(true);
    await expect(h.store.read("A.md")).rejects.toMatchObject({ code: "offline" });
    await expect(h.store.create("B.md", enc("b"))).rejects.toMatchObject({ code: "offline" });
    expect(await h.store.status()).toBe("offline");
    h.fake!.setOffline(false);
    expect(await h.store.status()).toBe("online");
    expect(h.files()).toEqual(["A.md"]);
    expect(new TextDecoder().decode((await h.store.read("A.md")).bytes)).toBe("a");
    await h.close();
  });
});
