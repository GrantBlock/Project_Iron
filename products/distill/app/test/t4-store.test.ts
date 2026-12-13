// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { createSharedStore } from "../src/store";
import { startFakeNetting } from "./fake-netting";
import { FIXED_NOW, cleanTmps, dec, enc, makeHarness, type Harness } from "./t3-helpers";

// T4 acceptance (Lydia): the store details from Farengar's T3 review r2 nits (ISSUES 22, 23, 25). Same tests on Local and Shared
// (fake Netting server). Contract: test/T4-CONTRACT.md, "The bridge".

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

describe.each(["local", "shared"] as const)("store details for the sidebar (%s)", (kind) => {
  it("names Distill refuses (':' and a trailing dot or space) are listed as unsupported, not hidden", async () => {
    const h = await harness(kind);
    h.seed("Good.md", "ok");
    h.seed("Spec: draft.md", "colon");
    h.seed("Trailing.md ", "space");
    h.seed("Old stuff./Inner.md", "dot folder");
    const list = await h.store.list("");
    const byName = new Map(list.map((e) => [e.name, e]));
    expect([...byName.keys()].sort()).toEqual(["Good.md", "Old stuff.", "Spec: draft.md", "Trailing.md "]);
    expect(byName.get("Good.md")!.unsupported).toBeUndefined();
    for (const n of ["Spec: draft.md", "Trailing.md ", "Old stuff."]) expect(byName.get(n)!.unsupported, n).toBe(true);
    expect(byName.get("Old stuff.")!.kind).toBe("dir");
    // Listing them changes nothing, and opening one is still refused.
    await expect(h.store.read("Spec: draft.md")).rejects.toMatchObject({ code: "bad-path" });
    expect(h.files()).toContain("Good.md");
  });

  it("deleting a re-created note of the same name twice the same day works: the second trash copy is numbered, both come back", async () => {
    const h = await harness(kind);
    const { store } = h;
    await store.create("Idea.md", enc("v1"));
    await store.create("Idea.assets/a.png", enc("A1"));
    const first = await store.delete("Idea.md");
    await store.create("Idea.md", enc("v2"));
    await store.create("Idea.assets/a.png", enc("A2"));
    const second = await store.delete("Idea.md");
    expect(second.trashPath).not.toBe(first.trashPath);
    expect(first.trashPath.startsWith(".distill/trash/2026-12-13/")).toBe(true);
    expect(second.trashPath.startsWith(".distill/trash/2026-12-13/")).toBe(true);
    expect((await store.list("")).map((e) => e.name)).toEqual([]);
    const trash = await store.listTrash();
    expect(trash.map((t) => t.originalPath)).toEqual(["Idea.md", "Idea.md"]);
    expect(new Set(trash.map((t) => t.trashPath))).toEqual(new Set([first.trashPath, second.trashPath]));
    // A third time works too.
    await store.create("Idea.md", enc("v3"));
    const third = await store.delete("Idea.md");
    expect(new Set([first.trashPath, second.trashPath, third.trashPath]).size).toBe(3);
    // Each copy restores to the live name with its own text and its own .assets/.
    const r2 = await store.restore(second.trashPath);
    expect(r2.path).toBe("Idea.md");
    expect(dec((await store.read("Idea.md")).bytes)).toBe("v2");
    expect(dec((await store.read("Idea.assets/a.png")).bytes)).toBe("A2");
    await expect(store.restore(first.trashPath)).rejects.toMatchObject({ code: "exists" });
    expect(dec((await store.read("Idea.md")).bytes)).toBe("v2");
    expect((await store.listTrash()).length).toBe(2);
    await store.delete("Idea.md");
    const r1 = await store.restore(first.trashPath);
    expect(r1.path).toBe("Idea.md");
    expect(dec((await store.read("Idea.md")).bytes)).toBe("v1");
    expect(dec((await store.read("Idea.assets/a.png")).bytes)).toBe("A1");
  });
});

describe("Shared status distinguishes 'sign in again'", () => {
  it("a wrong device token reports unauthorized; the right one online; calls reject unauthorized", async () => {
    const fake = await startFakeNetting();
    try {
      const mk = (token: string | null) =>
        createSharedStore({ library: { id: "lib-shared", root: "Shared/Plant" }, baseUrl: fake.url, credentials: { get: async () => token }, now: () => FIXED_NOW });
      const good = mk(fake.token);
      const bad = mk("not-the-token");
      expect(await good.status()).toBe("online");
      expect(await bad.status()).toBe("unauthorized");
      await expect(bad.list("")).rejects.toMatchObject({ code: "unauthorized" });
      expect(await mk(null).status()).toBe("unauthorized");
      fake.setOffline(true);
      expect(await good.status()).toBe("offline");
      fake.setOffline(false);
      expect(await good.status()).toBe("online");
      await good.close();
      await bad.close();
    } finally {
      await fake.stop();
    }
  });

  it("the no-host Shared store is still no-host, not unauthorized", async () => {
    const s = createSharedStore({ library: { id: "lib-shared", root: "Shared/Plant" }, baseUrl: null, credentials: { get: async () => null }, now: () => FIXED_NOW });
    expect(await s.status()).toBe("no-host");
  });
});
