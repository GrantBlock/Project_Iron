import {
  test, expect, state, shots, sidebar, panel, view3d, versionStrip, versionChip, tabBtn,
  chatLog, composer, sendBtn, dockInput, VERSIONS,
} from "./fixture";

test.describe("shell (desktop 1440x860)", () => {
  test("sidebar shows the main navigation with Design", async ({ designer: page }) => {
    const sb = sidebar(page);
    await expect(sb).toBeVisible();
    const nav = sb.getByRole("navigation", { name: "Main" });
    for (const n of ["New", "Search", "Dashboard", "Design", "Vault", "Uploads"])
      await expect(nav.getByText(n, { exact: true })).toBeVisible();
  });

  test("top bar shows the breadcrumb and a Share button", async ({ designer: page }) => {
    await expect(page.getByText("Design / 3D designer / Palletizer frame")).toBeVisible();
    await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
  });

  test("3D view fills the middle with the view tools and the hint", async ({ designer: page }) => {
    await expect(view3d(page)).toBeVisible();
    const s = await state(page);
    expect(s.canvas!.width).toBeGreaterThan(600);
    expect(s.canvas!.height).toBeGreaterThan(400);
    await expect(page.getByRole("group", { name: "Standard views" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Display" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Fit to view" })).toBeVisible();
    await expect(page.getByText("Drag to rotate · Scroll to zoom · Shift-drag to pan")).toBeVisible();
  });

  test("version strip sits under the 3D view with three versions", async ({ designer: page }) => {
    const strip = versionStrip(page);
    await expect(strip).toBeVisible();
    await expect(strip.getByText("Versions", { exact: true })).toBeVisible();
    for (const v of VERSIONS) await expect(versionChip(page, v)).toBeVisible();
    expect((await state(page)).versions).toEqual(VERSIONS);
    const vb = (await view3d(page).boundingBox())!;
    const sb = (await strip.boundingBox())!;
    expect(sb.y).toBeGreaterThanOrEqual(vb.y + vb.height - 1);
  });

  test("designer panel is 380 px wide, right of the 3D view", async ({ designer: page }) => {
    const pb = (await panel(page).boundingBox())!;
    const vb = (await view3d(page).boundingBox())!;
    expect(Math.abs(pb.width - 380)).toBeLessThanOrEqual(2);
    expect(pb.x).toBeGreaterThanOrEqual(vb.x + vb.width - 1);
    expect(pb.x + pb.width).toBeGreaterThan(1440 - 40);
  });

  test("header card shows the design name, its tags and the current version", async ({ designer: page }) => {
    const p = panel(page);
    await expect(p.getByRole("heading", { level: 1, name: "Palletizer frame" })).toBeVisible();
    await expect(p.getByText("3D design", { exact: false }).first()).toBeVisible();
    await expect(p.getByText("Extension", { exact: true })).toBeVisible();
    await expect(p.getByText("In Vault", { exact: true })).toBeVisible();
    await expect(p.getByText("Original", { exact: true }).first()).toBeVisible();
  });

  test("Chat tab is open first, with the thread and the composer", async ({ designer: page }) => {
    await expect(tabBtn(page, "Chat")).toHaveAttribute("aria-pressed", "true");
    await expect(tabBtn(page, "Parts")).toHaveAttribute("aria-pressed", "false");
    await expect(tabBtn(page, "Details")).toHaveAttribute("aria-pressed", "false");
    expect((await state(page)).tab).toBe("chat");
    await expect(chatLog(page)).toBeVisible();
    await expect(composer(page)).toBeVisible();
    await expect(composer(page)).toHaveAttribute("placeholder", "Describe a change or an alternative");
    await expect(sendBtn(page)).toBeDisabled();
  });

  test("Parts tab shows the part list and hides the chat and composer", async ({ designer: page }) => {
    await tabBtn(page, "Parts").click();
    await expect(tabBtn(page, "Parts")).toHaveAttribute("aria-pressed", "true");
    await expect(tabBtn(page, "Chat")).toHaveAttribute("aria-pressed", "false");
    expect((await state(page)).tab).toBe("parts");
    await expect(panel(page).getByText("6 parts", { exact: true })).toBeVisible();
    await expect(chatLog(page)).toBeHidden();
    await expect(composer(page)).toBeHidden();
  });

  test("Details tab shows the details and hides the chat and composer", async ({ designer: page }) => {
    await tabBtn(page, "Details").click();
    await expect(tabBtn(page, "Details")).toHaveAttribute("aria-pressed", "true");
    expect((await state(page)).tab).toBe("details");
    await expect(panel(page).getByText("Size L × W × H", { exact: true })).toBeVisible();
    await expect(panel(page).getByText("6 parts", { exact: true })).toBeHidden();
    await expect(chatLog(page)).toBeHidden();
    await expect(composer(page)).toBeHidden();
  });

  test("tabs switch back to Chat", async ({ designer: page }) => {
    await tabBtn(page, "Parts").click();
    await tabBtn(page, "Details").click();
    await tabBtn(page, "Chat").click();
    expect((await state(page)).tab).toBe("chat");
    await expect(chatLog(page)).toBeVisible();
    await expect(composer(page)).toBeVisible();
    await expect(panel(page).getByText("Size L × W × H", { exact: true })).toBeHidden();
  });

  test("no phone dock at desktop width", async ({ designer: page }) => {
    expect((await state(page)).phone).toBe(false);
    await expect(dockInput(page)).toBeHidden();
  });

  test("screenshots", async ({ browser }) => {
    await shots(browser, "shell");
  });
});
