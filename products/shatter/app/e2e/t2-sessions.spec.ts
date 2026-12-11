import { expect, test, type Locator, type Page } from "@playwright/test";

// T2 acceptance (Lydia, written before the app): Sessions in the left panel, session tabs, persistence and samples,
// in the browser build (`pnpm e2e`). Desktop 1440 × 900 and phone 390 × 844.
//
// What the app must provide:
//   - window.__shatter.state() (reference/HOOK.md, version 1) adds
//       sessions: { id: string, name: string, state: "wip" | "usable" | "archived", pinned: boolean, tags: string[] }[]
//                 in the order the Sessions list shows them (pinned first, then newest lastActivity first)
//       activeSession: string | null   the id of the session whose tab is in front (null otherwise)
//     and every tabs item gains sessionId: string | null (the session a "session" tab shows; null for Settings).
//     A session tab has kind "session" and title = the session's name (it follows a rename); view is "session" while
//     it is in front.
//   - The left panel <aside aria-label="Sessions"> holds:
//       a button "New session": creates a session (state "wip", not pinned, a default name that differs from every
//         other session's name, e.g. "Session 1", "Session 2" (A)) and opens it as the active tab;
//       an <input type="search" aria-label="Search"> that filters the list by name (case-insensitive, substring);
//       a list (role list) named "Sessions": one listitem per session (and nothing else), in the hook's order; each
//         item has a button whose accessible name is exactly the session's name (one click opens the session's tab,
//         or goes to it when already open: never a second tab), the session's state as visible text
//         ("wip" / "usable" / "archived"), the visible text "sample" for a sample session, and a button
//         "Options for <name>" that opens a menu with the menuitems "Rename", "Pin" (or "Unpin" when pinned),
//         "Mark wip", "Mark usable", "Mark archived".
//       "Rename" shows a textbox "Session name" in the left panel (prefilled with the name); Enter saves it.
//   - Browser build persistence: sessions are kept in localStorage (key "shatter.sessions" (A)), so a reload or a new
//     page of the same browser profile lists them again.
//   - Sample sessions only with ?sample in the URL: then at least one, each with the tag "sample" and the visible
//     text "sample"; they are never saved, so a load without ?sample shows none. A fresh profile without ?sample has
//     no sessions at all.
//   - Settings (gear "Settings" in the left panel) has a text field "Save location" in the browser build, saved with
//     the other settings (localStorage "shatter.settings", field saveLocation).

type Sess = { id: string; name: string; state: string; pinned: boolean; tags: string[] };
type Tab = { id: string; kind: string; title: string; sessionId: string | null };
type St = { view: string; tabs: Tab[]; sessions: Sess[]; activeSession: string | null };
type Hooked = { __shatter?: { state?: () => St } };

async function open(page: Page, url = "/") {
  await page.goto(url);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
}
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__shatter!.state!());
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const list = (page: Page) => sidebar(page).getByRole("list", { name: "Sessions" });
const items = (page: Page) => list(page).getByRole("listitem");
const row = (page: Page, name: string) => items(page).filter({ has: page.getByRole("button", { name, exact: true }) });

async function newSession(page: Page): Promise<Sess> {
  const before = (await state(page)).sessions.map((s) => s.id);
  await sidebar(page).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(before.length + 1);
  return (await state(page)).sessions.find((s) => !before.includes(s.id))!;
}

