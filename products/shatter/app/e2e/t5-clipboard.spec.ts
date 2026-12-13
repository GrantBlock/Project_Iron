import { expect, test, type Locator, type Page } from "@playwright/test";

// T5 acceptance (Lydia, written before the app): the right sidebar with Clipboard and Copies (D30 Run 1, success
// criterion 12, improvements 10–11), in the browser build (`pnpm e2e`), desktop 1440 × 900 and phone 390 × 844.
// The browser build has no host and no clipboard capture, so copies, pins from other PCs and other PCs' clips are
// injected through the dev-only test door of T4 (`window.__shatterFake`, only with ?fake, never in production).
//
// What the app must provide:
//   - Right sidebar `<aside aria-label="Clipboard">` (T1/T4) holds exactly two regions (role region, e.g. <section
//     aria-labelledby>), in this order top to bottom: "Clipboard" then "Copies". No Frag rows, placeholders or the word
//     "Frag" anywhere in it (START.md "Right sidebar", Run 1). The Copies region reaches the bottom of the sidebar.
//   - Each region has a heading (role heading) whose name is exactly "Clipboard" / "Copies", holding a toggle button
//     of the same exact name with aria-expanded: collapsed hides the region's list (and the Pull panel). Expanded at
//     start.
//   - Clipboard region: list (role list) named "Clipboard" (T4): the active session's communal clips, newest first.
//     Each listitem shows the clip name, origin label and source PC (T4) and has buttons named exactly "Copy",
//     "Unpin", "Open". Copy puts the clip's text on the system clipboard; Unpin removes it from the list.
//   - Copies region: list (role list) named "Copies": this PC's local clips of the active session, newest first.
//     Each listitem shows the name, the origin label and has buttons named exactly "Pin" and "Copy". Origin labels:
//     claude-app "Claude", chatgpt-app "ChatGPT", claude-code "Claude Code", other-app "Other app" (T4: collide
//     "Collide"). A masked clip (flagged) shows the visible label "Masked" and its Pin button is disabled.
//     Pin: the clip leaves Copies and shows in Clipboard (in the browser build with ?fake the host is simulated: a
//     communal clip with the same name, type, origin and sourcePC). Copy: the clip's text on the system clipboard.
//   - Lists are capped at 5 rows, then scroll: the list element itself scrolls (overflow), rows 1–5 are fully inside
//     its visible box, row 6 is not. Five rows or fewer: no scrolling.
//   - Copies has a button named exactly "Pull" (aria-expanded) that shows a list named "Other PCs": the other PCs'
//     recent clips of the active session (previews; masked ones never shown), one listitem per clip with its name,
//     the PC name and the preview text, and a button named exactly "Pull". Pulling one adds it to Copies (its name and
//     the PC it came from visible in the row).
//   - Switching session tabs switches Clipboard, Copies and Other PCs together.
//   - Settings (gear "Settings" in the left panel) has a card with two number fields (role spinbutton):
//     "Clip count" (min 5, max 15, value 10 by default) and "Storage limit (MB)" (value 250 by default), saved with the
//     card's Save button into localStorage "shatter.settings" (fields clipCount, storageLimitMB). A count outside 5–15
//     marks the field aria-invalid="true" and disables Save. The clip count limits Copies per session (oldest drops).
//   - window.__shatterFake (T4: clipAdded) adds, dev builds with ?fake only:
//       copy(clip: LocalClip)        a capture on this PC (src/native/clipboard, capture.test.ts header for LocalClip)
//       clipRemoved({ id, sessionId })  as the host's clip-removed event
//       peerClips(pc: string, clips: (ClipPreview & { text?: string | null })[])   what PC `pc` answers to Pull
//                                    (all its clips, any session; ClipPreview in clipboard/peer.test.ts)
//   - window.__shatter.state() adds (reference/HOOK.md, T5):
//       clipboard: { id, name, type, origin, sourcePC, flagged }[]   the Clipboard list, newest first
//       copies:    { id, name, type, origin, sourcePC, flagged }[]   the Copies list, newest first
//       rightSidebar: { open: boolean, clipboardCollapsed: boolean, copiesCollapsed: boolean }   open === sidebar.right

