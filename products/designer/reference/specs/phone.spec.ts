import {
  test, expect, state, poll, shots, sidebar, panel, view3d, versionStrip, tabBtn, viewBtn,
  chatLog, composer, dockInput, dockSend, partRow, PHONE_CONTEXT,
} from "./fixture";

// A phone: 400x800, touch, coarse pointer (the prototype picks its phone
// layout from a coarse pointer on a screen of 760 px or less).
test.use(PHONE_CONTEXT);

test.describe("phone (400x800, under 760 px)", () => {
  test("phone layout: no sidebar or top bar, a back bar with the title", async ({ designer: page }) => {
    expect((await state(page)).phone).toBe(true);
    await expect(sidebar(page)).toBeHidden();
    await expect(page.getByText("Design / 3D designer / Palletizer frame")).toBeHidden();
    await expect(page.getByText("3D designer", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Back" }).filter({ visible: true })).toHaveCount(1);
  });

  test("3D view on top at full width, then the version strip, then the panel", async ({ designer: page }) => {
    const vb = (await view3d(page).boundingBox())!;
    expect(vb.width).toBeGreaterThan(340);
    expect(vb.x + vb.width).toBeLessThanOrEqual(400);
    const sb = (await versionStrip(page).boundingBox())!;
    const pb = (await panel(page).boundingBox())!;
    expect(sb.y).toBeGreaterThanOrEqual(vb.y + vb.height - 1);
    expect(pb.y).toBeGreaterThanOrEqual(sb.y + sb.height - 1);
    await expect(panel(page).getByRole("heading", { level: 1, name: "Palletizer frame" })).toBeVisible();
  });

  test("no horizontal scroll", async ({ designer: page }) => {
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(sw).toBeLessThanOrEqual(400);
  });

  test("the dock holds the composer; the desktop composer is hidden", async ({ designer: page }) => {
    await expect(dockInput(page)).toBeVisible();
    await expect(composer(page)).toBeHidden();
    await expect(dockSend(page)).toBeDisabled();
    await dockInput(page).fill("Make it taller");
    await expect(dockSend(page)).toBeEnabled();
    const db = (await dockInput(page).boundingBox())!;
    expect(db.y + db.height).toBeGreaterThan(800 - 200);
  });

  test("tabs switch Chat / Parts / Details on the phone", async ({ designer: page }) => {
    await expect(chatLog(page)).toBeVisible();
    await tabBtn(page, "Parts").click();
    expect((await state(page)).tab).toBe("parts");
    await expect(partRow(page, "Frame")).toBeVisible();
    await expect(chatLog(page)).toBeHidden();
    await tabBtn(page, "Details").click();
    expect((await state(page)).tab).toBe("details");
    await expect(panel(page).getByText("Size L × W × H", { exact: true })).toBeVisible();
    await tabBtn(page, "Chat").click();
    await expect(chatLog(page)).toBeVisible();
  });

  test("the dock names the selected part", async ({ designer: page }) => {
    await tabBtn(page, "Parts").click();
    await partRow(page, "Gearbox").click();
    await expect(dockInput(page)).toHaveAttribute("placeholder", "Change the gearbox");
  });

  test("sending from the dock on the Parts tab opens Chat and adds a version", async ({ designer: page }) => {
    await tabBtn(page, "Parts").click();
    await dockInput(page).fill("Make the legs 100 mm taller");
    await dockSend(page).click();
    expect((await state(page)).tab).toBe("chat");
    await expect(chatLog(page)).toBeVisible();
    await expect(chatLog(page).getByText("Make the legs 100 mm taller")).toBeVisible();
    await expect(dockInput(page)).toHaveValue("");
    await poll(page, (s) => s.versions.length).toBe(4);
    await poll(page, (s) => s.busy).toBe(false);
  });

  test("view buttons work on the phone", async ({ designer: page }) => {
    await viewBtn(page, "Top").click();
    await expect(viewBtn(page, "Top")).toHaveAttribute("aria-pressed", "true");
    await poll(page, (s) => s.view).toBe("top");
    await poll(page, (s) => s.camera?.pitch).toBe(90);
  });

  test("screenshots", async ({ browser }) => {
    await shots(browser, "phone-parts", async (page) => {
      await tabBtn(page, "Parts").click();
    });
  });
});
