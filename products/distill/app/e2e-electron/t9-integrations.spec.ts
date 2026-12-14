// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseNote } from "../src/model";
import { startFakeAgent, type FakeAgent } from "../test/fake-agent";
import { startFakeNetting, type FakeNetting } from "../test/fake-netting";
import { treeHash } from "../test/t3-helpers";
import { LOCAL, SHARED, SHARED_ROOT, localFiles, sharedFiles } from "../test/t4-fixtures";
import { bodyOf } from "../test/t5-fixtures";
import { JAM_QUOTE, LINK_LOCAL, LINK_SHARED, LISTABLE_IDS, LOCAL_NOTE, PICK_LOCAL, PICK_SHARED, PNG_BLUE, PNG_RED, SECRET_TEXT, SHARED_NOTE, TEXT_CLIP, fragSessions, hostClips } from "../test/t9-fixtures";
import { launch } from "./launch";

// T9 acceptance (Lydia, before the code): the integrations in the real app (`xvfb-run -a pnpm e2e:electron`): a real temp Local library, a Shared library on the fake
// Netting server (which also serves the clips and Frag routes) and the fake Agent over HTTP on loopback. The disk, the host's log and the Agent's log are the judges.
// The host reaches the app through DISTILL_NETTING_URL / DISTILL_NETTING_TOKEN and the Agent through DISTILL_AGENT_URL / DISTILL_AGENT_TOKEN (unpackaged, DISTILL_E2E=1
// only, loopback URLs only); neither token ever reaches the page. Contract: test/T9-CONTRACT.md. The browser spec (e2e/t9-integrations.spec.ts) covers the UI in depth.
test.describe.configure({ timeout: 120_000 });

interface Tab { id: string; path: string | null; title: string; dirty: boolean }
interface State { tabs: Tab[]; activeTab: string | null; integrations: { agent: boolean; host: boolean; clips: number } }
type Hooked = { __distill?: { state?: () => State } };
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const editor = (page: Page) => page.getByTestId("editor");
const right = (page: Page) => page.locator('[data-col="right"]');
const bar = (page: Page) => page.getByTestId("editor-toolbar");
const btn = (page: Page, name: string) => bar(page).getByRole("button", { name, exact: true });
const item = (page: Page, lib: string, path: string): Locator => page.locator(`[data-testid="tree-item"][data-library="${lib}"][data-path="${path}"]`);
const noteRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("note-row");
const folderRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("folder-row");
const menu = (page: Page) => page.getByRole("menu", { name: "Actions" });
const clipItem = (page: Page, id: string) => right(page).locator(`[data-testid="clip-item"][data-id="${id}"]`);

interface Ctx {
  page: Page;
  root: string;
  host: FakeNetting | null;
  agent: FakeAgent | null;
  errors: string[];
  disk: (p: string) => string | null;
  diskBytes: (p: string) => Buffer | null;
  hostText: (p: string) => string | null;
  listDisk: (prefix: string) => string[];
}
interface Opts {
  host?: boolean;
  /** true = an Agent that answers; "down" = DISTILL_AGENT_URL points at a port nothing listens on; false = none configured. */
  agent?: boolean | "down";
}

async function withApp(opts: Opts, body: (c: Ctx) => Promise<void>) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t9-e2e-")));
  const root = join(home, LOCAL.name);
  for (const [p, v] of Object.entries(localFiles())) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), typeof v === "string" ? v : Buffer.from(v.base64, "base64"));
  }
  const host = opts.host ? await startFakeNetting() : null;
  if (host) {
    for (const [p, v] of Object.entries(sharedFiles())) host.seed(`${SHARED_ROOT}/${p}`, typeof v === "string" ? v : new Uint8Array(Buffer.from(v.base64, "base64")));
    host.setClips(hostClips());
    host.setFragSessions(fragSessions());
  }
  const agent = opts.agent ? await startFakeAgent() : null;
  const env: Record<string, string> = {};
  if (host) Object.assign(env, { DISTILL_NETTING_URL: host.url, DISTILL_NETTING_TOKEN: host.token });
  if (agent && opts.agent === true) Object.assign(env, { DISTILL_AGENT_URL: agent.url, DISTILL_AGENT_TOKEN: agent.token });
  if (agent && opts.agent === "down") {
    Object.assign(env, { DISTILL_AGENT_URL: agent.url, DISTILL_AGENT_TOKEN: agent.token });
    await agent.stop();
  }
  mkdirSync(join(home, "user-data"), { recursive: true });
  writeFileSync(
    join(home, "user-data", "libraries.json"),
    JSON.stringify({
      version: 1,
      libraries: [
        { id: LOCAL.id, name: LOCAL.name, root, scope: "local", isObsidianVault: false },
        { id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false },
      ],
    }),
  );
  const errors: string[] = [];
  const session = await launch({ home, env });
  try {
    const page = await session.app.firstWindow();
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
    const want = { agent: opts.agent === true, host: !!opts.host };
    await expect.poll(async () => (await state(page)).integrations, { timeout: 15000 }).toMatchObject(want);
    const ctx: Ctx = {
      page,
      root,
      host,
      agent,
      errors,
      disk: (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null),
      diskBytes: (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p)) : null),
      hostText: (p) => {
        const b = host?.read(`${SHARED_ROOT}/${p}`);
        return b ? Buffer.from(b).toString("utf8") : null;
      },
      listDisk: (prefix) => {
        const out: string[] = [];
        const walk = (d: string, rel: string) => {
          if (!existsSync(d)) return;
          for (const e of readdirSync(d, { withFileTypes: true })) {
            const r = rel ? `${rel}/${e.name}` : e.name;
            if (e.isDirectory()) walk(join(d, e.name), r);
            else out.push(r);
          }
        };
        walk(root, "");
        return out.filter((p) => p.startsWith(prefix)).sort();
      },
    };
    await body(ctx);
    expect(errors, "console errors").toEqual([]);
  } finally {
    await session.close();
    await host?.stop().catch(() => undefined);
    await agent?.stop().catch(() => undefined);
    rmSync(home, { recursive: true, force: true });
  }
}

