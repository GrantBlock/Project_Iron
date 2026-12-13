// Grant 2026-12-12, in the real Electron shell: Save writes the tab's file straight into Downloads (no dialog), an
// untitled file under its first heading, and the tab takes that name; Save as shows the save dialog in Downloads and the
// tab takes the name chosen; Copy on a Markdown or PDF tab puts the file itself on the clipboard (Linux: a URI list).
import { expect, test, type ElectronApplication } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launch } from "./launch";

function answerSave(app: ElectronApplication, filePath: string | null) {
  return app.evaluate(({ dialog }, file) => {
    const d = dialog as unknown as { showSaveDialog: (...args: unknown[]) => Promise<unknown>; __asked?: unknown[] };
    d.showSaveDialog = async (...args: unknown[]) => {
      d.__asked = args;
      return file ? { canceled: false, filePath: file } : { canceled: true };
    };
  }, filePath);
}

test("a new text file: Save, Save as and Copy write real files", async () => {
  const { app, downloads, temp, close } = await launch();
  try {
    const page = await app.firstWindow();
    const ws = page.getByRole("region", { name: "Workspace" });
    await page.getByRole("complementary", { name: "Recents" }).getByRole("button", { name: "New file" }).click();
    await page.locator(".cm-content").click();
    await page.keyboard.insertText("# Pump notes\nCheck the skid.");

    // Save: Downloads/Pump notes.md, no dialog; the tab is Pump notes.md.
    await answerSave(app, null);
    await ws.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Saved Pump notes.md · Downloads");
    expect(readFileSync(join(downloads, "Pump notes.md"), "utf8")).toBe("# Pump notes\nCheck the skid.");
    await expect(page.getByRole("tab", { selected: true })).toContainText("Pump notes.md");
    expect(await app.evaluate(({ dialog }) => (dialog as unknown as { __asked?: unknown }).__asked ?? null)).toBeNull();

    // Copy: the file in Collide's temp folder, on the clipboard as a file.
    await ws.getByRole("button", { name: "Copy to clipboard", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Copied Pump notes.md · paste it into a chat");
    const copied = join(temp, "Collide-clipboard", "Pump notes.md");
    expect(readFileSync(copied, "utf8")).toBe("# Pump notes\nCheck the skid.");
    if (process.platform === "linux") {
      const uri = await app.evaluate(({ clipboard }) => clipboard.readBuffer("text/uri-list").toString());
      expect(uri.trim()).toBe(pathToFileURL(copied).href);
    }

    // Save as: the dialog starts in Downloads at the name; the tab takes the name chosen.
    const chosen = join(downloads, "Line 3 notes.md");
    await answerSave(app, chosen);
    await ws.getByRole("button", { name: "Save as" }).click();
    await page.getByRole("menu", { name: "Save as" }).getByRole("menuitem", { name: "MD", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText(`Saved ${chosen}`);
    const asked = (await app.evaluate(({ dialog }) => (dialog as unknown as { __asked: unknown[] }).__asked)) as { defaultPath: string }[];
    expect(asked[asked.length - 1].defaultPath).toBe(join(downloads, "Pump notes.md"));
    expect(existsSync(chosen)).toBe(true);
    await expect(page.getByRole("tab", { selected: true })).toContainText("Line 3 notes.md");

    // Save after Save as: the new name, in Downloads.
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText(" Done.");
    await page.keyboard.press("Control+s");
    await expect(page.getByRole("status")).toHaveText("Saved Line 3 notes.md · Downloads");
    expect(readFileSync(chosen, "utf8")).toBe("# Pump notes\nCheck the skid. Done.");
  } finally {
    await close();
  }
});
