import { expect, test, type Page } from "@playwright/test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFakeRfb } from "../tests/fixtures/fake-rfb.mjs";
import { launch } from "./launch";

// T10 acceptance (Lydia, written before the code): the saved chat list against the running Electron app
// (`xvfb-run -a pnpm e2e:electron`): save a chat, close and reopen the app, open the chat: the VNC session to the node
// starts (T8's bridge) and the fake helper receives the chatRef. The UI names are those of e2e/t10-saved-chats.spec.ts
// (reference/HOOK.md, "Fields added in T10").
//
// What the app must provide (A, main process):
//   - Saved chats live on the host, per session: `<saveLocation>/<session slug>/saved-chats.json` (a JSON array of SavedChat,
//     src/native/savedChat.ts), written through the host storage, not in the renderer's localStorage. The user-data folder is
//     new on the second launch here, so only the save location can bring the chats back.
//   - env SHATTER_FAKE_CHAT_HELPER (read only with SHATTER_E2E=1, ignored by a packaged app) replaces the real helper adapter:
//     a file path → the fake helper is available and appends one JSON line per ChatRequest it receives
//     ({ "type": "show-chat", "node", "kind", "chatRef" }); the value "off" → no helper on the PC (R9).
//   - The node of the chat is 127.0.0.1 here, with a fake RFB server already answering on its port (nothing for the helper to
//     start): "Node and port" accepts this PC's own loopback address as well as the mesh's nodes (A; the cloud box has no
//     100.64.x address), as T8's shortcuts do. Open connects through the Shatter host's bridge `/vnc?target=127.0.0.1:<port>`.
type Hooked = {
  __shatter?: {
    state?: () => { activeSession: string | null; sessions: { id: string; name: string }[]; vnc: { state: string; target: string | null; viewOnly: boolean; frames: number }; savedChats: { id: string; label: string; kind: string; node: string; port: number; chatRef: string; pinned: boolean }[] };
  };
};
const URL1 = "https://claude.ai/code/session_01AbCdEf";
const freePort = () => 40000 + Math.floor(Math.random() * 20000);

const ready = (page: Page) => page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__shatter!.state!());
const chatsRegion = (page: Page) => page.getByTestId("sidebar").getByRole("region", { name: "Saved chats", exact: true });
const chatList = (page: Page) => chatsRegion(page).getByRole("list", { name: "Saved chats", exact: true });
const helperLines = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>) : []);

async function saveChat(page: Page, f: { name: string; node: string; ref: string }) {
  await chatsRegion(page).getByRole("button", { name: "Save chat", exact: true }).click();
  const d = page.getByRole("dialog", { name: "Save chat", exact: true });
  await d.getByRole("textbox", { name: "Name", exact: true }).fill(f.name);
  await d.getByRole("combobox", { name: "Type", exact: true }).selectOption("claude-code");
  await d.getByRole("textbox", { name: "Node and port", exact: true }).fill(f.node);
  await d.getByRole("textbox", { name: "Chat reference", exact: true }).fill(f.ref);
  await d.getByRole("button", { name: "Save", exact: true }).click();
}

test.skip(process.platform === "win32", "the fake RFB server and the helper log are POSIX-path based");

test("save a chat, reopen the app, open it: the VNC session starts and the fake helper receives the chatRef", async () => {
  const rfb = createFakeRfb({ width: 320, height: 240 });
  const vncPort = await rfb.listen(0, "127.0.0.1");
  const work = mkdtempSync(join(tmpdir(), "shatter-t10-"));
  const log = join(work, "helper.log");
  const saveLocation = join(work, "sessions");
  const settings = { mode: "host", port: freePort(), host: "", saveLocation };
  try {
    // First run: a session, a saved chat, and it is on the host's disk.
    const first = await launch({ isolateHome: true, env: { SHATTER_FAKE_CHAT_HELPER: log }, settings });
    let sessionName = "";
    try {
      const page = await first.app.firstWindow();
      await ready(page);
      await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
      await expect.poll(async () => (await state(page)).sessions.length).toBe(1);
      sessionName = (await state(page)).sessions[0].name;
      await saveChat(page, { name: "Pump HMI chat", node: `127.0.0.1:${vncPort}`, ref: URL1 });
      await expect(chatList(page).getByRole("button", { name: "Pump HMI chat", exact: true })).toBeVisible();
      expect((await state(page)).savedChats[0]).toMatchObject({ label: "Pump HMI chat", kind: "claude-code", node: "127.0.0.1", port: vncPort, chatRef: URL1, pinned: false });
    } finally {
      await first.close();
    }
    expect(helperLines(log)).toEqual([]);

    // One saved-chats.json under the save location, holding the chat (the app is closed, so the host wrote it to disk).
    const found = findSavedChats(saveLocation);
    expect(found).toHaveLength(1);
    const onDisk = JSON.parse(readFileSync(found[0], "utf8")) as Record<string, unknown>[];
    expect(onDisk).toHaveLength(1);
    expect(onDisk[0]).toMatchObject({ label: "Pump HMI chat", kind: "claude-code", node: "127.0.0.1", port: vncPort, chatRef: URL1, pinned: false });

    // Second run (new user-data folder): open the session, the chat is listed, Open starts VNC and asks the helper.
    const second = await launch({ isolateHome: true, env: { SHATTER_FAKE_CHAT_HELPER: log }, settings });
    try {
      const page = await second.app.firstWindow();
      await ready(page);
      await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: sessionName, exact: true }).click();
      await expect(chatList(page).getByRole("button", { name: "Pump HMI chat", exact: true })).toBeVisible();
      expect((await state(page)).vnc.state).toBe("none");
      expect(helperLines(log)).toEqual([]);

      await chatList(page).getByRole("button", { name: "Pump HMI chat", exact: true }).click();
      await expect(page.getByTestId("vnc-view")).toBeVisible();
      await expect.poll(async () => (await state(page)).vnc.state, { timeout: 20_000 }).toBe("connected");
      expect((await state(page)).vnc).toMatchObject({ target: `127.0.0.1:${vncPort}`, viewOnly: true });
      expect((await state(page)).vnc.frames).toBeGreaterThanOrEqual(1);
      await expect.poll(() => helperLines(log)).toEqual([{ type: "show-chat", node: "127.0.0.1", kind: "claude-code", chatRef: URL1 }]);
    } finally {
      await second.close();
    }
  } finally {
    await rfb.close();
    rmSync(work, { recursive: true, force: true });
  }
});

