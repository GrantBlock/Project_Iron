import { expect, test, type Page } from "@playwright/test";

// T6 acceptance (Lydia, written before the app): Claude Code hand-off in the browser build (`pnpm e2e`), desktop
// 1440 × 900 and phone 390 × 844 (success criterion 7: a summary is requested and saved in 2 actions; D22, D27,
// improvement 12). The browser build has no host and no clipboard capture; as in T4/T5 the host is simulated and
// captures, hook summaries and inbox files are injected through the dev-only door `window.__shatterFake` (only with
// ?fake). Everything else is the visible UI.
//
// What the app must provide (all (A) where it is a name or place the ticket leaves open):
//   - A session tab (view "session") holds a region (role region) named exactly "Summary" with:
//       * textbox "Summary request": the wording Grant pastes into the Claude session. Value = Settings "Summary request
//         wording" when set; else a non-empty draft text, and the region then shows the visible text
//         "Draft (not yet approved by Grant)" (it disappears once Grant's wording is set).
//       * button "Copy request": puts the field's text on the system clipboard.
//       * textbox "Pasted reply": text pasted by hand (optional path); empty at start.
//       * button "Save summary": disabled while there is neither a captured reply nor pasted text; a captured reply is
//         the newest Markdown clip of origin claude-app or claude-code among this PC's Copies of the session. One click
//         saves it (captured wins over an empty box; pasted text wins over nothing) to the host as a summary with
//         source "pasted" (T6 host contract, summaries.test.ts), then the pasted box is empty.
//       * list (role list) named "Summaries": the session's summaries, oldest first; each listitem shows the file name
//         (`<YYYY-MM-DD>-<n>`, local date), a source label ("Pasted", "Hook" or "Grant") and a button "View"; View shows
//         the Markdown read-only in an element with role "article" named "Summary text" (a read-only render, A).
//   - Button "Disconnect" in the session (A: the session bar T7/T8 will hold it; until then it is in this region). It
//     opens a dialog (role dialog) named "End session" with buttons "Request summary" and "Not now". Request summary
//     copies the summary request to the clipboard and closes the dialog; Not now closes it and copies nothing.
//   - Settings: in the same card and under the same single Save button as Clip count (T5), two more fields (Grant's
//     inputs are Settings fields, decision 2026-12-11): textarea "Claude Code project folders" (one folder per line,
//     empty at start, placeholder in [brackets] while unknown) and textbox "Summary request wording" (empty at start,
//     placeholder "[Summary request wording]"). Saved into localStorage "shatter.settings" as claudeCodeFolders
//     (string[], trimmed, empty lines dropped) and summaryRequest (string, trimmed).
//   - window.__shatter.state() adds (reference/HOOK.md, T6):
//       summaries: { id, source, savedTo }[]       the active session's summaries, oldest first; [] without a session
//       inbox: { unsorted: { name, kind, session }[] }   files in the inbox's unsorted/ folder (R10b); [] at start
//   - window.__shatterFake adds (dev, ?fake):
//       summaryAdded(summary: Summary, body: string)   as the host's `summary-added` event (a hook summary arrives)
//       inboxUnsorted(items: { name: string; kind: "summary" | "clip"; session: string | null }[])   the router's list

type Sum = { id: string; source: string; savedTo: string };
type St = {
  activeSession: string | null;
  sessions: { id: string; name: string }[];
  summaries: Sum[];
  inbox: { unsorted: { name: string; kind: string; session: string | null }[] };
};
type Fake = Record<"copy" | "summaryAdded" | "inboxUnsorted", (...a: unknown[]) => void>;
type Hooked = { __shatter?: { state?: () => St }; __shatterFake?: Partial<Fake> };

async function open(page: Page, url = "/?fake") {
  await page.goto(url);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
  await page.waitForFunction(() => {
    const f = (window as unknown as Hooked).__shatterFake;
    return typeof f?.copy === "function" && typeof f?.summaryAdded === "function" && typeof f?.inboxUnsorted === "function";
  });
}
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__shatter!.state!());
const fake = (page: Page, k: keyof Fake, ...args: unknown[]) =>
  page.evaluate(([key, a]) => (window as unknown as { __shatterFake: Record<string, (...x: unknown[]) => void> }).__shatterFake[key as string](...(a as unknown[])), [k, args] as const);
