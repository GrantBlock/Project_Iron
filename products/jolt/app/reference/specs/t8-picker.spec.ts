// SPDX-License-Identifier: AGPL-3.0-only
import { expect, sources, test } from "../t8-helpers";

// T8 reference spec (Lydia, written before the app): the Picker on the prototype first (Frag's Add photo, `#picker`), then the app.
// Only structure the prototype really has. Not checked because the prototype differs or is silent: the exact title text (the
// prototype says "Jolt · pick for Frag (Add photo)", the SPEC "Jolt — choose for Frag: Add photo", checked in e2e/t8-picker.spec.ts),
// the Select label (the prototype's button carries the host's verb), the starting source, Enter. Item data, localPath, the request
// flow and limits by `sources`/`accept` are in the e2e specs. Test ids: test/T8-CONTRACT.md section 4.

test("it is a dialog whose title starts with Jolt and that names the host", async ({ page, openPicker }) => {
  await openPicker();
  const dlg = page.getByTestId("picker");
  await expect(dlg).toHaveAttribute("role", "dialog");
  await expect(page.getByTestId("picker-title")).toHaveText(/^Jolt/);
  await expect(dlg).toContainText("Frag");
});

test("the source tabs Recent, Clipboard, Local, Shared are one group named Source with exactly one pressed", async ({ page, openPicker }) => {
  await openPicker();
  const group = sources(page);
  await expect(group).toHaveAttribute("aria-label", "Source");
  const btns = group.getByRole("button");
  expect((await btns.allTextContents()).map((t) => t.trim())).toEqual(["Recent", "Clipboard", "Local", "Shared"]);
  const pressed = await btns.evaluateAll((els) => els.filter((e) => e.getAttribute("aria-pressed") === "true").length);
  expect(pressed).toBe(1);
});

test("a chip says what the host accepts", async ({ page, openPicker }) => {
  await openPicker();
  await expect(page.getByTestId("picker-accepts")).toHaveText(/^Accepts:/);
});

test("the grid shows cards: a name, then a line 'PC · app · time'", async ({ page, openPicker }) => {
  await openPicker();
  const cards = page.getByTestId("picker-card");
  expect(await cards.count()).toBeGreaterThan(0);
  const names = await page.getByTestId("picker-card-name").allTextContents();
  const metas = await page.getByTestId("picker-card-meta").allTextContents();
  expect(names.length).toBe(await cards.count());
  for (const n of names) expect(n.trim().length).toBeGreaterThan(0);
  for (const m of metas) expect(m.trim()).toMatch(/^.+ · .+ · .+$/);
});

test("nothing is selected at first: the line says so and the primary button is disabled", async ({ page, openPicker }) => {
  await openPicker();
  await expect(page.getByTestId("picker-selection")).toHaveText("Nothing selected");
  await expect(page.getByTestId("picker-select")).toBeDisabled();
  const sel = await page.getByTestId("picker-card").evaluateAll((els) => els.filter((e) => e.getAttribute("aria-selected") === "true").length);
  expect(sel).toBe(0);
});

test("clicking a card selects it (aria-selected), names it in the line, and enables the primary button", async ({ page, openPicker }) => {
  await openPicker();
  const first = page.getByTestId("picker-card").first();
  const name = ((await first.getByTestId("picker-card-name").textContent()) ?? "").trim();
  await first.click();
  await expect(first).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("picker-selection")).toHaveText(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · (Shared|Local|Clipboard) · from .+$`));
  await expect(page.getByTestId("picker-select")).toBeEnabled();
});

test("choosing another source clears the selection", async ({ page, openPicker }) => {
  await openPicker();
  await page.getByTestId("picker-card").first().click();
  await expect(page.getByTestId("picker-select")).toBeEnabled();
  const group = sources(page).getByRole("button");
  const other = (await group.evaluateAll((els) => els.findIndex((e) => e.getAttribute("aria-pressed") !== "true")));
  await group.nth(other).click();
  await expect(group.nth(other)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("picker-selection")).toHaveText("Nothing selected");
  await expect(page.getByTestId("picker-select")).toBeDisabled();
});

test("Cancel closes the picker", async ({ page, openPicker }) => {
  await openPicker();
  await page.getByTestId("picker-cancel").click();
  await expect(page.getByTestId("picker")).toBeHidden();
});

test("Esc closes the picker", async ({ page, openPicker }) => {
  await openPicker();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("picker")).toBeHidden();
});

test("the primary button with a card chosen closes the picker", async ({ page, openPicker }) => {
  await openPicker();
  await page.getByTestId("picker-card").first().click();
  await page.getByTestId("picker-select").click();
  await expect(page.getByTestId("picker")).toBeHidden();
});

test("a double-click on a card picks it and closes the picker", async ({ page, openPicker }) => {
  await openPicker();
  await page.getByTestId("picker-card").first().dblclick();
  await expect(page.getByTestId("picker")).toBeHidden();
});
