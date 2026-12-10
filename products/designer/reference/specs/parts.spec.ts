import {
  test, expect, state, poll, shots, panel, tabBtn, partRow, eyeBtn, composer, versionChip, viewImage, PARTS,
} from "./fixture";

const SIZE = "Size L × W × H";
// Details for each part of the Original (prototype values; materials are (A) in the prototype).
const PART_DETAILS: Record<string, { bodies: string; size: string; material: string }> = {
  Frame: { bodies: "10", size: "2,400 × 780 × 700 mm", material: "Steel, painted (A)" },
  "Roller bed": { bodies: "14", size: "2,156 × 700 × 53 mm", material: "Steel tube (A)" },
  "Guard rails": { bodies: "8", size: "2,400 × 810 × 165 mm", material: "Steel plate (A)" },
  Gearbox: { bodies: "1", size: "230 × 250 × 250 mm", material: "Cast iron (A)" },
  "Drive motor": { bodies: "1", size: "330 × 205 × 210 mm", material: "Aluminum housing (A)" },
  "Control box": { bodies: "1", size: "300 × 160 × 420 mm", material: "Stainless steel (A)" },
};

test.describe("parts", () => {
  test.beforeEach(async ({ designer: page }) => {
    await tabBtn(page, "Parts").click();
  });

  test("Parts tab lists six parts with body counts", async ({ designer: page }) => {
    await expect(panel(page).getByText("6 parts", { exact: true })).toBeVisible();
    for (const p of PARTS) {
      const row = partRow(page, p.name);
      await expect(row).toBeVisible();
      await expect(row).toContainText(`${p.bodies} ${p.bodies === 1 ? "body" : "bodies"}`);
      await expect(row).toHaveAttribute("aria-pressed", "false");
    }
    expect((await state(page)).parts).toEqual(PARTS);
  });

  test("parts are listed in model order", async ({ designer: page }) => {
    const rows = panel(page).getByRole("button", { name: /^(Frame|Roller bed|Guard rails|Gearbox|Drive motor|Control box)\b/ });
    await expect(rows).toHaveCount(6);
    const names = await rows.evaluateAll((els) => els.map((e) => e.textContent || ""));
    PARTS.forEach((p, i) => expect(names[i].startsWith(p.name)).toBe(true));
  });

  test("clicking a part selects it and the composer names it", async ({ designer: page }) => {
    await partRow(page, "Frame").click();
    await expect(partRow(page, "Frame")).toHaveAttribute("aria-pressed", "true");
    await poll(page, (s) => s.selected).toBe("Frame");
    await tabBtn(page, "Chat").click();
    await expect(composer(page)).toHaveAttribute("placeholder", "Describe a change to the frame");
  });

  test("selecting another part moves the selection", async ({ designer: page }) => {
    await partRow(page, "Frame").click();
    await partRow(page, "Gearbox").click();
    await expect(partRow(page, "Gearbox")).toHaveAttribute("aria-pressed", "true");
    await expect(partRow(page, "Frame")).toHaveAttribute("aria-pressed", "false");
    await poll(page, (s) => s.selected).toBe("Gearbox");
  });

  test("clicking the selected part again clears the selection", async ({ designer: page }) => {
    await partRow(page, "Frame").click();
    await partRow(page, "Frame").click();
    await expect(partRow(page, "Frame")).toHaveAttribute("aria-pressed", "false");
    await poll(page, (s) => s.selected).toBeNull();
    await tabBtn(page, "Chat").click();
    await expect(composer(page)).toHaveAttribute("placeholder", "Describe a change or an alternative");
  });

  test("a part row can be selected with the keyboard", async ({ designer: page }) => {
    await partRow(page, "Drive motor").focus();
    await page.keyboard.press("Enter");
    await poll(page, (s) => s.selected).toBe("Drive motor");
  });

  test("the eye hides a part and shows it again", async ({ designer: page }) => {
    const before = await viewImage(page);
    await eyeBtn(page, "Hide", "Guard rails").click();
    await expect(eyeBtn(page, "Show", "Guard rails")).toBeVisible();
    let s = await state(page);
    expect(s.hidden).toEqual(["Guard rails"]);
    expect(s.parts.find((p) => p.name === "Guard rails")!.shown).toBe(false);
    expect((await viewImage(page)).equals(before)).toBe(false);
    expect(s.selected).toBeNull(); // the eye does not select the row

    await eyeBtn(page, "Show", "Guard rails").click();
    await expect(eyeBtn(page, "Hide", "Guard rails")).toBeVisible();
    s = await state(page);
    expect(s.hidden).toEqual([]);
  });

  test("several parts can be hidden at once", async ({ designer: page }) => {
    await eyeBtn(page, "Hide", "Guard rails").click();
    await eyeBtn(page, "Hide", "Control box").click();
    expect((await state(page)).hidden).toEqual(["Guard rails", "Control box"]);
  });

  test("hiding the selected part clears the selection", async ({ designer: page }) => {
    await partRow(page, "Frame").click();
    await eyeBtn(page, "Hide", "Frame").click();
    await poll(page, (s) => s.selected).toBeNull();
    await poll(page, (s) => s.hidden).toEqual(["Frame"]);
  });

  test("hidden parts stay hidden when switching versions", async ({ designer: page }) => {
    await eyeBtn(page, "Hide", "Guard rails").click();
    await versionChip(page, "Alternative A").click();
    expect((await state(page)).hidden).toEqual(["Guard rails"]);
    await expect(eyeBtn(page, "Show", "Guard rails")).toBeVisible();
  });
});

test.describe("details", () => {
  test("with nothing selected: version, parts, bodies, overall size in mm, units", async ({ designer: page }) => {
    await tabBtn(page, "Details").click();
    const p = panel(page);
    for (const t of ["Parts", "Bodies", SIZE, "Units"]) await expect(p.getByRole("term").getByText(t, { exact: true })).toBeVisible();
    await expect(p.getByRole("definition").getByText("2,925 × 985 × 885 mm", { exact: true })).toBeVisible();
    await expect(p.getByRole("definition").getByText("Millimeters", { exact: true })).toBeVisible();
    const d = (await state(page)).details;
    expect(d.title).toBe("Original");
    expect(d.rows).toEqual({ Parts: "6", Bodies: "35", [SIZE]: "2,925 × 985 × 885 mm", Units: "Millimeters" });
  });

  for (const [name, want] of Object.entries(PART_DETAILS)) {
    test(`${name}: bodies, size L × W × H in mm and material`, async ({ designer: page }) => {
      await tabBtn(page, "Parts").click();
      await partRow(page, name).click();
      await tabBtn(page, "Details").click();
      const p = panel(page);
      await expect(p.getByRole("definition").getByText(want.size, { exact: true })).toBeVisible();
      await expect(p.getByRole("definition").getByText(want.material, { exact: true })).toBeVisible();
      const d = (await state(page)).details;
      expect(d.title).toBe(name);
      expect(d.rows).toEqual({ Bodies: want.bodies, [SIZE]: want.size, Material: want.material });
    });
  }

  test("screenshots", async ({ browser }) => {
    await shots(browser, "parts", async (page) => {
      await tabBtn(page, "Parts").click();
      await partRow(page, "Frame").click();
      await eyeBtn(page, "Hide", "Guard rails").click();
    });
    await shots(browser, "details-gearbox", async (page) => {
      await tabBtn(page, "Parts").click();
      await partRow(page, "Gearbox").click();
      await tabBtn(page, "Details").click();
    });
  });
});
