import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, type Launched } from "./launch";

// T6 acceptance (Lydia, written before the code): the Ask panel in the real Electron app, with the fake `claude`
// (fixtures/fake-claude.mjs, FRAG_CLAUDE_BIN). No real `claude` runs. Take a shot, ask, see the answer, the Seen and Assumed lists, the
// shot's thumbnail and the character; the thread is saved to <user data>/Local/threads/session-1/thread.json (paths, no pictures);
// closing Frag and starting it again on the SAME user-data folder restores the thread (launch({ home }) of launch.ts, T6).
// What the app must provide: see src/chat/t6-ask.test.tsx, src/shell/t6-ask-panel.test.tsx, src/native/threads.test.ts; main.cjs
// builds createThreads({ fs, path, userData, ownerPc: os.hostname(), now, readDataUrl }) and registers it with registerBridge.
// The recorded answer is the fake's (fake-claude.mjs, RECORDED).

const FAKE = fileURLToPath(new URL("./fixtures/fake-claude.mjs", import.meta.url));
const ANSWER = "Fake Claude: the shot shows the Frag window.";
const SEEN = ["the Frag window", "an empty viewing area"];
const ASSUMED = ["this is a test run"];

async function ready(run: Launched): Promise<Page> {
  await expect.poll(() => run.app.windows().length).toBe(2);
  const main = await run.app.firstWindow();
  await expect(main.getByTestId("shell")).toBeVisible();
  return main;
}
const threadFile = (run: Launched) => join(run.home, "user-data", "Local", "threads", "session-1", "thread.json");
const readThread = (run: Launched) => (existsSync(threadFile(run)) ? JSON.parse(readFileSync(threadFile(run), "utf8")) : null);

async function shotAndAsk(main: Page, question: string) {
  await expect(main.getByTestId("status-engine")).toHaveText("Engine: Claude (this PC)");
  await main.getByRole("button", { name: "Take shot" }).click();
  await expect(main.getByTestId("status-view")).toHaveText(/^Session 1 · Shot 1 · /);
  await main.getByLabel("Subject").selectOption({ label: "CAD" });
  await main.getByRole("textbox", { name: "Message" }).fill(question);
  await main.getByRole("button", { name: "Send" }).click();
  await expect(main.getByTestId("msg-frag").last()).toContainText(ANSWER, { timeout: 15_000 });
}

test("ask: the answer, Seen and Assumed lists, the shot thumbnail with its name, and Frag; then the thread is restored after a restart", async () => {
  const first = await launch({ env: { FRAG_CLAUDE_BIN: FAKE } });
  let second: Launched | undefined;
  try {
    const main = await ready(first);
    await expect(main.getByLabel("Subject")).toHaveValue("general");
    await shotAndAsk(main, "What is on the screen?");
    const frag = main.getByTestId("msg-frag").last();
    await expect(frag.getByTestId("msg-seen").getByRole("listitem")).toHaveText(SEEN);
    await expect(frag.getByTestId("msg-assumed").getByRole("listitem")).toHaveText(ASSUMED);
    await expect(frag.getByTestId("msg-character")).toHaveText("Frag");
    await expect(frag.getByTestId("msg-shot").locator("img")).toBeVisible();
    await expect(frag.getByTestId("msg-shot")).toContainText(/^Shot 1 · /);

    // saved by the main process: paths, no pictures
    await expect.poll(() => readThread(first)?.messages?.length ?? 0, { timeout: 10_000 }).toBe(2);
    const saved = readThread(first);
    expect(saved).toMatchObject({ id: "session-1", title: "Session 1", scope: "local" });
    expect(typeof saved.ownerPc).toBe("string");
    expect(saved.ownerPc.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(saved.updatedAt))).toBe(false);
    expect(saved.shots).toHaveLength(1);
    expect(saved.shots[0].path).toContain(join("user-data", "Local", "captures"));
    expect(existsSync(saved.shots[0].path)).toBe(true);
    expect(saved.messages[0]).toMatchObject({ role: "grant", text: "What is on the screen?", imagePath: saved.shots[0].path, subjectId: "cad" });
    expect(saved.messages[1]).toMatchObject({ role: "frag", text: ANSWER, seen: SEEN, assumed: ASSUMED, characterId: "frag", subjectId: "cad" });
    expect(readFileSync(threadFile(first), "utf8")).not.toContain("data:");

    await first.close({ keep: true });
    second = await launch({ env: { FRAG_CLAUDE_BIN: FAKE }, home: first.home });
    const again = await ready(second);
    await expect(again.getByRole("tab")).toHaveText([/^Session 1/]);
    const restored = again.getByTestId("msg-frag").last();
    await expect(restored).toContainText(ANSWER);
    await expect(restored.getByTestId("msg-seen").getByRole("listitem")).toHaveText(SEEN);
    await expect(restored.getByTestId("msg-assumed").getByRole("listitem")).toHaveText(ASSUMED);
    await expect(restored.getByTestId("msg-shot").locator("img")).toBeVisible();
    await expect(again.getByTestId("msg-grant")).toContainText("What is on the screen?");
    await expect(again.getByTestId("stage").locator("img")).toBeVisible();
    await expect(again.getByTestId("status-view")).toHaveText(/^Session 1 · Shot 1 · /);
    // the restored shot is reused by the next question (T6 item 6): no new shot, the same file
    await expect(again.getByTestId("status-engine")).toHaveText("Engine: Claude (this PC)");
    await again.getByRole("textbox", { name: "Message" }).fill("And now?");
    await again.getByRole("button", { name: "Send" }).click();
    await expect(again.getByTestId("msg-frag")).toHaveCount(2, { timeout: 15_000 });
    await expect(again.getByTestId("msg-frag").last()).toContainText(ANSWER);
    await expect.poll(() => readThread(second!)?.messages?.length ?? 0, { timeout: 10_000 }).toBe(4);
    const after = readThread(second);
    expect(after.messages[2].imagePath).toBe(saved.shots[0].path);
    expect(after.shots).toHaveLength(1);
  } finally {
    await first.close({ keep: second !== undefined }).catch(() => undefined);
    if (second) await second.close();
  }
});