async function menu(page: Page, name: string, item: string) {
  await sidebar(page).getByRole("button", { name: `Options for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

async function expectActive(page: Page, s: Sess) {
  await expect.poll(async () => (await state(page)).activeSession).toBe(s.id);
  const st = await state(page);
  expect(st.view).toBe("session");
  const sessionTabs = st.tabs.filter((t) => t.sessionId === s.id);
  expect(sessionTabs).toHaveLength(1);
  expect(sessionTabs[0]).toMatchObject({ kind: "session", title: st.sessions.find((x) => x.id === s.id)!.name });
}

async function names(l: Locator, page: Page) {
  const out: string[] = [];
  for (const id of (await state(page)).sessions.map((s) => s.name)) if (await l.filter({ has: page.getByRole("button", { name: id, exact: true }) }).count()) out.push(id);
  return out;
}

test.describe("T2 sessions (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a fresh profile has no sessions; the hook has the T2 fields", async ({ page }) => {
    await open(page);
    const st = await state(page);
    expect(st.sessions).toEqual([]);
    expect(st.activeSession).toBeNull();
    expect(st.tabs).toEqual([]);
    await expect(list(page)).toBeAttached();
    await expect(items(page)).toHaveCount(0);
  });

  test("New session: it is in the list and open as the active tab", async ({ page }) => {
    await open(page);
    const a = await newSession(page);
    expect(a).toMatchObject({ state: "wip", pinned: false, tags: [] });
    expect(a.name.trim().length).toBeGreaterThan(0);
    await expectActive(page, a);
    await expect(items(page)).toHaveCount(1);
    await expect(row(page, a.name)).toContainText("wip");

    const b = await newSession(page);
    expect(b.name).not.toBe(a.name);
    await expectActive(page, b);
    // Recents: newest first.
    expect((await state(page)).sessions.map((s) => s.id)).toEqual([b.id, a.id]);
    await expect(items(page).nth(0).getByRole("button", { name: b.name, exact: true })).toBeVisible();
    await expect(items(page).nth(1).getByRole("button", { name: a.name, exact: true })).toBeVisible();

    // Opening an open session goes to its tab; no second tab.
    await row(page, a.name).getByRole("button", { name: a.name, exact: true }).click();
    await expectActive(page, a);
    expect((await state(page)).tabs.filter((t) => t.kind === "session")).toHaveLength(2);
  });

  test("a reload lists the sessions again; a saved session opens from a cold start in one click", async ({ page, context }) => {
    await open(page);
    const a = await newSession(page);
    const b = await newSession(page);
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
    await expect.poll(async () => (await state(page)).sessions.map((s) => s.id).sort()).toEqual([a.id, b.id].sort());
    await expect(items(page)).toHaveCount(2);

    const cold = await context.newPage();
    await open(cold);
    await expect(items(cold)).toHaveCount(2);
    await row(cold, a.name).getByRole("button", { name: a.name, exact: true }).click();
    await expectActive(cold, a);
    await cold.close();
  });

  test("rename and state changes show in the list, the tab and the hook", async ({ page }) => {
    await open(page);
    const a = await newSession(page);
    await menu(page, a.name, "Rename");
    const box = sidebar(page).getByRole("textbox", { name: "Session name" });
    await expect(box).toHaveValue(a.name);
    await box.fill("Kitchen remodel");
    await box.press("Enter");
    await expect(row(page, "Kitchen remodel")).toHaveCount(1);
    await expect.poll(async () => (await state(page)).sessions[0]).toMatchObject({ id: a.id, name: "Kitchen remodel" });
    await expectActive(page, a);
    expect((await state(page)).tabs.find((t) => t.sessionId === a.id)!.title).toBe("Kitchen remodel");

    for (const s of ["usable", "archived", "wip"] as const) {
      await menu(page, "Kitchen remodel", `Mark ${s}`);
      await expect.poll(async () => (await state(page)).sessions[0].state).toBe(s);
      await expect(row(page, "Kitchen remodel")).toContainText(s);
    }

    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
    await expect.poll(async () => (await state(page)).sessions).toEqual([{ id: a.id, name: "Kitchen remodel", state: "wip", pinned: false, tags: [] }]);
  });

  test("pin puts a session first; unpin puts it back", async ({ page }) => {
    await open(page);
    const a = await newSession(page);
    const b = await newSession(page);
    expect((await state(page)).sessions.map((s) => s.id)).toEqual([b.id, a.id]);
    await menu(page, a.name, "Pin");
    await expect.poll(async () => (await state(page)).sessions.map((s) => [s.id, s.pinned])).toEqual([[a.id, true], [b.id, false]]);
    expect(await names(items(page).nth(0), page)).toEqual([a.name]);
    await menu(page, a.name, "Unpin");
    await expect.poll(async () => (await state(page)).sessions.find((s) => s.id === a.id)!.pinned).toBe(false);
  });

  test("Search filters the list", async ({ page }) => {
    await open(page);
    const a = await newSession(page);
    await menu(page, a.name, "Rename");
    await sidebar(page).getByRole("textbox", { name: "Session name" }).fill("Garden plan");
    await sidebar(page).getByRole("textbox", { name: "Session name" }).press("Enter");
    const b = await newSession(page);
    await menu(page, b.name, "Rename");
    await sidebar(page).getByRole("textbox", { name: "Session name" }).fill("Kitchen remodel");
    await sidebar(page).getByRole("textbox", { name: "Session name" }).press("Enter");
    await expect(items(page)).toHaveCount(2);

    const search = sidebar(page).getByRole("searchbox", { name: "Search" });
    await search.fill("KITCH");
    await expect(items(page)).toHaveCount(1);
    await expect(row(page, "Kitchen remodel")).toHaveCount(1);
    await search.fill("zzz-nothing");
    await expect(items(page)).toHaveCount(0);
    await search.fill("");
    await expect(items(page)).toHaveCount(2);
  });

  test("sample sessions only with ?sample, marked sample, never saved", async ({ page }) => {
    await open(page, "/?sample");
    const st = await state(page);
    expect(st.sessions.length).toBeGreaterThan(0);
    for (const s of st.sessions) expect(s.tags, s.name).toContain("sample");
    await expect(items(page)).toHaveCount(st.sessions.length);
    for (let i = 0; i < st.sessions.length; i++) await expect(items(page).nth(i)).toContainText("sample");

    await open(page, "/");
    expect((await state(page)).sessions).toEqual([]);
    await expect(items(page)).toHaveCount(0);
    await expect(sidebar(page)).not.toContainText("sample");
  });

  test("Settings has a Save location text field in the browser build", async ({ page }) => {
    await open(page);
    await sidebar(page).getByRole("button", { name: "Settings" }).click();
    const field = page.getByRole("textbox", { name: "Save location" });
    await expect(field).toBeVisible();
    await field.fill("/data/shatter/sessions");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("shatter.settings") ?? "{}").saveLocation)).toBe("/data/shatter/sessions");
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
    await sidebar(page).getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("textbox", { name: "Save location" })).toHaveValue("/data/shatter/sessions");
  });
});

test.describe("T2 sessions (phone 390 × 844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("from a cold start a saved session is open in 2 clicks", async ({ page, context }) => {
    // Make the session on desktop width, then start cold on the phone.
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    const a = await newSession(page);
    await page.close();

    const cold = await context.newPage();
    await open(cold);
    expect((await state(cold)).activeSession).toBeNull();
    await cold.getByRole("button", { name: "Show or hide left panel" }).click(); // click 1
    await row(cold, a.name).getByRole("button", { name: a.name, exact: true }).click(); // click 2
    await expectActive(cold, a);
  });
});
