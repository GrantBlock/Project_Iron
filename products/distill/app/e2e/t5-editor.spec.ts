// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { defaultSeed, fake, installFakeBridge } from "../test/t5-fake-bridge";
import { ISO, PNG_BLUE, PNG_RED, SEED_CREATED, SEED_TEXT, SEED_UPDATED, TASKS, ULID, bodyOf, frontMatterOf } from "../test/t5-fixtures";

// T5 acceptance (Lydia, before the code): the live-preview editor, tabs, autosave and attachments in the browser build
// (`pnpm e2e`). The browser build has no disk, so every test injects the in-memory `window.distill` bridge of
// test/t5-fake-bridge.ts before the app starts; the app then runs as the desktop platform on a fake Local library "Plant
// Notes" and the test reads every write with its time. Real disk writes are measured in e2e-electron/t5-editor.spec.ts.
// The contract (bridge shape, test ids, keys, state fields) is test/T5-CONTRACT.md. Nothing here sleeps to wait: waits are
// polls; the only timed waits are the ones that prove an absence (nothing is written), capped at 1.5 s.

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 } });

interface Tab { id: string; path: string | null; title: string; dirty: boolean; view: "live" | "source" }
interface State { tabs: Tab[]; activeTab: string | null; lastSavedAt: string | null; platform: string }
type Hooked = { __distill?: { state?: () => State } };

const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const editor = (page: Page) => page.getByTestId("editor");
const tabs = (page: Page) => page.getByTestId("tab");
const tabOf = (page: Page, title: string) => tabs(page).filter({ hasText: title });
const status = (page: Page) => page.getByTestId("status-bar");

async function boot(page: Page, extra: Record<string, string | { base64: string }> = {}) {
  await page.addInitScript(installFakeBridge, defaultSeed(extra));
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
  await expect(page.getByTestId("note-row").first()).toBeVisible();
  return fake(page);
}
/** Click the note in the library list; `title` is what its tab says (the first H1 unless the front matter has a title). */
async function openNote(page: Page, file: string, title = file) {
  await page.getByTestId("note-row").filter({ hasText: new RegExp(`^${file}$`) }).click();
  await expect(tabs(page).filter({ hasText: title }).and(page.locator('[aria-selected="true"]'))).toHaveCount(1);
  await expect(editor(page)).toBeVisible();
}
async function newNote(page: Page) {
  await page.keyboard.press("Control+n");
  await expect(editor(page)).toBeFocused();
}
const newTexts = async (f: ReturnType<typeof fake>) => {
  const created = (await f.notes()).filter((p) => !(p in SEED_TEXT));
  return Promise.all(created.map(async (p) => ({ path: p, text: (await f.text(p)) ?? "" })));
};
const raw = (page: Page) => editor(page).innerText();

/** Prove an absence: `check` stays true for `ms`. */
async function stays(page: Page, check: () => Promise<boolean>, ms = 1500) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    expect(await check()).toBe(true);
    await page.waitForTimeout(100);
  }
}

/** A paste event carrying one file, as the clipboard of a screenshot has. */
async function paste(page: Page, name: string, type: string, bytes: Buffer) {
  await editor(page).evaluate(
    (el, a) => {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(a.b64), (c) => c.charCodeAt(0))], a.name, { type: a.type }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    },
    { name, type, b64: bytes.toString("base64") },
  );
}
async function drop(page: Page, files: { name: string; type: string; bytes: Buffer }[]) {
  await editor(page).evaluate(
    (el, list) => {
      const dt = new DataTransfer();
      for (const f of list) dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + 10 }));
    },
    files.map((f) => ({ name: f.name, type: f.type, b64: f.bytes.toString("base64") })),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