test("a saved-chats.json written by another PC with an unsafe chatRef never reaches the helper", async () => {
  const rfb = createFakeRfb({ width: 320, height: 240 });
  const vncPort = await rfb.listen(0, "127.0.0.1");
  const work = mkdtempSync(join(tmpdir(), "shatter-t10-"));
  const log = join(work, "helper.log");
  const saveLocation = join(work, "sessions");
  const settings = { mode: "host", port: freePort(), host: "", saveLocation };
  try {
    const first = await launch({ isolateHome: true, env: { SHATTER_FAKE_CHAT_HELPER: log }, settings });
    let sessionName = "";
    try {
      const page = await first.app.firstWindow();
      await ready(page);
      await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
      await expect.poll(async () => (await state(page)).sessions.length).toBe(1);
      sessionName = (await state(page)).sessions[0].name;
      await saveChat(page, { name: "Fine", node: `127.0.0.1:${vncPort}`, ref: URL1 });
      await expect(chatList(page).getByRole("button", { name: "Fine", exact: true })).toBeVisible();
    } finally {
      await first.close();
    }
    // The sync brings a file with a chatRef that would make the helper open another site.
    const file = findSavedChats(saveLocation)[0];
    const list = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>[];
    list[0].chatRef = "https://evil.example/code/session_01AbCdEf";
    writeFileSync(file, `${JSON.stringify(list, null, 2)}\n`);

    const second = await launch({ isolateHome: true, env: { SHATTER_FAKE_CHAT_HELPER: log }, settings });
    try {
      const page = await second.app.firstWindow();
      await ready(page);
      await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: sessionName, exact: true }).click();
      // (A) the unreadable file is reported (alert naming saved-chats.json) or the chat is listed but refused when opened.
      const btn = chatList(page).getByRole("button", { name: "Fine", exact: true });
      if (await btn.count()) {
        await btn.click();
        await expect(page.getByRole("alert").filter({ hasText: /chat reference/i })).toBeVisible();
      } else {
        await expect(page.getByRole("alert").filter({ hasText: /saved-chats\.json/ })).toBeVisible();
      }
      await page.waitForTimeout(800);
      expect(helperLines(log)).toEqual([]);
      expect((await state(page)).vnc.state).toBe("none");
    } finally {
      await second.close();
    }
  } finally {
    await rfb.close();
    rmSync(work, { recursive: true, force: true });
  }
});

test("without a helper (R9) Open still starts the VNC session and asks nobody", async () => {
  const rfb = createFakeRfb({ width: 320, height: 240 });
  const vncPort = await rfb.listen(0, "127.0.0.1");
  const work = mkdtempSync(join(tmpdir(), "shatter-t10-"));
  const log = join(work, "helper.log");
  const settings = { mode: "host", port: freePort(), host: "", saveLocation: join(work, "sessions") };
  try {
    const run = await launch({ isolateHome: true, env: { SHATTER_FAKE_CHAT_HELPER: "off" }, settings });
    try {
      const page = await run.app.firstWindow();
      await ready(page);
      await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
      await expect.poll(async () => (await state(page)).sessions.length).toBe(1);
      await saveChat(page, { name: "Pump HMI chat", node: `127.0.0.1:${vncPort}`, ref: URL1 });
      await chatList(page).getByRole("button", { name: "Pump HMI chat", exact: true }).click();
      await expect.poll(async () => (await state(page)).vnc.state, { timeout: 20_000 }).toBe("connected");
      await expect(page.getByRole("status").filter({ hasText: /helper/i })).toBeVisible();
      expect(helperLines(log)).toEqual([]);
    } finally {
      await run.close();
    }
  } finally {
    await rfb.close();
    rmSync(work, { recursive: true, force: true });
  }
});

function findSavedChats(root: string): string[] {
  const out: string[] = [];
  for (const d of readdirSync(root)) {
    const f = join(root, d, "saved-chats.json");
    if (existsSync(f)) out.push(f);
  }
  return out;
}
