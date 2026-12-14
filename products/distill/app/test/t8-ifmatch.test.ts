// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createSharedStore } from "../src/store";
import { StoreError } from "../src/store";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { SHARED, SHARED_ROOT, dec, enc, hostPath } from "./t8-fixtures";

// T8 acceptance (Lydia, before the code), ticket: "No code path writes a Shared note without `If-Match` (unit test on the adapter)".
// Three checks: (1) the adapter: every PUT it can make carries `If-Match: <rev>` (a write) or `If-None-Match: *` (a create that cannot
// overwrite); a write without a revision is refused before any request; (2) no other source file makes a PUT; (3) the same for the whole
// sync layer, seen from the host: every write-type request of the T8 tests is checked in t8-sync-ipc.test.ts and e2e-electron/t8-sync.spec.ts.
// Contract: test/T8-CONTRACT.md "No write without If-Match".
let fake: FakeNetting | null = null;
afterEach(async () => {
  await fake?.stop();
  fake = null;
});

async function shared() {
  fake = await startFakeNetting();
  const calls: { method: string; url: string; headers: Record<string, string> }[] = [];
  const f = fake;
  const store = createSharedStore({
    library: { id: SHARED.id, root: SHARED_ROOT },
    baseUrl: f.url,
    credentials: { get: async () => f.token },
    fetch: async (input, init) => {
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((v, k) => (headers[k.toLowerCase()] = v));
      calls.push({ method: init?.method ?? "GET", url: String(input), headers });
      return fetch(input, init);
    },
  });
  return { store, calls, fake: f };
}

describe("the Shared adapter never writes without a revision", () => {
  it("write sends If-Match with the base revision and no other precondition", async () => {
    const { store, calls, fake: f } = await shared();
    const rev = f.seed(hostPath("A.md"), "v1");
    await store.write("A.md", enc("v2"), { baseRev: rev });
    const puts = calls.filter((c) => c.method === "PUT");
    expect(puts).toHaveLength(1);
    expect(puts[0].headers["if-match"]).toBe(rev);
    expect(puts[0].headers["if-none-match"]).toBeUndefined();
    await store.close();
  });

  it("a write with an empty, missing or non-string base revision is refused (invalid) before any request is sent", async () => {
    const { store, calls, fake: f } = await shared();
    f.seed(hostPath("A.md"), "v1");
    for (const bad of ["", undefined, null, 7] as unknown[]) {
      await expect(store.write("A.md", enc("x"), { baseRev: bad as string })).rejects.toMatchObject({ code: "invalid" });
    }
    await expect(store.write("A.md", enc("x"), {} as { baseRev: string })).rejects.toBeInstanceOf(StoreError);
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
    expect(dec(f.read(hostPath("A.md")))).toBe("v1");
    expect(f.writes()).toEqual([]);
    await store.close();
  });

  it("create sends If-None-Match: * (it can never replace a file) and no If-Match; a stale write is 409 and leaves the file", async () => {
    const { store, calls, fake: f } = await shared();
    await store.create("New.md", enc("n"));
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.headers["if-none-match"]).toBe("*");
    expect(put.headers["if-match"]).toBeUndefined();
    await expect(store.create("New.md", enc("again"))).rejects.toMatchObject({ code: "exists" });
    expect(dec(f.read(hostPath("New.md")))).toBe("n");
    const stale = await store.write("New.md", enc("late"), { baseRev: "not-the-rev" });
    expect(stale).toMatchObject({ ok: false, conflict: true });
    expect(dec(f.read(hostPath("New.md")))).toBe("n");
    await store.close();
  });

  it("every PUT the adapter made in a whole session of calls (create, write, move, rename, delete, restore, mkdir) is If-Match or If-None-Match: *", async () => {
    const { store, fake: f } = await shared();
    await store.create("A.md", enc("a"));
    const { rev } = await store.read("A.md");
    await store.write("A.md", enc("a2"), { baseRev: rev });
    await store.mkdir("Sub");
    await store.move("A.md", "Sub/A.md");
    await store.rename("Sub/A.md", "B.md");
    const { trashPath } = await store.delete("Sub/B.md");
    await store.restore(trashPath);
    await store.write("Sub/B.md", enc("b3"), { baseRev: (await store.read("Sub/B.md")).rev });
    const puts = f.writes().filter((w) => w.method === "PUT");
    expect(puts.length).toBeGreaterThanOrEqual(3);
    for (const w of puts) expect(w.ifMatch !== null || w.ifNoneMatch === "*", `PUT ${w.path} without a precondition`).toBe(true);
    await store.close();
  });
});

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (/\.(ts|tsx|cjs|mjs|js)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("no other code path makes a PUT", () => {
  it("only the Shared adapter (src/store/shared.ts) names the PUT method; the app (src/, electron/) has no other write to a host", () => {
    const files = [...sources(join(appDir, "src")), ...sources(join(appDir, "electron"))];
    const hits = files.filter((f) => /["'`]PUT["'`]/.test(readFileSync(f, "utf8"))).map((f) => relative(appDir, f).split("\\").join("/"));
    expect(hits).toEqual(["src/store/shared.ts"]);
  });

  it("the sync layer (src/sync/) reaches a host only through a Store, never with its own fetch", () => {
    const dir = join(appDir, "src", "sync");
    let files: string[] = [];
    try {
      files = sources(dir);
    } catch {
      /* not built yet: the next assertion fails */
    }
    expect(files.length, "src/sync/ exists").toBeGreaterThan(0);
    for (const f of files) expect(readFileSync(f, "utf8"), relative(appDir, f)).not.toMatch(/\bfetch\s*\(/);
  });
});
