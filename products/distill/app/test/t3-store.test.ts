// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import * as nodeFs from "node:fs";
import { join } from "node:path";
import { createSharedStore } from "../src/store";
import { startFakeNetting } from "./fake-netting";
import { FIXED_NOW, cleanTmps, dec, enc, makeHarness, tmpDir, treeHash, type Harness } from "./t3-helpers";

// T3 acceptance (Lydia, before the code): the one store interface over a Local folder and a Shared folder
// (fake Netting server). Same tests run on both. Names and signatures: test/T3-CONTRACT.md.

const open: Harness[] = [];
const harness = async (k: "local" | "shared") => {
  const h = await makeHarness(k);
  open.push(h);
  return h;
};
afterEach(async () => {
  for (const h of open.splice(0)) await h.close();
  cleanTmps();
});

describe.each(["local", "shared"] as const)("store (%s)", (kind) => {
  it("create, read, write, list", async () => {
    const { store } = await harness(kind);
    const created = await store.create("Projects/Conveyor retrofit.md", enc("# Conveyor\n"));
    expect(typeof created.rev).toBe("string");
    const r = await store.read("Projects/Conveyor retrofit.md");
    expect(dec(r.bytes)).toBe("# Conveyor\n");
    expect(r.rev).toBe(created.rev);
    const w = await store.write("Projects/Conveyor retrofit.md", enc("# Conveyor 2\n"), { baseRev: r.rev });
    expect(w.ok).toBe(true);
    if (w.ok) expect(w.rev).not.toBe(r.rev);
    expect(dec((await store.read("Projects/Conveyor retrofit.md")).bytes)).toBe("# Conveyor 2\n");
    const root = await store.list("");
    expect(root.map((e) => [e.name, e.kind])).toEqual([["Projects", "dir"]]);
    const inner = await store.list("Projects");
    expect(inner.map((e) => [e.name, e.path, e.kind])).toEqual([["Conveyor retrofit.md", "Projects/Conveyor retrofit.md", "file"]]);
  });

  it("create on an existing path fails and keeps the file", async () => {
    const { store } = await harness(kind);
    await store.create("A.md", enc("one"));
    await expect(store.create("A.md", enc("two"))).rejects.toMatchObject({ code: "exists" });
    expect(dec((await store.read("A.md")).bytes)).toBe("one");
  });

  it("mkdir makes an empty folder that list shows", async () => {
    const { store } = await harness(kind);
    await store.mkdir("Inbox");
    expect((await store.list("")).map((e) => e.name)).toEqual(["Inbox"]);
    expect(await store.list("Inbox")).toEqual([]);
  });

  it("read of a missing file rejects with code not-found", async () => {
    const { store } = await harness(kind);
    await expect(store.read("Nope.md")).rejects.toMatchObject({ code: "not-found" });
  });

  it("a stale write is a conflict and nothing is overwritten", async () => {
    const h = await harness(kind);
    h.seed("N.md", "v1");
    const r1 = await h.store.read("N.md");
    h.seed("N.md", "v2 from another program"); // changes the revision behind our back
    const w = await h.store.write("N.md", enc("mine"), { baseRev: r1.rev });
    expect(w.ok).toBe(false);
    if (!w.ok) {
      expect(w.conflict).toBe(true);
      expect(typeof w.serverRev).toBe("string");
      expect(w.serverRev).not.toBe(r1.rev);
    }
    const now = await h.store.read("N.md");
    expect(dec(now.bytes)).toBe("v2 from another program");
    // no stray temp or copy files
    expect(h.files()).toEqual(["N.md"]);
  });

  it("move keeps <note>.assets/ with the note", async () => {
    const h = await harness(kind);
    const { store } = h;
    await store.create("Inbox/Idea.md", enc("idea"));
    await store.create("Inbox/Idea.assets/paste-1.png", enc("PNG1"));
    await store.create("Inbox/Idea.assets/ai-notes.md", enc("ai"));
    await store.create("Inbox/Other.md", enc("other"));
    const res = await store.move("Inbox/Idea.md", "Projects/Idea.md");
    expect(res.path).toBe("Projects/Idea.md");
    expect(h.files()).toEqual(["Inbox/Other.md", "Projects/Idea.assets/ai-notes.md", "Projects/Idea.assets/paste-1.png", "Projects/Idea.md"]);
    expect(dec((await store.read("Projects/Idea.assets/paste-1.png")).bytes)).toBe("PNG1");
  });

  it("rename keeps <note>.assets/ with the note (and works without assets)", async () => {
    const h = await harness(kind);
    const { store } = h;
    await store.create("Idea.md", enc("idea"));
    await store.create("Idea.assets/a.png", enc("A"));
    await store.create("Solo.md", enc("solo"));
    const r = await store.rename("Idea.md", "Better idea.md");
    expect(r.path).toBe("Better idea.md");
    expect((await store.rename("Solo.md", "Solo 2.md")).path).toBe("Solo 2.md");
    expect(h.files()).toEqual(["Better idea.assets/a.png", "Better idea.md", "Solo 2.md"]);
  });

  it("move onto an existing note rejects with code exists and changes nothing", async () => {
    const h = await harness(kind);
    await h.store.create("A.md", enc("a"));
    await h.store.create("B.md", enc("b"));
    await expect(h.store.move("A.md", "B.md")).rejects.toMatchObject({ code: "exists" });
    expect(h.files()).toEqual(["A.md", "B.md"]);
    expect(dec((await h.store.read("B.md")).bytes)).toBe("b");
  });

  it("delete puts the note and its .assets/ in .distill/trash/<date>/ and out of list", async () => {
    const h = await harness(kind);
    const { store } = h;
    await store.create("Idea.md", enc("idea"));
    await store.create("Idea.assets/a.png", enc("A"));
    await store.create("Keep.md", enc("keep"));
    const d = await store.delete("Idea.md");
    expect(d.trashPath.startsWith(".distill/trash/2026-12-13/")).toBe(true);
    expect((await store.list("")).map((e) => e.name)).toEqual(["Keep.md"]);
    await expect(store.read("Idea.md")).rejects.toMatchObject({ code: "not-found" });
    const trashed = h.files().filter((f) => f.startsWith(".distill/trash/"));
    expect(trashed.some((f) => f === d.trashPath)).toBe(true);
    expect(trashed.some((f) => f === d.trashPath.replace(/\.md$/, ".assets") + "/a.png")).toBe(true);
    const entries = await store.listTrash();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ trashPath: d.trashPath, originalPath: "Idea.md" });
    expect(h.files().filter((f) => !f.startsWith(".distill/"))).toEqual(["Keep.md"]);
  });

  it("restore brings the note and its .assets/ back", async () => {
    const h = await harness(kind);
    const { store } = h;
    await store.create("Projects/Idea.md", enc("idea"));
    await store.create("Projects/Idea.assets/a.png", enc("A"));
    const d = await store.delete("Projects/Idea.md");
    const r = await store.restore(d.trashPath);
    expect(r.path).toBe("Projects/Idea.md");
    expect(dec((await store.read("Projects/Idea.md")).bytes)).toBe("idea");
    expect(dec((await store.read("Projects/Idea.assets/a.png")).bytes)).toBe("A");
    expect(await store.listTrash()).toEqual([]);
  });

  it("restore when the original path is taken rejects with code exists and loses nothing", async () => {
    const h = await harness(kind);
    await h.store.create("Idea.md", enc("old"));
    const d = await h.store.delete("Idea.md");
    await h.store.create("Idea.md", enc("new"));
    await expect(h.store.restore(d.trashPath)).rejects.toMatchObject({ code: "exists" });
    expect(dec((await h.store.read("Idea.md")).bytes)).toBe("new");
    expect(await h.store.listTrash()).toHaveLength(1);
  });

  it("list never shows .obsidian/ or .distill/ (also after a delete)", async () => {
    const h = await harness(kind);
    h.seed(".obsidian/app.json", "{}");
    h.seed(".distill/library.json", "{}");
    h.seed("Note.md", "x");
    await h.store.create("Gone.md", enc("g"));
    await h.store.delete("Gone.md");
    expect((await h.store.list("")).map((e) => e.name)).toEqual(["Note.md"]);
  });

  it("writing or creating inside .obsidian/ is refused with code protected", async () => {
    const h = await harness(kind);
    h.seed(".obsidian/app.json", "{}");
    await expect(h.store.create(".obsidian/new.json", enc("{}"))).rejects.toMatchObject({ code: "protected" });
    await expect(h.store.write(".obsidian/app.json", enc("{}"), { baseRev: "x" })).rejects.toMatchObject({ code: "protected" });
    await expect(h.store.delete(".obsidian/app.json")).rejects.toMatchObject({ code: "protected" });
    await expect(h.store.move(".obsidian/app.json", "app.json")).rejects.toMatchObject({ code: "protected" });
    expect(h.files()).toEqual([".obsidian/app.json"]);
  });

  it("the .obsidian/ rules hold for any letter case (.Obsidian/, .OBSIDIAN/): protected for create, write, move, delete", async () => {
    const h = await harness(kind);
    for (const dir of [".Obsidian", ".OBSIDIAN"]) {
      h.seed(`${dir}/app.json`, "{}");
      await expect(h.store.create(`${dir}/new.json`, enc("{}"))).rejects.toMatchObject({ code: "protected" });
      await expect(h.store.write(`${dir}/app.json`, enc("{}"), { baseRev: "x" })).rejects.toMatchObject({ code: "protected" });
      await expect(h.store.delete(`${dir}/app.json`)).rejects.toMatchObject({ code: "protected" });
      await expect(h.store.move(`${dir}/app.json`, "app.json")).rejects.toMatchObject({ code: "protected" });
      await h.store.create("Real.md", enc("r")).catch(() => undefined);
      await expect(h.store.move("Real.md", `${dir}/Real.md`)).rejects.toMatchObject({ code: "protected" });
    }
    expect(h.files().filter((f) => f.toLowerCase().startsWith(".obsidian/") && !f.endsWith("app.json"))).toEqual([]);
    expect(h.files()).toContain(".Obsidian/app.json");
    expect(h.files()).toContain(".OBSIDIAN/app.json");
  });

  it("list hides .Obsidian/ and .OBSIDIAN/ too", async () => {
    const h = await harness(kind);
    h.seed(".Obsidian/app.json", "{}");
    h.seed(".OBSIDIAN/app.json", "{}");
    h.seed("Note.md", "x");
    expect((await h.store.list("")).map((e) => e.name)).toEqual(["Note.md"]);
  });

  it("paths that climb out of the library are refused with code bad-path", async () => {
    const h = await harness(kind);
    await expect(h.store.read("../secret.md")).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.create("a/../../x.md", enc("x"))).rejects.toMatchObject({ code: "bad-path" });
  });
});

