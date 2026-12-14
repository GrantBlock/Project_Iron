// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseLinks, parseNote } from "../src/model";
import { E2E_CONVEYOR, E2E_PUMP, expectedTagCounts, indexText, localFiles6, pumpText, shopFiles6 } from "../test/t6-fixtures";
import { LOCAL as LOCAL_ID, PUMP, SHOP as SHOP_ID, body, header, indexOf, item, noteRow, openNote, renameInSidebar, state, typeAtEnd } from "../test/t6-ui";
import { launch } from "./launch";

// T6 acceptance (Lydia, before the code): links, rename and Properties on real folders, in the real Electron app
// (`xvfb-run -a pnpm e2e:electron`). Two Local libraries on disk ("Plant Notes" and "Shop notes"), no Shared host. The disk is the
// judge: bytes, the other library's files, no temp files, and the index after a restart. Browser specs: e2e/t6-*.spec.ts.
// Contract: test/T6-CONTRACT.md.

const enc = (s: string) => new TextEncoder().encode(s);
const CRLF = "﻿# Windows note\r\n\r\nPump: [[Pump skid notes]] and [[pump skid notes#Spacing rules|gap]]\r\nAlias: [[PSK]]\r\n";

interface Ctx {
  page: Page;
  root: string;
  shopRoot: string;
  disk: (lib: "plant" | "shop", p: string) => string | null;
  bytes: (lib: "plant" | "shop", p: string) => Buffer | null;
  write: (lib: "plant" | "shop", p: string, text: string | Buffer) => void;
  remove: (lib: "plant" | "shop", p: string) => void;
  notes: (lib: "plant" | "shop") => Record<string, string>;
  errors: string[];
  restart: () => Promise<void>;
}

/** One hash over every file of a library folder, `.distill/` left out. */
function hashOf(dir: string): string {
  const h = createHash("sha256");
  const walk = (d: string, rel: string) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.name === ".distill") continue;
      if (e.isDirectory()) walk(join(d, e.name), r);
      else h.update(`F:${r}\n`).update(readFileSync(join(d, e.name)));
    }
  };
  walk(dir, "");
  return h.digest("hex");
}

async function withApp(body_: (c: Ctx) => Promise<void>) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t6-e2e-")));
  const root = join(home, "Plant Notes");
  const shopRoot = join(home, "Shop notes");
  const put = (r: string, p: string, v: string | Buffer) => {
    mkdirSync(dirname(join(r, p)), { recursive: true });
    writeFileSync(join(r, p), v);
  };
  for (const [p, v] of Object.entries({ ...localFiles6(), "Notes/Windows note.md": CRLF })) put(root, p, v);
  for (const [p, v] of Object.entries(shopFiles6())) put(shopRoot, p, v);
  mkdirSync(join(home, "user-data"), { recursive: true });
  writeFileSync(
    join(home, "user-data", "libraries.json"),
    JSON.stringify({
      version: 1,
      libraries: [
        { id: LOCAL_ID, name: "Plant Notes", root, scope: "local", isObsidianVault: false },
        { id: SHOP_ID, name: "Shop notes", root: shopRoot, scope: "local", isObsidianVault: false },
      ],
    }),
  );
  const errors: string[] = [];
  let session = await launch({ home });
  const ctx = {} as Ctx;
  const dirOf = (lib: "plant" | "shop") => (lib === "plant" ? root : shopRoot);
  const attach = async () => {
    const page = await session.app.firstWindow();
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
    await expect(noteRow(page, LOCAL_ID, "Index.md")).toBeVisible();
    ctx.page = page;
  };
  const walkNotes = (lib: "plant" | "shop") => {
    const out: Record<string, string> = {};
    const walk = (d: string, rel: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.name === ".distill" || e.name === ".obsidian" || e.name.endsWith(".assets")) continue;
        if (e.isDirectory()) walk(join(d, e.name), r);
        else if (/\.md$/i.test(e.name)) out[r] = readFileSync(join(d, e.name), "utf8");
      }
    };
    walk(dirOf(lib), "");
    return out;
  };
  try {
    await attach();
    Object.assign(ctx, {
      root,
      shopRoot,
      errors,
      disk: (lib: "plant" | "shop", p: string) => (existsSync(join(dirOf(lib), p)) ? readFileSync(join(dirOf(lib), p), "utf8") : null),
      bytes: (lib: "plant" | "shop", p: string) => (existsSync(join(dirOf(lib), p)) ? readFileSync(join(dirOf(lib), p)) : null),
      write: (lib: "plant" | "shop", p: string, v: string | Buffer) => put(dirOf(lib), p, v),
      remove: (lib: "plant" | "shop", p: string) => unlinkSync(join(dirOf(lib), p)),
      notes: walkNotes,
      restart: async () => {
        await session.close({ keep: true });
        session = await launch({ home });
        await attach();
      },
    });
    await body_(ctx);
    expect(errors, "console errors").toEqual([]);
  } finally {
    await session.close();
    rmSync(home, { recursive: true, force: true });
  }
}