const sessionsAside = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const summary = (page: Page) => page.getByRole("region", { name: "Summary", exact: true });
const summaries = (page: Page) => summary(page).getByRole("list", { name: "Summaries", exact: true });
const readClipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

async function newSession(page: Page) {
  const before = (await state(page)).sessions.map((s) => s.id);
  if (!(await sessionsAside(page).isVisible())) await page.getByRole("button", { name: "Show or hide left panel" }).click();
  await sessionsAside(page).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(before.length + 1);
  return (await state(page)).sessions.find((s) => !before.includes(s.id))!;
}
const openSettings = async (page: Page) => {
  if (!(await sessionsAside(page).isVisible())) await page.getByRole("button", { name: "Show or hide left panel" }).click();
  await sessionsAside(page).getByRole("button", { name: "Settings" }).click();
};

let seq = 0;
function reply(sessionId: string, over: Record<string, unknown> = {}) {
  const n = ++seq;
  const text = (over.text as string | undefined) ?? `# Session summary ${n}\n\n- Fillet radius changed to 3 mm.\n- Next: check the clearance.`;
  const size = new TextEncoder().encode(text).length;
  return {
    id: `local-t6-${n}`,
    sessionId,
    type: "markdown",
    origin: "claude-app",
    name: `Reply ${n}`,
    preview: text.slice(0, 200),
    text,
    files: [{ name: "clip.md", size }],
    size,
    sourcePC: "this-pc",
    createdAt: new Date(Date.UTC(2026, 11, 11, 12, 0, n)).toISOString(),
    scope: "local",
    flagged: false,
    reasons: [] as string[],
    ...over,
  };
}
function hookSummary(sessionId: string, n = 1) {
  return {
    id: `sum-hook-${n}`,
    sessionId,
    name: `2026-12-11-${n}`,
    source: "hook",
    requestedAt: "2026-12-11T10:00:00.000Z",
    savedAt: "2026-12-11T10:00:01.000Z",
    savedTo: `summaries/2026-12-11-${n}.md`,
    size: 40,
  };
}
const SAVED_TO = /^summaries\/\d{4}-\d{2}-\d{2}-1\.md$/;