describe("local store only", () => {
  it("writes are atomic: no temp file is left behind and bytes are exact", async () => {
    const h = await harness("local");
    const bytes = new Uint8Array([0xff, 0x00, 0x41, 0x0d, 0x0a]);
    await h.store.create("Bin.md", bytes);
    const r = await h.store.read("Bin.md");
    expect([...r.bytes]).toEqual([...bytes]);
    await h.store.write("Bin.md", enc("two"), { baseRev: r.rev });
    expect(h.files()).toEqual(["Bin.md"]);
  });

  it("the revision changes when the bytes change and not when they do not", async () => {
    const h = await harness("local");
    const c = await h.store.create("R.md", enc("same"));
    const w = await h.store.write("R.md", enc("same"), { baseRev: c.rev });
    expect(w.ok && w.rev).toBe(c.rev);
  });
});

describe("local store: symlinks never lead out of the library root", () => {
  const setup = async () => {
    const h = await harness("local");
    const outside = join(tmpDir(), "outside");
    nodeFs.mkdirSync(join(outside, "sub"), { recursive: true });
    nodeFs.writeFileSync(join(outside, "secret.md"), "outside secret");
    nodeFs.writeFileSync(join(outside, "sub", "deep.md"), "deep");
    nodeFs.symlinkSync(outside, join(h.dir!, "link"), "dir"); // ancestor
    nodeFs.symlinkSync(join(outside, "secret.md"), join(h.dir!, "leaf.md"), "file"); // leaf
    nodeFs.symlinkSync(join(outside, "not-yet.md"), join(h.dir!, "dangling.md"), "file"); // leaf to a file that does not exist yet
    await h.store.create("Real.md", enc("real"));
    return { h, outside, before: treeHash(outside) };
  };

  it("read through a symlink leaf or ancestor rejects with bad-path", async () => {
    const { h } = await setup();
    await expect(h.store.read("link/secret.md")).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.read("link/sub/deep.md")).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.read("leaf.md")).rejects.toMatchObject({ code: "bad-path" });
  });

  it("create through a symlink leaf or ancestor rejects with bad-path and writes nothing outside", async () => {
    const { h, outside, before } = await setup();
    await expect(h.store.create("link/new.md", enc("x"))).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.create("link/sub/new.md", enc("x"))).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.create("leaf.md", enc("x"))).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.create("dangling.md", enc("x"))).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.mkdir("link/newdir")).rejects.toMatchObject({ code: "bad-path" });
    expect(treeHash(outside)).toBe(before);
  });

  it("write through a symlink leaf or ancestor rejects with bad-path and the outside tree is byte-identical", async () => {
    const { h, outside, before } = await setup();
    const rev = (await h.store.read("Real.md")).rev;
    await expect(h.store.write("link/secret.md", enc("pwn"), { baseRev: rev })).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.write("leaf.md", enc("pwn"), { baseRev: rev })).rejects.toMatchObject({ code: "bad-path" });
    expect(treeHash(outside)).toBe(before);
  });

  it("move from or to a symlink leaf or ancestor rejects with bad-path", async () => {
    const { h, outside, before } = await setup();
    await expect(h.store.move("link/secret.md", "Taken.md")).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.move("leaf.md", "Taken.md")).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.move("Real.md", "link/Real.md")).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.move("Real.md", "dangling.md")).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.rename("link/secret.md", "Renamed.md")).rejects.toMatchObject({ code: "bad-path" });
    expect(treeHash(outside)).toBe(before);
    expect(nodeFs.existsSync(join(h.dir!, "Taken.md"))).toBe(false);
    expect(dec((await h.store.read("Real.md")).bytes)).toBe("real");
  });

  it("delete through a symlink leaf or ancestor rejects with bad-path and nothing is moved to trash or deleted outside", async () => {
    const { h, outside, before } = await setup();
    await expect(h.store.delete("link/secret.md")).rejects.toMatchObject({ code: "bad-path" });
    await expect(h.store.delete("leaf.md")).rejects.toMatchObject({ code: "bad-path" });
    expect(treeHash(outside)).toBe(before);
    expect(nodeFs.lstatSync(join(h.dir!, "leaf.md")).isSymbolicLink()).toBe(true);
    expect(nodeFs.lstatSync(join(h.dir!, "link")).isSymbolicLink()).toBe(true);
    expect(await h.store.listTrash()).toEqual([]);
  });
});