const allTexts = (c: Ctx) => [...Object.values(c.notes("plant")), ...Object.values(c.notes("shop"))];
const linksIn = (texts: string[]) => texts.reduce((n, t) => n + parseLinks(parseNote(enc(t))).length, 0);
const ready = (c: Ctx) => expect.poll(async () => (await indexOf(c.page)).notes, { timeout: 15_000 }).toBe(Object.keys(c.notes("plant")).length + Object.keys(c.notes("shop")).length);

test("[T6-3] renaming a note rewrites links on disk byte for byte limited to link text (CRLF and BOM kept); the other library's folder is untouched; no temp file is left; Undo restores every byte", async () => {
  await withApp(async (c) => {
    const { page } = c;
    await ready(c);
    await openNote(page, LOCAL_ID, PUMP);
    const plant0 = hashOf(c.root);
    const shop0 = hashOf(c.shopRoot);
    const files0 = c.notes("plant");
    await renameInSidebar(page, LOCAL_ID, PUMP, "Pump skid");
    const NEW = "Projects/Pump skid.md";
    const want: Record<string, string> = {
      "Index.md": indexText({ name: "Pump skid", lower: "Pump skid" }),
      "Projects/Conveyor retrofit.md": E2E_CONVEYOR.replace("Pump: [[Pump skid notes]].", "Pump: [[Pump skid]]."),
      "Daily/2026-12-11.md": files0["Daily/2026-12-11.md"].replace("Pump: [[Pump skid notes]]", "Pump: [[Pump skid]]"),
      "Projects/Long log.md": files0["Projects/Long log.md"].replace("[[Pump skid notes]] again", "[[Pump skid]] again"),
      "Notes/Windows note.md": CRLF.replace("[[Pump skid notes]]", "[[Pump skid]]").replace("[[pump skid notes#Spacing rules|gap]]", "[[Pump skid#Spacing rules|gap]]"),
      [NEW]: pumpText({ self: "Pump skid" }),
    };
    for (const [p, text] of Object.entries(want)) await expect.poll(() => c.bytes("plant", p)?.toString("utf8"), { message: p, timeout: 15_000 }).toBe(text);
    expect(existsSync(join(c.root, PUMP))).toBe(false);
    // Bytes, not only text: CRLF and the BOM survive.
    expect(c.bytes("plant", "Notes/Windows note.md")!.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
    expect(c.disk("plant", "Notes/Windows note.md")!.includes("\r\n")).toBe(true);
    expect(c.disk("plant", "Notes/Windows note.md")!.replace(/\r\n/g, "")).not.toContain("\n");
    // Everything else in Plant Notes is what it was.
    for (const [p, text] of Object.entries(files0)) if (!(p in want) && p !== PUMP) expect(c.disk("plant", p), p).toBe(text);
    // The other library's folder is untouched, byte for byte.
    expect(hashOf(c.shopRoot)).toBe(shop0);
    // No temp or partial file anywhere.
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [e.name]));
    expect(walk(c.root).filter((n) => /tmp|\.tmp|~$|\.partial/i.test(n))).toEqual([]);
    // Undo.
    await page.getByTestId("links-undo").click();
    await expect.poll(() => hashOf(c.root), { timeout: 15_000 }).toBe(plant0);
    expect(hashOf(c.shopRoot)).toBe(shop0);
    expect(c.disk("plant", PUMP)).toBe(E2E_PUMP);
    await expect(noteRow(page, LOCAL_ID, PUMP)).toBeVisible();
    expect((await state(page)).tabs.map((t) => t.path)).toEqual([PUMP]);
  });
});

test("[T6-3] a same-named note in the other library is not touched, and its own links stay on its own note", async () => {
  await withApp(async (c) => {
    const { page } = c;
    await ready(c);
    const shop0 = c.notes("shop");
    await renameInSidebar(page, LOCAL_ID, PUMP, "Pump skid");
    await expect.poll(() => c.disk("plant", "Index.md"), { timeout: 15_000 }).toBe(indexText({ name: "Pump skid", lower: "Pump skid" }));
    expect(c.notes("shop")).toEqual(shop0);
    // The shop note's link to itself still opens the shop note.
    await openNote(page, SHOP_ID, "Pump skid notes.md");
    await page.getByTestId("editor").locator("[data-wikilink]").filter({ hasText: /^Pump skid notes$/ }).first().click();
    await expect.poll(async () => (await state(page)).tabs.filter((t) => t.path === "Pump skid notes.md").length).toBe(2);
    await expect(item(page, SHOP_ID, "Pump skid notes.md")).toBeVisible();
  });
});