type Row = { id: string; name: string; type: string; origin: string; sourcePC: string; flagged: boolean };
type St = {
  activeSession: string | null;
  sessions: { id: string; name: string }[];
  sidebar: { left: boolean; right: boolean };
  clipboard: Row[];
  copies: Row[];
  rightSidebar: { open: boolean; clipboardCollapsed: boolean; copiesCollapsed: boolean };
};
type Fake = { clipAdded?: (c: unknown) => void; copy?: (c: unknown) => void; clipRemoved?: (c: unknown) => void; peerClips?: (pc: string, c: unknown[]) => void };
type Hooked = { __shatter?: { state?: () => St }; __shatterFake?: Fake };

async function open(page: Page, url = "/?fake") {
  await page.goto(url);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
  await page.waitForFunction(() => {
    const f = (window as unknown as Hooked).__shatterFake;
    return typeof f?.clipAdded === "function" && typeof f?.copy === "function" && typeof f?.peerClips === "function" && typeof f?.clipRemoved === "function";
  });
}
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__shatter!.state!());
const sessionsAside = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const aside = (page: Page) => page.getByRole("complementary", { name: "Clipboard" });
const region = (page: Page, name: "Clipboard" | "Copies") => aside(page).getByRole("region", { name, exact: true });
const clipList = (page: Page) => region(page, "Clipboard").getByRole("list", { name: "Clipboard", exact: true });
const copyList = (page: Page) => region(page, "Copies").getByRole("list", { name: "Copies", exact: true });
// The Pull toggle is the only "Pull" button with aria-expanded; the Other PCs rows' Pull buttons have none.
const pullToggle = (page: Page) => region(page, "Copies").getByRole("button", { name: "Pull", exact: true }).and(page.locator("button[aria-expanded]"));
const peerList = (page: Page) => region(page, "Copies").getByRole("list", { name: "Other PCs", exact: true });
const rowIn = (list: Locator, name: string) => list.getByRole("listitem").filter({ hasText: name });
const toggle = (page: Page, name: "Clipboard" | "Copies") => region(page, name).getByRole("heading", { name, exact: true }).getByRole("button", { name, exact: true });

async function newSession(page: Page) {
  const before = (await state(page)).sessions.map((s) => s.id);
  await sessionsAside(page).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(before.length + 1);
  return (await state(page)).sessions.find((s) => !before.includes(s.id))!;
}
async function goTo(page: Page, s: { id: string; name: string }) {
  await sessionsAside(page).getByRole("button", { name: s.name, exact: true }).click();
  await expect.poll(async () => (await state(page)).activeSession).toBe(s.id);
}

let seq = 0;
const at = () => new Date(Date.UTC(2026, 11, 11, 12, 0, ++seq)).toISOString();
function localClip(sessionId: string, over: Record<string, unknown> = {}) {
  const n = ++seq;
  const text = (over.text as string | undefined) ?? `## Reply ${n}\n\nThe fillet is 3 mm.`;
  const size = new TextEncoder().encode(text).length;
  return {
    id: `local-${n}`,
    sessionId,
    type: "markdown",
    origin: "claude-app",
    name: `Reply ${n}`,
    preview: text.slice(0, 200),
    text,
    files: [{ name: "clip.md", size }],
    size,
    sourcePC: "this-pc",
    createdAt: at(),
    scope: "local",
    flagged: false,
    reasons: [] as string[],
    ...over,
  };
}
function communal(sessionId: string, over: Record<string, unknown> = {}) {
  const n = ++seq;
  return {
    id: `clip-${n}`,
    sessionId,
    type: "markdown",
    origin: "chatgpt-app",
    name: `Pinned ${n}`,
    sourcePC: "pc-2",
    createdAt: at(),
    scope: "communal",
    pullOnly: false,
    flagged: false,
    files: [{ name: "clip.md", size: 40 }],
    ...over,
  };
}
function preview(sessionId: string, pc: string, over: Record<string, unknown> = {}) {
  const c = localClip(sessionId, { sourcePC: pc, ...over });
  return { id: c.id, sessionId: c.sessionId, type: c.type, origin: c.origin, name: c.name, preview: c.preview, sourcePC: c.sourcePC, createdAt: c.createdAt, size: c.size, files: c.files, text: c.text };
}
const fake = <K extends keyof Fake>(page: Page, k: K, ...args: unknown[]) =>
  page.evaluate(([key, a]) => ((window as unknown as Hooked).__shatterFake as Record<string, (...x: unknown[]) => void>)[key as string](...(a as unknown[])), [k, args] as const);
const asRow = (c: { id: string; name: string; type: string; origin: string; sourcePC: string; flagged: boolean }): Row => ({ id: c.id, name: c.name, type: c.type, origin: c.origin, sourcePC: c.sourcePC, flagged: c.flagged });

