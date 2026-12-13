import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { launch, type Launched } from "./launch";

// T4 acceptance (Lydia, written before the code): the Engine in the real Electron app, with the fake `claude`
// (e2e-electron/fixtures/fake-claude.mjs) given as FRAG_CLAUDE_BIN. No real `claude` runs; no Netting host is set (the default is empty).
// What the app must provide: main.cjs builds the engine with env = process.env, isPackaged = app.isPackaged, capturesDir =
// <user data>/Local/captures, a spawn wrapper over node:child_process; status-engine / ai-off / Send as in src/shell/engine-ui.test.tsx.
// The recorded answer below is the fake's (fake-claude.mjs, RECORDED.answer).

const FAKE = fileURLToPath(new URL("./fixtures/fake-claude.mjs", import.meta.url));
const ANSWER = "Fake Claude: the shot shows the Frag window.";
const OFF = "AI is off: no Netting host is reachable and this PC is not connected to Claude.";

async function ready(run: Launched): Promise<Page> {
  await expect.poll(() => run.app.windows().length).toBe(2);
  const main = await run.app.firstWindow();
  await expect(main.getByTestId("shell")).toBeVisible();
  return main;
}

test("FRAG_CLAUDE_BIN = the fake, signed in: Engine: Claude (this PC); a shot and a question return the recorded answer", async () => {
  const run = await launch({ env: { FRAG_CLAUDE_BIN: FAKE } });
  try {
    const main = await ready(run);
    await expect(main.getByTestId("status-engine")).toHaveText("Engine: Claude (this PC)");
    await expect(main.getByTestId("ai-off")).toHaveCount(0);
    await main.getByRole("button", { name: "Take shot" }).click();
    await expect(main.getByTestId("status-view")).toHaveText(/^Session 1 · Shot 1 · /);
    await main.getByRole("textbox", { name: "Message" }).fill("What is on the screen?");
    await main.getByRole("button", { name: "Send" }).click();
    await expect(main.getByTestId("msg-frag").last()).toContainText(ANSWER, { timeout: 15_000 });
    await expect(main.getByTestId("msg-grant").locator("img")).toBeVisible();
  } finally {
    await run.close();
  }
});

test("signed out (FAKE_CLAUDE_SIGNED_OUT=1): AI off, no Send, the reason", async () => {
  const run = await launch({ env: { FRAG_CLAUDE_BIN: FAKE, FAKE_CLAUDE_SIGNED_OUT: "1" } });
  try {
    const main = await ready(run);
    await expect(main.getByTestId("status-engine")).toHaveText("AI off");
    await expect(main.getByRole("button", { name: "Send" })).toHaveCount(0);
    await expect(main.getByTestId("ai-off")).toHaveText(OFF);
  } finally {
    await run.close();
  }
});

test("the bridge: window.frag.engine.status() says claude, and ask() refuses a path outside the captures folder", async () => {
  const run = await launch({ env: { FRAG_CLAUDE_BIN: FAKE } });
  try {
    const main = await ready(run);
    type Frag = { engine: { status(): Promise<{ route: string }>; ask(r: { prompt: string; imagePath?: string }): Promise<{ answer: string; seen: string[]; assumed: string[] }> } };
    expect(await main.evaluate(() => (window as unknown as { frag: Frag }).frag.engine.status())).toMatchObject({ route: "claude" });
    const refused = await main.evaluate(() =>
      (window as unknown as { frag: Frag }).frag.engine.ask({ prompt: "q", imagePath: "/etc/passwd" }).then(
        () => "answered",
        (e: Error) => e.message,
      ),
    );
    expect(refused).toMatch(/captures folder/);
    const ok = await main.evaluate(() => (window as unknown as { frag: Frag }).frag.engine.ask({ prompt: "q" }));
    expect(ok).toEqual({ answer: ANSWER, seen: ["the Frag window", "an empty viewing area"], assumed: ["this is a test run"] });
  } finally {
    await run.close();
  }
});

test("a PC with no usable program: a missing FRAG_CLAUDE_BIN is AI off, not an error page", async () => {
  const run = await launch({ env: { FRAG_CLAUDE_BIN: "/nonexistent/claude", PATH: "/nonexistent" } });
  try {
    const main = await ready(run);
    await expect(main.getByTestId("status-engine")).toHaveText("AI off");
    await expect(main.getByTestId("ai-off")).toHaveText(OFF);
  } finally {
    await run.close();
  }
});
