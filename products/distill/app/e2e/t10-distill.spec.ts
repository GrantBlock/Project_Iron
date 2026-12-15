// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { installFakeBridge4, fake4 } from "../test/t4-fake-bridge";
import { bodyOf } from "../test/t5-fixtures";
import { installT10, t10, type T10Options } from "../test/t10-fake-bridge";
import {
  ENABLED,
  ENABLED_ID,
  ENABLED_TEXT,
  FRAG_NOTE,
  LABEL_CLAUDE,
  LABEL_CORE,
  LOCAL,
  MANUAL,
  MANUAL_ID,
  PLAN_A,
  PLAN_A_TEXT,
  PLAN_B_TEXT,
  READING,
  READING_TEXT,
  SUGGESTED_FIVE,
  fakeAiText,
  lineOf,
  t10Seed,
  tighten,
  unstamped,
} from "../test/t10-fixtures";
import { body as sectionBody, caretLine, editor, header, link, noteRow, openNote, right, state as baseState } from "../test/t6-ui";

// T10 acceptance (Lydia, before the code): Distill actions, AI through Netting core (or the device's own Claude) and the AI notes, in the browser build
// (`pnpm e2e`), on the T4 fake bridge plus the T10 member (test/t10-fake-bridge.ts). Contract: test/T10-CONTRACT.md. No real AI: the bridge's answers are the fake
// AI's fixed texts; the routing itself is proved in test/t10-ipc.test.ts and in the Electron spec.
test.describe.configure({ timeout: 90_000 });

interface AiState { mode: "core" | "claude" | "none" | "legacy"; busy: boolean; entries: number }
type S = Awaited<ReturnType<typeof baseState>> & { ai: AiState };
const state = (page: Page) => baseState(page) as Promise<S>;
const bar = (page: Page) => page.getByTestId("editor-toolbar");
const btn = (page: Page, name: string) => bar(page).getByRole("button", { name, exact: true });
const dmenu = (page: Page) => page.getByTestId("distill-menu");
const mitem = (page: Page, name: string) => dmenu(page).getByRole("menuitem", { name, exact: true });
const aiBody = (page: Page) => sectionBody(page, "ai-notes");
const entries = (page: Page) => right(page).getByTestId("ai-entry");

async function boot(page: Page, status: T10Options["status"], opts: { seed?: ReturnType<typeof t10Seed> } = {}) {
  await page.addInitScript(installFakeBridge4, opts.seed ?? t10Seed());
  await page.addInitScript(installT10, { status });
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
  await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
  await expect.poll(async () => (await state(page)).ai?.mode).toBe(status === null ? "legacy" : status.host ? "core" : status.claude ? "claude" : "none");
  return { f: fake4(page), a: t10(page) };
}
const text = async (f: ReturnType<typeof fake4>, p: string) => (await f.text(LOCAL.id, p)) ?? "";
const aiNotesOf = (p: string) => p.replace(/\.md$/i, ".assets/ai-notes.md");
async function openMenu(page: Page) {
  await btn(page, "Distill").click();
  await expect(dmenu(page)).toBeVisible();
}
async function runAction(page: Page, name: string) {
  await openMenu(page);
  await mitem(page, name).click();
}
/** Parse the AI notes file the way the contract's format says (enough for the tests: heading, from line, text). */
function parseFile(file: string) {
  return file
    .split(/^<!-- ai-note -->\n/m)
    .filter((c) => c.trim() !== "")
    .map((c) => {
      const m = /^## (.+?) · (Netting core|Claude) · (\d{4}-\d\d-\d\d \d\d:\d\d)\n(?:<!-- ai-from: (".*") -->\n)?\n([\s\S]*?)\n*$/.exec(c.replace(/\n+$/, "\n"));
      if (!m) throw new Error(`not an AI note entry: ${c}`);
      return { label: m[1]!, service: m[2]!, time: m[3]!, from: m[4] === undefined ? undefined : (JSON.parse(m[4]) as string), text: m[5]!.replace(/\n+$/, "") };
    });
}
const calloutOf = (e: { label: string; service: string; time: string; text: string }) => [`> [!ai] ${e.label} · ${e.service} · ${e.time}`, ...e.text.split("\n").map((l) => (l === "" ? ">" : `> ${l}`))].join("\n");
async function selectFirstLine(page: Page) {
  await editor(page).click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Shift+End");
}
/** The saved note keeps its id (a valid ULID, so the save does not re-id it) and gets no `distill-old-id`. */
async function expectIdKept(f: ReturnType<typeof fake4>) {
  const fm = fmOf(await text(f, ENABLED));
  expect(fm).toContain(`id: ${ENABLED_ID}`);
  expect(fm).not.toContain("distill-old-id");
}
const fmOf = (t: string) => /^---\n([\s\S]*?)\n---\n/.exec(t)?.[1] ?? "";

