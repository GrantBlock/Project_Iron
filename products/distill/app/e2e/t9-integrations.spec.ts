// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { parseNote } from "../src/model";
import { fake4, installFakeBridge4 } from "../test/t4-fake-bridge";
import { LOCAL, SHARED, t4Seed } from "../test/t4-fixtures";
import { PNG_BLUE, PNG_RED, bodyOf } from "../test/t5-fixtures";
import { installT9, t9, type T9Options } from "../test/t9-fake-bridge";
import {
  CODE_CLIP, IMAGE_CAPTION, JAM_QUOTE, LINK_LOCAL, LINK_SHARED, LISTABLE_IDS, LOCAL_NOTE, MD_CLIP, NEEDS_AGENT, NEEDS_HOST, PICK_LOCAL, PICK_SHARED, SECRET_ID, SECRET_TEXT, SHARED_NOTE,
  TEXT_CLIP, fragSessions, hostClips,
} from "../test/t9-fixtures";

// T9 acceptance (Lydia, before the code): Jolt links, the clips panel, Open in Jolt, Send to Collide and Insert from Frag in the browser build (`pnpm e2e`), on the T4
// multi-library bridge (test/t4-fake-bridge.ts) plus the T9 bridge member (test/t9-fake-bridge.ts: the fake Agent and the fake core behind `platform.integrations`). Every
// bullet of the ticket's Acceptance section is marked [T9-n]. Real disk, the real fake host and the fake Agent over HTTP: e2e-electron/t9-integrations.spec.ts.
// Contract (bridge member, ids, behaviour): test/T9-CONTRACT.md. Layout: reference/specs/t9-integrations.spec.ts. Waits are polls; the only timed waits prove an absence
// (nothing is written, nothing is listed), capped at 1.5 s.

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

interface Tab { id: string; path: string | null; title: string; dirty: boolean; view: string; library?: string }
interface State { tabs: Tab[]; activeTab: string | null; integrations: { agent: boolean; host: boolean; clips: number } }
type Hooked = { __distill?: { state?: () => State } };
type Status = { agent: boolean; host: boolean };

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
const clipItems = (page: Page) => right(page).getByTestId("clip-item");
const enc = new TextEncoder();

interface BootOptions extends Partial<Omit<T9Options, "status">> {
  /** `null` = a bridge with no integrations member at all (the T4 / T5 fakes). Default: agent and host both there. */
  status?: Status | null;
  errors?: string[];
  /** A seed other than `t4Seed()`. */
  seed?: ReturnType<typeof t4Seed>;
}
async function boot(page: Page, o: BootOptions = {}) {
  const status = o.status === undefined ? { agent: true, host: true } : o.status;
  if (o.errors) {
    // A blocked web font is a resource error of the proxy, not of the app.
    page.on("console", (m) => m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text()) && o.errors!.push(m.text()));
    page.on("pageerror", (e) => o.errors!.push(String(e)));
  }
  await page.addInitScript(installFakeBridge4, o.seed ?? t4Seed());
  if (status) await page.addInitScript(installT9, { status, clips: o.clips ?? hostClips(Date.now()), hostFilters: o.hostFilters, frag: o.frag ?? fragSessions(), picks: o.picks });
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
  await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
  // The page has asked `status()` once (state().integrations says so) before a test looks at a button.
  await expect.poll(async () => (await state(page)).integrations).toMatchObject(status ?? { agent: false, host: false });
  // With no integrations member there is no `window.__t9`: the handle then answers "no calls".
  const handle = status ? t9(page) : { ...t9(page), work: async () => [], calls: async () => [] };
  return { f: fake4(page), a: handle as ReturnType<typeof t9> };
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
/** Type `before` + `after` at the end of the note, then put the cursor between them. */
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
const text = async (f: ReturnType<typeof fake4>, lib: string, path: string) => (await f.text(lib, path)) ?? "";
const body = async (f: ReturnType<typeof fake4>, lib: string, path: string) => bodyOf(await text(f, lib, path));
const source = async (f: ReturnType<typeof fake4>, lib: string, path: string) => parseNote(enc.encode(await text(f, lib, path))).frontMatter?.source;
const writes = async (f: ReturnType<typeof fake4>) => (await f.ops()).filter((o) => o.op !== "rename");

/** Prove an absence: `check` stays true for `ms`. */
async function stays(page: Page, check: () => Promise<boolean>, ms = 1500) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    expect(await check()).toBe(true);
    await page.waitForTimeout(100);
  }
}
async function actions(page: Page, target: Locator, name: string) {
  await target.click({ button: "right" });
  await expect(menu(page)).toBeVisible();
  await menu(page).getByRole("menuitem", { name, exact: true }).click();
}
const menuNames = (page: Page) => menu(page).getByRole("menuitem").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));

