// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { parseNote } from "../src/model";
import { E2E_CONVEYOR, E2E_INDEX, E2E_PUMP, localFiles6, noteCount, sharedFiles6, lineOf } from "../test/t6-fixtures";
import { LOCAL, PUMP, SHARED, activeTab, body, boot, caretLine, editor, header, inView, indexOf, openNote, right, state, typeAtEnd } from "../test/t6-ui";

// T6 acceptance (Lydia, before the code): the right sidebar in the browser build (`pnpm e2e`): its sections and their collapse
// state, Outline, Backlinks, the note's Tags and Properties. On the three-library fake bridge (test/t6-fixtures.ts). Layout against
// the design `RightPanel.dc.html`: reference/specs/t6-right-panel.spec.ts. Contract and ids: test/T6-CONTRACT.md.

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

const ready = (page: Page) => expect.poll(async () => (await indexOf(page)).notes, { timeout: 10_000 }).toBe(noteCount());
const CONVEYOR = "Projects/Conveyor retrofit.md";
const L = localFiles6();

test.describe("sections", () => {
  test("a note open: Outline, Backlinks, Tags · Properties and AI notes, with a body each except AI notes, which starts collapsed (A)", async ({ page }) => {
    await boot(page);
    await expect(right(page).getByTestId("section-body")).toHaveCount(0); // no note open: nothing to show
    await openNote(page, LOCAL, PUMP);
    const names = await right(page).getByTestId("section-header").evaluateAll((els) => els.map((e) => [e.getAttribute("data-section"), (e.textContent ?? "").replace(/\s+/g, " ").trim(), e.getAttribute("aria-expanded")]));
    expect(names.map((n) => n[0])).toEqual(["outline", "backlinks", "tags-properties", "ai-notes"]);
    expect(names[0][1]).toBe("Outline");
    expect(names[1][1]).toMatch(/^Backlinks(?: · )?\s*\d+$/);
    expect(names[2][1]).toBe("Tags · Properties");
    expect(names[3][1]).toBe("AI notes");
    expect(names.map((n) => n[2])).toEqual(["true", "true", "true", "false"]);
    for (const s of ["outline", "backlinks", "tags-properties"]) await expect(body(page, s)).toBeVisible();
    await expect(body(page, "ai-notes")).toBeHidden();
  });

  test("a click collapses and expands a section; the state is kept per device (it survives a reload)", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, PUMP);
    await header(page, "backlinks").click();
    await expect(header(page, "backlinks")).toHaveAttribute("aria-expanded", "false");
    await expect(body(page, "backlinks")).toBeHidden();
    await expect(body(page, "outline")).toBeVisible();
    await header(page, "ai-notes").click();
    await expect(header(page, "ai-notes")).toHaveAttribute("aria-expanded", "true");
    await header(page, "outline").click();
    await header(page, "outline").click();
    await expect(header(page, "outline")).toHaveAttribute("aria-expanded", "true");
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
    await openNote(page, LOCAL, PUMP);
    await expect(header(page, "backlinks")).toHaveAttribute("aria-expanded", "false");
    await expect(header(page, "ai-notes")).toHaveAttribute("aria-expanded", "true");
    await expect(header(page, "outline")).toHaveAttribute("aria-expanded", "true");
    await expect(header(page, "tags-properties")).toHaveAttribute("aria-expanded", "true");
    await expect(body(page, "backlinks")).toBeHidden();
  });

  test("the sections follow the active tab", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, PUMP);
    await expect(body(page, "outline").getByTestId("outline-item")).toHaveCount(3);
    await openNote(page, LOCAL, "Index.md");
    await expect(body(page, "outline").getByTestId("outline-item")).toHaveText(["Index"]);
    await page.getByTestId("tab").first().click();
    await expect(body(page, "outline").getByTestId("outline-item")).toHaveCount(3);
  });
});