test("[T6-4][T6-6][T6-7] index and tag counts match the files after scripted edits by the app and by other programs, and a restart (an index built from scratch) says the same", async () => {
  await withApp(async (c) => {
    const { page } = c;
    await ready(c);
    const expected = () => {
      const texts = allTexts(c);
      return { notes: texts.length, links: linksIn(texts), tags: expectedTagCounts(texts) };
    };
    await expect.poll(async () => { const i = await indexOf(page); return { notes: i.notes, links: i.links, tags: i.tags }; }, { timeout: 15_000 }).toEqual(expected());
    // typed in the app
    await openNote(page, LOCAL_ID, "Daily/2026-12-11.md");
    await typeAtEnd(page, "\nSee [[Nowhere again]] #fresh");
    await page.keyboard.press("ArrowUp"); // the caret leaves the line
    // other programs, through the real watcher: create, change, delete, move a folder's note
    c.write("plant", "Ghost note.md", "---\naliases: [Spook]\n---\n# Ghost note\n\n#ghost\n");
    c.write("shop", "Printers/Filament.md", "# Filament\n\nPLA. #shop #fresh [[Spook]] [[Nothing here]]\n");
    c.remove("plant", "zeta/Last.md");
    c.write("plant", "Projects/From outside.md", "# From outside\n\nLinks to [[Pump skid notes]] and [[PSK]]. #outside/deeper\n");
    // renamed in the app
    await renameInSidebar(page, LOCAL_ID, "Archive/Old plan.md", "Plan B");
    await expect(item(page, LOCAL_ID, "Archive/Plan B.md")).toBeVisible();
    await expect.poll(async () => { const t = c.disk("plant", "Daily/2026-12-11.md") ?? ""; return t.includes("Nowhere again"); }, { timeout: 8000 }).toBe(true);
    await expect.poll(async () => { const i = await indexOf(page); return { notes: i.notes, links: i.links, tags: i.tags }; }, { timeout: 15_000 }).toEqual(expected());
    const before = await indexOf(page);
    expect(before.tags).toHaveProperty("outside/deeper", 1);
    expect(before.tags).toHaveProperty("fresh", 2);
    expect(before.tags).not.toHaveProperty("last");
    // Unresolved: Nowhere again, Nothing here. Ghost note, Spook, Plan B and the rest are found; Drive spec and Nowhere are not in this setup (no Shared library)
    // so [[Drive spec]] in Index is unresolved too: 3.
    expect(before.unresolved).toBe(3);
    // Backlinks follow the real watcher too.
    await openNote(page, LOCAL_ID, PUMP);
    await expect(body(page, "backlinks").locator('[data-testid="backlink-item"][data-path="Projects/From outside.md"]')).toHaveCount(1, { timeout: 5000 });
    // A restart builds the index from the files alone.
    await c.restart();
    await ready(c);
    expect(await indexOf(c.page)).toEqual(before);
  });
});

test("[T6-5] Properties on disk: editing tags changes the tags line and `updated` only; unknown keys, comments, CRLF-free bytes and the body stay; the raw YAML view shows the file's own text", async () => {
  await withApp(async (c) => {
    const { page } = c;
    await ready(c);
    const P = "Projects/Conveyor retrofit.md";
    await openNote(page, LOCAL_ID, P);
    const form = body(page, "tags-properties").getByTestId("properties-form");
    await form.getByTestId("prop-tags").fill("conveyor, triumph, newtag");
    await form.getByTestId("prop-tags").press("Enter");
    await expect.poll(() => c.disk("plant", P) ?? "", { timeout: 8000 }).toContain("newtag");
    const now = c.disk("plant", P)!;
    const was = E2E_CONVEYOR.split("\n");
    const is = now.split("\n");
    expect(is).toHaveLength(was.length);
    expect(was.map((l, i) => (l === is[i] ? "" : l.split(":")[0])).filter(Boolean).sort()).toEqual(["tags", "updated"]);
    expect(now).toContain("tags: [conveyor, triumph, newtag]");
    expect(now).toContain("status: Active          # kept as is");
    await body(page, "tags-properties").getByTestId("prop-raw-toggle").click();
    const yaml = (await body(page, "tags-properties").getByTestId("prop-raw").inputValue()).replace(/\n$/, "");
    expect(yaml).toBe(is.slice(1, is.indexOf("---", 1)).join("\n"));
    // collapse state is per device: it survives a restart
    await header(page, "backlinks").click();
    await c.restart();
    await openNote(c.page, LOCAL_ID, P);
    await expect(header(c.page, "backlinks")).toHaveAttribute("aria-expanded", "false");
    await expect(header(c.page, "outline")).toHaveAttribute("aria-expanded", "true");
  });
});
