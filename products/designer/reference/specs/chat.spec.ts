import { test, expect, state, poll, shots, chatLog, composer, sendBtn, versionChip, VERSIONS } from "./fixture";

test.describe("chat", () => {
  test("the thread opens with the sample conversation", async ({ designer: page }) => {
    const m = (await state(page)).messages;
    expect(m.map((x) => x.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(m[0].text).toBe("Make the conveyor 200 mm wider and keep the rollers evenly spaced.");
    expect(m[1].text).toContain("Alternative A");
    expect(m[2].text).toBe("Now make the original 600 mm longer with four more rollers.");
    expect(m[3].text).toContain("Alternative B");
    await expect(chatLog(page).getByText("Make the conveyor 200 mm wider and keep the rollers evenly spaced.")).toBeVisible();
    await expect(chatLog(page).getByText("You", { exact: true }).first()).toBeVisible();
    expect((await state(page)).busy).toBe(false);
  });

  test("the first message carries its Vault reference", async ({ designer: page }) => {
    await expect(chatLog(page).getByText("palletizer-frame.step · Vault")).toBeVisible();
  });

  test("Send is disabled until there is text", async ({ designer: page }) => {
    await expect(sendBtn(page)).toBeDisabled();
    await composer(page).fill("   ");
    await expect(sendBtn(page)).toBeDisabled();
    await composer(page).fill("Make it 200 mm wider");
    await expect(sendBtn(page)).toBeEnabled();
    await composer(page).fill("");
    await expect(sendBtn(page)).toBeDisabled();
  });

  test("sending adds your message, clears the composer and shows the busy state", async ({ designer: page }) => {
    await composer(page).fill("Make an alternative in stainless steel");
    await sendBtn(page).click();
    const s = await state(page);
    expect(s.messages).toHaveLength(5);
    expect(s.messages[4]).toEqual({ role: "user", text: "Make an alternative in stainless steel" });
    expect(s.busy).toBe(true);
    await expect(composer(page)).toHaveValue("");
    await expect(sendBtn(page)).toBeDisabled();
    await expect(chatLog(page).getByText("Make an alternative in stainless steel")).toBeVisible();
    await poll(page, (x) => x.busy).toBe(false);
  });

  test("the reply arrives and adds a new version, Alternative C", async ({ designer: page }) => {
    await composer(page).fill("Make an alternative in stainless steel");
    await sendBtn(page).click();
    await poll(page, (x) => x.messages.length).toBe(6);
    const s = await state(page);
    expect(s.messages[5].role).toBe("assistant");
    expect(s.messages[5].text).toContain("Alternative C");
    expect(s.versions).toEqual([...VERSIONS, "Alternative C"]);
    await expect(versionChip(page, "Alternative C")).toBeVisible();
    expect(s.busy).toBe(false);
  });

  test("each edit adds a version: two edits make Alternative C and D", async ({ designer: page }) => {
    await composer(page).fill("Make it 100 mm taller");
    await sendBtn(page).click();
    await poll(page, (x) => x.versions.length).toBe(4);
    await composer(page).fill("Hide the guard rails in a new version");
    await sendBtn(page).click();
    await poll(page, (x) => x.versions.length).toBe(5);
    expect((await state(page)).versions).toEqual([...VERSIONS, "Alternative C", "Alternative D"]);
    await expect(versionChip(page, "Alternative D")).toBeVisible();
    expect((await state(page)).messages).toHaveLength(8);
  });

  test("Enter sends; Shift+Enter makes a new line", async ({ designer: page }) => {
    await composer(page).fill("First line");
    await composer(page).press("Shift+Enter");
    expect((await state(page)).messages).toHaveLength(4);
    await composer(page).press("Enter");
    const s = await state(page);
    expect(s.messages).toHaveLength(5);
    expect(s.messages[4].role).toBe("user");
    expect(s.messages[4].text).toContain("First line");
    await poll(page, (x) => x.busy).toBe(false);
  });

  test("a second message is not sent while the reply is pending", async ({ designer: page }) => {
    await composer(page).fill("Make it 200 mm wider");
    await composer(page).press("Enter");
    expect((await state(page)).busy).toBe(true);
    await composer(page).fill("And paint it blue");
    await composer(page).press("Enter");
    expect((await state(page)).messages.filter((m) => m.role === "user")).toHaveLength(3);
    await poll(page, (x) => x.busy).toBe(false);
    const s = await state(page);
    expect(s.messages).toHaveLength(6);
    expect(s.versions).toHaveLength(4);
  });

  test("your text is shown as text, not HTML", async ({ designer: page }) => {
    await composer(page).fill("<b>bold</b> & more");
    await sendBtn(page).click();
    await expect(chatLog(page).getByText("<b>bold</b> & more")).toBeVisible();
    expect((await state(page)).messages[4].text).toBe("<b>bold</b> & more");
    await expect(chatLog(page).locator("b", { hasText: "bold" })).toHaveCount(0);
  });

  test("screenshots", async ({ browser }) => {
    await shots(browser, "chat-after-edit", async (page) => {
      const desk = await composer(page).isVisible();
      const box = desk ? composer(page) : page.getByRole("textbox", { name: "Ask about this model" });
      await box.fill("Make an alternative in stainless steel");
      await box.press("Enter");
      await poll(page, (x) => x.busy).toBe(false);
    });
  });
});