test.describe("T6 summaries (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });

  test("Copy request → reply captured → Save summary: 2 actions, saved and listed", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await expect(summary(page)).toBeVisible();
    const req = summary(page).getByRole("textbox", { name: "Summary request", exact: true });
    const save = summary(page).getByRole("button", { name: "Save summary", exact: true });
    await expect(req).not.toHaveValue("");
    await expect(save).toBeDisabled();
    await expect(summaries(page).getByRole("listitem")).toHaveCount(0);
    expect((await state(page)).summaries).toEqual([]);

    // Action 1: Copy request (Grant pastes it into the Claude session).
    const wording = await req.inputValue();
    await summary(page).getByRole("button", { name: "Copy request", exact: true }).click();
    await expect.poll(() => readClipboard(page)).toBe(wording);

    // Claude answers; Grant copies the reply in the Claude app: Shatter's capture (T5) sees it. Not a Shatter action.
    const clip = reply(s.id, { origin: "claude-app" });
    await fake(page, "copy", clip);
    await expect(save).toBeEnabled();

    // Action 2: Save summary.
    await save.click();
    await expect(summaries(page).getByRole("listitem")).toHaveCount(1);
    const row = summaries(page).getByRole("listitem").first();
    await expect(row).toContainText(/\d{4}-\d{2}-\d{2}-1/);
    await expect(row).toContainText("Pasted");
    await expect.poll(async () => (await state(page)).summaries).toHaveLength(1);
    const st = await state(page);
    expect(st.summaries[0]).toMatchObject({ source: "pasted" });
    expect(st.summaries[0].id.length).toBeGreaterThan(0);
    expect(st.summaries[0].savedTo).toMatch(SAVED_TO);

    await row.getByRole("button", { name: "View", exact: true }).click();
    const text = summary(page).getByRole("article", { name: "Summary text", exact: true });
    await expect(text).toBeVisible();
    await expect(text).toContainText("Fillet radius changed to 3 mm.");
    await expect(summary(page).getByRole("textbox", { name: "Summary text" })).toHaveCount(0); // read-only, not an editor
  });

  test("a reply that is not from Claude, or not Markdown, is not captured as the summary", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    const save = summary(page).getByRole("button", { name: "Save summary", exact: true });
    await fake(page, "copy", reply(s.id, { origin: "chatgpt-app" }));
    await fake(page, "copy", reply(s.id, { origin: "other-app", type: "text", files: [{ name: "clip.txt", size: 5 }] }));
    await expect(save).toBeDisabled();
    await fake(page, "copy", reply(s.id, { origin: "claude-code", text: "## Terminal summary\n\nDone." }));
    await expect(save).toBeEnabled();
    await save.click();
    await expect(summaries(page).getByRole("listitem")).toHaveCount(1);
    await summaries(page).getByRole("listitem").first().getByRole("button", { name: "View", exact: true }).click();
    await expect(summary(page).getByRole("article", { name: "Summary text", exact: true })).toContainText("Terminal summary");
  });

  test("pasted text saves too, and a second summary on the same day is numbered 2", async ({ page }) => {
    await open(page);
    await newSession(page);
    const pasted = summary(page).getByRole("textbox", { name: "Pasted reply", exact: true });
    const save = summary(page).getByRole("button", { name: "Save summary", exact: true });
    await expect(pasted).toHaveValue("");
    await expect(save).toBeDisabled();
    await pasted.fill("   ");
    await expect(save).toBeDisabled();
    await pasted.fill("# Pasted summary\n\nPump housing wall is 4 mm.");
    await save.click();
    await expect(summaries(page).getByRole("listitem")).toHaveCount(1);
    await expect(pasted).toHaveValue("");
    await expect(save).toBeDisabled();
    await pasted.fill("# Second summary");
    await save.click();
    await expect(summaries(page).getByRole("listitem")).toHaveCount(2);
    await expect.poll(async () => (await state(page)).summaries.map((x) => x.savedTo.replace(/\d{4}-\d{2}-\d{2}/, "D"))).toEqual(["summaries/D-1.md", "summaries/D-2.md"]);
  });

  test("a hook summary from Claude Code shows up in the list with the Hook label; each session has its own list", async ({ page }) => {
    await open(page);
    const a = await newSession(page);
    const b = await newSession(page);
    await fake(page, "summaryAdded", hookSummary(a.id), "# Hook summary\n\nSession ended cleanly.");
    // The active session is b: nothing here, and the hook field shows only b's.
    await expect(summaries(page).getByRole("listitem")).toHaveCount(0);
    expect((await state(page)).summaries).toEqual([]);
    await sessionsAside(page).getByRole("button", { name: a.name, exact: true }).click();
    await expect.poll(async () => (await state(page)).activeSession).toBe(a.id);
    await expect(summaries(page).getByRole("listitem")).toHaveCount(1);
    await expect(summaries(page).getByRole("listitem").first()).toContainText("Hook");
    await expect(summaries(page).getByRole("listitem").first()).toContainText("2026-12-11-1");
    expect((await state(page)).summaries).toEqual([{ id: "sum-hook-1", source: "hook", savedTo: "summaries/2026-12-11-1.md" }]);
    await summaries(page).getByRole("listitem").first().getByRole("button", { name: "View", exact: true }).click();
    await expect(summary(page).getByRole("article", { name: "Summary text", exact: true })).toContainText("Session ended cleanly.");
    await sessionsAside(page).getByRole("button", { name: b.name, exact: true }).click();
    await expect(summaries(page).getByRole("listitem")).toHaveCount(0);
  });

  test("a summary holding a secret is refused and not listed (safety filter)", async ({ page }) => {
    await open(page);
    await newSession(page);
    const secret = "sk-" + "proj-" + "Q9w8E7r6T5y4U3i2O1p0A9s8D7f6";
    const pasted = summary(page).getByRole("textbox", { name: "Pasted reply", exact: true });
    await pasted.fill(`# Notes\n\nKey: ${secret}`);
    await summary(page).getByRole("button", { name: "Save summary", exact: true }).click();
    await expect(summaries(page).getByRole("listitem")).toHaveCount(0);
    expect((await state(page)).summaries).toEqual([]);
    await expect(page.locator("body")).not.toContainText(secret);
  });

  test("Disconnect asks to end the session and offers Request summary", async ({ page }) => {
    await open(page);
    await newSession(page);
    const req = summary(page).getByRole("textbox", { name: "Summary request", exact: true });
    const wording = await req.inputValue();
    await summary(page).getByRole("button", { name: "Disconnect", exact: true }).click();
    const dlg = page.getByRole("dialog", { name: "End session" });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Request summary", exact: true })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Not now", exact: true })).toBeVisible();

    await page.evaluate(() => navigator.clipboard.writeText("untouched"));
    await dlg.getByRole("button", { name: "Not now", exact: true }).click();
    await expect(dlg).toBeHidden();
    expect(await readClipboard(page)).toBe("untouched");

    await summary(page).getByRole("button", { name: "Disconnect", exact: true }).click();
    await page.getByRole("dialog", { name: "End session" }).getByRole("button", { name: "Request summary", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "End session" })).toBeHidden();
    await expect.poll(() => readClipboard(page)).toBe(wording);
  });

  test("the hook lists inbox files that matched no session (Unsorted)", async ({ page }) => {
    await open(page);
    expect((await state(page)).inbox).toEqual({ unsorted: [] });
    await fake(page, "inboxUnsorted", [
      { name: "Nowhere__sum.md", kind: "summary", session: "Nowhere" },
      { name: "shot.png", kind: "clip", session: null },
    ]);
    await expect
      .poll(async () => (await state(page)).inbox)
      .toEqual({
        unsorted: [
          { name: "Nowhere__sum.md", kind: "summary", session: "Nowhere" },
          { name: "shot.png", kind: "clip", session: null },
        ],
      });
  });

  test("Settings: Claude Code project folders and Summary request wording, placeholders while unknown", async ({ page }) => {
    await open(page);
    await openSettings(page);
    const folders = page.getByRole("textbox", { name: "Claude Code project folders", exact: true });
    const wording = page.getByRole("textbox", { name: "Summary request wording", exact: true });
    await expect(folders).toBeVisible();
    await expect(wording).toBeVisible();
    await expect(folders).toHaveValue("");
    await expect(wording).toHaveValue("");
    await expect(folders).toHaveAttribute("placeholder", /^\[.+\]/);
    await expect(wording).toHaveAttribute("placeholder", "[Summary request wording]");

    const save = page.getByRole("button", { name: "Save", exact: true });
    await folders.fill("C:\\Work\\bracket \n\n  D:\\Work\\pump\n");
    await wording.fill("  Summarise this session in Markdown.  ");
    await save.click();
    await expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("shatter.settings") ?? "{}")))
      .toMatchObject({ claudeCodeFolders: ["C:\\Work\\bracket", "D:\\Work\\pump"], summaryRequest: "Summarise this session in Markdown." });

    await open(page);
    await openSettings(page);
    await expect(page.getByRole("textbox", { name: "Claude Code project folders", exact: true })).toHaveValue("C:\\Work\\bracket\nD:\\Work\\pump");
    await expect(page.getByRole("textbox", { name: "Summary request wording", exact: true })).toHaveValue("Summarise this session in Markdown.");

    // Grant's wording replaces the draft in the session's Summary request field.
    await newSession(page);
    await expect(summary(page).getByRole("textbox", { name: "Summary request", exact: true })).toHaveValue("Summarise this session in Markdown.");
    await expect(summary(page)).not.toContainText("Draft (not yet approved by Grant)");
  });

  test("without Grant's wording the request is a marked draft", async ({ page }) => {
    await open(page);
    await newSession(page);
    await expect(summary(page)).toContainText("Draft (not yet approved by Grant)");
    await expect(summary(page).getByRole("textbox", { name: "Summary request", exact: true })).not.toHaveValue("");
  });
});

test.describe("T6 summaries (phone 390 × 844)", () => {
  test.use({ viewport: { width: 390, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] });

  test("Copy request and Save summary work on a phone without horizontal scroll", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await expect(summary(page)).toBeVisible();
    const req = summary(page).getByRole("textbox", { name: "Summary request", exact: true });
    const wording = await req.inputValue();
    await summary(page).getByRole("button", { name: "Copy request", exact: true }).click();
    await expect.poll(() => readClipboard(page)).toBe(wording);
    await fake(page, "copy", reply(s.id));
    await summary(page).getByRole("button", { name: "Save summary", exact: true }).click();
    await expect(summaries(page).getByRole("listitem")).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