test.describe("new note and autosave", () => {
  test("Ctrl+N opens an untitled tab with a focused editor and writes nothing while it is empty", async ({ page }) => {
    const f = await boot(page);
    expect((await state(page)).tabs).toEqual([]);
    await newNote(page);
    const s = await state(page);
    expect(s.tabs).toHaveLength(1);
    expect(s.tabs[0]).toMatchObject({ path: null, title: "Untitled", dirty: false, view: "live" });
    expect(s.activeTab).toBe(s.tabs[0].id);
    expect(s.lastSavedAt).toBeNull();
    await stays(page, async () => (await f.writes()).length === 0);
  });

  test("typing: the file is written within 1 s of the last key (measured), named after the title, with id, created, updated", async ({ page }) => {
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("# Pump skid notes\n\nCheck the drive", { delay: 25 });
    await expect.poll(() => f.text("Pump skid notes.md"), { timeout: 5000 }).toContain("Check the drive");
    const lastKey = await f.lastKey();
    const last = (await f.writes()).at(-1)!;
    expect(last.path).toBe("Pump skid notes.md");
    expect(last.t, "the write is after the last key").toBeGreaterThanOrEqual(lastKey);
    expect(last.t - lastKey, "ms from the last key to the write").toBeLessThanOrEqual(1000);
    const text = (await f.text("Pump skid notes.md"))!;
    const fm = frontMatterOf(text);
    expect(fm.id).toMatch(ULID);
    expect(fm.created).toMatch(ISO);
    expect(fm.updated).toMatch(ISO);
    expect(bodyOf(text)).toBe("# Pump skid notes\n\nCheck the drive");
    const s = await state(page);
    expect(s.tabs[0]).toMatchObject({ path: "Pump skid notes.md", title: "Pump skid notes", dirty: false });
    expect(await newTexts(f)).toHaveLength(1);
  });

  test("the new note shows up in the library list under its title", async ({ page }) => {
    await boot(page);
    await newNote(page);
    await page.keyboard.type("# Pump skid notes\n\nbody");
    await expect(page.getByTestId("library-lib-local").getByTestId("note-row").filter({ hasText: /^Pump skid notes$/ })).toHaveCount(1);
  });

  test("a note with no heading is saved as Untitled.md (A)", async ({ page }) => {
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("just some words");
    await expect.poll(() => f.text("Untitled.md"), { timeout: 5000 }).toContain("just some words");
  });

  test("the second edit writes the same file with a new `updated`; id and created stay (fixed clock)", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-13T10:00:00Z"));
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("# Pump skid notes\n\nCheck the drive");
    await expect.poll(() => f.text("Pump skid notes.md"), { timeout: 5000 }).toContain("Check the drive");
    const first = frontMatterOf((await f.text("Pump skid notes.md"))!);
    expect(Date.parse(first.created)).toBe(Date.parse("2026-12-13T10:00:00Z"));
    expect(Date.parse(first.updated)).toBe(Date.parse("2026-12-13T10:00:00Z"));
    await page.clock.setFixedTime(new Date("2026-12-13T10:05:09Z"));
    await page.keyboard.type(" and the guard");
    await expect.poll(() => f.text("Pump skid notes.md"), { timeout: 5000 }).toContain("and the guard");
    const second = frontMatterOf((await f.text("Pump skid notes.md"))!);
    expect(second.id).toBe(first.id);
    expect(Date.parse(second.created)).toBe(Date.parse("2026-12-13T10:00:00Z"));
    expect(Date.parse(second.updated)).toBe(Date.parse("2026-12-13T10:05:09Z"));
    expect(await newTexts(f)).toHaveLength(1);
  });

  test("an existing note: edit, written within 1 s of the last key; `updated` changes, id and created stay, unknown keys and comments stay", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-13T11:00:00Z"));
    const f = await boot(page);
    await openNote(page, "Tasks");
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" today", { delay: 25 });
    await expect.poll(() => f.text("Tasks.md"), { timeout: 5000 }).toContain("third task today");
    const lastKey = await f.lastKey();
    const last = (await f.writes()).at(-1)!;
    expect(last.t - lastKey).toBeLessThanOrEqual(1000);
    expect(last.t).toBeGreaterThanOrEqual(lastKey);
    const after = (await f.text("Tasks.md"))!;
    const fm = frontMatterOf(after);
    expect(fm.id).toBe("01JF3Z8K6Q2W9X7V4T0RMB5N1D");
    expect(fm.created).toBe(SEED_CREATED);
    expect(Date.parse(fm.updated)).toBe(Date.parse("2026-12-13T11:00:00Z"));
    expect(fm.status).toBe("active   # keep this comment");
    expect(after.replace(/^updated: .*$/m, "updated: X")).toBe(TASKS.replace(/^updated: .*$/m, "updated: X").replace("- [ ] third task", "- [ ] third task today"));
    expect((await f.writes()).every((w) => w.path === "Tasks.md")).toBe(true);
  });

  test("a note without id or created gets both on its first real change, and nothing before", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Odd name", "Something else");
    await stays(page, async () => (await f.writes()).length === 0, 1200);
    await editor(page).getByText("Body text here", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" and more");
    await expect.poll(() => f.text("Odd name.md"), { timeout: 5000 }).toContain("and more");
    const text = (await f.text("Odd name.md"))!;
    const fm = frontMatterOf(text);
    expect(fm.id).toMatch(ULID);
    expect(fm.created).toMatch(ISO);
    expect(fm.updated).toMatch(ISO);
    expect(bodyOf(text)).toBe(SEED_TEXT["Odd name.md"].replace("Body text here", "Body text here and more"));
  });

  test("no write when the text is unchanged: opening, viewing, switching tabs, Source toggle, a typed and deleted letter", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Tasks");
    await openNote(page, "Marks");
    await openNote(page, "Tasks");
    await page.keyboard.press("Control+e");
    await page.keyboard.press("Control+e");
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.type("x");
    await page.keyboard.press("Backspace");
    await stays(page, async () => (await f.log()).length === 0, 1500);
    expect((await state(page)).tabs.every((t) => !t.dirty)).toBe(true);
    expect((await state(page)).lastSavedAt).toBeNull();
  });

  test("dirty: the tab shows its dot and state says dirty until the save lands, then both clear", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Tasks");
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type("!");
    expect((await state(page)).tabs[0].dirty).toBe(true);
    await expect(page.getByTestId("tab-dirty")).toHaveCount(1);
    await expect.poll(async () => (await state(page)).tabs[0].dirty, { timeout: 5000 }).toBe(false);
    await expect(page.getByTestId("tab-dirty")).toHaveCount(0);
    expect(await f.text("Tasks.md")).toContain("third task!");
  });

  test("the status bar shows Saved HH:MM (from lastSavedAt) and the word count, which follows typing", async ({ page }) => {
    await boot(page);
    await newNote(page);
    await page.keyboard.type("alpha beta gamma delta");
    await expect(status(page)).toContainText("4 words");
    await expect.poll(async () => (await state(page)).lastSavedAt, { timeout: 5000 }).not.toBeNull();
    const iso = (await state(page)).lastSavedAt!;
    expect(iso).toMatch(ISO);
    expect(Math.abs(Date.now() - Date.parse(iso))).toBeLessThan(60_000);
    const label = await page.evaluate((v) => {
      const d = new Date(v);
      const p = (n: number) => String(n).padStart(2, "0");
      return `Saved ${p(d.getHours())}:${p(d.getMinutes())}`;
    }, iso);
    await expect(status(page)).toContainText(label);
    await page.keyboard.type(" epsilon");
    await expect(status(page)).toContainText("5 words");
  });

  test("closing a tab with unsaved text saves it first", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Tasks");
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" ZZ");
    await tabOf(page, "Tasks").getByTestId("tab-close").click();
    await expect(tabs(page)).toHaveCount(0);
    await expect.poll(() => f.text("Tasks.md"), { timeout: 5000 }).toContain("third task ZZ");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("live preview and Source", () => {
  const CASES = [
    { name: "bold", word: "bold", raw: "**bold**" },
    { name: "italic", word: "italic", raw: "_italic_" },
    { name: "code", word: "code", raw: "`code`" },
    { name: "highlight", word: "mark", raw: "==mark==" },
    { name: "heading", word: "Marks", raw: "# Marks" },
    { name: "wiki link with label", word: "guide", raw: "[[Line 3 guides|guide]]", viaKeys: true },
    { name: "quote", word: "Quoted words", raw: "> Quoted words" },
  ];
  const ALL_MARKS = ["**", "==", "`", "[[", "![[", "# Marks", "> Quoted", "_italic_", "|guide"];

  for (const c of CASES) {
    test(`${c.name}: its marks are hidden off the cursor and shown while the cursor is in it`, async ({ page }) => {
      await boot(page);
      await openNote(page, "Marks");
      await editor(page).getByText("last line", { exact: true }).click();
      const off = await raw(page);
      for (const m of ALL_MARKS) expect(off, `"${m}" is hidden with the cursor on the last line`).not.toContain(m);
      expect(off).toContain(c.word);
      if (c.viaKeys) {
        // A click on a [[link]] label opens the target (T5 contract), so put the cursor inside the link with the keyboard (ISSUES 26).
        for (let i = 0; i < 12 && !(await raw(page)).includes(c.raw); i++) await page.keyboard.press("ArrowUp");
        await page.keyboard.press("Home");
        for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowRight"); // "Link [[Li|": inside the link
      } else await editor(page).getByText(c.word, { exact: true }).click();
      await expect.poll(() => raw(page)).toContain(c.raw);
      await editor(page).getByText("last line", { exact: true }).click();
      await expect.poll(() => raw(page)).not.toContain(c.raw);
    });
  }

  test("with the marks hidden the text is styled: heading larger, bold, italic, code monospace, highlight background", async ({ page }) => {
    await boot(page);
    await openNote(page, "Marks");
    await editor(page).getByText("last line", { exact: true }).click();
    const root = await editor(page).elementHandle();
    const style = (text: string) =>
      editor(page)
        .getByText(text, { exact: true })
        .evaluate((el, rootEl) => {
          const cs = getComputedStyle(el);
          let bg = "rgba(0, 0, 0, 0)";
          for (let n: Element | null = el; n && n !== rootEl && bg === "rgba(0, 0, 0, 0)"; n = n.parentElement) bg = getComputedStyle(n).backgroundColor;
          return { size: parseFloat(cs.fontSize), weight: parseInt(cs.fontWeight, 10) || (cs.fontWeight === "bold" ? 700 : 400), italic: cs.fontStyle, family: cs.fontFamily, bg };
        }, root);
    const body = await style("last line");
    expect((await style("Marks")).size).toBeGreaterThan(body.size);
    expect((await style("bold")).weight).toBeGreaterThanOrEqual(600);
    expect((await style("italic")).italic).toBe("italic");
    expect((await style("code")).family.toLowerCase()).toContain("mono");
    expect((await style("mark")).bg).not.toBe("rgba(0, 0, 0, 0)");
  });

  test("a callout and a quote lose their marks and keep their text", async ({ page }) => {
    await boot(page);
    await openNote(page, "Conveyor retrofit");
    await editor(page).getByText("Closing line of the note", { exact: true }).click();
    const t = await raw(page);
    expect(t).toContain("Shutdown window is fixed.");
    expect(t).not.toContain("[!note]");
    expect(t).not.toMatch(/^>/m);
    await editor(page).getByText("Shutdown window is fixed.").click();
    await expect.poll(() => raw(page)).toContain("[!note]");
  });

  test("== and [[ ]] on the Conveyor retrofit line show only on the cursor's line; other links show their label only", async ({ page }) => {
    await boot(page);
    await openNote(page, "Conveyor retrofit");
    await editor(page).getByText("Closing line of the note", { exact: true }).click();
    const off = await raw(page);
    expect(off).toContain("VFD sizing");
    expect(off).not.toContain("[[VFD sizing]]");
    expect(off).not.toContain("==42 ft/min==");
    await editor(page).getByText("42 ft/min").click();
    await expect.poll(() => raw(page)).toContain("==42 ft/min==");
    expect(await raw(page)).toContain("[[Line 3 guides|guide]]");
    expect(await raw(page)).not.toContain("[[VFD sizing]]");
  });

  test("tasks render as checkboxes (checked state from the file) and their `[ ]` marks are hidden", async ({ page }) => {
    await boot(page);
    await openNote(page, "Tasks");
    const boxes = editor(page).getByRole("checkbox");
    await expect(boxes).toHaveCount(3);
    expect(await boxes.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked))).toEqual([false, true, false]);
    await editor(page).getByText("Tasks", { exact: true }).click();
    const t = await raw(page);
    expect(t).not.toContain("[ ]");
    expect(t).not.toContain("[x]");
  });

  test("a task checkbox click writes `- [x]` and nothing else changes in the file (but `updated`), and a second click writes `- [ ]` back", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-13T11:00:00Z"));
    const f = await boot(page);
    await openNote(page, "Tasks");
    await editor(page).getByRole("checkbox").first().click();
    await expect.poll(() => f.text("Tasks.md"), { timeout: 5000 }).toContain("- [x] first task");
    const after = (await f.text("Tasks.md"))!;
    const norm = (s: string) => s.replace(/^updated: .*$/m, "updated: X");
    expect(norm(after)).toBe(norm(TASKS).replace("- [ ] first task", "- [x] first task"));
    expect(frontMatterOf(after).updated).not.toBe(SEED_UPDATED);
    await editor(page).getByRole("checkbox").first().click();
    await expect.poll(() => f.text("Tasks.md"), { timeout: 5000 }).toContain("- [ ] first task");
    expect(norm((await f.text("Tasks.md"))!)).toBe(norm(TASKS));
    await editor(page).getByRole("checkbox").nth(1).click();
    await expect.poll(() => f.text("Tasks.md"), { timeout: 5000 }).toContain("- [ ] second task");
  });

  test("a note embed ![[Note]] renders the other note's text, read only, with its marks hidden", async ({ page }) => {
    await boot(page);
    await openNote(page, "Marks");
    await editor(page).getByText("last line", { exact: true }).click();
    const embedded = editor(page).getByText("Guide spacing is 11-1/4 inch at the infeed.");
    await expect(embedded).toBeVisible();
    expect(await raw(page)).not.toContain("![[");
    expect(await embedded.evaluate((el) => (el as HTMLElement).isContentEditable)).toBe(false);
  });

  test("an image embed renders as an image", async ({ page }) => {
    await boot(page);
    await openNote(page, "Gallery");
    await editor(page).getByText("last line", { exact: true }).click();
    const img = editor(page).locator("img");
    await expect(img).toHaveCount(1);
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    expect(await raw(page)).not.toContain("![[");
  });

  test("Source (Ctrl+E and the toolbar button) shows the raw text everywhere, per tab, and leaves the file alone", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Marks");
    await editor(page).getByText("last line", { exact: true }).click();
    await page.keyboard.press("Control+e");
    await expect.poll(async () => (await state(page)).tabs[0].view).toBe("source");
    const t = await raw(page);
    for (const m of ["# Marks", "**bold**", "_italic_", "`code`", "==mark==", "[[Line 3 guides|guide]]", "> Quoted words", "![[Line 3 guides]]"]) expect(t).toContain(m);
    await expect(page.getByRole("button", { name: "Source view" })).toHaveAttribute("aria-pressed", "true");

    await openNote(page, "Tasks");
    expect((await state(page)).tabs.map((x) => x.view)).toEqual(["source", "live"]);
    await expect(editor(page).getByRole("checkbox")).toHaveCount(3);
    await page.getByRole("button", { name: "Source view" }).click();
    await expect.poll(async () => (await state(page)).tabs[1].view).toBe("source");
    await expect(editor(page).getByRole("checkbox")).toHaveCount(0);
    expect(await raw(page)).toContain("- [ ] first task");

    await tabOf(page, "Marks").click();
    expect((await state(page)).tabs.map((x) => x.view)).toEqual(["source", "source"]);
    await page.keyboard.press("Control+e");
    await expect.poll(async () => (await state(page)).tabs[0].view).toBe("live");
    expect(await raw(page)).not.toContain("**bold**");
    await stays(page, async () => (await f.log()).length === 0, 1500);
  });

  test("Source on a note with an image shows the link, not the image", async ({ page }) => {
    await boot(page);
    await openNote(page, "Gallery");
    await page.keyboard.press("Control+e");
    await expect(editor(page).locator("img")).toHaveCount(0);
    expect(await raw(page)).toContain("![[Gallery.assets/pic.png]]");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("toolbar", () => {
  test("has the buttons of the design; clip, Frag, pen and mic are disabled until T9, T12 and T16", async ({ page }) => {
    await boot(page);
    await newNote(page);
    const bar = page.getByTestId("editor-toolbar");
    await expect(bar).toBeVisible();
    for (const name of ["Bold", "Italic", "Heading", "Bulleted list", "Task", "Link to note", "Insert image", "Source view"]) await expect(bar.getByRole("button", { name })).toBeEnabled();
    for (const name of ["Insert clip", "Insert from Frag", "Draw with pen", "Record audio"]) await expect(bar.getByRole("button", { name }), `${name} is disabled`).toBeDisabled();
    await expect(bar.getByRole("button", { name: "Distill" })).toBeVisible();
    await expect(bar.getByRole("button", { name: "AI" })).toBeVisible();
  });

  const BUTTONS: { name: string; setup: string; select?: boolean; type: string; expected: RegExp }[] = [
    { name: "Bold", setup: "word", select: true, type: "", expected: /\*\*word\*\*/ },
    { name: "Italic", setup: "word", select: true, type: "", expected: /(?:\*word\*|_word_)/ },
    { name: "Heading", setup: "Title", type: "", expected: /^#{1,6} Title/m },
    { name: "Bulleted list", setup: "", type: "item", expected: /^- item/m },
    { name: "Task", setup: "", type: "buy tape", expected: /^- \[ \] buy tape/m },
    { name: "Link to note", setup: "", type: "Line 3 guides", expected: /\[\[Line 3 guides\]\]/ },
  ];
  for (const b of BUTTONS) {
    test(`${b.name} edits the text at the cursor and keeps focus in the editor`, async ({ page }) => {
      const f = await boot(page);
      await newNote(page);
      if (b.setup) await page.keyboard.type(b.setup);
      if (b.select) await page.keyboard.press("Shift+Home");
      await page.getByTestId("editor-toolbar").getByRole("button", { name: b.name }).click();
      await expect(editor(page)).toBeFocused();
      if (b.type) await page.keyboard.type(b.type);
      await expect.poll(async () => (await newTexts(f)).map((x) => bodyOf(x.text)).join("\n"), { timeout: 5000 }).toMatch(b.expected);
    });
  }

  test("Insert image opens a file chooser; the chosen file goes to <note>.assets/ under its own name with an embed at the cursor (A)", async ({ page }) => {
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("# Valve list\n\nbody");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Insert image" }).click()]);
    await chooser.setFiles({ name: "diagram.png", mimeType: "image/png", buffer: PNG_BLUE });
    await expect.poll(() => f.has("Valve list.assets/diagram.png"), { timeout: 5000 }).toBe(true);
    expect(await f.base64("Valve list.assets/diagram.png")).toBe(PNG_BLUE.toString("base64"));
    await expect.poll(() => f.text("Valve list.md"), { timeout: 5000 }).toContain("![[Valve list.assets/diagram.png]]");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("tabs", () => {
  test("clicking a note opens it in a tab; clicking it again focuses the same tab (A); state lists the tabs", async ({ page }) => {
    await boot(page);
    await openNote(page, "Tasks");
    await openNote(page, "Marks");
    await expect(tabs(page)).toHaveCount(2);
    let s = await state(page);
    expect(s.tabs.map((t) => [t.path, t.title, t.dirty, t.view])).toEqual([
      ["Tasks.md", "Tasks", false, "live"],
      ["Marks.md", "Marks", false, "live"],
    ]);
    expect(new Set(s.tabs.map((t) => t.id)).size).toBe(2);
    expect(s.activeTab).toBe(s.tabs[1].id);
    await expect(tabs(page).nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(tabs(page).nth(0)).toHaveAttribute("aria-selected", "false");
    await openNote(page, "Tasks");
    await expect(tabs(page)).toHaveCount(2);
    s = await state(page);
    expect(s.activeTab).toBe(s.tabs[0].id);
    await expect(editor(page)).toContainText("first task");
  });

  test("a tab's title is the note's title; the New tab button opens an untitled note (A)", async ({ page }) => {
    await boot(page);
    await openNote(page, "Odd name", "Something else");
    await expect(tabs(page).first()).toContainText("Something else");
    expect((await state(page)).tabs[0].title).toBe("Something else");
    await page.getByRole("button", { name: "New tab" }).click();
    const s = await state(page);
    expect(s.tabs).toHaveLength(2);
    expect(s.tabs[1]).toMatchObject({ path: null, title: "Untitled" });
    expect(s.activeTab).toBe(s.tabs[1].id);
  });

  test("close button and middle click close a tab; the other tabs stay; a neighbour becomes active", async ({ page }) => {
    await boot(page);
    for (const n of ["Tasks", "Marks", "Gallery"]) await openNote(page, n);
    await tabOf(page, "Gallery").getByTestId("tab-close").click();
    await expect(tabs(page)).toHaveCount(2);
    let s = await state(page);
    expect(s.tabs.map((t) => t.title)).toEqual(["Tasks", "Marks"]);
    expect(s.tabs.map((t) => t.id)).toContain(s.activeTab);
    await tabOf(page, "Tasks").click({ button: "middle" });
    await expect(tabs(page)).toHaveCount(1);
    s = await state(page);
    expect(s.tabs.map((t) => t.title)).toEqual(["Marks"]);
    expect(s.activeTab).toBe(s.tabs[0].id);
    await tabOf(page, "Marks").click({ button: "middle" });
    await expect(tabs(page)).toHaveCount(0);
    expect((await state(page)).activeTab).toBeNull();
    await expect(page.getByTestId("empty-view")).toBeVisible();
  });

  test("Ctrl+Shift+T reopens the last closed tabs, newest first", async ({ page }) => {
    await boot(page);
    for (const n of ["Tasks", "Marks", "Gallery"]) await openNote(page, n);
    await page.keyboard.press("Control+e");
    await expect.poll(async () => (await state(page)).tabs[2].view).toBe("source");
    await tabOf(page, "Gallery").getByTestId("tab-close").click();
    await tabOf(page, "Tasks").getByTestId("tab-close").click();
    await expect(tabs(page)).toHaveCount(1);
    await page.keyboard.press("Control+Shift+T");
    await expect(tabs(page)).toHaveCount(2);
    let s = await state(page);
    expect(s.tabs.map((t) => t.path)).toContain("Tasks.md");
    expect(s.tabs.find((t) => t.id === s.activeTab)!.path).toBe("Tasks.md");
    await page.keyboard.press("Control+Shift+T");
    await expect(tabs(page)).toHaveCount(3);
    s = await state(page);
    const g = s.tabs.find((t) => t.path === "Gallery.md")!;
    expect(g).toBeTruthy();
    expect(s.activeTab).toBe(g.id);
    await expect(editor(page)).toBeVisible();
    await page.keyboard.press("Control+Shift+T");
    expect((await state(page)).tabs).toHaveLength(3);
  });

  test("Ctrl+Tab goes to the next tab and wraps; Ctrl+Shift+Tab goes back (A)", async ({ page }) => {
    await boot(page);
    for (const n of ["Tasks", "Marks", "Gallery"]) await openNote(page, n);
    const active = async () => {
      const s = await state(page);
      return s.tabs.find((t) => t.id === s.activeTab)!.title;
    };
    await page.keyboard.press("Control+Tab");
    await expect.poll(active).toBe("Tasks");
    await page.keyboard.press("Control+Tab");
    await expect.poll(active).toBe("Marks");
    await page.keyboard.press("Control+Tab");
    await expect.poll(active).toBe("Gallery");
    await page.keyboard.press("Control+Shift+Tab");
    await expect.poll(active).toBe("Marks");
    await expect(editor(page)).toContainText("last line");
  });

  test("a click on a [[link]] opens the target in a new tab and keeps the current one", async ({ page }) => {
    await boot(page);
    await openNote(page, "Conveyor retrofit");
    await editor(page).getByText("VFD sizing", { exact: true }).click();
    await expect(tabs(page)).toHaveCount(2);
    const s = await state(page);
    expect(s.tabs.map((t) => t.path)).toEqual(["Conveyor retrofit.md", "VFD sizing.md"]);
    expect(s.activeTab).toBe(s.tabs[1].id);
    await expect(editor(page)).toContainText("Two horsepower at 230 V.");
    await tabOf(page, "Conveyor retrofit").click();
    await editor(page).getByText("guide", { exact: true }).click();
    await expect(tabs(page)).toHaveCount(3);
    expect((await state(page)).tabs.at(-1)!.path).toBe("Line 3 guides.md");
  });

  test("Ctrl+click on a link opens a split, or a notice that it is not built yet (A); the note stays open", async ({ page }) => {
    await boot(page);
    await openNote(page, "Conveyor retrofit");
    await editor(page).getByText("VFD sizing", { exact: true }).click({ modifiers: ["Control"] });
    await expect(page.locator('[data-testid^="split"]').first()).toBeVisible();
    expect((await state(page)).tabs.some((t) => t.path === "Conveyor retrofit.md")).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("paste and drop", () => {
  test("paste an image: <note>.assets/paste-YYYY-MM-DD-HHMM.png, the link at the cursor, the image renders", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-13T09:12:30Z"));
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("# Valve list\n\nbefore after");
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
    await paste(page, "image.png", "image/png", PNG_RED);
    await expect.poll(() => f.has("Valve list.assets/paste-2026-12-13-0912.png"), { timeout: 5000 }).toBe(true);
    expect(await f.base64("Valve list.assets/paste-2026-12-13-0912.png")).toBe(PNG_RED.toString("base64"));
    await expect.poll(() => f.text("Valve list.md"), { timeout: 5000 }).toContain("before ![[Valve list.assets/paste-2026-12-13-0912.png]]after");
    expect((await state(page)).tabs[0]).toMatchObject({ path: "Valve list.md", title: "Valve list" });
    await page.keyboard.press("Control+Home");
    const img = editor(page).locator("img");
    await expect(img).toHaveCount(1);
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    expect(await raw(page)).not.toContain("![[");
  });

  test("a second paste in the same minute gets -2; the link goes where the cursor is", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-13T09:12:30Z"));
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("# Valve list\n\nend");
    await paste(page, "image.png", "image/png", PNG_RED);
    await expect.poll(() => f.has("Valve list.assets/paste-2026-12-13-0912.png"), { timeout: 5000 }).toBe(true);
    await paste(page, "image.png", "image/png", PNG_BLUE);
    await expect.poll(() => f.has("Valve list.assets/paste-2026-12-13-0912-2.png"), { timeout: 5000 }).toBe(true);
    expect(await f.base64("Valve list.assets/paste-2026-12-13-0912-2.png")).toBe(PNG_BLUE.toString("base64"));
    await expect.poll(() => f.text("Valve list.md"), { timeout: 5000 }).toContain("end![[Valve list.assets/paste-2026-12-13-0912.png]]![[Valve list.assets/paste-2026-12-13-0912-2.png]]");
  });

  test("paste into a saved note (existing file) works the same", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-13T14:05:00Z"));
    const f = await boot(page);
    await openNote(page, "Tasks");
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.press("End");
    await paste(page, "image.png", "image/png", PNG_RED);
    await expect.poll(() => f.has("Tasks.assets/paste-2026-12-13-1405.png"), { timeout: 5000 }).toBe(true);
    await expect.poll(() => f.text("Tasks.md"), { timeout: 5000 }).toContain("- [ ] third task![[Tasks.assets/paste-2026-12-13-1405.png]]");
  });

  test("dropped files go to <note>.assets/ under their own name, each with an embed (A)", async ({ page }) => {
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("# Valve list\n\nbody");
    await drop(page, [
      { name: "photo.png", type: "image/png", bytes: PNG_BLUE },
      { name: "spec.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF\n") },
    ]);
    await expect.poll(() => f.has("Valve list.assets/photo.png"), { timeout: 5000 }).toBe(true);
    await expect.poll(() => f.has("Valve list.assets/spec.pdf"), { timeout: 5000 }).toBe(true);
    expect(await f.base64("Valve list.assets/photo.png")).toBe(PNG_BLUE.toString("base64"));
    await expect.poll(() => f.text("Valve list.md"), { timeout: 5000 }).toContain("![[Valve list.assets/photo.png]]");
    expect(await f.text("Valve list.md")).toContain("![[Valve list.assets/spec.pdf]]");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("the file name follows the title", () => {
  test("renaming the title later asks whether to rename the file; Rename moves the file and its .assets", async ({ page }) => {
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("# Pump skid notes\n\nbody");
    await paste(page, "image.png", "image/png", PNG_RED);
    await expect.poll(async () => (await f.paths()).filter((p) => p.startsWith("Pump skid notes.assets/")).length, { timeout: 5000 }).toBe(1);
    await expect.poll(async () => (await state(page)).tabs[0].dirty, { timeout: 5000 }).toBe(false);
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("End");
    for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
    const dialog = page.getByRole("dialog", { name: /rename/i });
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect.poll(() => f.text("Pump skid notes.md"), { timeout: 5000 }).toContain("# Pump skid\n");
    await dialog.getByRole("button", { name: "Rename file" }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => f.has("Pump skid.md"), { timeout: 5000 }).toBe(true);
    expect(await f.has("Pump skid notes.md")).toBe(false);
    const paths = await f.paths();
    expect(paths.filter((p) => p.startsWith("Pump skid.assets/"))).toHaveLength(1);
    expect(paths.filter((p) => p.startsWith("Pump skid notes.assets/"))).toHaveLength(0);
    const s = await state(page);
    expect(s.tabs[0]).toMatchObject({ path: "Pump skid.md", title: "Pump skid" });
  });

  test("Keep file name leaves the file where it is", async ({ page }) => {
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("# Pump skid notes\n\nbody");
    await expect.poll(() => f.has("Pump skid notes.md"), { timeout: 5000 }).toBe(true);
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("End");
    for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
    const dialog = page.getByRole("dialog", { name: /rename/i });
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await dialog.getByRole("button", { name: "Keep file name" }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => f.text("Pump skid notes.md"), { timeout: 5000 }).toContain("# Pump skid\n");
    expect(await f.has("Pump skid.md")).toBe(false);
    expect((await state(page)).tabs[0].path).toBe("Pump skid notes.md");
    expect((await f.log()).filter((l) => l.op === "rename")).toHaveLength(0);
  });

  test("editing the body of a note whose file name differs from its title does not ask", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Odd name", "Something else");
    await editor(page).getByText("Body text here", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" more");
    await expect.poll(() => f.text("Odd name.md"), { timeout: 5000 }).toContain("Body text here more");
    await stays(page, async () => (await page.getByRole("dialog").count()) === 0, 1200);
    expect((await f.log()).filter((l) => l.op === "rename")).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("an external change under an open tab", () => {
  const THEIRS = TASKS.replace("- [ ] first task", "- [ ] first task from outside");

  test("a clean tab reloads, with no banner and no write", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Tasks");
    await f.external("Tasks.md", THEIRS);
    await expect.poll(() => raw(page), { timeout: 5000 }).toContain("first task from outside");
    await expect(page.getByTestId("changed-on-disk")).toHaveCount(0);
    expect((await state(page)).tabs[0].dirty).toBe(false);
    await stays(page, async () => (await f.log()).length === 0, 1200);
  });

  test("a background tab that is clean also shows the new text when it is opened", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Tasks");
    await openNote(page, "Marks");
    await f.external("Tasks.md", THEIRS);
    await tabOf(page, "Tasks").click();
    await expect.poll(() => raw(page), { timeout: 5000 }).toContain("first task from outside");
  });

  test("a dirty tab is not overwritten: the banner Changed on disk appears and the file keeps their text", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Tasks");
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" mine");
    await f.external("Tasks.md", THEIRS);
    const banner = page.getByTestId("changed-on-disk");
    await expect(banner).toBeVisible({ timeout: 5000 });
    await expect(banner).toContainText("Changed on disk");
    await expect(banner.getByRole("button", { name: "Keep mine" })).toBeVisible();
    await expect(banner.getByRole("button", { name: "Load theirs" })).toBeVisible();
    await stays(page, async () => (await f.text("Tasks.md")) === THEIRS, 1500);
    expect(await raw(page)).toContain("third task mine");
    expect((await state(page)).tabs[0].dirty).toBe(true);
  });

  test("Keep mine writes my text over theirs on purpose, and the banner goes", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Tasks");
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" mine");
    await f.external("Tasks.md", THEIRS);
    const banner = page.getByTestId("changed-on-disk");
    await expect(banner).toBeVisible({ timeout: 5000 });
    await banner.getByRole("button", { name: "Keep mine" }).click();
    await expect(banner).toBeHidden();
    await expect.poll(() => f.text("Tasks.md"), { timeout: 5000 }).toContain("third task mine");
    expect(await f.text("Tasks.md")).not.toContain("from outside");
    await expect.poll(async () => (await state(page)).tabs[0].dirty).toBe(false);
  });

  test("Load theirs shows their text and drops mine; the file is left as they wrote it", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Tasks");
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" mine");
    await f.external("Tasks.md", THEIRS);
    const banner = page.getByTestId("changed-on-disk");
    await expect(banner).toBeVisible({ timeout: 5000 });
    await banner.getByRole("button", { name: "Load theirs" }).click();
    await expect(banner).toBeHidden();
    await expect.poll(() => raw(page)).toContain("first task from outside");
    expect(await raw(page)).not.toContain("mine");
    expect((await state(page)).tabs[0].dirty).toBe(false);
    await stays(page, async () => (await f.text("Tasks.md")) === THEIRS, 1200);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("hook", () => {
  test("__distill.state() keeps its old fields and adds tabs, activeTab, lastSavedAt", async ({ page }) => {
    await boot(page);
    const s0 = (await state(page)) as State & Record<string, unknown>;
    expect(s0).toMatchObject({ version: 1, platform: "desktop", accent: "#5C7474", tabs: [], activeTab: null, lastSavedAt: null, syncState: "no-host" });
    await openNote(page, "Conveyor retrofit");
    const s1 = await state(page);
    expect(Object.keys(s1.tabs[0]).sort()).toEqual(expect.arrayContaining(["dirty", "id", "path", "title", "view"]));
    expect(typeof s1.tabs[0].id).toBe("string");
    expect(s1.tabs[0].title).toBe("Conveyor retrofit");
  });
});