/** Rows 1–5 fully inside the list's visible box, row 6 not; the list itself scrolls. */
async function expectFiveRowCap(list: Locator, total: number) {
  await expect(list.getByRole("listitem")).toHaveCount(total);
  const m = await list.evaluate((el) => {
    el.scrollTop = 0;
    const box = el.getBoundingClientRect();
    const rows = [...el.querySelectorAll(":scope > li, :scope > [role=listitem]")].map((r) => r.getBoundingClientRect());
    const style = getComputedStyle(el);
    return { top: box.top, bottom: box.top + el.clientHeight, sh: el.scrollHeight, ch: el.clientHeight, overflowY: style.overflowY, rows: rows.map((r) => ({ top: r.top, bottom: r.bottom })) };
  });
  expect(m.rows.length).toBe(total);
  if (total <= 5) {
    expect(m.sh).toBeLessThanOrEqual(m.ch + 1);
    return;
  }
  expect(["auto", "scroll"]).toContain(m.overflowY);
  expect(m.sh).toBeGreaterThan(m.ch + 1);
  for (const r of m.rows.slice(0, 5)) {
    expect(r.top).toBeGreaterThanOrEqual(m.top - 1);
    expect(r.bottom).toBeLessThanOrEqual(m.bottom + 1);
  }
  expect(m.rows[5].bottom).toBeGreaterThan(m.bottom + 1);
}