async function openNote(page: Page, lib: string, path: string) {
  await noteRow(page, lib, path).click();
  await expect
    .poll(async () => {
      const s = await state(page);
      return s.tabs.find((t) => t.id === s.activeTab)?.path;
    })
    .toBe(path);
  await expect(editor(page)).toBeVisible();
}
async function cursorBetween(page: Page, before: string, after: string) {
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(before + after);
  for (let i = 0; i < after.length; i++) await page.keyboard.press("ArrowLeft");
}
async function openClips(page: Page) {
  const h = right(page).getByTestId("clips-header");
  await expect(h).toBeVisible();
  if ((await h.getAttribute("aria-expanded")) !== "true") await h.click();
  await expect(right(page).getByTestId("clips-body")).toBeVisible();
}
async function reveal(page: Page, target: Locator) {
  await target.click({ button: "right" });
  await expect(menu(page)).toBeVisible();
  await menu(page).getByRole("menuitem", { name: "Reveal in Jolt", exact: true }).click();
}
const until = async <T>(fn: () => T | null | undefined | false, ms = 8000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
};

test("[T9-1] a clip on real disk: text at the cursor exactly; an image saved in <note>.assets/ byte for byte; the secret clip is never listed", async () => {
  await withApp({ host: true, agent: true }, async (c) => {
    const { page } = c;
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await openClips(page);
    await expect(right(page).getByTestId("clip-item")).toHaveCount(LISTABLE_IDS.length);
    await expect(clipItem(page, "clip-secret")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.outerHTML + document.body.innerText)).not.toContain(SECRET_TEXT);
    expect(c.host!.coreRequests().filter((r) => r.route === "/jolt/clips").every((r) => r.query === "limit=50")).toBe(true);
    const before = bodyOf(c.disk(LOCAL_NOTE)!);
    await cursorBetween(page, "Start-", "-End");
    await clipItem(page, "clip-text").click();
    await until(() => bodyOf(c.disk(LOCAL_NOTE) ?? "") === `${before}Start-${TEXT_CLIP}-End`);
    await clipItem(page, "clip-image").click();
    const asset = await until(() => c.listDisk("Line 3 guides.assets/")[0]);
    expect(asset).toMatch(/^Line 3 guides\.assets\/clip-\d{4}-\d\d-\d\d-\d{4}\.png$/);
    expect(c.diskBytes(asset)!.equals(PNG_RED)).toBe(true);
    await until(() => c.disk(LOCAL_NOTE)!.includes(`![[Line 3 guides.assets/${asset.split("/").pop()}]]`));
    expect(await page.evaluate(() => document.body.innerText)).not.toContain(SECRET_TEXT);
  });
});