describe("shared store: reply and path checks done on the client", () => {
  it("read rejects with invalid when the host's reply has no ETag", async () => {
    const fake = await startFakeNetting();
    try {
      fake.seed("Shared/Plant/N.md", "hello");
      const noEtag: typeof fetch = async (input, init) => {
        const res = await fetch(input, init);
        const headers = new Headers(res.headers);
        headers.delete("etag");
        return new Response(await res.arrayBuffer(), { status: res.status, headers });
      };
      const store = createSharedStore({
        library: { id: "lib-shared", root: "Shared/Plant" },
        baseUrl: fake.url,
        credentials: { get: async () => fake.token },
        fetch: noEtag,
        now: () => FIXED_NOW,
      });
      await expect(store.read("N.md")).rejects.toMatchObject({ code: "invalid" });
      await store.close();
    } finally {
      await fake.stop();
    }
  });

  it("restore refuses a path not shaped .distill/trash/<date>/... without calling the host", async () => {
    const fake = await startFakeNetting();
    try {
      fake.seed("Shared/Plant/Keep.md", "keep");
      const urls: string[] = [];
      const spy: typeof fetch = async (input, init) => {
        urls.push(String(input instanceof Request ? input.url : input));
        return fetch(input, init);
      };
      const store = createSharedStore({
        library: { id: "lib-shared", root: "Shared/Plant" },
        baseUrl: fake.url,
        credentials: { get: async () => fake.token },
        fetch: spy,
        now: () => FIXED_NOW,
      });
      for (const bad of ["Keep.md", ".distill/trash/Keep.md", ".distill/trash/notadate/Keep.md", "Other/.distill/trash/2026-12-13/Keep.md"]) {
        await expect(store.restore(bad)).rejects.toMatchObject({ code: "bad-path" });
      }
      expect(urls.filter((u) => u.includes("restore"))).toEqual([]);
      expect(fake.read("Shared/Plant/Keep.md")).not.toBeNull();
      await store.close();
    } finally {
      await fake.stop();
    }
  });
});