test.describe("T5 right sidebar (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });

  test("Clipboard then Copies, nothing else, no Frag; hook defaults", async ({ page }) => {
    await open(page);
    await newSession(page);
    await expect(aside(page)).toBeVisible();
    const regions = aside(page).getByRole("region");
    await expect(regions).toHaveCount(2);
    await expect(region(page, "Clipboard")).toHaveCount(1);
    await expect(region(page, "Copies")).toHaveCount(1);
    await expect(regions.first()).toHaveAccessibleName("Clipboard");
    await expect(regions.last()).toHaveAccessibleName("Copies");
    const yClip = (await region(page, "Clipboard").boundingBox())!;
    const yCopies = (await region(page, "Copies").boundingBox())!;
    expect(yClip.y + yClip.height).toBeLessThanOrEqual(yCopies.y + 1);
    await expect(aside(page).getByRole("heading")).toHaveText(["Clipboard", "Copies"]);
    await expect(aside(page)).not.toContainText(/frag/i);
    expect(await aside(page).evaluate((el) => el.innerHTML.toLowerCase().includes("frag"))).toBe(false);

    // Copies fills the sidebar down to its bottom.
    const a = (await aside(page).boundingBox())!;
    expect(yCopies.y + yCopies.height).toBeGreaterThanOrEqual(a.y + a.height - 32);

    await expect(toggle(page, "Clipboard")).toHaveAttribute("aria-expanded", "true");
    await expect(toggle(page, "Copies")).toHaveAttribute("aria-expanded", "true");
    await expect(pullToggle(page)).toHaveAttribute("aria-expanded", "false");
    const st = await state(page);
    expect(st.clipboard).toEqual([]);
    expect(st.copies).toEqual([]);
    expect(st.rightSidebar).toEqual({ open: true, clipboardCollapsed: false, copiesCollapsed: false });
  });

  test("Copies lists this PC's copies tagged by app with Pin and Copy; a masked copy cannot be pinned", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    const secret = "sk-" + "proj-" + "Q9w8E7r6T5y4U3i2O1p0A9s8D7f6";
    const clips = [
      localClip(s.id, { origin: "claude-app", name: "Claude reply" }),
      localClip(s.id, { origin: "chatgpt-app", name: "ChatGPT reply" }),
      localClip(s.id, { origin: "claude-code", name: "Terminal output" }),
      localClip(s.id, { origin: "other-app", type: "text", name: "Notepad line", text: "Notepad line", files: [{ name: "clip.txt", size: 12 }] }),
      localClip(s.id, { origin: "other-app", name: "Keys", text: "KEY=[masked]", flagged: true, reasons: ["api-token"] }),
    ];
    for (const c of clips) await fake(page, "copy", c);

    await expect.poll(async () => (await state(page)).copies).toEqual([...clips].reverse().map(asRow));
    const rows = copyList(page).getByRole("listitem");
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText("Keys");
    const labels: [string, string, string | null][] = [
      ["Claude reply", "Claude", "Claude Code"],
      ["ChatGPT reply", "ChatGPT", null],
      ["Terminal output", "Claude Code", null],
      ["Notepad line", "Other app", null],
    ];
    for (const [name, label, notLabel] of labels) {
      const row = rowIn(copyList(page), name);
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(label);
      if (notLabel) await expect(row).not.toContainText(notLabel);
      await expect(row.getByRole("button", { name: "Pin", exact: true })).toBeEnabled();
      await expect(row.getByRole("button", { name: "Copy", exact: true })).toBeEnabled();
      await expect(row).not.toContainText("Masked");
    }
    const masked = rowIn(copyList(page), "Keys");
    await expect(masked).toContainText("Masked");
    await expect(masked.getByRole("button", { name: "Pin", exact: true })).toBeDisabled();
    await expect(page.locator("body")).not.toContainText(secret);

    // Copy puts the clip's text on the system clipboard.
    await rowIn(copyList(page), "ChatGPT reply").getByRole("button", { name: "Copy", exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(clips[1].text);
  });

  test("Pin moves a copy to Clipboard; Clipboard rows have Copy, Unpin and Open", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    const c = localClip(s.id, { origin: "claude-app", name: "Bracket review", text: "## Bracket review\n\nA 3 mm fillet." });
    const keep = localClip(s.id, { origin: "chatgpt-app", name: "Stays in Copies" });
    await fake(page, "copy", c);
    await fake(page, "copy", keep);
    await rowIn(copyList(page), "Bracket review").getByRole("button", { name: "Pin", exact: true }).click();

    const pinned = rowIn(clipList(page), "Bracket review");
    await expect(pinned).toHaveCount(1);
    await expect(pinned).toContainText("Claude");
    await expect(rowIn(copyList(page), "Bracket review")).toHaveCount(0);
    await expect(rowIn(copyList(page), "Stays in Copies")).toHaveCount(1);
    await expect.poll(async () => (await state(page)).clipboard.map((r) => [r.name, r.type, r.origin, r.sourcePC, r.flagged])).toEqual([["Bracket review", "markdown", "claude-app", "this-pc", false]]);
    expect((await state(page)).copies.map((r) => r.name)).toEqual(["Stays in Copies"]);

    for (const b of ["Copy", "Unpin", "Open"]) await expect(pinned.getByRole("button", { name: b, exact: true })).toBeEnabled();
    await pinned.getByRole("button", { name: "Copy", exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(c.text);

    // A pin from another PC shows too, with its PC; Unpin removes a row; the host's clip-removed removes one.
    const fromPc3 = communal(s.id, { name: "From PC 3", sourcePC: "pc-3", origin: "chatgpt-app" });
    await fake(page, "clipAdded", fromPc3);
    await expect(rowIn(clipList(page), "From PC 3")).toContainText("pc-3");
    await expect(rowIn(clipList(page), "From PC 3")).toContainText("ChatGPT");
    await expect(clipList(page).getByRole("listitem").first()).toContainText("From PC 3");
    await pinned.getByRole("button", { name: "Unpin", exact: true }).click();
    await expect(rowIn(clipList(page), "Bracket review")).toHaveCount(0);
    await expect.poll(async () => (await state(page)).clipboard.map((r) => r.id)).toEqual([fromPc3.id]);
    await fake(page, "clipRemoved", { id: fromPc3.id, sessionId: s.id });
    await expect(clipList(page).getByRole("listitem")).toHaveCount(0);
    expect((await state(page)).clipboard).toEqual([]);
  });

  test("Pull shows the other PCs' previews for this session and pulls one into Copies", async ({ page }) => {
    await open(page);
    const a = await newSession(page);
    const b = await newSession(page);
    const p2 = preview(a.id, "pc-2", { name: "Run notes", text: "## Run notes\n\n- 3 mm fillet", origin: "claude-code" });
    const p2b = preview(b.id, "pc-2", { name: "Other session clip" });
    const p3 = preview(a.id, "pc-3", { name: "Shop reply", origin: "chatgpt-app" });
    const p3masked = { ...preview(a.id, "pc-3", { name: "Hidden keys", text: "KEY=[masked]" }), flagged: true };
    await fake(page, "peerClips", "pc-2", [p2, p2b]);
    await fake(page, "peerClips", "pc-3", [p3, p3masked]);
    await goTo(page, a);

    const pull = pullToggle(page);
    await pull.click();
    await expect(pull).toHaveAttribute("aria-expanded", "true");
    const items = peerList(page).getByRole("listitem");
    await expect(items).toHaveCount(2);
    await expect(rowIn(peerList(page), "Run notes")).toContainText("pc-2");
    await expect(rowIn(peerList(page), "Run notes")).toContainText("3 mm fillet");
    await expect(rowIn(peerList(page), "Shop reply")).toContainText("pc-3");
    await expect(peerList(page)).not.toContainText("Hidden keys");
    await expect(peerList(page)).not.toContainText("Other session clip");

    await rowIn(peerList(page), "Run notes").getByRole("button", { name: "Pull", exact: true }).click();
    const pulled = rowIn(copyList(page), "Run notes");
    await expect(pulled).toHaveCount(1);
    await expect(pulled).toContainText("pc-2");
    await expect(pulled).toContainText("Claude Code");
    await expect.poll(async () => (await state(page)).copies.map((r) => [r.name, r.origin, r.sourcePC])).toEqual([["Run notes", "claude-code", "pc-2"]]);

    // The other session shows its own previews.
    await goTo(page, b);
    if ((await pullToggle(page).getAttribute("aria-expanded")) !== "true") await pullToggle(page).click();
    await expect(peerList(page).getByRole("listitem")).toHaveCount(1);
    await expect(peerList(page)).toContainText("Other session clip");
    expect((await state(page)).copies).toEqual([]);
  });

  test("switching session tabs switches Clipboard and Copies together", async ({ page }) => {
    await open(page);
    const a = await newSession(page);
    const b = await newSession(page);
    const ca = localClip(a.id, { name: "Copy in A" });
    const cb = localClip(b.id, { name: "Copy in B", origin: "chatgpt-app" });
    const pa = communal(a.id, { name: "Pin in A" });
    const pb = communal(b.id, { name: "Pin in B", origin: "claude-app" });
    for (const c of [ca, cb]) await fake(page, "copy", c);
    for (const c of [pa, pb]) await fake(page, "clipAdded", c);

    expect((await state(page)).activeSession).toBe(b.id);
    await expect(copyList(page).getByRole("listitem")).toHaveText([/Copy in B/]);
    await expect(clipList(page).getByRole("listitem")).toHaveText([/Pin in B/]);
    let st = await state(page);
    expect(st.copies).toEqual([asRow(cb)]);
    expect(st.clipboard).toEqual([asRow(pb)]);

    await goTo(page, a);
    await expect(copyList(page).getByRole("listitem")).toHaveText([/Copy in A/]);
    await expect(clipList(page).getByRole("listitem")).toHaveText([/Pin in A/]);
    st = await state(page);
    expect(st.copies).toEqual([asRow(ca)]);
    expect(st.clipboard).toEqual([asRow(pa)]);
  });

  test("each section collapses and expands; hiding the sidebar shows in the hook", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await fake(page, "copy", localClip(s.id, { name: "A copy" }));
    await fake(page, "clipAdded", communal(s.id, { name: "A pin" }));
    await expect(clipList(page)).toBeVisible();
    await expect(copyList(page)).toBeVisible();

    await toggle(page, "Clipboard").click();
    await expect(toggle(page, "Clipboard")).toHaveAttribute("aria-expanded", "false");
    await expect(clipList(page)).toBeHidden();
    await expect(copyList(page)).toBeVisible();
    expect((await state(page)).rightSidebar).toEqual({ open: true, clipboardCollapsed: true, copiesCollapsed: false });

    await toggle(page, "Copies").click();
    await expect(toggle(page, "Copies")).toHaveAttribute("aria-expanded", "false");
    await expect(copyList(page)).toBeHidden();
    expect((await state(page)).rightSidebar).toEqual({ open: true, clipboardCollapsed: true, copiesCollapsed: true });
    // Order is kept while collapsed.
    await expect(aside(page).getByRole("heading")).toHaveText(["Clipboard", "Copies"]);

    await toggle(page, "Clipboard").click();
    await toggle(page, "Copies").click();
    await expect(clipList(page)).toBeVisible();
    await expect(copyList(page)).toBeVisible();
    expect((await state(page)).rightSidebar).toEqual({ open: true, clipboardCollapsed: false, copiesCollapsed: false });

    await page.getByRole("button", { name: "Show or hide clipboard" }).click();
    await expect(aside(page)).toBeHidden();
    await expect.poll(async () => (await state(page)).rightSidebar.open).toBe(false);
    expect((await state(page)).sidebar.right).toBe(false);
  });

  test("each list shows 5 rows, then scrolls", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    for (let i = 1; i <= 5; i++) await fake(page, "clipAdded", communal(s.id, { name: `Pin ${i}` }));
    for (let i = 1; i <= 5; i++) await fake(page, "copy", localClip(s.id, { name: `Copy ${i}` }));
    await expectFiveRowCap(clipList(page), 5);
    await expectFiveRowCap(copyList(page), 5);
    for (let i = 6; i <= 8; i++) await fake(page, "clipAdded", communal(s.id, { name: `Pin ${i}` }));
    for (let i = 6; i <= 8; i++) await fake(page, "copy", localClip(s.id, { name: `Copy ${i}` }));
    await expectFiveRowCap(clipList(page), 8);
    await expectFiveRowCap(copyList(page), 8);
    // Newest first, and the oldest is reachable by scrolling.
    await expect(clipList(page).getByRole("listitem").first()).toContainText("Pin 8");
    await rowIn(clipList(page), "Pin 1").scrollIntoViewIfNeeded();
    await expect(rowIn(clipList(page), "Pin 1")).toBeInViewport();
  });

  test("Settings: clip count (5–15) and storage limit; the count limits Copies", async ({ page }) => {
    await open(page);
    await sessionsAside(page).getByRole("button", { name: "Settings" }).click();
    const count = page.getByRole("spinbutton", { name: "Clip count", exact: true });
    const storage = page.getByRole("spinbutton", { name: "Storage limit (MB)", exact: true });
    await expect(count).toHaveValue("10");
    await expect(count).toHaveAttribute("min", "5");
    await expect(count).toHaveAttribute("max", "15");
    await expect(storage).toHaveValue("250");

    const save = page.getByRole("button", { name: "Save", exact: true });
    await count.fill("20");
    await expect(count).toHaveAttribute("aria-invalid", "true");
    await expect(save).toBeDisabled();
    await count.fill("4");
    await expect(count).toHaveAttribute("aria-invalid", "true");
    await expect(save).toBeDisabled();
    await count.fill("5");
    await storage.fill("100");
    await expect(count).not.toHaveAttribute("aria-invalid", "true");
    await save.click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("shatter.settings") ?? "{}"))).toMatchObject({ clipCount: 5, storageLimitMB: 100 });

    await open(page);
    await sessionsAside(page).getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("spinbutton", { name: "Clip count", exact: true })).toHaveValue("5");
    await expect(page.getByRole("spinbutton", { name: "Storage limit (MB)", exact: true })).toHaveValue("100");

    const s = await newSession(page);
    const clips = Array.from({ length: 7 }, (_, i) => localClip(s.id, { name: `Copy ${i + 1}` }));
    for (const c of clips) await fake(page, "copy", c);
    await expect(copyList(page).getByRole("listitem")).toHaveCount(5);
    expect((await state(page)).copies.map((r) => r.name)).toEqual(["Copy 7", "Copy 6", "Copy 5", "Copy 4", "Copy 3"]);
  });

  test("the hook returns fresh objects", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await fake(page, "copy", localClip(s.id));
    await fake(page, "clipAdded", communal(s.id));
    const n = await page.evaluate(() => {
      const h = (window as unknown as Hooked).__shatter!.state!;
      const x = h();
      x.copies.length = 0;
      x.clipboard.length = 0;
      x.rightSidebar.open = false;
      const y = h();
      return [y.copies.length, y.clipboard.length, y.rightSidebar.open];
    });
    expect(n).toEqual([1, 1, true]);
  });
});

test.describe("T5 right sidebar (phone 390 × 844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Clipboard and Copies show in order on a phone, and Pin works", async ({ page }) => {
    await open(page);
    if (!(await sessionsAside(page).isVisible())) await page.getByRole("button", { name: "Show or hide left panel" }).click();
    const s = await newSession(page);
    await fake(page, "copy", localClip(s.id, { name: "Phone copy", origin: "chatgpt-app" }));
    if (!(await aside(page).isVisible())) await page.getByRole("button", { name: "Show or hide clipboard" }).click();
    await expect(aside(page)).toBeVisible();
    await expect(aside(page).getByRole("heading")).toHaveText(["Clipboard", "Copies"]);
    const row = rowIn(copyList(page), "Phone copy");
    await expect(row).toBeVisible();
    await expect(row).toContainText("ChatGPT");
    await row.getByRole("button", { name: "Pin", exact: true }).click();
    await expect(rowIn(clipList(page), "Phone copy")).toBeVisible();
    // No horizontal page scroll.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
