import {
  test, expect, state, poll, shots, panel, tabBtn, partRow, versionStrip, versionChip, composer, VERSIONS,
} from "./fixture";

const SIZE = "Size L × W × H";

test.describe("versions", () => {
  test("the strip shows each version with a short note", async ({ designer: page }) => {
    for (const [name, note] of [["Original", "Vault v1"], ["Alternative A", "1,000 mm wide"], ["Alternative B", "3,000 mm long"]]) {
      await expect(versionChip(page, name)).toBeVisible();
      await expect(versionChip(page, name)).toContainText(note);
    }
    await expect(versionStrip(page).getByRole("button")).toHaveCount(3);
  });

  test("Original is current at the start", async ({ designer: page }) => {
    await expect(versionChip(page, "Original")).toHaveAttribute("aria-pressed", "true");
    await expect(versionChip(page, "Alternative A")).toHaveAttribute("aria-pressed", "false");
    await expect(versionChip(page, "Alternative B")).toHaveAttribute("aria-pressed", "false");
    const s = await state(page);
    expect(s.version).toBe("Original");
    expect(s.versions).toEqual(VERSIONS);
  });

  test("clicking a chip makes that version current in the strip and the header", async ({ designer: page }) => {
    await versionChip(page, "Alternative A").click();
    await expect(versionChip(page, "Alternative A")).toHaveAttribute("aria-pressed", "true");
    await expect(versionChip(page, "Original")).toHaveAttribute("aria-pressed", "false");
    expect((await state(page)).version).toBe("Alternative A");
    await expect(panel(page).getByText("Alternative A", { exact: true }).first()).toBeVisible();
  });

  test("Alternative A is 1,000 mm wide: overall width grows by 200 mm", async ({ designer: page }) => {
    await versionChip(page, "Alternative A").click();
    await tabBtn(page, "Details").click();
    const d = (await state(page)).details;
    expect(d.title).toBe("Alternative A");
    expect(d.rows[SIZE]).toBe("2,925 × 1,185 × 885 mm");
    await expect(panel(page).getByText("2,925 × 1,185 × 885 mm", { exact: true })).toBeVisible();
  });

  test("Alternative B is 600 mm longer and the roller bed has 18 bodies", async ({ designer: page }) => {
    await versionChip(page, "Alternative B").click();
    await tabBtn(page, "Details").click();
    const s = await state(page);
    expect(s.details.rows[SIZE]).toBe("3,525 × 985 × 885 mm");
    expect(s.details.rows.Bodies).toBe("39");
    expect(s.parts.find((p) => p.name === "Roller bed")!.bodies).toBe(18);
    await tabBtn(page, "Parts").click();
    await expect(partRow(page, "Roller bed")).toContainText("18 bodies");
  });

  test("switching back to Original restores its size", async ({ designer: page }) => {
    await versionChip(page, "Alternative B").click();
    await versionChip(page, "Original").click();
    await poll(page, (s) => s.version).toBe("Original");
    await poll(page, (s) => s.details.rows[SIZE]).toBe("2,925 × 985 × 885 mm");
    await poll(page, (s) => s.parts.find((p) => p.name === "Roller bed")!.bodies).toBe(14);
  });

  test("the selected part stays selected across versions", async ({ designer: page }) => {
    await tabBtn(page, "Parts").click();
    await partRow(page, "Roller bed").click();
    await versionChip(page, "Alternative B").click();
    await poll(page, (s) => s.selected).toBe("Roller bed");
    await tabBtn(page, "Details").click();
    await poll(page, (s) => s.details.rows.Bodies).toBe("18");
  });

  test("a version made in chat can be opened", async ({ designer: page }) => {
    await composer(page).fill("Make an alternative in stainless steel");
    await composer(page).press("Enter");
    await expect(versionChip(page, "Alternative C")).toBeVisible({ timeout: 10_000 });
    await versionChip(page, "Alternative C").click();
    await expect(versionChip(page, "Alternative C")).toHaveAttribute("aria-pressed", "true");
    await poll(page, (s) => s.version).toBe("Alternative C");
    await expect(panel(page).getByText("Alternative C", { exact: true }).first()).toBeVisible();
  });

  test("screenshots", async ({ browser }) => {
    await shots(browser, "versions-alt-b", async (page) => {
      await versionChip(page, "Alternative B").click();
      await tabBtn(page, "Details").click();
    });
  });
});
