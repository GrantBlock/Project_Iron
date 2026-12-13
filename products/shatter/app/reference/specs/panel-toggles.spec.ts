import { expect, test } from "../fixture";

// T1 reference: the left and right panel toggles of screen 1 (Live view, Main.dc.html) and screen 1c
// (Panels collapsed, Focus.dc.html). Runs on the screens and on the app.
//
// What the app must provide:
//   - a button named "Show or hide left panel" with aria-pressed "true"/"false" (left sidebar shown / hidden);
//   - a button named "Show or hide clipboard" with aria-pressed (the right sidebar, named as in the screens);
//   - the right sidebar is a complementary landmark named "Clipboard" (<aside aria-label="Clipboard">);
//   - the left sidebar is a complementary landmark of its own (any name), removed or hidden when its panel is hidden;
//   - window.__shatter.state().sidebar.left / .right follow the two buttons.

const LEFT = "Show or hide left panel";
const RIGHT = "Show or hide clipboard";

test("screen 1: the left and right panel buttons hide and show each panel on its own", async ({ page, open, state }) => {
  await open("Main");
  const left = page.getByRole("button", { name: LEFT, exact: true });
  const right = page.getByRole("button", { name: RIGHT, exact: true });
  const clipboard = page.getByRole("complementary", { name: "Clipboard", exact: true });
  const panels = page.getByRole("complementary");

  // Both panels open at the start.
  expect((await state()).sidebar).toEqual({ left: true, right: true });
  await expect(left).toHaveAttribute("aria-pressed", "true");
  await expect(right).toHaveAttribute("aria-pressed", "true");
  await expect(clipboard).toBeVisible();
  const both = await panels.count();
  expect(both).toBeGreaterThanOrEqual(2);

  // Hide the left panel: one landmark fewer, the Clipboard stays.
  await left.click();
  expect((await state()).sidebar).toEqual({ left: false, right: true });
  await expect(left).toHaveAttribute("aria-pressed", "false");
  await expect(right).toHaveAttribute("aria-pressed", "true");
  await expect(panels).toHaveCount(both - 1);
  await expect(clipboard).toBeVisible();

  // Show it again.
  await left.click();
  expect((await state()).sidebar).toEqual({ left: true, right: true });
  await expect(left).toHaveAttribute("aria-pressed", "true");
  await expect(panels).toHaveCount(both);

  // Hide the right panel: the Clipboard goes, the left panel stays.
  await right.click();
  expect((await state()).sidebar).toEqual({ left: true, right: false });
  await expect(right).toHaveAttribute("aria-pressed", "false");
  await expect(left).toHaveAttribute("aria-pressed", "true");
  await expect(clipboard).toHaveCount(0);
  await expect(panels).toHaveCount(both - 1);

  // Show it again.
  await right.click();
  expect((await state()).sidebar).toEqual({ left: true, right: true });
  await expect(right).toHaveAttribute("aria-pressed", "true");
  await expect(clipboard).toBeVisible();
  await expect(panels).toHaveCount(both);
});

test("screen 1c: with both panels collapsed, the two buttons bring each panel back", async ({ page, open, state }) => {
  await open("Focus");
  const left = page.getByRole("button", { name: LEFT, exact: true });
  const right = page.getByRole("button", { name: RIGHT, exact: true });
  const clipboard = page.getByRole("complementary", { name: "Clipboard", exact: true });
  const panels = page.getByRole("complementary");

  // Collapsed: no side panel at all, both buttons still there and not pressed.
  expect((await state()).sidebar).toEqual({ left: false, right: false });
  await expect(left).toBeVisible();
  await expect(right).toBeVisible();
  await expect(left).toHaveAttribute("aria-pressed", "false");
  await expect(right).toHaveAttribute("aria-pressed", "false");
  await expect(panels).toHaveCount(0);

  // The left panel comes back alone.
  await left.click();
  expect((await state()).sidebar).toEqual({ left: true, right: false });
  await expect(left).toHaveAttribute("aria-pressed", "true");
  await expect(panels).toHaveCount(1);
  await expect(clipboard).toHaveCount(0);

  // Then the right one.
  await right.click();
  expect((await state()).sidebar).toEqual({ left: true, right: true });
  await expect(right).toHaveAttribute("aria-pressed", "true");
  await expect(clipboard).toBeVisible();
  await expect(panels).toHaveCount(2);
});