// ---------------------------------------------------------------------------------------------------------------------
test.describe("no host and no Claude (T10-1)", () => {
  test("the AI UI is hidden: no AI group in the Distill menu, the hint instead, no AI notes section; the toolbar buttons Distill and AI stay", async ({ page }) => {
    const { a } = await boot(page, { host: false, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    await expect(btn(page, "Distill")).toBeVisible();
    await expect(btn(page, "AI")).toBeVisible();
    await expect(header(page, "ai-notes")).toHaveCount(0);
    expect(await right(page).getByTestId("section-header").evaluateAll((els) => els.map((e) => e.getAttribute("data-section")))).toEqual(["outline", "backlinks", "tags-properties"]);
    await openMenu(page);
    expect(await dmenu(page).getByRole("menuitem").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim().replace(/\s+/g, " ")))).toEqual(
      expect.arrayContaining([expect.stringMatching(/^Outline/), expect.stringMatching(/^Collect actions/), expect.stringMatching(/^Collect highlights/)]),
    );
    await expect(dmenu(page).getByRole("menuitem")).toHaveCount(3);
    for (const n of ["Summarize", "Extract actions", "Condense Frag session", "Suggest title and tags", "Distill selection"]) await expect(dmenu(page).getByRole("menuitem", { name: n })).toHaveCount(0);
    await expect(dmenu(page).getByTestId("distill-menu-label")).toHaveText(["NO AI · ALWAYS WORKS OFFLINE"]);
    await expect(page.getByTestId("distill-hint")).toHaveText("Turn on an AI service in Settings to Summarize and Extract.");
    await expect(page.getByTestId("distill-service")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dmenu(page)).toHaveCount(0);
    expect(await a.runs()).toEqual([]);
    expect((await state(page)).ai).toEqual({ mode: "none", busy: false, entries: 0 });
  });

  test("an AI notes file already on disk does not bring the section back (the file stays, A)", async ({ page }) => {
    const seed = t10Seed();
    seed.libraries.find((l) => l.id === LOCAL.id)!.files[aiNotesOf(MANUAL)] = "<!-- ai-note -->\n## Summarize · Netting core · 2026-12-10 09:00\n\nOld summary.\n";
    await boot(page, { host: false, claude: false }, { seed });
    await openNote(page, LOCAL.id, MANUAL);
    await expect(header(page, "ai-notes")).toHaveCount(0);
    await expect(page.getByText("Old summary.")).toHaveCount(0);
  });

  test("a bridge with no ai member is the old shell (A): four sections with AI notes, the menu has the no-AI actions and the hint", async ({ page }) => {
    await boot(page, null);
    await openNote(page, LOCAL.id, MANUAL);
    expect(await right(page).getByTestId("section-header").evaluateAll((els) => els.map((e) => e.getAttribute("data-section")))).toEqual(["outline", "backlinks", "tags-properties", "ai-notes"]);
    await openMenu(page);
    await expect(dmenu(page).getByRole("menuitem")).toHaveCount(3);
    await expect(page.getByTestId("distill-hint")).toBeVisible();
    expect((await state(page)).ai.mode).toBe("legacy");
  });

  test("Outline opens the Outline section of the right sidebar", async ({ page }) => {
    await boot(page, { host: false, claude: false });
    await openNote(page, LOCAL.id, ENABLED);
    await header(page, "outline").click();
    await expect(header(page, "outline")).toHaveAttribute("aria-expanded", "false");
    await runAction(page, "Outline");
    await expect(dmenu(page)).toHaveCount(0);
    await expect(header(page, "outline")).toHaveAttribute("aria-expanded", "true");
    await expect(sectionBody(page, "outline")).toBeVisible();
  });

  test("the Distill menu closes with Escape and with a click outside, and keeps the editor's focus", async ({ page }) => {
    await boot(page, { host: false, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    await editor(page).click();
    await openMenu(page);
    await expect(btn(page, "Distill")).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(dmenu(page)).toHaveCount(0);
    await openMenu(page);
    await editor(page).click({ position: { x: 20, y: 20 } });
    await expect(dmenu(page)).toHaveCount(0);
    await expect(btn(page, "Distill")).toHaveAttribute("aria-expanded", "false");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("Collect actions (T10-1): a new note with every open task and a link back to its line", () => {
  const dialog = (page: Page) => page.getByTestId("collect-dialog");
  async function collect(page: Page, scope: "note" | "folder" | "tag", target?: string) {
    await runAction(page, "Collect actions");
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toHaveAttribute("role", "dialog");
    await dialog(page).getByTestId("collect-scope").selectOption(scope);
    if (target !== undefined) await dialog(page).getByTestId("collect-target").selectOption(target);
    await dialog(page).getByTestId("collect-run").click();
    await expect(dialog(page)).toHaveCount(0);
  }
  const itemsOf = (src: string, name: string) => [...src.matchAll(/^[ \t]*[-*+] \[ \] (.+)$/gm)].map((m) => `- [ ] ${m[1]} — [[${name}#L${lineOf(src, m[0])}]]`);

  test("this note: Tasks/Actions from Plan A.md beside the source, the body is the contract's list, opened in a tab, not dirty; nothing is sent to any AI", async ({ page }) => {
    const { f, a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, PLAN_A);
    await collect(page, "note");
    const path = "Tasks/Actions from Plan A.md";
    await expect.poll(() => f.has(LOCAL.id, path)).toBe(true);
    const made = await text(f, path);
    expect(made).toMatch(/^---\nid: [0-9A-Z]{26}\ncreated: .+\nupdated: .+\n---\n/);
    expect(bodyOf(made)).toBe(`# Actions from Plan A\n\n${itemsOf(PLAN_A_TEXT, "Plan A").join("\n")}\n`);
    const s = await state(page);
    expect(s.tabs.find((t) => t.id === s.activeTab)).toMatchObject({ path, dirty: false });
    expect(await text(f, PLAN_A)).toBe(PLAN_A_TEXT); // the source is not touched
    expect(await a.runs()).toEqual([]);
  });

  test("a second collect of the same note gets ' 2'", async ({ page }) => {
    const { f } = await boot(page, { host: false, claude: false });
    await openNote(page, LOCAL.id, PLAN_A);
    await collect(page, "note");
    await expect.poll(() => f.has(LOCAL.id, "Tasks/Actions from Plan A.md")).toBe(true);
    await openNote(page, LOCAL.id, PLAN_A);
    await collect(page, "note");
    await expect.poll(() => f.has(LOCAL.id, "Tasks/Actions from Plan A 2.md")).toBe(true);
  });

  test("a link in the new note opens the source note with the caret on the task's line", async ({ page }) => {
    await boot(page, { host: false, claude: false });
    await openNote(page, LOCAL.id, PLAN_A);
    await collect(page, "note");
    await expect(link(page, /Plan A/).first()).toBeVisible();
    await link(page, /Plan A/).nth(1).click(); // the second task: "Call the shop #urgent"
    await expect.poll(async () => {
      const s = await state(page);
      return s.tabs.find((t) => t.id === s.activeTab)?.path;
    }).toBe(PLAN_A);
    await expect.poll(() => caretLine(page)).toContain("Call the shop");
  });

  test("scope folder: every open task under Tasks (both notes, path order, line order), in a note in that folder named after the folder", async ({ page }) => {
    const { f } = await boot(page, { host: false, claude: false });
    await openNote(page, LOCAL.id, PLAN_A);
    await collect(page, "folder", "Tasks");
    const path = "Tasks/Actions from Tasks.md";
    await expect.poll(() => f.has(LOCAL.id, path)).toBe(true);
    expect(bodyOf(await text(f, path))).toBe(`# Actions from Tasks\n\n${[...itemsOf(PLAN_A_TEXT, "Plan A"), ...itemsOf(PLAN_B_TEXT, "Plan B")].join("\n")}\n`);
  });

  test("scope tag: every open task of the notes that carry the tag, in the library root, named 'Actions from tag shutdown'", async ({ page }) => {
    const { f } = await boot(page, { host: false, claude: false });
    await openNote(page, LOCAL.id, PLAN_A);
    await expect.poll(async () => (await state(page)).index.tags.shutdown).toBe(1);
    await runAction(page, "Collect actions");
    await dialog(page).getByTestId("collect-scope").selectOption("tag");
    expect(await dialog(page).getByTestId("collect-target").locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))).toEqual(expect.arrayContaining(["shutdown", "conveyor"]));
    await dialog(page).getByTestId("collect-target").selectOption("shutdown");
    await dialog(page).getByTestId("collect-run").click();
    const path = "Actions from tag shutdown.md";
    await expect.poll(() => f.has(LOCAL.id, path)).toBe(true);
    expect(bodyOf(await text(f, path))).toBe(`# Actions from tag shutdown\n\n${itemsOf(PLAN_B_TEXT, "Plan B").join("\n")}\n`);
  });

  test("Cancel and Escape create nothing", async ({ page }) => {
    const { f } = await boot(page, { host: false, claude: false });
    await openNote(page, LOCAL.id, PLAN_A);
    await f.clearOps();
    await runAction(page, "Collect actions");
    await dialog(page).getByTestId("collect-cancel").click();
    await expect(dialog(page)).toHaveCount(0);
    await runAction(page, "Collect actions");
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await page.waitForTimeout(500);
    expect((await f.ops()).filter((o) => o.op === "create" || o.op === "write")).toEqual([]);
  });

  test("a note with no open task makes a note that says so", async ({ page }) => {
    const { f } = await boot(page, { host: false, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    await collect(page, "note");
    await expect.poll(() => f.has(LOCAL.id, "Actions from Line 3 guides.md")).toBe(true);
    expect(bodyOf(await text(f, "Actions from Line 3 guides.md"))).toBe("# Actions from Line 3 guides\n\nNo open tasks.\n");
  });
});

test.describe("Collect highlights (T10-1)", () => {
  test("==marks== and > quotes into Notes/Highlights from Reading.md with a link back to each line; callouts are not quotes; the link opens the line", async ({ page }) => {
    const { f, a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, READING);
    await runAction(page, "Collect highlights");
    const path = "Notes/Highlights from Reading.md";
    await expect.poll(() => f.has(LOCAL.id, path)).toBe(true);
    expect(bodyOf(await text(f, path))).toBe(
      `# Highlights from Reading\n\n- ==guide steps in 3/8 in== — [[Reading#L${lineOf(READING_TEXT, "==guide")}]]\n- > Speed is not the cause. — [[Reading#L${lineOf(READING_TEXT, "> Speed")}]]\n`,
    );
    expect(await text(f, READING)).toBe(READING_TEXT);
    const s = await state(page);
    expect(s.tabs.find((t) => t.id === s.activeTab)).toMatchObject({ path, dirty: false });
    await link(page, /Reading/).nth(1).click();
    await expect.poll(async () => {
      const t = await state(page);
      return t.tabs.find((x) => x.id === t.activeTab)?.path;
    }).toBe(READING);
    await expect.poll(() => caretLine(page)).toContain("Speed is not the cause");
    expect(await a.runs()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("AI through Netting core: manual note (T10-3)", () => {
  test("the menu offers the five actions after the no-AI ones, names the service before any send, and an idle app sends nothing", async ({ page }) => {
    const { a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    await openMenu(page);
    expect(await dmenu(page).getByRole("menuitem").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim().replace(/\s+/g, " ").replace(/ (headings|→ new page|==text==, quotes|note|select text first)$/, "")))).toEqual([
      "Outline",
      "Collect actions",
      "Collect highlights",
      "Summarize",
      "Extract actions",
      "Condense Frag session",
      "Suggest title and tags",
      "Distill selection",
    ]);
    await expect(dmenu(page).getByTestId("distill-menu-label")).toHaveText(["NO AI · ALWAYS WORKS OFFLINE", "AI · THROUGH NETTING CORE"]);
    await expect(page.getByTestId("distill-service")).toContainText(`Sends to ${LABEL_CORE}`);
    await expect(page.getByTestId("distill-service")).toContainText(/Output goes to AI notes/);
    await expect(page.getByTestId("distill-hint")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1500);
    expect(await a.runs()).toEqual([]);
  });

  test("Summarize: one request { action, noteId, input } with the note's text after the front matter; the note file is byte-identical; the entry is in .assets/ai-notes.md", async ({ page }) => {
    const { f, a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    const before = await text(f, MANUAL);
    await runAction(page, "Summarize");
    await expect(entries(page)).toHaveCount(1);
    const runs = await a.runs();
    expect(runs.map((r) => [r.service, r.args])).toEqual([["core", { action: "summarize", noteId: MANUAL_ID, input: bodyOf(before) }]]);
    expect(Object.keys(runs[0]!.args as object).sort()).toEqual(["action", "input", "noteId"]);
    expect(await text(f, MANUAL)).toBe(before);
    expect((await state(page)).tabs.find((t) => t.path === MANUAL)!.dirty).toBe(false);
    const file = await text(f, aiNotesOf(MANUAL));
    const [e] = parseFile(file);
    expect(e).toMatchObject({ label: "Summarize", service: "Netting core", text: fakeAiText({ action: "summarize", noteId: MANUAL_ID, input: bodyOf(before) }) });
    expect(e!.time).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d$/);
    // The section opened itself and shows the entry with its parts.
    await expect(header(page, "ai-notes")).toHaveAttribute("aria-expanded", "true");
    await expect(entries(page).first()).toHaveAttribute("data-action", "summarize");
    await expect(entries(page).first()).toHaveAttribute("data-service", "core");
    await expect(entries(page).first().getByTestId("ai-entry-action")).toHaveText("Summarize");
    await expect(entries(page).first().getByTestId("ai-entry-meta")).toHaveText(`${LABEL_CORE} · ${e!.time}`);
    await expect(entries(page).first().getByTestId("ai-entry-text")).toHaveText(e!.text);
    await expect(page.getByTestId("editor-notice")).toContainText(/AI notes/);
    await expect(page.getByTestId("editor-notice")).toContainText(/body unchanged/i);
    await expect(aiBody(page).getByTestId("ai-manual-note")).toContainText(/^Manual note\./);
    expect((await state(page)).ai).toEqual({ mode: "core", busy: false, entries: 1 });
  });

  test("[T10-6] every write an AI action makes is the AI notes file with origin 'ai', and nothing else is written", async ({ page }) => {
    const { f, a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    await f.clearOps();
    for (const name of ["Summarize", "Extract actions", "Suggest title and tags"]) {
      await runAction(page, name);
      await expect.poll(async () => (await a.runs()).length).toBeGreaterThan(0);
    }
    await expect(entries(page)).toHaveCount(3);
    const writes = (await f.ops()).filter((o) => ["create", "write", "rename", "move", "delete", "transfer"].includes(o.op));
    expect(new Set(writes.map((o) => o.path))).toEqual(new Set([aiNotesOf(MANUAL)]));
    const calls = await a.storeCalls();
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const c of calls) expect(c).toMatchObject({ path: aiNotesOf(MANUAL), opts: expect.objectContaining({ origin: "ai" }) });
    expect(calls.filter((c) => c.path === MANUAL)).toEqual([]);
  });

  test("all five actions leave the manual note byte-identical and add entries newest first; Distill selection shows a diff and sends the selection", async ({ page }) => {
    const { f, a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, FRAG_NOTE);
    const before = await text(f, FRAG_NOTE);
    for (const name of ["Summarize", "Extract actions", "Condense Frag session", "Suggest title and tags"]) {
      await runAction(page, name);
      await expect.poll(async () => (await a.runs()).length).toBeGreaterThan(0);
      await expect(page.getByTestId("ai-busy")).toHaveCount(0);
    }
    await selectFirstLine(page);
    await runAction(page, "Distill selection");
    await expect(entries(page)).toHaveCount(5);
    expect(await entries(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-action")))).toEqual(["distill-selection", "suggest", "condense-frag", "extract-actions", "summarize"]);
    expect(await text(f, FRAG_NOTE)).toBe(before);
    expect((await state(page)).tabs.find((t) => t.path === FRAG_NOTE)!.dirty).toBe(false);
    const runs = await a.runs();
    expect(runs.map((r) => (r.args as { action: string }).action)).toEqual(["summarize", "extract-actions", "condense-frag", "suggest", "distill-selection"]);
    for (const r of runs.slice(0, 4)) expect(Object.keys(r.args as object)).not.toContain("selection"); // only the actions that take a selection send one
    const sel = (runs[4]!.args as { selection: string }).selection;
    expect(sel.length).toBeGreaterThan(0);
    expect(before).toContain(sel);
    expect((runs[4]!.args as { input: string }).input).toBe(bodyOf(before));
    const diff = entries(page).first().getByTestId("ai-diff");
    await expect(diff).toBeVisible();
    await expect(diff.getByTestId("ai-diff-old")).toHaveText(sel);
    await expect(diff.getByTestId("ai-diff-new")).toHaveText(tighten(sel));
    await expect(entries(page).first().getByTestId("ai-entry-text")).toHaveCount(0);
    const parsed = parseFile(await text(f, aiNotesOf(FRAG_NOTE)));
    expect(parsed[0]).toMatchObject({ label: "Distill selection", from: sel, text: tighten(sel) });
  });

  test("Suggest title and tags: Title and at most five tags, the tags in use in the library first", async ({ page }) => {
    const { f } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    await expect.poll(async () => (await state(page)).index.tags.conveyor).toBeGreaterThan(0);
    await runAction(page, "Suggest title and tags");
    await expect(entries(page)).toHaveCount(1);
    await expect(entries(page).first().getByTestId("ai-entry-text")).toHaveText(`Title: FAKE-AI title for ${MANUAL_ID}\nTags: ${SUGGESTED_FIVE.map((t) => `#${t}`).join(" ")}`);
    expect(parseFile(await text(f, aiNotesOf(MANUAL)))[0]!.text).toBe(`Title: FAKE-AI title for ${MANUAL_ID}\nTags: ${SUGGESTED_FIVE.map((t) => `#${t}`).join(" ")}`);
  });

  test("Distill selection with nothing selected, and Condense Frag session on a note that is not from Frag, are disabled with a reason and send nothing", async ({ page }) => {
    const { a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    await openMenu(page);
    await expect(mitem(page, "Distill selection")).toHaveAttribute("aria-disabled", "true");
    await expect(mitem(page, "Distill selection")).toHaveAttribute("title", /select/i);
    await expect(mitem(page, "Condense Frag session")).toHaveAttribute("aria-disabled", "true");
    await expect(mitem(page, "Condense Frag session")).toHaveAttribute("title", /frag/i);
    await mitem(page, "Distill selection").click({ force: true });
    await mitem(page, "Condense Frag session").click({ force: true }).catch(() => undefined);
    await page.waitForTimeout(500);
    expect(await a.runs()).toEqual([]);
    for (const n of ["Summarize", "Extract actions", "Suggest title and tags"]) await expect(mitem(page, n)).not.toHaveAttribute("aria-disabled", "true");
  });

  test("one request at a time per note: while one runs the busy line shows, every AI item is disabled, a second click sends nothing", async ({ page }) => {
    const { a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    await a.hold();
    await runAction(page, "Summarize");
    await expect(aiBody(page).getByTestId("ai-busy")).toBeVisible();
    await expect.poll(async () => (await state(page)).ai.busy).toBe(true);
    await openMenu(page);
    for (const n of ["Summarize", "Extract actions", "Suggest title and tags"]) {
      await expect(mitem(page, n)).toHaveAttribute("aria-disabled", "true");
      await expect(mitem(page, n)).toHaveAttribute("title", /one request|working/i);
    }
    await mitem(page, "Extract actions").click({ force: true });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    expect((await a.runs()).length).toBe(1);
    await a.release();
    await expect(entries(page)).toHaveCount(1);
    await expect(page.getByTestId("ai-busy")).toHaveCount(0);
    await expect.poll(async () => (await state(page)).ai.busy).toBe(false);
    await runAction(page, "Extract actions"); // free again
    await expect(entries(page)).toHaveCount(2);
  });

  test("a failed request: ai-error in the section, no entry, no file, the note untouched; the next try works", async ({ page }) => {
    const { f, a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    const before = await text(f, MANUAL);
    await a.failNext("unavailable: the Netting core did not answer");
    await runAction(page, "Summarize");
    await expect(page.getByTestId("ai-error")).toBeVisible();
    await expect(page.getByTestId("ai-error")).toHaveAttribute("role", "alert");
    await expect(page.getByTestId("ai-error")).toContainText(/unavailable/i);
    await expect(entries(page)).toHaveCount(0);
    expect(await f.has(LOCAL.id, aiNotesOf(MANUAL))).toBe(false);
    expect(await text(f, MANUAL)).toBe(before);
    await runAction(page, "Summarize");
    await expect(entries(page)).toHaveCount(1);
    await expect(page.getByTestId("ai-error")).toHaveCount(0);
  });

  test("Copy puts the entry's text on the clipboard; Delete removes that entry only and leaves the others byte for byte; deleting the last leaves an empty file", async ({ page }) => {
    const { f, a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    const noteBefore = await text(f, MANUAL);
    await runAction(page, "Summarize");
    await expect(entries(page)).toHaveCount(1);
    await runAction(page, "Extract actions");
    await expect(entries(page)).toHaveCount(2);
    const file2 = await text(f, aiNotesOf(MANUAL));
    const [newest, oldest] = parseFile(file2);
    await entries(page).first().getByTestId("ai-copy").click();
    await expect.poll(async () => (await a.clipboard()).at(-1)).toBe(newest!.text);
    await entries(page).first().getByTestId("ai-delete").click();
    await expect(entries(page)).toHaveCount(1);
    const file1 = await text(f, aiNotesOf(MANUAL));
    expect(file2.endsWith(file1)).toBe(true); // the older entry is what is left, byte for byte
    expect(parseFile(file1)).toEqual([oldest]);
    await entries(page).first().getByTestId("ai-delete").click();
    await expect(entries(page)).toHaveCount(0);
    await expect.poll(async () => await f.has(LOCAL.id, aiNotesOf(MANUAL))).toBe(true);
    expect(await text(f, aiNotesOf(MANUAL))).toBe("");
    await expect(aiBody(page).getByTestId("ai-notes-empty")).toContainText(/No AI notes yet/);
    for (const c of (await a.storeCalls()).filter((x) => x.path === aiNotesOf(MANUAL))) expect(c.opts).toMatchObject({ origin: "ai" });
    expect(await text(f, MANUAL)).toBe(noteBefore);
  });

  test("Insert into note is disabled in a manual note, with its reason; an entry already in the file is shown newest first", async ({ page }) => {
    const seed = t10Seed();
    seed.libraries.find((l) => l.id === LOCAL.id)!.files[aiNotesOf(MANUAL)] =
      "<!-- ai-note -->\n## Extract actions · Claude · 2026-12-11 10:00\n\n- [ ] Newer\n\n<!-- ai-note -->\n## Summarize · Netting core · 2026-12-10 09:00\n\nOlder summary.\n";
    const { f } = await boot(page, { host: true, claude: false }, { seed });
    await openNote(page, LOCAL.id, MANUAL);
    await header(page, "ai-notes").click();
    await expect(entries(page)).toHaveCount(2);
    expect(await entries(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-action")))).toEqual(["extract-actions", "summarize"]);
    await expect(entries(page).first().getByTestId("ai-entry-meta")).toHaveText(`${LABEL_CLAUDE} · 2026-12-11 10:00`);
    for (let i = 0; i < 2; i++) {
      await expect(entries(page).nth(i).getByTestId("ai-insert")).toBeDisabled();
      await expect(entries(page).nth(i).getByTestId("ai-insert")).toHaveAttribute("title", /AI-enabled|AI off/i);
    }
    await entries(page).first().getByTestId("ai-insert").click({ force: true }).catch(() => undefined);
    await page.waitForTimeout(500);
    expect((await f.ops()).filter((o) => o.path === MANUAL)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("AI-enabled note (T10-4)", () => {
  test("the AI button shows the note's state; a click switches `ai:` and keeps every other front matter line and the body", async ({ page }) => {
    const { f } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, ENABLED);
    await expect(btn(page, "AI")).toHaveAttribute("aria-pressed", "true");
    await btn(page, "AI").click();
    await expect(btn(page, "AI")).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => fmOf(await text(f, ENABLED))).toContain("ai: manual");
    const now = await text(f, ENABLED);
    expect(bodyOf(now)).toBe(bodyOf(ENABLED_TEXT));
    for (const keep of [`id: ${ENABLED_ID}`, "tags: [conveyor, line3]"]) expect(fmOf(now)).toContain(keep);
    expect(fmOf(now)).not.toContain("ai: enabled");
    await btn(page, "AI").click();
    await expect(btn(page, "AI")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => fmOf(await text(f, ENABLED))).toContain("ai: enabled");
    await openNote(page, LOCAL.id, MANUAL);
    await expect(btn(page, "AI")).toHaveAttribute("aria-pressed", "false");
    await btn(page, "AI").click();
    await expect.poll(async () => fmOf(await text(f, MANUAL))).toContain("ai: enabled");
    expect(bodyOf(await text(f, MANUAL))).toBe(bodyOf("# Line 3 guides\n\nGuide spacing is 11-1/4 inch at the infeed.\n"));
  });

  test("an action adds the entry and leaves the file byte-identical; nothing enters the body until Insert into note is clicked; then a marked > [!ai] callout lands at the cursor", async ({ page }) => {
    const { f, a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, ENABLED);
    await expect(aiBody(page)).toBeHidden(); // collapsed until the first run
    await runAction(page, "Summarize");
    await expect(entries(page)).toHaveCount(1);
    await expect(aiBody(page).getByTestId("ai-manual-note")).toHaveCount(0);
    await page.waitForTimeout(1200);
    expect(await text(f, ENABLED)).toBe(ENABLED_TEXT);
    expect((await a.runs())[0]!.args).toEqual({ action: "summarize", noteId: ENABLED_ID, input: bodyOf(ENABLED_TEXT) });
    const [e] = parseFile(await text(f, aiNotesOf(ENABLED)));
    expect(e!.text).toBe(fakeAiText({ action: "summarize", noteId: ENABLED_ID, input: bodyOf(ENABLED_TEXT) }));
    // The cursor goes to the empty last line, then the click.
    await editor(page).click();
    await page.keyboard.press("Control+End");
    const insert = entries(page).first().getByTestId("ai-insert");
    await expect(insert).toBeEnabled();
    await insert.click();
    await expect(editor(page)).toBeFocused();
    await expect.poll(async () => unstamped(await text(f, ENABLED)), { timeout: 5000 }).toBe(`${unstamped(ENABLED_TEXT)}${calloutOf(e!)}\n`);
    await expectIdKept(f);
    expect((await state(page)).ai.entries).toBe(1); // inserting adds no entry
    expect(parseFile(await text(f, aiNotesOf(ENABLED)))).toHaveLength(1);
  });

  test("Distill selection inserts the rewrite only, in a callout titled with the action, service and time", async ({ page }) => {
    const { f, a } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, ENABLED);
    await selectFirstLine(page);
    await runAction(page, "Distill selection");
    await expect(entries(page)).toHaveCount(1);
    const sel = ((await a.runs())[0]!.args as { selection: string }).selection;
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await entries(page).first().getByTestId("ai-insert").click();
    const [e] = parseFile(await text(f, aiNotesOf(ENABLED)));
    expect(e!.text).toBe(tighten(sel));
    await expect.poll(async () => unstamped(await text(f, ENABLED)), { timeout: 5000 }).toBe(`${unstamped(ENABLED_TEXT)}${calloutOf(e!)}\n`);
    await expectIdKept(f);
    // The selection itself (the unrewritten line, quoted) is not inserted anywhere: only the rewrite, inside the one callout compared above.
    expect(await text(f, ENABLED)).not.toContain(`> ${sel}\n`);
  });

  test("a callout goes on a line of its own: with the cursor in the middle of a line it starts on the next line", async ({ page }) => {
    const { f } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, ENABLED);
    await runAction(page, "Extract actions");
    await expect(entries(page)).toHaveCount(1);
    const [e] = parseFile(await text(f, aiNotesOf(ENABLED)));
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("tail");
    await entries(page).first().getByTestId("ai-insert").click();
    await expect.poll(async () => unstamped(await text(f, ENABLED)), { timeout: 5000 }).toBe(`${unstamped(ENABLED_TEXT)}tail\n${calloutOf(e!)}\n`);
    await expectIdKept(f);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("direct Claude with no host (T10-2)", () => {
  test("the menu says Claude, a run goes to Claude only, the entry says Claude", async ({ page }) => {
    const { f, a } = await boot(page, { host: false, claude: true });
    await openNote(page, LOCAL.id, MANUAL);
    await openMenu(page);
    await expect(dmenu(page).getByTestId("distill-menu-label")).toHaveText(["NO AI · ALWAYS WORKS OFFLINE", "AI · THROUGH CLAUDE"]);
    await expect(page.getByTestId("distill-service")).toContainText(`Sends to ${LABEL_CLAUDE}`);
    await mitem(page, "Summarize").click();
    await expect(entries(page)).toHaveCount(1);
    expect((await a.runs()).map((r) => r.service)).toEqual(["claude"]);
    await expect(entries(page).first()).toHaveAttribute("data-service", "claude");
    await expect(entries(page).first().getByTestId("ai-entry-meta")).toContainText(LABEL_CLAUDE);
    expect(parseFile(await text(f, aiNotesOf(MANUAL)))[0]!.service).toBe("Claude");
    expect((await state(page)).ai.mode).toBe("claude");
  });

  test("the page follows the services within 6 s: host back -> core and its label; both gone -> the AI group and the AI notes section go, the no-AI actions stay", async ({ page }) => {
    const { a } = await boot(page, { host: false, claude: true });
    await openNote(page, LOCAL.id, MANUAL);
    await a.setStatus({ host: true, claude: true });
    await expect.poll(async () => (await state(page)).ai.mode, { timeout: 6000 }).toBe("core");
    await openMenu(page);
    await expect(page.getByTestId("distill-service")).toContainText(LABEL_CORE);
    await page.keyboard.press("Escape");
    await a.setStatus({ host: false, claude: false });
    await expect.poll(async () => (await state(page)).ai.mode, { timeout: 6000 }).toBe("none");
    await expect(header(page, "ai-notes")).toHaveCount(0);
    await openMenu(page);
    await expect(dmenu(page).getByRole("menuitem")).toHaveCount(3);
    await expect(page.getByTestId("distill-hint")).toBeVisible();
    await page.keyboard.press("Escape");
    await a.setStatus({ host: true, claude: false });
    await expect.poll(async () => (await state(page)).ai.mode, { timeout: 6000 }).toBe("core");
    await expect(header(page, "ai-notes")).toHaveCount(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("nothing is sent without a user action (T10-5)", () => {
  test("open notes, type, wait for the autosave, switch tabs, open the menu and the panel: no AI request, in core mode and in Claude mode", async ({ page }) => {
    for (const status of [{ host: true, claude: true }, { host: false, claude: true }]) {
      const { f, a } = await boot(page, status);
      await openNote(page, LOCAL.id, MANUAL);
      await editor(page).click();
      await page.keyboard.press("Control+End");
      await page.keyboard.type("An edit. ");
      await expect.poll(async () => (await text(f, MANUAL)).includes("An edit."), { timeout: 5000 }).toBe(true);
      await openNote(page, LOCAL.id, ENABLED);
      await header(page, "ai-notes").click();
      await openMenu(page);
      await page.keyboard.press("Escape");
      await btn(page, "AI").click();
      await page.waitForTimeout(2500);
      expect(await a.runs()).toEqual([]);
      expect((await a.calls()).every((c) => c.api === "status")).toBe(true);
      await page.reload();
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Review r1 should-fix 5: the AI notes list follows the file when it changes under the page (a sync, another program).
// ---------------------------------------------------------------------------------------------------------------------
test.describe("the AI notes list follows ai-notes.md on disk (review r1 should-fix 5)", () => {
  const entry = (label: string, service: string, time: string, body: string) => `<!-- ai-note -->\n## ${label} · ${service} · ${time}\n\n${body}\n`;
  const OLD = entry("Summarize", "Netting core", "2026-12-10 09:00", "Older summary.");
  const NEW = entry("Extract actions", "Claude", "2026-12-11 10:00", "- [ ] From another PC");

  test("a change through the watcher adds the entry to the open list, with no tab switch, no request and no write by the page", async ({ page }) => {
    const seed = t10Seed();
    seed.libraries.find((l) => l.id === LOCAL.id)!.files[aiNotesOf(MANUAL)] = OLD;
    const { f, a } = await boot(page, { host: true, claude: false }, { seed });
    await openNote(page, LOCAL.id, MANUAL);
    await header(page, "ai-notes").click();
    await expect(entries(page)).toHaveCount(1);
    await f.clearOps();
    await f.external(LOCAL.id, aiNotesOf(MANUAL), NEW + "\n" + OLD);
    await expect(entries(page)).toHaveCount(2, { timeout: 5000 });
    expect(await entries(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-action")))).toEqual(["extract-actions", "summarize"]);
    await expect(entries(page).first().getByTestId("ai-entry-text")).toHaveText("- [ ] From another PC");
    await expect(entries(page).first().getByTestId("ai-entry-meta")).toHaveText(`${LABEL_CLAUDE} · 2026-12-11 10:00`);
    expect((await state(page)).ai.entries).toBe(2);
    expect(await a.runs()).toEqual([]);
    expect((await f.ops()).filter((o) => ["create", "write", "delete"].includes(o.op))).toEqual([]);
  });

  test("the file created by another program shows up in an empty list; deleting it empties the list again", async ({ page }) => {
    const { f } = await boot(page, { host: true, claude: false });
    await openNote(page, LOCAL.id, MANUAL);
    await header(page, "ai-notes").click();
    await expect(aiBody(page).getByTestId("ai-notes-empty")).toBeVisible();
    await f.external(LOCAL.id, aiNotesOf(MANUAL), NEW);
    await expect(entries(page)).toHaveCount(1, { timeout: 5000 });
    await expect(aiBody(page).getByTestId("ai-notes-empty")).toHaveCount(0);
    await f.externalDelete(LOCAL.id, aiNotesOf(MANUAL));
    await expect(entries(page)).toHaveCount(0, { timeout: 5000 });
    await expect(aiBody(page).getByTestId("ai-notes-empty")).toBeVisible();
  });

  test("the AI notes file of another note changing does not touch this note's list", async ({ page }) => {
    const seed = t10Seed();
    seed.libraries.find((l) => l.id === LOCAL.id)!.files[aiNotesOf(MANUAL)] = OLD;
    const { f } = await boot(page, { host: true, claude: false }, { seed });
    await openNote(page, LOCAL.id, MANUAL);
    await header(page, "ai-notes").click();
    await expect(entries(page)).toHaveCount(1);
    await f.external(LOCAL.id, aiNotesOf(ENABLED), NEW);
    await page.waitForTimeout(800);
    await expect(entries(page)).toHaveCount(1);
    await expect(entries(page).first()).toHaveAttribute("data-action", "summarize");
    await openNote(page, LOCAL.id, ENABLED);
    await expect(entries(page)).toHaveCount(1);
    await expect(entries(page).first()).toHaveAttribute("data-action", "extract-actions");
  });
});