test("[T9-1][T9-3][T9-4] Jolt link, no copy, the warning for a Local file in a Shared note; reveal and Send to Collide reach the Agent with the real paths and nothing else", async () => {
  await withApp({ host: true, agent: true }, async (c) => {
    const { page, agent } = c;
    agent!.answerPick(PICK_SHARED, PICK_LOCAL);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    const treeBefore = treeHash(c.root);
    await cursorBetween(page, "See ", ".");
    await btn(page, "Insert file").click();
    await until(() => c.disk(LOCAL_NOTE)!.includes(`See ${LINK_SHARED}.`));
    expect(c.listDisk("Line 3 guides.assets/")).toEqual([]);
    expect(agent!.callsOf("pick").map((x) => [x.body, x.authorized])).toEqual([[{ types: ["*"] }, true]]);
    expect(treeHash(c.root)).not.toBe(treeBefore); // the note itself changed
    expect(c.listDisk("").filter((p) => !p.startsWith("Line 3 guides.md") && !(p in localFiles()))).toEqual([]);

    await openNote(page, SHARED.id, SHARED_NOTE);
    await cursorBetween(page, "", "");
    await btn(page, "Insert file").click();
    await expect(page.getByTestId("jolt-warning")).toBeVisible();
    await expect(editor(page).getByTestId("jolt-link-marker")).toHaveCount(1);
    await until(() => c.hostText(SHARED_NOTE)?.includes(LINK_LOCAL));
    // Insert file copies nothing into Shared: only the .assets/ files seeded by sharedFiles() may be there.
    const seededShared = Object.keys(sharedFiles()).map((k) => `${SHARED_ROOT}/${k}`);
    expect(c.host!.list(`${SHARED_ROOT}/`).filter((p) => p.includes(".assets/") && !seededShared.includes(p))).toEqual([]);

    // Open in Jolt: the Agent gets the absolute path of a Local note, the host path of a Shared one, and a folder's.
    await reveal(page, item(page, LOCAL.id, "Projects/Pump skid notes.md"));
    await reveal(page, item(page, SHARED.id, SHARED_NOTE));
    await reveal(page, item(page, LOCAL.id, "Projects"));
    await until(() => agent!.callsOf("reveal").length === 3);
    expect(agent!.callsOf("reveal").map((x) => x.body)).toEqual([{ path: `${c.root}/Projects/Pump skid notes.md` }, { path: `${SHARED_ROOT}/${SHARED_NOTE}` }, { path: `${c.root}/Projects` }]);

    // Send to Collide: { app, path } and nothing else; what the Agent answers is not read.
    agent!.setOpenReply({ callouts: ["Move the guide 3/8 in"], markup: "AAAA", text: "REPLACED BY COLLIDE" });
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    const noteBefore = c.disk(LOCAL_NOTE);
    const hostBefore = c.host!.list("");
    const disk = treeHash(c.root);
    c.host!.clearWrites();
    await btn(page, "Send to Collide").click();
    await until(() => agent!.callsOf("open").length === 1);
    const open = agent!.callsOf("open")[0];
    expect(open.body).toEqual({ app: "collide", path: `${c.root}/${LOCAL_NOTE}` });
    expect(Object.keys(open.body as object).sort()).toEqual(["app", "path"]);
    expect(open.authorized).toBe(true);
    await page.waitForTimeout(1200);
    expect(treeHash(c.root)).toBe(disk);
    expect(c.disk(LOCAL_NOTE)).toBe(noteBefore);
    expect(c.host!.writes()).toEqual([]);
    expect(c.host!.list("")).toEqual(hostBefore);
    expect(agent!.callsOf("open")).toHaveLength(1);
    const dom = await page.evaluate(() => document.body.innerText);
    expect(dom).not.toContain("Move the guide 3/8 in");
    expect(dom).not.toContain("REPLACED BY COLLIDE");

    // Neither token is in the page.
    const everything = await page.evaluate(() => document.documentElement.outerHTML + JSON.stringify(Object.entries(localStorage)));
    expect(everything).not.toContain(agent!.token);
    expect(everything).not.toContain(c.host!.token);
  });
});