test.describe("Outline", () => {
  const items = (page: Page) => body(page, "outline").getByTestId("outline-item");
  const heading = (page: Page, text: string) => editor(page).locator(".cm-line").filter({ hasText: new RegExp(`^(#{1,6} )?${text}$`) });

  test("the note's headings in order, with level and line, a sub-heading indented under its parent", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, PUMP);
    await expect(items(page)).toHaveText(["Pump skid notes", "Spacing rules", "Wiring plan"]);
    expect(await items(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-level")))).toEqual(["1", "2", "2"]);
    expect(await items(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-line"))))).toEqual([lineOf(E2E_PUMP, "# Pump skid notes"), lineOf(E2E_PUMP, "## Spacing rules"), lineOf(E2E_PUMP, "## Wiring plan")]);
    const x = await items(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().x));
    expect(x[1]).toBeGreaterThan(x[0] + 5);
    expect(x[2]).toBe(x[1]);
    // Plain text: no markdown marks in the entries.
    for (const t of await items(page).allTextContents()) expect(t).not.toMatch(/^#|\[\[/);
  });

  test("a click scrolls the editor to the heading and puts the caret on it, down and up again", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, PUMP);
    const intro = editor(page).locator(".cm-line").filter({ hasText: /^Intro with/ });
    await expect.poll(() => inView(page, intro)).toBe(true);
    expect(await inView(page, heading(page, "Wiring plan"))).toBe(false);
    await items(page).filter({ hasText: "Wiring plan" }).click();
    await expect.poll(() => inView(page, heading(page, "Wiring plan"))).toBe(true);
    expect(await inView(page, intro)).toBe(false);
    expect(await caretLine(page)).toMatch(/Wiring plan/);
    await items(page).filter({ hasText: "Spacing rules" }).click();
    await expect.poll(() => inView(page, heading(page, "Spacing rules"))).toBe(true);
    expect(await caretLine(page)).toMatch(/Spacing rules/);
    await items(page).filter({ hasText: /^Pump skid notes$/ }).click();
    await expect.poll(() => inView(page, intro)).toBe(true);
  });

  test("the outline follows typing: a heading typed in the note shows up", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, PUMP);
    await typeAtEnd(page, "\n\n### Added by typing\n");
    await expect(items(page)).toHaveCount(4, { timeout: 5000 });
    await expect(items(page).last()).toHaveText("Added by typing");
    expect(await items(page).last().getAttribute("data-level")).toBe("3");
  });
});

