// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startFakeNetting, type FakeNetting } from "../test/fake-netting";
import { gen5000 } from "../test/fixtures/gen-5000";
import { DOCS, N, textOf } from "../test/t7-fixtures";
import { SHARED_ROOT, hostPath } from "../test/t8-fixtures";
import { launch } from "./launch";
import { RENDER_LIMIT, activeTab, folderRow, fullState, groupKeys, groupsLoc, openPalette, openSearch, quickInput, readGroups, search, searchState, setFilters, timeQuery, type Group } from "../test/t7-ui";

// T7 acceptance (Lydia, before the code), in the real app (`xvfb-run -a pnpm e2e:electron`), real folders, a fake Netting host:
//  - the index is a CACHE in userData: deleting it, damaging it, another version, edits while the app was closed: the results are the files' results;
//  - the library folders are never touched by the index;
//  - results kept current from the real watcher, the app's own saves, the T8 change feed and the T8 cache (a Shared host that is down, also after a restart);
//  - Create note on a real disk; 5,000 notes on disk against the 1 s budget.
// Contract: test/T7-CONTRACT.md "The cache", "Kept current", "Timing".
test.describe.configure({ timeout: 180_000 });

const LOCAL_ID = "lib-local";
const SHOP_ID = "lib-shop";
const SHARED_ID = "lib-shared";
type Session = Awaited<ReturnType<typeof launch>>;

/** One hash over every file below a folder (`.distill/` included: nothing of the index may be there). */
function hashOf(dir: string): string {
  const h = createHash("sha256");
  const walk = (d: string, rel: string) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(join(d, e.name), r);
      else h.update(`F:${r}\n`).update(readFileSync(join(d, e.name)));
    }
  };
  walk(dir, "");
  return h.digest("hex");
}
const put = (root: string, p: string, v: string) => {
  mkdirSync(dirname(join(root, p)), { recursive: true });
  writeFileSync(join(root, p), v);
};

interface App {
  page: Page;
  app: ElectronApplication;
  home: string;
  userData: string;
  roots: Record<string, string>;
  errors: string[];
  cacheDir: string;
  cacheFiles(): string[];
  restart(env?: Record<string, string>): Promise<void>;
  stop(): Promise<void>;
  start(env?: Record<string, string>): Promise<void>;
  ready(n: number, timeout?: number): Promise<void>;
}

/** A device with libraries on real folders. `local`: library id -> { name, files }. `shared`: a Shared library on the fake host. */
async function withApp(
  o: { local?: Record<string, { name: string; files: Record<string, string> }>; shared?: boolean; env?: Record<string, string> },
  body: (a: App) => Promise<void>,
) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t7-e2e-")));
  const userData = join(home, "user-data");
  mkdirSync(userData, { recursive: true });
  const roots: Record<string, string> = {};
  const libraries: unknown[] = [];
  for (const [id, l] of Object.entries(o.local ?? {})) {
    const root = join(home, l.name);
    roots[id] = root;
    mkdirSync(root, { recursive: true });
    for (const [p, v] of Object.entries(l.files)) put(root, p, v);
    libraries.push({ id, name: l.name, root, scope: "local", isObsidianVault: false });
  }
  if (o.shared) libraries.push({ id: SHARED_ID, name: "Plant", root: SHARED_ROOT, scope: "shared", isObsidianVault: false });
  writeFileSync(join(userData, "libraries.json"), JSON.stringify({ version: 1, libraries }));
  const errors: string[] = [];
  let session = null as Session | null;
  const a = { home, userData, roots, errors, cacheDir: join(userData, "search-index") } as App;
  const attach = async (env?: Record<string, string>) => {
    session = await launch({ home, env: { ...o.env, ...env } });
    a.app = session.app;
    const page = await session.app.firstWindow();
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
    a.page = page;
  };
  Object.assign(a, {
    cacheFiles: () => (existsSync(a.cacheDir) ? readdirSync(a.cacheDir).sort() : []),
    start: (env?: Record<string, string>) => attach(env),
    stop: async () => {
      await session?.close({ keep: true });
      session = null;
    },
    restart: async (env?: Record<string, string>) => {
      await a.stop();
      await attach(env);
    },
    ready: (n: number, timeout = 30_000) => expect.poll(async () => (await searchState(a.page)).indexedNotes, { timeout, intervals: [200] }).toBe(n),
  });
  try {
    await attach();
    await body(a);
    expect(errors, "console errors").toEqual([]);
  } finally {
    await session?.close().catch(() => undefined);
    rmSync(home, { recursive: true, force: true });
  }
}