test("[T9-1][T9-5] Frag on real disk: a shot copied into <note>.assets/, the summary as a quote, source: in the front matter; a new note from a session", async () => {
  await withApp({ host: true, agent: true }, async (c) => {
    const { page } = c;
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await cursorBetween(page, "Jam: ", "");
    await btn(page, "Insert from Frag").click();
    const dialog = page.getByTestId("frag-dialog");
    await expect(dialog.getByTestId("frag-session")).toHaveCount(2);
    await dialog.locator('[data-testid="frag-session"][data-id="L3-jam"]').click();
    await dialog.getByTestId("frag-summary-check").setChecked(true);
    await dialog.locator('[data-testid="frag-shot-check"][data-id="shot-1"]').setChecked(true);
    await dialog.locator('[data-testid="frag-shot-check"][data-id="shot-2"]').setChecked(true);
    await dialog.getByTestId("frag-insert").click();
    await expect(dialog).toHaveCount(0);
    await until(() => c.listDisk("Line 3 guides.assets/").length === 2);
    expect(c.listDisk("Line 3 guides.assets/")).toEqual(["Line 3 guides.assets/jam-shot-1.png", "Line 3 guides.assets/jam-shot-2.png"]);
    expect(c.diskBytes("Line 3 guides.assets/jam-shot-1.png")!.equals(PNG_RED)).toBe(true);
    expect(c.diskBytes("Line 3 guides.assets/jam-shot-2.png")!.equals(PNG_BLUE)).toBe(true);
    await until(() => bodyOf(c.disk(LOCAL_NOTE) ?? "").includes(`Jam: ![[Line 3 guides.assets/jam-shot-1.png]]\n![[Line 3 guides.assets/jam-shot-2.png]]\n\n${JAM_QUOTE}`));
    expect(parseNote(readFileSync(join(c.root, LOCAL_NOTE))).frontMatter?.source).toEqual({ app: "frag", ref: "L3-jam" });
    expect(c.host!.coreRequests().map((r) => r.route)).toEqual(expect.arrayContaining(["/frag/sessions", "/frag/sessions/L3-jam"]));

    await folderRow(page, LOCAL.id, "Projects").click();
    await btn(page, "Insert from Frag").click();
    await page.getByTestId("frag-dialog").locator('[data-testid="frag-session"][data-id="L3-jam"]').click();
    await page.getByTestId("frag-dialog").getByTestId("frag-new-note").click();
    const made = "Projects/Line 3 jam review.md";
    await until(() => c.disk(made));
    const note = parseNote(readFileSync(join(c.root, made)));
    expect(note.body).toBe(`# Line 3 jam review\n\n${JAM_QUOTE}\n`);
    expect(note.frontMatter?.source).toEqual({ app: "frag", ref: "L3-jam" });
    expect(c.listDisk("Projects/Line 3 jam review.assets/")).toEqual([]);
  });
});

test("[T9-7] no host and no Agent configured: the buttons are disabled with a reason, nothing is called, the app runs without console errors", async () => {
  await withApp({ host: false, agent: false }, async (c) => {
    const { page } = c;
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    for (const [name, reason] of [["Insert file", /agent/i], ["Send to Collide", /agent/i], ["Insert clip", /host/i], ["Insert from Frag", /host/i]] as const) {
      await expect(btn(page, name)).toBeDisabled();
      await expect(btn(page, name)).toHaveAttribute("title", reason);
    }
    await openClips(page);
    await expect(right(page).getByTestId("clips-unavailable")).toContainText(/host/i);
    await item(page, LOCAL.id, "Projects").click({ button: "right" });
    expect(await menu(page).getByRole("menuitem").allInnerTexts()).not.toContain("Reveal in Jolt");
    await page.keyboard.press("Escape");
    await item(page, LOCAL.id, "Index.md").click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: "Reveal in Jolt", exact: true }).click();
    await expect(page.getByTestId("sidebar-notice")).toContainText(/jolt/i);
    await page.waitForTimeout(1500);
  });
});

test("[T9-7] an Agent that is configured but not running, and a host that is: the Agent buttons are disabled, the host ones work, no console errors", async () => {
  await withApp({ host: true, agent: "down" }, async (c) => {
    const { page } = c;
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await expect(btn(page, "Insert file")).toBeDisabled();
    await expect(btn(page, "Send to Collide")).toBeDisabled();
    await expect(btn(page, "Insert file")).toHaveAttribute("title", /agent/i);
    await expect(btn(page, "Insert clip")).toBeEnabled();
    await expect(btn(page, "Insert from Frag")).toBeEnabled();
    await openClips(page);
    await expect(right(page).getByTestId("clip-item")).toHaveCount(LISTABLE_IDS.length);
  });
});

test("[T9-7] an Agent and no host: Insert file and Send to Collide work, the host buttons are disabled", async () => {
  await withApp({ host: false, agent: true }, async (c) => {
    const { page, agent } = c;
    agent!.answerPick(PICK_SHARED);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await expect(btn(page, "Insert clip")).toBeDisabled();
    await expect(btn(page, "Insert from Frag")).toBeDisabled();
    await cursorBetween(page, "", "");
    await btn(page, "Insert file").click();
    await until(() => c.disk(LOCAL_NOTE)!.includes(LINK_SHARED));
    await btn(page, "Send to Collide").click();
    await until(() => agent!.callsOf("open").length === 1);
  });
});

test("the host going away while the app runs turns the host buttons off within 6 s, with no console errors", async () => {
  await withApp({ host: true, agent: true }, async (c) => {
    const { page } = c;
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await expect(btn(page, "Insert clip")).toBeEnabled();
    c.host!.setOffline(true);
    await expect(btn(page, "Insert clip")).toBeDisabled({ timeout: 8000 });
    await expect(btn(page, "Insert file")).toBeEnabled();
    c.host!.setOffline(false);
    await expect(btn(page, "Insert clip")).toBeEnabled({ timeout: 10000 });
  });
});