test.describe("Backlinks", () => {
  const rows = (page: Page) => body(page, "backlinks").getByTestId("backlink-item");
  const lineTexts = async (page: Page) => (await rows(page).getByTestId("backlink-line").allTextContents()).map((t) => t.trim()).sort();
  const pumpLines = (): string[] =>
    [
      ...E2E_INDEX.split("\n").filter((l) => /^(Names|Label and heading|Embed|Block|Aliases|Path|Markdown)\b.*:/.test(l)),
      L[CONVEYOR].split("\n").find((l) => l.startsWith("Drive sizing:"))!,
      L["Daily/2026-12-11.md"].split("\n").find((l) => l.startsWith("Pump:"))!,
      L["Projects/Long log.md"].split("\n").find((l) => l.includes("Checked the pump skid"))!,
      sharedFiles6()["Specs/Drive spec.md"].split("\n").find((l) => l.startsWith("Pump:"))!,
    ].sort();

  test("the count and, for each linking line, the note and the line as written: names, labels, headings, blocks, aliases, paths, Markdown links, embeds, and a link from another library; not code, not the note itself, not a namesake's own links", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, PUMP);
    await ready(page);
    await expect(rows(page)).toHaveCount(11);
    await expect(header(page, "backlinks").getByTestId("backlinks-count")).toHaveText("11");
    expect(await lineTexts(page)).toEqual(pumpLines());
    const meta = await rows(page).evaluateAll((els) => els.map((e) => [e.getAttribute("data-library"), e.getAttribute("data-path")]));
    expect(meta.filter((m) => m[0] === SHARED)).toEqual([[SHARED, "Specs/Drive spec.md"]]);
    expect(meta.filter((m) => m[0] === "lib-shop")).toEqual([]); // the shop's own "Pump skid notes" links to itself
    expect(meta.filter((m) => m[1] === PUMP)).toEqual([]); // the note's own link
    expect(meta.filter((m) => m[1] === "Index.md")).toHaveLength(7);
    const titles = (await rows(page).getByTestId("backlink-title").allTextContents()).map((t) => t.trim());
    expect(titles.sort()).toEqual(["2026-12-11", "Conveyor retrofit", "Drive spec", "Index", "Index", "Index", "Index", "Index", "Index", "Index", "Long log"]);
  });

  test("a note linked only by an alias has that backlink; a note nobody links to says so", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, CONVEYOR);
    await ready(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).getByTestId("backlink-line")).toHaveText(L["Index.md"].split("\n").find((l) => l.startsWith("Aliases:"))!);
    await openNote(page, LOCAL, "Projects/Standup.md");
    await expect(rows(page)).toHaveCount(0);
    await expect(body(page, "backlinks").getByTestId("backlinks-empty")).toBeVisible();
    await expect(header(page, "backlinks").getByTestId("backlinks-count")).toHaveText("0");
  });

  test("a click opens the linking note at that line, which is in view, with the caret on it", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, PUMP);
    await ready(page);
    await body(page, "backlinks").locator('[data-testid="backlink-item"][data-path="Projects/Long log.md"]').click();
    await expect.poll(async () => (await activeTab(page))?.path).toBe("Projects/Long log.md");
    const line = editor(page).locator(".cm-line").filter({ hasText: /Checked the pump skid/ });
    await expect.poll(() => inView(page, line)).toBe(true);
    expect(await caretLine(page)).toMatch(/Checked the pump skid/);
  });

  test("a click on a link from the other library opens that note (its library's path)", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, PUMP);
    await ready(page);
    await body(page, "backlinks").locator(`[data-testid="backlink-item"][data-library="${SHARED}"]`).click();
    await expect.poll(async () => (await activeTab(page))?.path).toBe("Specs/Drive spec.md");
  });

  test("the list follows the library: a link another program adds, and one typed and saved in another note", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, PUMP);
    await ready(page);
    await expect(rows(page)).toHaveCount(11);
    await f.external(LOCAL, "Projects/Meeting.md", "# Meeting\n\n## Agenda\n\nSee [[PSK]] for the pump.\n");
    await expect(rows(page)).toHaveCount(12, { timeout: 5000 });
    await openNote(page, LOCAL, "Projects/Standup.md");
    await typeAtEnd(page, "\nAlso [[Pump skid notes#Spacing rules|gap]].");
    await page.keyboard.press("ArrowUp"); // the caret leaves the line
    await expect.poll(async () => (await f.text(LOCAL, "Projects/Standup.md")) ?? "", { timeout: 5000 }).toContain("[[Pump skid notes#Spacing rules|gap]]");
    await page.getByTestId("tab").filter({ hasText: "Pump skid notes" }).first().click();
    await expect(rows(page)).toHaveCount(13, { timeout: 5000 });
    await f.externalDelete(LOCAL, "Projects/Meeting.md");
    await expect(rows(page)).toHaveCount(12, { timeout: 5000 });
  });
});