const localDocs = (): Record<string, { name: string; files: Record<string, string> }> => ({
  [LOCAL_ID]: { name: "Plant Notes", files: Object.fromEntries(DOCS.filter((d) => d.library === LOCAL_ID).map((d) => [d.path, d.text])) },
  [SHOP_ID]: { name: "Shop notes", files: Object.fromEntries(DOCS.filter((d) => d.library === SHOP_ID).map((d) => [d.path, d.text])) },
});
const LOCAL_COUNT = DOCS.filter((d) => d.scope === "local").length; // 11

/** What the panel shows for a set of queries: the keys in order, the lines, the badges. Compared before and after a restart. */
const QUERIES: [string, Parameters<typeof setFilters>[1]][] = [["guide", {}], ["pump", {}], ["wear strip", {}], ["psk", {}], ["#plant guide", {}], ["", { tag: "plant/line-3" }], ["guide", { scope: "local", updatedFrom: "2026-12-09", updatedTo: "2026-12-12" }], ["filler", {}]];
async function snapshotResults(page: Page): Promise<Group[][]> {
  await openSearch(page);
  const out: Group[][] = [];
  for (const [q, f] of QUERIES) {
    await page.getByTestId("filters-reset").click();
    await search(page, q);
    await setFilters(page, f);
    await expect.poll(async () => (await searchState(page)).results, { timeout: 8000 }).toBeGreaterThan(0);
    out.push((await readGroups(page)).map((g) => ({ ...g, active: false })));
  }
  await page.getByTestId("filters-reset").click();
  await search(page, "");
  await page.keyboard.press("Escape");
  return out;
}

test.describe("[T7-cache] the index is a cache of the files", () => {
  test("first start builds from the files and saves a cache in userData; a restart loads it and every result is the same; the library folders never change", async () => {
    await withApp({ local: localDocs() }, async (a) => {
      const hashes = () => Object.values(a.roots).map(hashOf);
      const before = hashes();
      await a.ready(LOCAL_COUNT);
      const s = await searchState(a.page);
      expect(s.source).toBe("files");
      expect(typeof s.lastBuildMs).toBe("number");
      await expect.poll(() => a.cacheFiles(), { timeout: 20_000, message: "the cache is written to <userData>/search-index/" }).toContain("index.json");
      expect(a.cacheFiles()).toEqual(["index.json"]);
      const R = await snapshotResults(a.page);
      expect(R.every((r) => r.length > 0)).toBe(true);
      await a.restart();
      await a.ready(LOCAL_COUNT);
      expect((await searchState(a.page)).source).toBe("cache");
      expect(await snapshotResults(a.page)).toEqual(R);
      expect(hashes()).toEqual(before); // not a byte written into a library, no `.distill/`, no index file
    });
  });

  test("deleting the cache file and restarting rebuilds the index from the files: the results are the results from before, and the cache is written again", async () => {
    await withApp({ local: localDocs() }, async (a) => {
      await a.ready(LOCAL_COUNT);
      await expect.poll(() => a.cacheFiles(), { timeout: 20_000 }).toContain("index.json");
      const R = await snapshotResults(a.page);
      await a.stop();
      rmSync(a.cacheDir, { recursive: true, force: true });
      expect(a.cacheFiles()).toEqual([]);
      await a.start();
      await a.ready(LOCAL_COUNT);
      expect((await searchState(a.page)).source).toBe("files");
      expect(await snapshotResults(a.page)).toEqual(R);
      await expect.poll(() => a.cacheFiles(), { timeout: 20_000 }).toContain("index.json");
      await a.restart();
      await a.ready(LOCAL_COUNT);
      expect((await searchState(a.page)).source).toBe("cache");
    });
  });

  for (const [name, damage] of [
    ["garbage", (text: string) => `{ "version": ${"x".repeat(5)}` + text.slice(0, 20)],
    ["a file cut in half", (text: string) => text.slice(0, Math.floor(text.length / 2))],
    ["an empty file", () => ""],
    ["another version", (text: string) => JSON.stringify({ ...(JSON.parse(text) as object), version: ((JSON.parse(text) as { version: number }).version ?? 1) + 1 })],
  ] as const) {
    test(`a damaged cache (${name}) is ignored: rebuilt from the files, same results, a good cache written over it`, async () => {
      await withApp({ local: localDocs() }, async (a) => {
        await a.ready(LOCAL_COUNT);
        await expect.poll(() => a.cacheFiles(), { timeout: 20_000 }).toContain("index.json");
        const R = await snapshotResults(a.page);
        await a.stop();
        const file = join(a.cacheDir, "index.json");
        writeFileSync(file, damage(readFileSync(file, "utf8")));
        await a.start();
        await a.ready(LOCAL_COUNT);
        expect((await searchState(a.page)).source).toBe("files");
        expect(await snapshotResults(a.page)).toEqual(R);
        await expect.poll(() => { try { return typeof (JSON.parse(readFileSync(file, "utf8")) as { version: unknown }).version; } catch { return "unreadable"; } }, { timeout: 20_000 }).toBe("number");
        await a.restart();
        await a.ready(LOCAL_COUNT);
        expect((await searchState(a.page)).source).toBe("cache");
      });
    });
  }

  test("the files win over the cache: notes edited, deleted and added while the app was closed are searched as the files are (a same-size, same-time edit too)", async () => {
    await withApp({ local: localDocs() }, async (a) => {
      await a.ready(LOCAL_COUNT);
      await expect.poll(() => a.cacheFiles(), { timeout: 20_000 }).toContain("index.json");
      await a.stop();
      const root = a.roots[LOCAL_ID]!;
      const l2 = "Projects/Conveyor retrofit.md";
      put(root, l2, textOf("L2") + "A zebrafish swam by.\n");
      rmSync(join(root, "Daily/2026-12-11.md"));
      put(root, "Inbox/Added.md", "# Added\n\nWhile you were out: a pangolin.\n");
      // Same size, same modified time, one word different: the cache cannot tell by size or time.
      const l6 = join(root, "Inbox/Quick thought.md");
      const old = statSync(l6);
      writeFileSync(l6, readFileSync(l6, "utf8").replace("bracket", "branket"));
      expect(statSync(l6).size).toBe(old.size);
      utimesSync(l6, old.atime, old.mtime);
      await a.start();
      await a.ready(LOCAL_COUNT); // -1 deleted, +1 added
      expect((await searchState(a.page)).source).toBe("cache"); // it was used, and then brought up to date
      await openSearch(a.page);
      for (const [q, want] of [["zebrafish", [N.L2]], ["rollers", []], ["pangolin", [`${LOCAL_ID}:Inbox/Added.md`]], ["branket", [N.L6]], ["bracket", []]] as const) {
        await search(a.page, q);
        await expect.poll(async () => groupKeys(a.page), { message: q, timeout: 10_000 }).toEqual(want);
      }
    });
  });
});