// ---------------------------------------------------------------------------------------------------------------------
test.describe("the clips panel", () => {
  test("[T9-2] it lists the recent clips of the host, newest first, as cards with text, device and app; 50 asked; the secret one is not there", async ({ page }) => {
    const { a } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await openClips(page);
    await expect(clipItems(page)).toHaveCount(LISTABLE_IDS.length);
    expect(await clipItems(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-id")))).toEqual(LISTABLE_IDS);
    expect(await clipItems(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")))).toEqual(["text", "image", "code", "markdown", "image", "text"]);
    await expect(clipItem(page, "clip-text").getByTestId("clip-text")).toHaveText(TEXT_CLIP);
    await expect(clipItem(page, "clip-text").getByTestId("clip-meta")).toContainText(/pc-2\s*·\s*Collide/);
    await expect(clipItem(page, "clip-hoard").getByTestId("clip-meta")).toContainText(/Hoard/);
    await expect(clipItem(page, "clip-image").getByTestId("clip-thumb")).toBeVisible();
    await expect(clipItem(page, "clip-image").getByTestId("clip-text")).toContainText(IMAGE_CAPTION);
    await expect(clipItem(page, "clip-text").getByTestId("clip-thumb")).toHaveCount(0);
    await expect(right(page).getByTestId("clips-group-label").last()).toHaveText(/^RECENT · 6$/i);
    expect((await a.calls("clips")).map((c) => c.args)).toEqual([50]);
    expect((await state(page)).integrations).toEqual({ agent: true, host: true, clips: 6 });
  });

  for (const hostFilters of [false, true]) {
    test(`[T9-2] a clip flagged secret is never listed: not as a card, not in the page's text or html, not in state() (the host ${hostFilters ? "filters it" : "lists it flagged"})`, async ({ page }) => {
      const { a } = await boot(page, { hostFilters });
      await openNote(page, LOCAL.id, LOCAL_NOTE);
      await openClips(page);
      await expect(clipItems(page)).toHaveCount(LISTABLE_IDS.length);
      await expect(clipItem(page, SECRET_ID)).toHaveCount(0);
      const dom = await page.evaluate(() => document.documentElement.outerHTML + "\n" + document.body.innerText + "\n" + JSON.stringify((window as unknown as Hooked).__distill!.state!()));
      expect(dom).not.toContain(SECRET_TEXT);
      expect(dom).not.toContain("FAKE-SECRET");
      // Asking the host again never brings it back.
      await right(page).getByTestId("clips-refresh").click();
      await expect.poll(async () => (await a.calls("clips")).length).toBeGreaterThanOrEqual(2);
      await expect(clipItem(page, SECRET_ID)).toHaveCount(0);
      const hidden = right(page).getByTestId("clips-hidden-note");
      if (hostFilters) await expect(hidden).toHaveCount(0);
      else await expect(hidden).toContainText(/1 clip hidden.*secret/i); // (A) Distill says how many it dropped itself, as the design's "2 clips hidden: Jolt flagged them as secrets."
    });
  }

  test("[T9-2] a clip the host starts flagging while the panel is open disappears at the next refresh", async ({ page }) => {
    const { a } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await openClips(page);
    await expect(clipItem(page, "clip-hoard")).toBeVisible();
    await a.setClips(hostClips(Date.now()).map((c) => (c.id === "clip-hoard" ? { ...c, secret: true as const } : c)));
    await right(page).getByTestId("clips-refresh").click();
    await expect(clipItem(page, "clip-hoard")).toHaveCount(0);
    expect(await page.evaluate(() => document.body.innerText)).not.toContain("UHMW");
  });

  test("[T9-1] a text clip inserts at the cursor: the text exactly, nothing else added, the cursor stays in the note", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    const before = await body(f, LOCAL.id, LOCAL_NOTE);
    await openClips(page);
    await cursorBetween(page, "Start-", "-End");
    await clipItem(page, "clip-text").click();
    await expect(editor(page)).toBeFocused();
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toBe(`${before}Start-${TEXT_CLIP}-End`);
    // The typing goes on after the inserted text.
    await page.keyboard.type("!");
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toBe(`${before}Start-${TEXT_CLIP}!-End`);
  });

  test("[T9-1] a Markdown clip and a code clip go in as they are, line breaks and spacing kept", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    const before = await body(f, LOCAL.id, LOCAL_NOTE);
    await openClips(page);
    await cursorBetween(page, "<", ">");
    await clipItem(page, "clip-md").click();
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toBe(`${before}<${MD_CLIP}>`);
    await cursorBetween(page, "[", "]");
    await clipItem(page, "clip-code").click();
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toContain(`[${CODE_CLIP}]`);
    expect(await body(f, LOCAL.id, LOCAL_NOTE)).toContain(`<${MD_CLIP}>`);
  });

  test("[T9-1] an image clip is saved into <note>.assets/ as clip-….png, bytes unchanged, and an embed goes in at the cursor", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await openClips(page);
    await cursorBetween(page, "Before ", " after");
    await clipItem(page, "clip-image").click();
    await expect.poll(async () => (await f.assets(LOCAL.id, LOCAL_NOTE)).length, { timeout: 5000 }).toBe(1);
    const [asset] = await f.assets(LOCAL.id, LOCAL_NOTE);
    expect(asset).toMatch(/^Line 3 guides\.assets\/clip-\d{4}-\d\d-\d\d-\d{4}\.png$/);
    expect(await f.base64(LOCAL.id, asset)).toBe(PNG_RED.toString("base64"));
    const name = asset.split("/").pop()!;
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toContain(`Before ![[Line 3 guides.assets/${name}]] after`);
    // The caption is not inserted: only the embed.
    expect(await body(f, LOCAL.id, LOCAL_NOTE)).not.toContain(IMAGE_CAPTION);
  });

  test("[T9-1] two image clips in the same minute get two names; both files and both embeds are there", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await openClips(page);
    await cursorBetween(page, "", "");
    await clipItem(page, "clip-image").click();
    await clipItem(page, "clip-image-2").click();
    await expect.poll(async () => (await f.assets(LOCAL.id, LOCAL_NOTE)).length, { timeout: 5000 }).toBe(2);
    const assets = await f.assets(LOCAL.id, LOCAL_NOTE);
    expect(new Set(assets).size).toBe(2);
    const sums = await Promise.all(assets.map((p) => f.base64(LOCAL.id, p)));
    expect(sums.sort()).toEqual([PNG_RED.toString("base64"), PNG_BLUE.toString("base64")].sort());
    await expect.poll(async () => (await body(f, LOCAL.id, LOCAL_NOTE)).match(/!\[\[Line 3 guides\.assets\/clip-[^\]]+\]\]/g)?.length, { timeout: 5000 }).toBe(2);
  });

  test("[T9-1] an image clip in a Shared note is saved through the Shared store beside the note", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, SHARED.id, SHARED_NOTE);
    await openClips(page);
    await cursorBetween(page, "", "");
    await clipItem(page, "clip-image").click();
    await expect.poll(async () => (await f.assets(SHARED.id, SHARED_NOTE)).length, { timeout: 5000 }).toBe(1);
    expect((await f.assets(SHARED.id, SHARED_NOTE))[0]).toMatch(/^Handbook\.assets\/clip-/);
    expect((await f.ops()).filter((o) => o.op === "create").every((o) => o.library === SHARED.id)).toBe(true);
  });

  test("Insert clip in the toolbar opens the Clipboard section", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    const h = right(page).getByTestId("clips-header");
    if ((await h.getAttribute("aria-expanded")) === "true") await h.click();
    await expect(right(page).getByTestId("clips-body")).toHaveCount(0);
    await btn(page, "Insert clip").click();
    await expect(h).toHaveAttribute("aria-expanded", "true");
    await expect(clipItems(page)).toHaveCount(LISTABLE_IDS.length);
  });

  test("the section is not one of T1's four: the four section headers and their ids are as before", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    expect(await right(page).getByTestId("section-header").evaluateAll((els) => els.map((e) => e.getAttribute("data-section")))).toEqual(["outline", "backlinks", "tags-properties", "ai-notes"]);
    await expect(right(page).getByTestId("clips-header")).toHaveCount(1);
  });

  test("with no note open the cards are disabled and a click writes nothing", async ({ page }) => {
    const { f } = await boot(page);
    await openClips(page);
    await expect(clipItems(page)).toHaveCount(LISTABLE_IDS.length);
    for (const el of await clipItems(page).all()) await expect(el).toBeDisabled();
    await clipItem(page, "clip-text").click({ force: true });
    await stays(page, async () => (await writes(f)).length === 0 && (await state(page)).tabs.length === 0, 800);
  });

  test("a clip goes into the active tab only", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await openNote(page, LOCAL.id, "Index.md");
    await openClips(page);
    await cursorBetween(page, "", "");
    await clipItem(page, "clip-text").click();
    await expect.poll(() => body(f, LOCAL.id, "Index.md"), { timeout: 5000 }).toContain(TEXT_CLIP);
    expect(await body(f, LOCAL.id, LOCAL_NOTE)).not.toContain(TEXT_CLIP);
  });

  test("a host that fails: the panel says so in words, lists nothing and keeps working after the next refresh", async ({ page }) => {
    const { a } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await a.failNext("clips", "unavailable: no Netting host");
    await openClips(page);
    await expect(right(page).getByTestId("clips-unavailable")).toBeVisible();
    await expect(clipItems(page)).toHaveCount(0);
    await right(page).getByTestId("clips-refresh").click();
    await expect(clipItems(page)).toHaveCount(LISTABLE_IDS.length);
    await expect(right(page).getByTestId("clips-unavailable")).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("Insert file: the Jolt picker, a link and no copy", () => {
  test("[T9-1] a Shared Jolt file is inserted at the cursor as a link to its Jolt path; Jolt is asked for any type; nothing is copied", async ({ page }) => {
    const { f, a } = await boot(page, { picks: [PICK_SHARED] });
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    const before = await body(f, LOCAL.id, LOCAL_NOTE);
    const filesBefore = await f.paths(LOCAL.id);
    await cursorBetween(page, "See ", " for the layout.");
    await btn(page, "Insert file").click();
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toBe(`${before}See ${LINK_SHARED} for the layout.`);
    expect((await a.calls("pick")).map((c) => c.args)).toEqual([{ types: ["*"] }]);
    expect(await f.assets(LOCAL.id, LOCAL_NOTE)).toEqual([]);
    expect((await f.paths(LOCAL.id)).filter((p) => !filesBefore.includes(p))).toEqual([]);
    expect((await f.ops()).filter((o) => o.op === "create" || o.op === "transfer" || o.op === "move")).toEqual([]);
    expect(await body(f, LOCAL.id, LOCAL_NOTE)).not.toContain("![[");
    await expect(editor(page)).toBeFocused();
  });

  test("[T9-1] a Local Jolt file is a link too: jolt://local/<device>/<path>", async ({ page }) => {
    const { f } = await boot(page, { picks: [PICK_LOCAL] });
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await cursorBetween(page, "", "");
    await btn(page, "Insert file").click();
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toContain(LINK_LOCAL);
    expect(await f.assets(LOCAL.id, LOCAL_NOTE)).toEqual([]);
  });

  test("[T9-1] a Local Jolt file in a Shared note: T4's warning shows once and the link carries T4's marker", async ({ page }) => {
    const { f } = await boot(page, { picks: [PICK_LOCAL, PICK_LOCAL, PICK_SHARED] });
    await openNote(page, SHARED.id, SHARED_NOTE);
    await cursorBetween(page, "", "");
    await btn(page, "Insert file").click();
    const warning = page.getByTestId("jolt-warning");
    await expect(warning).toBeVisible();
    await expect(warning).toHaveAttribute("role", "alert");
    await expect(warning).toContainText(/only on this (pc|device)|other (pcs|devices)/i);
    await expect(editor(page).getByTestId("jolt-link-marker")).toHaveCount(1);
    await expect.poll(() => body(f, SHARED.id, SHARED_NOTE), { timeout: 5000 }).toContain(LINK_LOCAL);
    await warning.getByRole("button", { name: "Got it" }).click();
    await expect(warning).toHaveCount(0);
    // The same file again: another link, another marker, no second warning (T4: once per target and note).
    await btn(page, "Insert file").click();
    await expect(editor(page).getByTestId("jolt-link-marker")).toHaveCount(2);
    await stays(page, async () => (await page.getByTestId("jolt-warning").count()) === 0, 1000);
    // A Shared file in a Shared note: a link, no warning, no new marker.
    await btn(page, "Insert file").click();
    await expect.poll(() => body(f, SHARED.id, SHARED_NOTE), { timeout: 5000 }).toContain(LINK_SHARED);
    await expect(editor(page).getByTestId("jolt-link-marker")).toHaveCount(2);
    expect(await f.assets(SHARED.id, SHARED_NOTE)).toEqual([]);
  });

  test("[T9-1] a Local Jolt file in a Local note, and a Shared one in a Shared note: no warning, no marker", async ({ page }) => {
    const { f } = await boot(page, { picks: [PICK_LOCAL, PICK_SHARED] });
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await cursorBetween(page, "", "");
    await btn(page, "Insert file").click();
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toContain(LINK_LOCAL);
    await openNote(page, SHARED.id, SHARED_NOTE);
    await cursorBetween(page, "", "");
    await btn(page, "Insert file").click();
    await expect.poll(() => body(f, SHARED.id, SHARED_NOTE), { timeout: 5000 }).toContain(LINK_SHARED);
    await stays(page, async () => (await page.getByTestId("jolt-warning").count()) === 0 && (await editor(page).getByTestId("jolt-link-marker").count()) === 0, 1000);
  });

  test("closing Jolt's window with no choice changes nothing: no text, no write, no notice", async ({ page }) => {
    const { f, a } = await boot(page, { picks: [null] });
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await editor(page).click();
    await btn(page, "Insert file").click();
    await expect.poll(async () => (await a.calls("pick")).length).toBe(1);
    await stays(page, async () => (await writes(f)).length === 0 && (await page.getByTestId("editor-notice").count()) === 0 && (await page.getByTestId("jolt-warning").count()) === 0, 1200);
  });

  test("an Agent that fails: a notice that says so, the note stays as it was", async ({ page }) => {
    const { f, a } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await editor(page).click();
    const before = await text(f, LOCAL.id, LOCAL_NOTE);
    await a.failNext("pick", "unavailable: the Netting Agent did not answer");
    await btn(page, "Insert file").click();
    await expect(page.getByTestId("editor-notice")).toContainText(/jolt|agent/i);
    await stays(page, async () => (await writes(f)).length === 0 && (await text(f, LOCAL.id, LOCAL_NOTE)) === before, 800);
    // The button works again afterwards.
    await a.answerPick(PICK_SHARED);
    await btn(page, "Insert file").click();
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toContain(LINK_SHARED);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("Open in Jolt", () => {
  test("[T9-3] a note: Reveal in Jolt calls jolt.reveal with its library and path, once, and changes nothing", async ({ page }) => {
    const { f, a } = await boot(page);
    await actions(page, item(page, LOCAL.id, "Projects/Conveyor retrofit.md"), "Reveal in Jolt");
    await expect.poll(async () => (await a.work()).length).toBe(1);
    expect((await a.work()).map((c) => [c.api, c.args])).toEqual([["reveal", { library: LOCAL.id, path: "Projects/Conveyor retrofit.md" }]]);
    expect(await f.ops()).toEqual([]);
  });

  test("[T9-3] a Shared note and a folder reveal the same way; the folder item exists only with an Agent", async ({ page }) => {
    const { a } = await boot(page);
    await actions(page, item(page, SHARED.id, SHARED_NOTE), "Reveal in Jolt");
    await item(page, LOCAL.id, "Projects").click({ button: "right" });
    expect((await menuNames(page)).sort()).toEqual(["New folder", "New note", "Pin", "Reveal in Jolt"]);
    await menu(page).getByRole("menuitem", { name: "Reveal in Jolt", exact: true }).click();
    await expect.poll(async () => (await a.work()).length).toBe(2);
    expect((await a.work()).map((c) => c.args)).toEqual([{ library: SHARED.id, path: SHARED_NOTE }, { library: LOCAL.id, path: "Projects" }]);
  });

  test("an Agent that fails: the sidebar notice says so, and nothing else happens", async ({ page }) => {
    const { f, a } = await boot(page);
    await a.failNext("reveal", "unavailable: the Netting Agent did not answer");
    await actions(page, item(page, LOCAL.id, "Index.md"), "Reveal in Jolt");
    await expect(page.getByTestId("sidebar-notice")).toContainText(/jolt|agent/i);
    expect(await f.ops()).toEqual([]);
  });

  test("[T9-7] with no Agent a note still has the menu item; it answers with a notice that names Jolt and the Agent, calls nothing; a folder has no such item", async ({ page }) => {
    const { f, a } = await boot(page, { status: { agent: false, host: true } });
    await actions(page, item(page, LOCAL.id, "Index.md"), "Reveal in Jolt");
    await expect(page.getByTestId("sidebar-notice")).toContainText(/jolt/i);
    await expect(page.getByTestId("sidebar-notice")).toContainText(NEEDS_AGENT);
    expect(await a.work()).toEqual([]);
    expect(await f.ops()).toEqual([]);
    await item(page, LOCAL.id, "Projects").click({ button: "right" });
    expect((await menuNames(page)).sort()).toEqual(["New folder", "New note", "Pin"]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("Send to Collide: one way", () => {
  test("[T9-4] the open call carries the note's library and path and nothing else; the note is not touched", async ({ page }) => {
    const { f, a } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    const before = await text(f, LOCAL.id, LOCAL_NOTE);
    await f.clearOps();
    await btn(page, "Send to Collide").click();
    await expect.poll(async () => (await a.work()).length).toBe(1);
    const [call] = await a.work();
    expect(call.api).toBe("open");
    expect(call.args).toEqual({ app: "collide", library: LOCAL.id, path: LOCAL_NOTE });
    expect(Object.keys(call.args as object).sort()).toEqual(["app", "library", "path"]);
    await stays(page, async () => (await f.ops()).length === 0 && (await text(f, LOCAL.id, LOCAL_NOTE)) === before, 1000);
    expect((await a.work()).length).toBe(1);
  });

  test("[T9-4] a Shared note is sent by its library and path too", async ({ page }) => {
    const { a } = await boot(page);
    await openNote(page, SHARED.id, SHARED_NOTE);
    await btn(page, "Send to Collide").click();
    await expect.poll(async () => (await a.work()).length).toBe(1);
    expect((await a.work())[0].args).toEqual({ app: "collide", library: SHARED.id, path: SHARED_NOTE });
  });

  test("[T9-4] nothing is read back (O12): what the Agent answers with is not shown, not written, and no callouts appear in Distill", async ({ page }) => {
    const { f, a } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    const before = await text(f, LOCAL.id, LOCAL_NOTE);
    await a.setOpenReply({ callouts: ["Move the guide 3/8 in"], markup: "data:image/png;base64,AAAA", text: "REPLACED BY COLLIDE", file: "markup.png" });
    await f.clearOps();
    await btn(page, "Send to Collide").click();
    await expect.poll(async () => (await a.work()).length).toBe(1);
    await stays(page, async () => {
      const dom = await page.evaluate(() => document.body.innerText + document.documentElement.outerHTML);
      return !dom.includes("Move the guide 3/8 in") && !dom.includes("REPLACED BY COLLIDE") && (await f.ops()).length === 0 && (await text(f, LOCAL.id, LOCAL_NOTE)) === before;
    }, 1200);
    await expect(page.getByTestId("callout")).toHaveCount(0);
    await expect(page.getByTestId("collide-callouts")).toHaveCount(0);
    expect(await f.paths(LOCAL.id)).not.toContain("markup.png");
  });

  test("[T9-4] (A) an unsaved edit is saved first, so Collide opens what the note shows", async ({ page }) => {
    const { f, a } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("Typed just now.");
    await btn(page, "Send to Collide").click();
    await expect.poll(async () => (await a.work()).length).toBe(1);
    const [call] = await a.work();
    const last = (await writes(f)).filter((o) => o.path === LOCAL_NOTE).at(-1)!;
    expect(last.t, "the write is before the call").toBeLessThanOrEqual(call.t);
    expect(await body(f, LOCAL.id, LOCAL_NOTE)).toContain("Typed just now.");
    await expect.poll(async () => (await state(page)).tabs.find((t) => t.path === LOCAL_NOTE)?.dirty).toBe(false);
  });

  test("[T9-7] (A) a note with no file yet cannot be sent: the button is disabled and says to save first", async ({ page }) => {
    await boot(page);
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await expect(btn(page, "Send to Collide")).toBeDisabled();
    await expect(btn(page, "Send to Collide")).toHaveAttribute("title", /save|no file|empty/i);
  });

  test("an Agent that fails: a notice that names Collide or the Agent; nothing is written", async ({ page }) => {
    const { f, a } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await a.failNext("open", "unavailable: the Netting Agent did not answer");
    await f.clearOps();
    await btn(page, "Send to Collide").click();
    await expect(page.getByTestId("editor-notice")).toContainText(/collide|agent/i);
    expect(await f.ops()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("Insert from Frag", () => {
  async function pickSession(page: Page, id: string) {
    await btn(page, "Insert from Frag").click();
    const dialog = page.getByTestId("frag-dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator(`[data-testid="frag-session"][data-id="${id}"]`).click();
    return dialog;
  }
  const check = async (dialog: Locator, summary: boolean, shots: string[]) => {
    await dialog.getByTestId("frag-summary-check").setChecked(summary);
    for (const id of ["shot-1", "shot-2"]) await dialog.locator(`[data-testid="frag-shot-check"][data-id="${id}"]`).setChecked(shots.includes(id));
  };

  test("the dialog lists the sessions the host has, with their titles, devices and the number of shots", async ({ page }) => {
    const { a } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await btn(page, "Insert from Frag").click();
    const dialog = page.getByTestId("frag-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("role", "dialog");
    const rows = dialog.getByTestId("frag-session");
    await expect(rows).toHaveCount(2);
    expect(await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-id")))).toEqual(["L3-jam", "L3-drive"]);
    await expect(rows.first()).toContainText("Line 3 jam review");
    await expect(rows.first()).toContainText("pc-3");
    await expect(rows.first()).toContainText(/2 shots/);
    await expect(rows.nth(1)).toContainText(/0 shots|no shots/i);
    expect((await a.calls("fragSessions")).length).toBe(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  test("[T9-1] a shot and the summary: the shot is copied into <note>.assets/, the summary is a quote block after its embed, source: is set in the front matter", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    const before = await body(f, LOCAL.id, LOCAL_NOTE);
    await cursorBetween(page, "Jam notes: ", " (end)");
    const dialog = await pickSession(page, "L3-jam");
    await check(dialog, true, ["shot-1"]);
    await dialog.getByTestId("frag-insert").click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await f.assets(LOCAL.id, LOCAL_NOTE)).length, { timeout: 5000 }).toBe(1);
    expect(await f.assets(LOCAL.id, LOCAL_NOTE)).toEqual(["Line 3 guides.assets/jam-shot-1.png"]);
    expect(await f.base64(LOCAL.id, "Line 3 guides.assets/jam-shot-1.png")).toBe(PNG_RED.toString("base64"));
    const block = `![[Line 3 guides.assets/jam-shot-1.png]]\n\n${JAM_QUOTE}`;
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toContain(block);
    const now = await body(f, LOCAL.id, LOCAL_NOTE);
    expect(now.startsWith(`${before}Jam notes: `)).toBe(true);
    expect(now.endsWith(" (end)")).toBe(true);
    expect(now).not.toContain("jam-shot-2");
    await expect.poll(() => source(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toEqual({ app: "frag", ref: "L3-jam" });
    expect(await text(f, LOCAL.id, LOCAL_NOTE)).toMatch(/^---\n[\s\S]*\nsource:/);
  });

  test("[T9-1] both shots and no summary: two files, two embeds, no quote; source: is set", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await cursorBetween(page, "", "");
    const dialog = await pickSession(page, "L3-jam");
    await check(dialog, false, ["shot-1", "shot-2"]);
    await dialog.getByTestId("frag-insert").click();
    await expect.poll(async () => (await f.assets(LOCAL.id, LOCAL_NOTE)).length, { timeout: 5000 }).toBe(2);
    expect((await f.assets(LOCAL.id, LOCAL_NOTE)).sort()).toEqual(["Line 3 guides.assets/jam-shot-1.png", "Line 3 guides.assets/jam-shot-2.png"]);
    expect(await f.base64(LOCAL.id, "Line 3 guides.assets/jam-shot-2.png")).toBe(PNG_BLUE.toString("base64"));
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toContain("![[Line 3 guides.assets/jam-shot-1.png]]\n![[Line 3 guides.assets/jam-shot-2.png]]");
    expect(await body(f, LOCAL.id, LOCAL_NOTE)).not.toMatch(/^> /m);
    await expect.poll(() => source(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toEqual({ app: "frag", ref: "L3-jam" });
  });

  test("[T9-1] the summary alone: a quote block, nothing copied; source: is set", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await cursorBetween(page, "", "");
    const dialog = await pickSession(page, "L3-jam");
    await check(dialog, true, []);
    await dialog.getByTestId("frag-insert").click();
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toContain(JAM_QUOTE);
    expect(await f.assets(LOCAL.id, LOCAL_NOTE)).toEqual([]);
    await expect.poll(() => source(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toEqual({ app: "frag", ref: "L3-jam" });
  });

  test("Insert is disabled until something is checked; Escape and Close change nothing", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await editor(page).click();
    const dialog = await pickSession(page, "L3-jam");
    await check(dialog, false, []);
    await expect(dialog.getByTestId("frag-insert")).toBeDisabled();
    await dialog.getByTestId("frag-summary-check").setChecked(true);
    await expect(dialog.getByTestId("frag-insert")).toBeEnabled();
    await dialog.getByTestId("frag-close").click();
    await expect(dialog).toHaveCount(0);
    await stays(page, async () => (await writes(f)).length === 0, 800);
  });

  test("a session the host cannot give: the dialog says so, nothing is inserted", async ({ page }) => {
    const { f, a } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await editor(page).click();
    await a.failNext("fragSession", "unavailable: no Netting host");
    const dialog = await pickSession(page, "L3-jam");
    await expect(dialog.getByTestId("frag-error")).toBeVisible();
    await expect(dialog.getByTestId("frag-error")).toHaveAttribute("role", "alert");
    await expect(dialog.getByTestId("frag-insert")).toBeDisabled();
    await stays(page, async () => (await writes(f)).length === 0, 800);
  });

  test("[T9-1] a note whose front matter is not valid YAML: Insert from Frag is refused with the Properties notice before any shot is copied; the file is byte-identical, no .assets/ file, nothing written (review r1 must-fix 1)", async ({ page }) => {
    const BROKEN = "---\ntitle: [unclosed\ntags: a\n---\nJam notes: (end)\n";
    const seed = t4Seed();
    seed.libraries.find((l) => l.id === LOCAL.id)!.files["Broken.md"] = BROKEN;
    const { f } = await boot(page, { seed });
    await openNote(page, LOCAL.id, "Broken.md");
    await editor(page).click();
    const dialog = await pickSession(page, "L3-jam");
    await check(dialog, true, ["shot-1", "shot-2"]);
    await dialog.getByTestId("frag-insert").click();
    await expect(page.getByTestId("editor-notice")).toContainText(/not valid YAML/i);
    await expect(page.getByTestId("editor-notice")).toContainText(/Fix it in Raw YAML first/);
    // Nothing is copied and nothing is written, then or later.
    await stays(page, async () => (await writes(f)).length === 0 && (await f.assets(LOCAL.id, "Broken.md")).length === 0 && (await f.text(LOCAL.id, "Broken.md")) === BROKEN, 1500);
    expect((await state(page)).tabs.find((t) => t.path === "Broken.md")!.dirty).toBe(false);
  });

  test("[T9-5] New note from a Frag session: a note with the summary, source: set, named after the session, opened in a tab; again gets ' 2'", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await folderRow(page, LOCAL.id, "Projects").click(); // the selected folder decides where a new note goes (T4)
    const dialog = await pickSession(page, "L3-jam");
    await dialog.getByTestId("frag-new-note").click();
    await expect(dialog).toHaveCount(0);
    const path = "Projects/Line 3 jam review.md";
    await expect.poll(() => f.has(LOCAL.id, path), { timeout: 5000 }).toBe(true);
    const bytes = enc.encode(await text(f, LOCAL.id, path));
    const note = parseNote(bytes);
    expect(note.frontMatter?.source).toEqual({ app: "frag", ref: "L3-jam" });
    expect(note.id).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
    expect(note.body).toBe(`# Line 3 jam review\n\n${JAM_QUOTE}\n`);
    expect(await f.assets(LOCAL.id, path)).toEqual([]);
    const s = await state(page);
    const tab = s.tabs.find((t) => t.id === s.activeTab)!;
    expect(tab.path).toBe(path);
    expect(tab.dirty).toBe(false);
    const firstText = await text(f, LOCAL.id, path);
    // Again: the name is taken.
    await folderRow(page, LOCAL.id, "Projects").click();
    const again = await pickSession(page, "L3-jam");
    await again.getByTestId("frag-new-note").click();
    await expect.poll(() => f.has(LOCAL.id, "Projects/Line 3 jam review 2.md"), { timeout: 5000 }).toBe(true);
    expect(await text(f, LOCAL.id, path), "the first note is untouched").toBe(firstText);
  });

  test("New note from a session with no shots and a short summary", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await folderRow(page, LOCAL.id, "Projects").click();
    const dialog = await pickSession(page, "L3-drive");
    await expect(dialog.getByTestId("frag-shot-check")).toHaveCount(0);
    await dialog.getByTestId("frag-new-note").click();
    await expect.poll(() => f.has(LOCAL.id, "Projects/Drive sizing.md"), { timeout: 5000 }).toBe(true);
    expect(parseNote(enc.encode(await text(f, LOCAL.id, "Projects/Drive sizing.md"))).body).toBe("# Drive sizing\n\n> Two horsepower is enough for the infeed.\n");
  });

  test("[T9-7] Insert from Frag needs only the host: with no Agent it works", async ({ page }) => {
    const { f } = await boot(page, { status: { agent: false, host: true } });
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await cursorBetween(page, "", "");
    await expect(btn(page, "Insert from Frag")).toBeEnabled();
    const dialog = await pickSession(page, "L3-drive");
    await dialog.getByTestId("frag-summary-check").setChecked(true);
    await dialog.getByTestId("frag-insert").click();
    await expect.poll(() => body(f, LOCAL.id, LOCAL_NOTE), { timeout: 5000 }).toContain("> Two horsepower is enough for the infeed.");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("[T9-7] with no host and no Agent", () => {
  const CASES: { name: string; status: Status | null; agent: boolean; host: boolean }[] = [
    { name: "no host, no Agent", status: { agent: false, host: false }, agent: false, host: false },
    { name: "an Agent but no host", status: { agent: true, host: false }, agent: true, host: false },
    { name: "a host but no Agent", status: { agent: false, host: true }, agent: false, host: true },
    { name: "a bridge with no integrations member at all (the older fakes)", status: null, agent: false, host: false },
  ];
  for (const c of CASES) {
    test(`${c.name}: each button is enabled only when its backend is there; a disabled one is disabled, not hidden, with its reason; nothing is called; no console errors`, async ({ page }) => {
      const errors: string[] = [];
      const { f, a } = await boot(page, { status: c.status, errors });
      await openNote(page, LOCAL.id, LOCAL_NOTE);
      await editor(page).click();
      const want: Record<string, { on: boolean; reason: RegExp }> = {
        "Insert file": { on: c.agent, reason: NEEDS_AGENT },
        "Send to Collide": { on: c.agent, reason: NEEDS_AGENT },
        "Insert clip": { on: c.host, reason: NEEDS_HOST },
        "Insert from Frag": { on: c.host, reason: NEEDS_HOST },
      };
      for (const [name, w] of Object.entries(want)) {
        const b = btn(page, name);
        await expect(b, `${name} is on the toolbar`).toBeVisible();
        if (w.on) await expect(b, `${name} enabled`).toBeEnabled();
        else {
          await expect(b, `${name} disabled`).toBeDisabled();
          await expect(b, `${name} says why`).toHaveAttribute("title", w.reason);
          await b.click({ force: true }); // a click on a disabled button does nothing
        }
      }
      // T5's other buttons are untouched.
      for (const name of ["Bold", "Italic", "Heading", "Bulleted list", "Task", "Link to note", "Insert image", "Source view"]) await expect(btn(page, name)).toBeEnabled();
      for (const name of ["Draw with pen", "Record audio"]) await expect(btn(page, name)).toBeDisabled();
      // The clips panel: a reason in words when there is no host, no cards.
      await openClips(page);
      if (c.host) await expect(clipItems(page)).toHaveCount(LISTABLE_IDS.length);
      else {
        await expect(right(page).getByTestId("clips-unavailable")).toBeVisible();
        await expect(right(page).getByTestId("clips-unavailable")).toContainText(NEEDS_HOST);
        await expect(clipItems(page)).toHaveCount(0);
      }
      // The sidebar: a note keeps its Reveal in Jolt item; a folder has it only with an Agent.
      await item(page, LOCAL.id, "Projects").click({ button: "right" });
      expect((await menuNames(page)).includes("Reveal in Jolt")).toBe(c.agent);
      await page.keyboard.press("Escape");
      // Nothing reached the bridge except the status asks and (with a host) the clips list; nothing was written.
      const work = await a.work();
      expect(work.filter((x) => x.api !== "clips"), "no Agent call, no Frag call").toEqual([]);
      if (!c.host) expect(work, "no host: the clips are not even asked for").toEqual([]);
      expect(await f.ops()).toEqual([]);
      expect(errors, "console errors").toEqual([]);
      expect((await state(page)).integrations).toMatchObject({ agent: c.agent, host: c.host });
    });
  }

  test("the page notices an Agent or a host that comes or goes within 6 s", async ({ page }) => {
    const { a } = await boot(page, { status: { agent: false, host: false } });
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await expect(btn(page, "Insert clip")).toBeDisabled();
    await a.setStatus({ agent: true, host: true });
    await expect(btn(page, "Insert clip")).toBeEnabled({ timeout: 6000 });
    await expect(btn(page, "Insert file")).toBeEnabled();
    await a.setStatus({ agent: false, host: true });
    await expect(btn(page, "Insert file")).toBeDisabled({ timeout: 6000 });
    await expect(btn(page, "Insert clip")).toBeEnabled();
  });

  test("a bridge with no integrations member: T5's own check holds (Insert clip and Insert from Frag are disabled), and the page asks the bridge for nothing", async ({ page }) => {
    await boot(page, { status: null });
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    await expect(btn(page, "Insert clip")).toBeDisabled();
    await expect(btn(page, "Insert from Frag")).toBeDisabled();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("state()", () => {
  test("state().integrations is { agent, host, clips } and clips counts the cards listed", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL.id, LOCAL_NOTE);
    expect(Object.keys((await state(page)).integrations).sort()).toEqual(["agent", "clips", "host"]);
    await openClips(page);
    await expect.poll(async () => (await state(page)).integrations.clips).toBe(LISTABLE_IDS.length);
    const copy = await page.evaluate(() => {
      const hook = (window as unknown as Hooked).__distill!;
      const x = hook.state!();
      x.integrations.agent = false;
      return hook.state!().integrations.agent;
    });
    expect(copy).toBe(true);
  });
});
