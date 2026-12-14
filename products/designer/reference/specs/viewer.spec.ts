import {
  test, expect, state, poll, shots, settle, view3d, viewBtn, displayBtn, fitBtn, partRow, tabBtn, panel, viewImage,
} from "./fixture";

// Camera angles are in degrees, as the prototype reports them:
// Iso yaw -35 pitch 24, Front 0 / 0, Top 0 / 90, Right -90 / 0.
const VIEWS = {
  Iso: { view: "iso", yaw: -35, pitch: 24 },
  Front: { view: "front", yaw: 0, pitch: 0 },
  Top: { view: "top", yaw: 0, pitch: 90 },
  Right: { view: "right", yaw: -90, pitch: 0 },
} as const;

test.describe("viewer controls", () => {
  test("starts in Iso, Shaded", async ({ designer: page }) => {
    const s = await state(page);
    expect(s.view).toBe("iso");
    expect(s.display).toBe("shaded");
    expect(s.camera).toEqual({ yaw: -35, pitch: 24 });
    await expect(viewBtn(page, "Iso")).toHaveAttribute("aria-pressed", "true");
    await expect(displayBtn(page, "Shaded")).toHaveAttribute("aria-pressed", "true");
    await expect(displayBtn(page, "Wire")).toHaveAttribute("aria-pressed", "false");
  });

  for (const name of ["Front", "Top", "Right", "Iso"] as const) {
    test(`${name} button turns the camera to the ${name} view`, async ({ designer: page }) => {
      if (name === "Iso") await viewBtn(page, "Front").click(); // leave Iso first
      await viewBtn(page, name).click();
      await expect(viewBtn(page, name)).toHaveAttribute("aria-pressed", "true");
      await poll(page, (s) => s.view).toBe(VIEWS[name].view);
      await poll(page, (s) => s.camera).toEqual({ yaw: VIEWS[name].yaw, pitch: VIEWS[name].pitch });
    });
  }

  test("only one view button is pressed at a time", async ({ designer: page }) => {
    await viewBtn(page, "Right").click();
    for (const n of ["Iso", "Front", "Top"] as const)
      await expect(viewBtn(page, n)).toHaveAttribute("aria-pressed", "false");
  });

  test("a view change moves the picture", async ({ designer: page }) => {
    const before = await viewImage(page);
    await viewBtn(page, "Top").click();
    await settle(page);
    expect((await viewImage(page)).equals(before)).toBe(false);
  });

  test("dragging the model orbits it and clears the view button", async ({ designer: page }) => {
    const b = (await view3d(page).boundingBox())!;
    const x = b.x + b.width * 0.5, y = b.y + b.height * 0.85;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y, { steps: 6 });
    await page.mouse.move(x + 120, y + 20, { steps: 6 });
    await page.mouse.up();
    await poll(page, (s) => s.view).toBeNull();
    await poll(page, (s) => s.camera!.yaw).not.toBe(-35);
    for (const n of ["Iso", "Front", "Top", "Right"] as const)
      await expect(viewBtn(page, n)).toHaveAttribute("aria-pressed", "false");
  });

  test("arrow keys orbit the model", async ({ designer: page }) => {
    await view3d(page).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await poll(page, (s) => s.camera!.yaw).toBeGreaterThan(-35);
    await poll(page, (s) => s.view).toBeNull();
    await page.keyboard.press("ArrowUp");
    await poll(page, (s) => s.camera!.pitch).toBeGreaterThan(24);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await poll(page, (s) => s.camera!.yaw).toBeLessThan(-35);
  });

  test("scroll wheel zooms the view", async ({ designer: page }) => {
    const before = await viewImage(page);
    const b = (await view3d(page).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(300);
    expect((await viewImage(page)).equals(before)).toBe(false);
    expect((await state(page)).camera).toEqual({ yaw: -35, pitch: 24 });
  });

  test("Fit re-frames the model and keeps the current angle", async ({ designer: page }) => {
    await viewBtn(page, "Top").click();
    await settle(page);
    const b = (await view3d(page).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.wheel(0, -500);
    await page.waitForTimeout(300);
    const zoomed = await viewImage(page);
    await fitBtn(page).click();
    await settle(page);
    expect((await viewImage(page)).equals(zoomed)).toBe(false);
    expect((await state(page)).camera).toEqual({ yaw: 0, pitch: 90 });
  });

  test("Wire shows the edges only; Shaded brings the faces back", async ({ designer: page }) => {
    const shaded = await viewImage(page);
    await displayBtn(page, "Wire").click();
    await expect(displayBtn(page, "Wire")).toHaveAttribute("aria-pressed", "true");
    await expect(displayBtn(page, "Shaded")).toHaveAttribute("aria-pressed", "false");
    expect((await state(page)).display).toBe("wire");
    expect((await viewImage(page)).equals(shaded)).toBe(false);
    await displayBtn(page, "Shaded").click();
    expect((await state(page)).display).toBe("shaded");
    await expect(displayBtn(page, "Shaded")).toHaveAttribute("aria-pressed", "true");
  });

  test("clicking the model selects a part and highlights it", async ({ designer: page }) => {
    const before = await viewImage(page);
    await view3d(page).click({ position: await centre(page) });
    await poll(page, (s) => s.selected).not.toBeNull();
    const s = await state(page);
    expect(s.parts.map((p) => p.name)).toContain(s.selected);
    expect((await viewImage(page)).equals(before)).toBe(false);
    await tabBtn(page, "Parts").click();
    await expect(partRow(page, s.selected!)).toHaveAttribute("aria-pressed", "true");
    await tabBtn(page, "Details").click();
    await expect(panel(page).getByText("Material", { exact: true })).toBeVisible();
  });

  test("clicking the selected part again clears the selection", async ({ designer: page }) => {
    const pos = await centre(page);
    await view3d(page).click({ position: pos });
    await poll(page, (s) => s.selected).not.toBeNull();
    await view3d(page).click({ position: pos });
    await poll(page, (s) => s.selected).toBeNull();
  });

  test("clicking empty space clears the selection", async ({ designer: page }) => {
    await view3d(page).click({ position: await centre(page) });
    await poll(page, (s) => s.selected).not.toBeNull();
    // 15% down the view, centred: empty in the default Iso framing (README, "Behaviour the specs check").
    const b = (await view3d(page).boundingBox())!;
    await view3d(page).click({ position: { x: b.width * 0.5, y: b.height * 0.15 } });
    await poll(page, (s) => s.selected).toBeNull();
  });

  test("screenshots", async ({ browser }) => {
    await shots(browser, "viewer-top-wire", async (page) => {
      await viewBtn(page, "Top").click();
      await displayBtn(page, "Wire").click();
    });
  });
});

/** The middle of the 3D view, where the model is. */
async function centre(page: import("@playwright/test").Page) {
  const b = (await view3d(page).boundingBox())!;
  return { x: b.width / 2, y: b.height / 2 };
}