test.describe("Tags and Properties of the note", () => {
  const form = (page: Page) => body(page, "tags-properties").getByTestId("properties-form");
  const field = (page: Page, id: string) => form(page).getByTestId(id);
  const tagsLine = (t: string) => t.split("\n").findIndex((l) => l.startsWith("tags:"));
  const fmLines = (t: string) => t.split("\n");
  const isEditable = (loc: ReturnType<typeof field>) => loc.evaluate((e) => (["INPUT", "TEXTAREA", "SELECT"].includes(e.tagName) && !(e as HTMLInputElement).readOnly && !(e as HTMLInputElement).disabled) || (e as HTMLElement).isContentEditable);

  test("the note's tags: front matter first, then inline, one each, case-insensitive", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, CONVEYOR);
    const chips = body(page, "tags-properties").getByTestId("note-tag");
    expect(await chips.evaluateAll((els) => els.map((e) => e.getAttribute("data-tag")))).toEqual(["conveyor", "triumph", "plant/line-2"]);
    await expect(chips.first()).toHaveText("#conveyor");
  });

  test("Properties shows title, tags, aliases and ai as a form, created and updated read only", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, CONVEYOR);
    await expect(field(page, "prop-title")).toHaveValue("");
    await expect(field(page, "prop-tags")).toHaveValue("conveyor, triumph"); // front matter only: the inline #plant/line-2 is not in it
    await expect(field(page, "prop-aliases")).toHaveValue("CR retrofit");
    await expect(field(page, "prop-ai")).toHaveValue("manual");
    await expect(field(page, "prop-created")).toContainText("2026-12-10T09:00:00Z");
    await expect(field(page, "prop-updated")).toContainText("2026-12-10T09:30:00Z");
    expect(await isEditable(field(page, "prop-created"))).toBe(false);
    expect(await isEditable(field(page, "prop-updated"))).toBe(false);
    for (const id of ["prop-title", "prop-tags", "prop-aliases", "prop-ai"]) expect(await isEditable(field(page, id)), id).toBe(true);
  });

  test("[T6-5] editing tags changes the tags line and `updated` and nothing else: unknown keys, comments, spacing and the body are kept byte for byte", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, CONVEYOR);
    await ready(page);
    await field(page, "prop-tags").fill("conveyor, triumph, newtag");
    await field(page, "prop-tags").press("Enter");
    await expect.poll(async () => (await f.text(LOCAL, CONVEYOR)) ?? "", { timeout: 5000 }).toContain("newtag");
    const now = (await f.text(LOCAL, CONVEYOR))!;
    const was = fmLines(E2E_CONVEYOR);
    const is = fmLines(now);
    expect(is).toHaveLength(was.length);
    const changed = was.map((l, i) => (l === is[i] ? -1 : i)).filter((i) => i >= 0);
    expect(changed.map((i) => was[i].split(":")[0]).sort()).toEqual(["tags", "updated"]);
    expect(is[tagsLine(now)]).toBe("tags: [conveyor, triumph, newtag]");
    expect(is.join("\n")).toContain("# Owner note: keep this comment");
    expect(is.join("\n")).toContain("status: Active          # kept as is");
    expect(is.join("\n")).toContain("source: { app: frag, ref: abc-1 }");
    const upd = is.find((l) => l.startsWith("updated:"))!;
    expect(upd).not.toBe("updated: 2026-12-10T09:30:00Z");
    expect(upd).toMatch(/^updated: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/);
    expect(parseNote(new TextEncoder().encode(now)).frontMatter?.tags).toEqual(["conveyor", "triumph", "newtag"]);
    // The editor's body is untouched, the tab is clean, the chips and the sidebar's counts have the new tag.
    expect(now.split("\n").slice(was.indexOf("# Conveyor retrofit")).join("\n")).toBe(was.slice(was.indexOf("# Conveyor retrofit")).join("\n"));
    await expect(body(page, "tags-properties").locator('[data-testid="note-tag"][data-tag="newtag"]')).toHaveCount(1);
    await expect.poll(async () => (await indexOf(page)).tags.newtag, { timeout: 5000 }).toBe(1);
    await expect.poll(async () => (await activeTab(page))?.dirty).toBe(false);
  });

  test("aliases and ai are edited the same way; a new alias resolves at once", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, CONVEYOR);
    await ready(page);
    await field(page, "prop-aliases").fill("CR retrofit, CR");
    await field(page, "prop-aliases").press("Enter");
    await field(page, "prop-ai").selectOption("enabled");
    await expect.poll(async () => (await f.text(LOCAL, CONVEYOR)) ?? "", { timeout: 5000 }).toContain("ai: enabled");
    const now = (await f.text(LOCAL, CONVEYOR))!;
    expect(now).toContain("aliases: [CR retrofit, CR]");
    expect(now).toContain("# Owner note: keep this comment");
    expect(now).toContain("tags: [conveyor, triumph]");
    await openNote(page, LOCAL, "Index.md");
    await typeAtEnd(page, "\nShort alias: [[CR]]");
    await page.keyboard.press("ArrowUp"); // the caret leaves the line, so its link is drawn rendered
    await expect(editor(page).locator('[data-wikilink]:text-is("CR")')).toHaveCount(1);
    await expect(editor(page).locator('[data-wikilink][data-unresolved="true"]')).toHaveCount(1, { timeout: 5000 }); // Ghost note only
  });

  test("the raw YAML toggle shows the front matter exactly as it is, comments included", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, CONVEYOR);
    await body(page, "tags-properties").getByTestId("prop-raw-toggle").click();
    const raw = body(page, "tags-properties").getByTestId("prop-raw");
    await expect(raw).toBeVisible();
    await expect(form(page)).toBeHidden();
    const yaml = E2E_CONVEYOR.split("\n").slice(1, E2E_CONVEYOR.split("\n").indexOf("---", 1)).join("\n");
    expect((await raw.inputValue()).replace(/\n$/, "")).toBe(yaml);
    await body(page, "tags-properties").getByTestId("prop-raw-toggle").click();
    await expect(form(page)).toBeVisible();
    await expect(raw).toBeHidden();
  });

  test("editing the raw YAML and applying it writes exactly that front matter; text that is not YAML is refused with a message and writes nothing", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, CONVEYOR);
    const toggle = body(page, "tags-properties").getByTestId("prop-raw-toggle");
    const raw = body(page, "tags-properties").getByTestId("prop-raw");
    await toggle.click();
    const yaml = (await raw.inputValue()).replace(/\n$/, "");
    await raw.fill(yaml.replace("due: 2027-01-02", "due: 2027-02-02"));
    await body(page, "tags-properties").getByTestId("prop-raw-apply").click();
    await expect.poll(async () => (await f.text(LOCAL, CONVEYOR)) ?? "", { timeout: 5000 }).toContain("due: 2027-02-02");
    const now = (await f.text(LOCAL, CONVEYOR))!;
    const strip = (t: string) => t.split("\n").filter((l) => !l.startsWith("updated:")).join("\n");
    expect(strip(now)).toBe(strip(E2E_CONVEYOR.replace("due: 2027-01-02", "due: 2027-02-02")));
    // Not YAML: refused.
    await raw.fill(yaml + "\nstatus: [unclosed");
    await body(page, "tags-properties").getByTestId("prop-raw-apply").click();
    await expect(body(page, "tags-properties").getByTestId("prop-raw-error")).toBeVisible();
    await page.waitForTimeout(1000);
    expect(await f.text(LOCAL, CONVEYOR)).toBe(now);
  });

  test("a note without front matter shows empty fields and gets a block only when something is entered", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, "Daily/2026-12-11.md");
    await expect(field(page, "prop-tags")).toHaveValue("");
    await page.waitForTimeout(800);
    expect(await f.text(LOCAL, "Daily/2026-12-11.md")).toBe(L["Daily/2026-12-11.md"]);
    await field(page, "prop-tags").fill("daily-log");
    await field(page, "prop-tags").press("Enter");
    await expect.poll(async () => (await f.text(LOCAL, "Daily/2026-12-11.md")) ?? "", { timeout: 5000 }).toMatch(/^---\n[\s\S]*tags: \[daily-log\][\s\S]*\n---\n# 2026-12-11\n/);
    expect(parseNote(new TextEncoder().encode((await f.text(LOCAL, "Daily/2026-12-11.md"))!)).frontMatter?.tags).toEqual(["daily-log"]);
    expect((await state(page)).tabs[0].dirty).toBe(false);
  });
});
