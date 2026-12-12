// T8a (Lydia, written before the code): Collide's Frag adapter in the real Electron app. Contract: src/frag/FragDock.test.tsx
// (button, dock, wiring), src/frag/main.test.ts (capture, engine), src/frag/preload.test.ts (window.fragHost).
// No real `claude` is ever run: FRAG_CLAUDE_BIN is Frag's fake (products/frag/app/e2e-electron/fixtures/fake-claude.mjs), honoured
// because Collide is not packaged in this test. Linux: `xvfb-run -a pnpm e2e:electron`.
import { expect, test } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./launch";

const FAKE_CLAUDE = fileURLToPath(new URL("../../../frag/app/e2e-electron/fixtures/fake-claude.mjs", import.meta.url));
// What fixtures/fake-claude.mjs answers (RECORDED there).
const ANSWER = "Fake Claude: the shot shows the Frag window.";

/** Width and height from a PNG's IHDR chunk. */
function pngSize(file: Buffer) {
  expect(file.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
}

async function withClaude<T>(bin: string, run: () => Promise<T>): Promise<T> {
  const before = process.env.FRAG_CLAUDE_BIN;
  process.env.FRAG_CLAUDE_BIN = bin;
  try {
    return await run();
  } finally {
    if (before === undefined) delete process.env.FRAG_CLAUDE_BIN;
    else process.env.FRAG_CLAUDE_BIN = before;
  }
}

test("Frag button opens the docked panel; a question is answered by the fake engine and the capture is only Collide's viewing area", async () => {
  const { app, userData, close } = await withClaude(FAKE_CLAUDE, () => launch());
  try {
    const page = await app.firstWindow();
    await expect(page.getByTestId("canvas")).toBeVisible();
    const button = page.getByTestId("frag-button");
    await expect(button).toBeVisible();
    await expect(button).toContainText("Frag");
    await expect(page.getByTestId("frag-dock")).toBeHidden();

    // The page has the Frag bridge and Collide's bridge is as it was.
    const keys = await page.evaluate(() => Object.keys((window as unknown as { fragHost: object }).fragHost).sort());
    expect(keys).toEqual(["ask", "capture", "status"]);

    await button.click();
    const dock = page.getByTestId("frag-dock");
    await expect(dock).toBeVisible();
    await expect(dock.getByTestId("frag-panel")).toBeVisible();

    await dock.getByRole("textbox", { name: "Message" }).fill("What is on screen?");
    await dock.getByRole("button", { name: "Send" }).click();
    await expect(dock.getByText(ANSWER)).toBeVisible({ timeout: 20000 });
    await expect(dock.getByTestId("msg-seen")).toContainText("the Frag window");
    await expect(dock.getByTestId("msg-assumed")).toContainText("this is a test run");
    const thumb = dock.getByTestId("msg-shot");
    await expect(thumb).toBeVisible();
    await expect(thumb).toContainText("Collide");

    // The capture: one PNG in <user data>/Frag/Local/captures, the size of the viewing area (not the window), the thumbnail's file.
    const dir = join(userData, "Frag", "Local", "captures");
    const files = readdirSync(dir).filter((f) => f.endsWith(".png"));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^collide-\d{8}-\d{6}\.png$/);
    const bytes = readFileSync(join(dir, files[0]));
    const { width, height } = pngSize(bytes);

    const dpr = await page.evaluate(() => window.devicePixelRatio);
    const box = (await page.getByTestId("viewing-area").boundingBox())!;
    const content = await app.evaluate(({ BrowserWindow }) => {
      const [w, h] = BrowserWindow.getAllWindows()[0].getContentSize();
      return { width: w, height: h };
    });
    // Collide's window size or smaller, and in fact only the viewing area: the sidebar and the dock are not in it.
    expect(width).toBeLessThanOrEqual(content.width * dpr);
    expect(height).toBeLessThanOrEqual(content.height * dpr);
    expect(width).toBeLessThan(content.width * dpr - 100);
    expect(Math.abs(width - box.width * dpr)).toBeLessThanOrEqual(2);
    expect(Math.abs(height - box.height * dpr)).toBeLessThanOrEqual(2);

    // The thumbnail shows that same file.
    const src = await thumb.getByRole("img").getAttribute("src");
    expect(src).toBe(`data:image/png;base64,${bytes.toString("base64")}`);
  } finally {
    await close();
  }
});

test("Collapse chat hides the dock and the conversation is there when it opens again", async () => {
  const { app, close } = await withClaude(FAKE_CLAUDE, () => launch());
  try {
    const page = await app.firstWindow();
    const dock = page.getByTestId("frag-dock");
    await page.getByTestId("frag-button").click();
    await dock.getByRole("textbox", { name: "Message" }).fill("Hello?");
    await dock.getByRole("button", { name: "Send" }).click();
    await expect(dock.getByText(ANSWER)).toBeVisible({ timeout: 20000 });
    await dock.getByRole("button", { name: "Collapse chat" }).click();
    await expect(dock).toBeHidden();
    await page.getByTestId("frag-button").click();
    await expect(dock.getByText(ANSWER)).toBeVisible();
  } finally {
    await close();
  }
});

test("with no Claude Code on this PC the panel says AI is off and offers no Send", async () => {
  const { app, close } = await withClaude(join(fileURLToPath(new URL(".", import.meta.url)), "no-such-claude"), () => launch());
  try {
    const page = await app.firstWindow();
    await page.getByTestId("frag-button").click();
    const dock = page.getByTestId("frag-dock");
    await expect(dock.getByTestId("ai-off")).toContainText("AI is off");
    await expect(dock.getByRole("button", { name: "Send" })).toHaveCount(0);
  } finally {
    await close();
  }
});

// Retest (Lydia): the capture overlay is Collide's own page but Frag's bridge is not for it.
test("the capture overlay page gets no window.fragHost (its frag:* IPC is refused in the main process, unit-tested)", async () => {
  const { app, close } = await launch({ fakeCapture: true });
  try {
    const page = await app.firstWindow();
    await expect(page.getByTestId("canvas")).toBeVisible();
    expect(await page.evaluate(() => typeof (window as unknown as { fragHost?: unknown }).fragHost)).toBe("object");
    const opened = app.waitForEvent("window");
    await page.getByTestId("new-snip").click();
    const overlay = await opened;
    await expect(overlay.getByTestId("overlay")).toBeVisible();
    expect(await overlay.evaluate(() => typeof (window as unknown as { fragHost?: unknown }).fragHost)).toBe("undefined");
    // No generic IPC handle exists in the overlay's world either.
    expect(await overlay.evaluate(() => [typeof (window as unknown as { ipcRenderer?: unknown }).ipcRenderer, typeof (window as unknown as { require?: unknown }).require])).toEqual(["undefined", "undefined"]);
  } finally {
    await close();
  }
});