test("a Shared thread stays Shared after a restart; a Local-only start has no thread files", async () => {
  const first = await launch({ env: { FRAG_CLAUDE_BIN: FAKE } });
  let second: Launched | undefined;
  try {
    const main = await ready(first);
    await expect(main.getByTestId("tab-badge")).toHaveText("Local");
    expect(readThread(first)).toBeNull(); // an empty session is not saved
    await shotAndAsk(main, "Share me");
    await main.getByRole("button", { name: "Share" }).click();
    await expect(main.getByRole("dialog", { name: "Include shots?" }).getByRole("button", { name: "Text only" })).toBeFocused();
    await main.getByRole("dialog").getByRole("button", { name: "Text only" }).click();
    await expect(main.getByTestId("tab-badge")).toHaveText("Shared");
    await expect(main.getByTestId("tab-badge")).toHaveAttribute("title", /waiting for host/);
    await expect.poll(() => readThread(first)?.scope, { timeout: 10_000 }).toBe("shared");
    expect(readThread(first).shots).toEqual([]);
    expect(readThread(first).messages.map((m: { text: string }) => m.text)).toEqual(["Share me", ANSWER]);
    await first.close({ keep: true });
    second = await launch({ env: { FRAG_CLAUDE_BIN: FAKE }, home: first.home });
    const again = await ready(second);
    await expect(again.getByTestId("tab-badge")).toHaveText("Shared");
    await expect(again.getByRole("button", { name: "Make local" })).toBeVisible();
    await expect(again.getByTestId("msg-frag").last()).toContainText(ANSWER);
    await again.getByRole("button", { name: "Make local" }).click();
    await expect(again.getByTestId("tab-badge")).toHaveText("Local");
    await expect.poll(() => readThread(second!)?.scope, { timeout: 10_000 }).toBe("local");
  } finally {
    await first.close({ keep: second !== undefined }).catch(() => undefined);
    if (second) await second.close();
  }
});

test("Ctrl+Shift+F focuses the message box in the app window", async () => {
  const run = await launch({ env: { FRAG_CLAUDE_BIN: FAKE } });
  try {
    const main = await ready(run);
    await expect(main.getByTestId("status-engine")).toHaveText("Engine: Claude (this PC)");
    await main.getByLabel("Subject").focus();
    await main.keyboard.press("Control+Shift+F");
    await expect(main.getByRole("textbox", { name: "Message" })).toBeFocused();
  } finally {
    await run.close();
  }
});
