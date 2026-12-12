import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, type Launched } from "./launch";

// T7 acceptance (Lydia, written before the code), part A in the real Electron app, with the fake `claude` (fixtures/fake-claude.mjs, via
// FRAG_CLAUDE_BIN; no real `claude` runs). Open file with the made-up sample screen (fixtures/sample-screen.png, a generated pattern, no
// customer data): it joins the session, is shown, and a question about it carries an imagePath inside <user data>/Local/captures, which the
// saved thread shows. Contract: src/shell/t7-viewing-area.test.tsx (hidden input data-testid="file-input", bridge window.frag.view.capture).
// The Host sync part has no Electron test (three Electron instances are not cheap): packages/scope/t7-multi-instance.test.ts covers it.

const FAKE = fileURLToPath(new URL("./fixtures/fake-claude.mjs", import.meta.url));
const SAMPLE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "sample-screen.png");
const ANSWER = "Fake Claude: the shot shows the Frag window.";

async function ready(run: Launched): Promise<Page> {
  await expect.poll(() => run.app.windows().length).toBe(2);
  const main = await run.app.firstWindow();
  await expect(main.getByTestId("shell")).toBeVisible();
  return main;
}
const threadFile = (run: Launched) => join(run.home, "user-data", "Local", "threads", "session-1", "thread.json");

test("Open file (PNG): shown, Frag sees it, the question's imagePath is a file inside Local/captures", async () => {
  const run = await launch({ env: { FRAG_CLAUDE_BIN: FAKE } });
  try {
    const main = await ready(run);
    await expect(main.getByTestId("status-engine")).toHaveText("Engine: Claude (this PC)");
    for (const name of ["Open file", "Open web page"]) await expect(main.getByRole("button", { name })).toBeVisible();
    await main.getByTestId("file-input").setInputFiles(SAMPLE);
    await expect(main.getByTestId("status-view")).toHaveText("Session 1 · File · sample-screen.png");
    await expect(main.getByTestId("sees")).toHaveText("Frag sees: File · sample-screen.png");
    await expect(main.getByTestId("stage").getByRole("img")).toBeVisible();
    await main.getByRole("textbox", { name: "Message" }).fill("What is this picture?");
    await main.getByRole("button", { name: "Send" }).click();
    await expect(main.getByTestId("msg-frag").last()).toContainText(ANSWER, { timeout: 15_000 });
    await expect(main.getByTestId("msg-grant").locator("img")).toBeVisible();

    await expect.poll(() => (existsSync(threadFile(run)) ? JSON.parse(readFileSync(threadFile(run), "utf8")).messages.length : 0), { timeout: 10_000 }).toBe(2);
    const saved = JSON.parse(readFileSync(threadFile(run), "utf8"));
    const imagePath: string = saved.messages[0].imagePath;
    expect(imagePath).toContain(join("user-data", "Local", "captures") + sep);
    expect(existsSync(imagePath)).toBe(true);
    expect(readFileSync(imagePath).subarray(1, 4).toString()).toBe("PNG");
  } finally {
    await run.close();
  }
});

test("Open web page refuses a non-http address in the dialog", async () => {
  const run = await launch({ env: { FRAG_CLAUDE_BIN: FAKE } });
  try {
    const main = await ready(run);
    await main.getByRole("button", { name: "Open web page" }).click();
    const dlg = main.getByRole("dialog", { name: "Open web page" });
    await dlg.getByRole("textbox", { name: "Web address" }).fill("file:///etc/passwd");
    await dlg.getByRole("button", { name: "Open" }).click();
    await expect(dlg.getByRole("alert")).toContainText(/http/i);
    await expect(main.getByTestId("status-view")).toHaveText("Session 1 · No shots");
  } finally {
    await run.close();
  }
});