test.describe("[T7-live] kept current from the real watcher and the app's own saves", () => {
  test("another program writes, rewrites and deletes notes on disk: the panel follows within 5 s", async () => {
    await withApp({ local: localDocs() }, async (a) => {
      await a.ready(LOCAL_COUNT);
      await openSearch(a.page);
      await search(a.page, "narwhal");
      put(a.roots[LOCAL_ID]!, "Inbox/Whale.md", "# Whale\n\nThe narwhal tusk.\n");
      await expect.poll(async () => groupKeys(a.page), { timeout: 5000 }).toEqual([`${LOCAL_ID}:Inbox/Whale.md`]);
      put(a.roots[LOCAL_ID]!, "Inbox/Whale.md", "# Whale\n\nNo tusk, just a beluga.\n");
      await expect.poll(async () => groupKeys(a.page), { timeout: 5000 }).toEqual([]);
      await search(a.page, "beluga");
      await expect.poll(async () => groupKeys(a.page), { timeout: 5000 }).toEqual([`${LOCAL_ID}:Inbox/Whale.md`]);
      rmSync(join(a.roots[LOCAL_ID]!, "Inbox/Whale.md"));
      await expect.poll(async () => groupKeys(a.page), { timeout: 5000 }).toEqual([]);
      await expect.poll(async () => (await searchState(a.page)).indexedNotes, { timeout: 5000 }).toBe(LOCAL_COUNT);
    });
  });

  test("text typed in the editor is saved to the file and found within 5 s of the save", async () => {
    await withApp({ local: localDocs() }, async (a) => {
      await a.ready(LOCAL_COUNT);
      // T4 opens every top-level folder on a device's first view: click the row only when it is closed (as t6-ui openNote).
      if ((await a.page.locator(`[data-testid="tree-item"][data-library="${LOCAL_ID}"][data-path="Projects"]`).first().getAttribute("aria-expanded")) === "false") await folderRow(a.page, LOCAL_ID, "Projects").click();
      await a.page.locator(`[data-testid="tree-item"][data-path="Projects/Conveyor retrofit.md"]`).getByTestId("note-row").click();
      await a.page.getByTestId("editor").click();
      await a.page.keyboard.press("Control+End");
      await a.page.keyboard.insertText("\nA marmoset on the infeed.");
      await expect.poll(() => readFileSync(join(a.roots[LOCAL_ID]!, "Projects/Conveyor retrofit.md"), "utf8"), { timeout: 5000 }).toContain("marmoset");
      await openSearch(a.page);
      await search(a.page, "marmoset");
      await expect.poll(async () => groupKeys(a.page), { timeout: 5000 }).toEqual([N.L2]);
    });
  });

  test("Create note, on a real disk: the file is made in the selected folder with the title as its first heading; it is then searchable and Quick open offers it", async () => {
    await withApp({ local: localDocs() }, async (a) => {
      await a.ready(LOCAL_COUNT);
      await folderRow(a.page, LOCAL_ID, "Projects").click();
      await openPalette(a.page);
      await quickInput(a.page).fill("Brand new idea");
      await a.page.keyboard.press("Enter");
      const file = join(a.roots[LOCAL_ID]!, "Projects/Brand new idea.md");
      await expect.poll(() => existsSync(file), { timeout: 8000 }).toBe(true);
      expect(readFileSync(file, "utf8")).toMatch(/^---\n(?:.*\n)*?id: \S+\n(?:.*\n)*?---\n# Brand new idea\n?$/);
      expect((await activeTab(a.page))?.path).toBe("Projects/Brand new idea.md");
      await a.page.keyboard.insertText("\nA good one, about gantries.");
      await expect.poll(() => readFileSync(file, "utf8"), { timeout: 5000 }).toContain("gantries");
      await openSearch(a.page);
      await search(a.page, "gantries");
      await expect.poll(async () => groupKeys(a.page), { timeout: 5000 }).toEqual([`${LOCAL_ID}:Projects/Brand new idea.md`]);
      expect(readdirSync(join(a.roots[LOCAL_ID]!, "Projects")).filter((n) => /tmp|~$/.test(n))).toEqual([]);
    });
  });

  test("Quick open finds a note by its alias on real files, and Ctrl+Enter opens it in a second tab", async () => {
    await withApp({ local: localDocs() }, async (a) => {
      await a.ready(LOCAL_COUNT);
      await openPalette(a.page);
      await quickInput(a.page).fill("psk");
      await a.page.keyboard.press("Enter");
      await expect.poll(async () => (await activeTab(a.page))?.path).toBe("Projects/Pump skid notes.md");
      await openPalette(a.page);
      await quickInput(a.page).fill("psk");
      await a.page.keyboard.press("Control+Enter");
      await expect.poll(async () => (await fullState(a.page)).tabs.length).toBe(2);
    });
  });
});

const hostEnv = (f: FakeNetting) => ({ DISTILL_NETTING_URL: f.url, DISTILL_NETTING_TOKEN: f.token, DISTILL_PC_NAME: "pc-1" });
const sharedDocs = DOCS.filter((d) => d.scope === "shared");

async function withShared(body: (host: FakeNetting) => Promise<void>) {
  const host = await startFakeNetting();
  for (const d of sharedDocs) host.seed(hostPath(d.path), d.text, { pc: "pc-3" });
  try {
    await body(host);
  } finally {
    await host.stop().catch(() => undefined);
  }
}

test.describe("[T7-shared] Shared notes: the change feed, and the T8 cache when the host is down", () => {
  test("another PC's edit reaches the results within 5 s; with the host down the results stay, flagged offline, and a note still opens from the cache", async () => {
    await withShared(async (host) => {
      await withApp({ shared: true, env: hostEnv(host) }, async (a) => {
        await a.ready(sharedDocs.length);
        await openSearch(a.page);
        await search(a.page, "guide");
        await expect(groupsLoc(a.page)).toHaveCount(3);
        expect((await readGroups(a.page)).every((g) => g.badge === "SHARED" && !g.offline)).toBe(true);
        // The change feed: pc-3 writes; this PC's index follows.
        host.externalWrite(hostPath("Handbook.md"), "# Handbook\n\nThe gantry is next to the dock. Guide gap rules are gone.\n", { pc: "pc-3" });
        await search(a.page, "gantry");
        await expect.poll(async () => groupKeys(a.page), { timeout: 5000 }).toEqual([N.H2]);
        // The host goes down: the notes stay, flagged.
        host.setOffline(true);
        await expect.poll(async () => (await fullState(a.page)).syncState, { timeout: 25_000 }).toBe("offline");
        await search(a.page, "guide");
        await expect.poll(async () => (await readGroups(a.page)).filter((g) => g.offline).length, { timeout: 10_000 }).toBe(3);
        expect(await groupKeys(a.page)).toHaveLength(3);
        expect((await searchState(a.page)).indexedNotes).toBe(3);
        await groupsLoc(a.page).first().getByTestId("result-line").first().click();
        await expect.poll(async () => (await activeTab(a.page))?.path).toMatch(/\.md$/);
        await expect(a.page.getByTestId("editor")).toContainText(/\w/);
        // Typing offline (queued by T8) is found at once: the text is what a read gives.
        await a.page.getByTestId("editor").click();
        await a.page.keyboard.press("Control+End");
        await a.page.keyboard.insertText("\nAn aardvark visited.");
        await search(a.page, "aardvark");
        await expect.poll(async () => (await groupKeys(a.page)).length, { timeout: 8000 }).toBe(1);
        // The host is back: the flags go.
        host.setOffline(false);
        await expect.poll(async () => (await fullState(a.page)).syncState, { timeout: 25_000 }).not.toBe("offline");
        await search(a.page, "guide");
        await expect.poll(async () => (await readGroups(a.page)).filter((g) => g.offline).length, { timeout: 15_000 }).toBe(0);
      });
    });
  });

  test("started with the host down and no index cache at all, the index is built from the T8 cache: the Shared notes are searchable, flagged offline", async () => {
    await withShared(async (host) => {
      await withApp({ shared: true, env: hostEnv(host) }, async (a) => {
        await a.ready(sharedDocs.length);
        await expect.poll(() => a.cacheFiles(), { timeout: 20_000 }).toContain("index.json");
        await openSearch(a.page);
        await search(a.page, "guide");
        const before = (await readGroups(a.page)).map((g) => g.key);
        await a.stop();
        rmSync(a.cacheDir, { recursive: true, force: true });
        host.setOffline(true);
        await a.start();
        await a.ready(sharedDocs.length, 40_000);
        expect((await searchState(a.page)).source).toBe("files");
        await openSearch(a.page);
        await search(a.page, "guide");
        await expect.poll(async () => (await readGroups(a.page)).map((g) => g.key), { timeout: 15_000 }).toEqual(before);
        expect((await readGroups(a.page)).every((g) => g.offline && g.badge === "SHARED")).toBe(true);
        // With the index cache in place as well, the same.
        await expect.poll(() => a.cacheFiles(), { timeout: 20_000 }).toContain("index.json");
        await a.restart();
        await a.ready(sharedDocs.length, 40_000);
        await openSearch(a.page);
        await search(a.page, "guide");
        await expect.poll(async () => (await readGroups(a.page)).map((g) => g.key), { timeout: 15_000 }).toEqual(before);
      });
    });
  });
});

test.describe("[T7-timing] 5,000 notes on disk", () => {
  test("the index builds, a title query and a body query show results in under 1 s from the keystroke, a restart loads the cache and answers the same", async () => {
    test.setTimeout(600_000);
    const g = gen5000();
    await withApp({ local: { "lib-big": { name: "Big library", files: Object.fromEntries(g.notes.map((n) => [n.path, n.text])) } } }, async (a) => {
      await a.ready(5000, 400_000);
      await openSearch(a.page);
      const measure = async (query: string, want: number) => {
        await a.page.getByTestId("search-input").fill("");
        await expect.poll(async () => (await searchState(a.page)).results).toBe(0);
        return timeQuery(a.page, { box: "search", query, expectedText: new RegExp(`^${want} results?\\b`), rows: Math.min(want, RENDER_LIMIT) });
      };
      for (let i = 0; i < 2; i++) {
        expect(await measure(g.titleNeedle, g.titleNeedleCount), "title").toBeLessThan(1000);
        expect(await measure(g.bodyNeedle, g.bodyNeedleCount), "body").toBeLessThan(1000);
      }
      await expect.poll(() => a.cacheFiles(), { timeout: 60_000 }).toContain("index.json");
      const keys = async (q: string) => {
        await search(a.page, q);
        await expect.poll(async () => (await searchState(a.page)).results).toBeGreaterThan(0);
        return (await groupKeys(a.page)).slice();
      };
      const want = [await keys(g.titleNeedle), await keys(g.bodyNeedle)];
      await a.restart();
      await a.ready(5000, 400_000);
      expect((await searchState(a.page)).source).toBe("cache");
      await openSearch(a.page);
      expect([await keys(g.titleNeedle), await keys(g.bodyNeedle)]).toEqual(want);
      expect(await measure(g.bodyNeedle, g.bodyNeedleCount)).toBeLessThan(1000);
    });
  });
});
