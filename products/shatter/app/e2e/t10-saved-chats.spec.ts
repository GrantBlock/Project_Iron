import { expect, test, type Page } from "@playwright/test";
import { connect as tcpConnect } from "node:net";
import { createFakeRfb, type FakeRfb } from "../tests/fixtures/fake-rfb.mjs";

// T10 acceptance (Lydia, written before the app): the Saved chat list in the left panel, in the browser build (`pnpm e2e`),
// desktop 1440 × 900 and phone 390 × 844. The real chain (host storage, reopen the app, the bridge, the helper request) is in
// e2e-electron/t10-saved-chats.spec.ts; the model, the chatRef check, the helper request and the storage in
// src/native/savedChat.test.ts, src/native/helper/chat.test.ts and src/native/host/saved-chats-storage.test.ts.
//
// HOW THE BROWSER TEST STANDS IN (A): the dev build with `?fake&fakeVpn=1` (never in a production build) fakes the mesh (T3:
// Self pc-1 100.64.0.1, pc-2 100.64.0.2 online, pc-3 100.64.0.3 offline). noVNC is answered as in T8/T9 (page.routeWebSocket
// piped to tests/fixtures/fake-rfb.mjs). The Shatter helper is faked by a door on the shared `window.__shatterFake` object:
//   window.__shatterFake.chatHelper = {
//     available: boolean;                                        default true; false = no helper on the PC (R9)
//     requests: { node: string; kind: string; chatRef: string }[];   every ChatRequest the adapter was given, in order
//   }
// Saved chats of the browser build are kept per session in localStorage["shatter.savedChats"] = { [sessionId]: SavedChat[] }
// (A); on the desktop they are the host's saved-chats.json (D19). Sessions are kept in localStorage as in T2.
//
// What the app must provide (names are (A); the hook is in reference/HOOK.md, "Fields added in T10"):
//   - Left panel (data-testid="sidebar"): region "Saved chats" with button "Save chat" (disabled with no session in front) and a
//     list "Saved chats" of the ACTIVE session's chats: one listitem each with a button named exactly the label (that is Open),
//     the word "Claude Code" or "Agent Chat", the target "node:port", and a button "Options for <label>" opening a menu with the
//     menuitems "Rename", "Pin" / "Unpin" and "Delete". Order: pinned first, then newest first.
//   - "Save chat" opens dialog "Save chat": textbox "Name", combobox "Type" (options values "claude-code", "agent-chat"),
//     textbox "Node and port" (as T9: "pc-2:5900", a bare node uses the first of Settings → VNC ports, else 5900), textbox
//     "Chat reference", buttons "Save" and "Cancel". The node must be a node of the mesh (T9 rule). A bad name, node, port or
//     chatRef (parseChatRef) shows role="alert" and saves nothing; the dialog stays open.
//   - Rename shows a textbox "Chat name" (Enter saves). Delete asks nothing and removes the chat (A: deleting only removes the
//     saved entry, it never closes a chat on the other PC).
//   - Open (click the label): starts the VNC session to node:port in the active session's viewing area (T8's vnc-view, View only,
//     the same as T9's PortConnection, reused if that node:port is already open), and then asks the helper: chatHelper.requests
//     gets exactly { node, kind, chatRef }. With chatHelper.available false the VNC session still opens and role="status" says
//     the desktop was opened without the helper (the text mentions "helper"). A chat whose chatRef fails parseChatRef (a record
//     synced from another PC) never reaches the helper: role="alert" mentioning "chat reference", no helper request.
type SC = { id: string; label: string; kind: string; node: string; port: number; chatRef: string; pinned: boolean };
type St = {
  activeSession: string | null;
  sessions: { id: string; name: string }[];
  vpn: { state: string };
  vnc: { state: string; target: string | null; viewOnly: boolean };
  portConnections: { node: string; port: number; kind: string; target: string }[];
  savedChats: SC[];
};
type W = {
  __shatter?: { state?: () => St };
  __shatterFake?: { chatHelper: { available: boolean; requests: { node: string; kind: string; chatRef: string }[] } };
};

const URL1 = "https://claude.ai/code/session_01AbCdEf";
const URL2 = "https://claude.ai/chat/0b9c1e52-6f1a-4c33-9d1e-aa11bb22cc33";
let fake: FakeRfb;
let fakePort = 0;
const targets: string[] = [];
test.beforeEach(async () => {
  fake = createFakeRfb({ width: 320, height: 240 });
  fakePort = await fake.listen(0, "127.0.0.1");
  targets.length = 0;
});
test.afterEach(async () => {
  await fake.close();
});

async function wire(page: Page) {
  await page.routeWebSocket(/\/vnc\?target=/, (ws) => {
    targets.push(new URL(ws.url()).searchParams.get("target") ?? "");
    const sock = tcpConnect(fakePort, "127.0.0.1");
    sock.on("data", (d) => ws.send(d));
    sock.on("close", () => ws.close());
    sock.on("error", () => ws.close());
    ws.onMessage((m) => sock.write(typeof m === "string" ? Buffer.from(m, "binary") : m));
    ws.onClose(() => sock.destroy());
  });
}
async function waitHook(page: Page) {
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function" && !!(window as unknown as W).__shatterFake?.chatHelper);
}
async function open(page: Page) {
  await wire(page);
  await page.goto("/?fake&fakeVpn=1");
  await waitHook(page);
}
const state = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!());
const requests = (page: Page) => page.evaluate(() => (window as unknown as W).__shatterFake!.chatHelper.requests.map((r) => ({ ...r })));
const sidebar = (page: Page) => page.getByTestId("sidebar");
const sessionsAside = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const chatsRegion = (page: Page) => sidebar(page).getByRole("region", { name: "Saved chats", exact: true });
const chatList = (page: Page) => chatsRegion(page).getByRole("list", { name: "Saved chats", exact: true });
const item = (page: Page, label: string) => chatList(page).getByRole("listitem").filter({ has: page.getByRole("button", { name: label, exact: true }) });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Save chat", exact: true });

async function showLeft(page: Page) {
  if (!(await sessionsAside(page).isVisible())) await page.getByRole("button", { name: "Show or hide left panel" }).click();
}
async function newSession(page: Page) {
  await showLeft(page);
  const before = (await state(page)).sessions.length;
  await sessionsAside(page).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(before + 1);
}
async function connectVpn(page: Page) {
  await showLeft(page);
  await sidebar(page).getByRole("button", { name: "Connect", exact: true }).click();
  await expect.poll(async () => (await state(page)).vpn.state, { timeout: 8000 }).toBe("connected");
}
async function ready(page: Page) {
  await open(page);
  await newSession(page);
  await connectVpn(page);
}
async function saveChat(page: Page, f: { name: string; type?: string; node: string; ref: string }) {
  await showLeft(page);
  await chatsRegion(page).getByRole("button", { name: "Save chat", exact: true }).click();
  const d = dialog(page);
  await expect(d).toBeVisible();
  await d.getByRole("textbox", { name: "Name", exact: true }).fill(f.name);
  await d.getByRole("combobox", { name: "Type", exact: true }).selectOption(f.type ?? "claude-code");
  await d.getByRole("textbox", { name: "Node and port", exact: true }).fill(f.node);
  await d.getByRole("textbox", { name: "Chat reference", exact: true }).fill(f.ref);
  await d.getByRole("button", { name: "Save", exact: true }).click();
}
async function menu(page: Page, label: string, name: string) {
  await item(page, label).getByRole("button", { name: `Options for ${label}`, exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}
const labels = async (page: Page) => (await state(page)).savedChats.map((c) => c.label);

test.describe("T10 Saved chats (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("starts empty, the helper door is test-only, and Save chat needs a session", async ({ page }) => {
    await open(page);
    expect((await state(page)).savedChats).toEqual([]);
    expect(await requests(page)).toEqual([]);
    await showLeft(page);
    await expect(chatsRegion(page).getByRole("button", { name: "Save chat", exact: true })).toBeDisabled();
    await newSession(page);
    await expect(chatsRegion(page).getByRole("button", { name: "Save chat", exact: true })).toBeEnabled();
    await page.goto("/");
    await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
    expect(await page.evaluate(() => typeof (window as unknown as W).__shatterFake)).toBe("undefined");
  });

  test("save a Claude Code chat and an Agent Chat chat; the list and the hook show node, port and chatRef", async ({ page }) => {
    await ready(page);
    await saveChat(page, { name: "Pump HMI chat", node: "pc-2:5901", ref: URL1 });
    await expect(dialog(page)).toBeHidden();
    await saveChat(page, { name: "Agent for cell 3", type: "agent-chat", node: "pc-2", ref: "chat_9f3A-21" });
    await expect(chatList(page).getByRole("listitem")).toHaveCount(2);
    const st = await state(page);
    expect(st.savedChats.map((c) => ({ label: c.label, kind: c.kind, node: c.node, port: c.port, chatRef: c.chatRef, pinned: c.pinned }))).toEqual([
      { label: "Agent for cell 3", kind: "agent-chat", node: "pc-2", port: 5900, chatRef: "chat_9f3A-21", pinned: false },
      { label: "Pump HMI chat", kind: "claude-code", node: "pc-2", port: 5901, chatRef: URL1, pinned: false },
    ]);
    expect(new Set(st.savedChats.map((c) => c.id)).size).toBe(2);
    const row = item(page, "Pump HMI chat");
    await expect(row).toContainText("Claude Code");
    await expect(row).toContainText("pc-2:5901");
    await expect(item(page, "Agent for cell 3")).toContainText("Agent Chat");
    expect(st.savedChats.every((c) => c.id.length > 0)).toBe(true);
  });

  test("pin moves a chat to the top; Unpin puts it back; rename keeps everything else", async ({ page }) => {
    await ready(page);
    await saveChat(page, { name: "One", node: "pc-2", ref: URL1 });
    await saveChat(page, { name: "Two", node: "pc-2", ref: URL2 });
    expect(await labels(page)).toEqual(["Two", "One"]);
    await menu(page, "One", "Pin");
    expect(await labels(page)).toEqual(["One", "Two"]);
    expect((await state(page)).savedChats[0].pinned).toBe(true);
    await item(page, "One").getByRole("button", { name: "Options for One", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "Unpin", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await menu(page, "One", "Rename");
    const box = chatsRegion(page).getByRole("textbox", { name: "Chat name", exact: true });
    await box.fill("Pump HMI");
    await box.press("Enter");
    const st = await state(page);
    expect(st.savedChats[0]).toMatchObject({ label: "Pump HMI", chatRef: URL1, node: "pc-2", port: 5900, pinned: true });
    await menu(page, "Pump HMI", "Unpin");
    expect(await labels(page)).toEqual(["Two", "Pump HMI"]);
  });

  test("rename refuses an empty name; delete removes only that chat", async ({ page }) => {
    await ready(page);
    await saveChat(page, { name: "One", node: "pc-2", ref: URL1 });
    await saveChat(page, { name: "Two", node: "pc-2", ref: URL2 });
    await menu(page, "One", "Rename");
    const box = chatsRegion(page).getByRole("textbox", { name: "Chat name", exact: true });
    await box.fill("   ");
    await box.press("Enter");
    expect(await labels(page)).toEqual(["Two", "One"]);
    await page.keyboard.press("Escape");
    await menu(page, "Two", "Delete");
    await expect(chatList(page).getByRole("listitem")).toHaveCount(1);
    expect(await labels(page)).toEqual(["One"]);
    expect(await requests(page)).toEqual([]);
    expect((await state(page)).vnc.state).toBe("none");
  });

  test("saved chats belong to their session", async ({ page }) => {
    await ready(page);
    await saveChat(page, { name: "One", node: "pc-2", ref: URL1 });
    await newSession(page);
    expect(await labels(page)).toEqual([]);
    const st = await state(page);
    const first = st.sessions.find((s) => s.id !== st.activeSession)!;
    await sessionsAside(page).getByRole("button", { name: first.name, exact: true }).click();
    await expect.poll(async () => labels(page)).toEqual(["One"]);
  });

  test("a bad chatRef, node or port is refused with an alert and nothing is saved", async ({ page }) => {
    await ready(page);
    const bad: { node: string; ref: string; type?: string }[] = [
      { node: "pc-2", ref: "https://evil.example/code/session_01AbCdEf" },
      { node: "pc-2", ref: "http://claude.ai/code/session_01AbCdEf" },
      { node: "pc-2", ref: "https://claude.ai.evil.example/code/session_01AbCdEf" },
      { node: "pc-2", ref: "https://claude.ai@evil.example/code/session_01AbCdEf" },
      { node: "pc-2", ref: "file:///C:/Windows/System32/calc.exe" },
      { node: "pc-2", ref: "calc.exe" },
      { node: "pc-2", ref: "", type: "agent-chat" },
      { node: "pc-2", ref: "../../etc/passwd", type: "agent-chat" },
      { node: "pc-2", ref: "https://claude.ai/code/session_01AbCdEf", type: "agent-chat" },
      { node: "evil.example:5900", ref: URL1 },
      { node: "pc-2:0", ref: URL1 },
      { node: "pc-2:70000", ref: URL1 },
    ];
    await showLeft(page);
    await chatsRegion(page).getByRole("button", { name: "Save chat", exact: true }).click();
    const d = dialog(page);
    for (const b of bad) {
      await d.getByRole("textbox", { name: "Name", exact: true }).fill("Bad");
      await d.getByRole("combobox", { name: "Type", exact: true }).selectOption(b.type ?? "claude-code");
      await d.getByRole("textbox", { name: "Node and port", exact: true }).fill(b.node);
      await d.getByRole("textbox", { name: "Chat reference", exact: true }).fill(b.ref);
      await d.getByRole("button", { name: "Save", exact: true }).click();
      await expect(d.getByRole("alert"), JSON.stringify(b)).toBeVisible();
      await expect(d).toBeVisible();
      expect((await state(page)).savedChats, JSON.stringify(b)).toEqual([]);
    }
    await d.getByRole("textbox", { name: "Node and port", exact: true }).fill("evil.example:5900");
    await d.getByRole("textbox", { name: "Chat reference", exact: true }).fill(URL1);
    await d.getByRole("button", { name: "Save", exact: true }).click();
    await expect(d.getByRole("alert")).toContainText(/tailnet/i);
    await d.getByRole("textbox", { name: "Chat reference", exact: true }).fill("https://evil.example/x");
    await d.getByRole("textbox", { name: "Node and port", exact: true }).fill("pc-2");
    await d.getByRole("button", { name: "Save", exact: true }).click();
    await expect(d.getByRole("alert")).toContainText(/chat reference/i);
    await d.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(d).toBeHidden();
    expect((await state(page)).savedChats).toEqual([]);
  });

  test("saved chats survive a reload; Open starts the VNC session on that node and the helper gets the chatRef", async ({ page }) => {
    await ready(page);
    await saveChat(page, { name: "Pump HMI chat", node: "pc-2:5901", ref: URL1 });
    const sessionName = (await state(page)).sessions[0].name;
    await page.reload();
    await waitHook(page);
    expect((await state(page)).savedChats).toEqual([]); // no session in front after a start
    await showLeft(page);
    await sessionsAside(page).getByRole("button", { name: sessionName, exact: true }).click();
    await connectVpn(page);
    await expect.poll(async () => labels(page)).toEqual(["Pump HMI chat"]);
    expect(await requests(page)).toEqual([]);
    expect((await state(page)).vnc.state).toBe("none");

    await chatList(page).getByRole("button", { name: "Pump HMI chat", exact: true }).click();
    await expect.poll(async () => (await state(page)).vnc.state, { timeout: 10_000 }).toBe("connected");
    const st = await state(page);
    expect(st.vnc).toMatchObject({ target: "pc-2:5901", viewOnly: true });
    expect(st.portConnections).toEqual([{ node: "pc-2", port: 5901, kind: "vnc", target: "pc-2:5901" }]);
    expect(targets).toEqual(["pc-2:5901"]);
    await expect(page.getByTestId("vnc-view")).toBeVisible();
    await expect.poll(() => requests(page)).toEqual([{ node: "pc-2", kind: "claude-code", chatRef: URL1 }]);
  });

  test("opening an Agent Chat chat sends its plain id; opening twice reuses the VNC session", async ({ page }) => {
    await ready(page);
    await saveChat(page, { name: "Agent", type: "agent-chat", node: "pc-2", ref: "chat_9f3A-21" });
    await chatList(page).getByRole("button", { name: "Agent", exact: true }).click();
    await expect.poll(async () => (await state(page)).vnc.state, { timeout: 10_000 }).toBe("connected");
    await expect.poll(() => requests(page)).toEqual([{ node: "pc-2", kind: "agent-chat", chatRef: "chat_9f3A-21" }]);
    await chatList(page).getByRole("button", { name: "Agent", exact: true }).click();
    await expect.poll(async () => (await requests(page)).length).toBe(2); // the helper is asked again: bring the window to the front
    expect((await state(page)).portConnections).toHaveLength(1);
    expect(targets).toEqual(["pc-2:5900"]);
  });

  test("without the helper the VNC session still opens the desktop and says so", async ({ page }) => {
    await ready(page);
    await page.evaluate(() => { (window as unknown as W).__shatterFake!.chatHelper.available = false; });
    await saveChat(page, { name: "Pump HMI chat", node: "pc-2", ref: URL1 });
    await chatList(page).getByRole("button", { name: "Pump HMI chat", exact: true }).click();
    await expect.poll(async () => (await state(page)).vnc.state, { timeout: 10_000 }).toBe("connected");
    expect(await requests(page)).toEqual([]);
    await expect(page.getByRole("status").filter({ hasText: /helper/i })).toBeVisible();
    await expect(page.getByTestId("vnc-view")).toBeVisible();
  });

  test("a saved chat synced from another PC with an unsafe chatRef never reaches the helper", async ({ page }) => {
    await ready(page);
    await saveChat(page, { name: "Fine", node: "pc-2", ref: URL1 });
    const st0 = await state(page);
    await page.evaluate(
      ([sid]) => {
        const all = JSON.parse(localStorage.getItem("shatter.savedChats") ?? "{}") as Record<string, Record<string, unknown>[]>;
        all[sid].push({ id: "evil", label: "Evil", kind: "claude-code", node: "pc-2", port: 5900, chatRef: "https://evil.example/code/session_01AbCdEf", pinned: true, createdAt: "2026-12-12T09:00:00.000Z" });
        all[sid].push({ id: "evil2", label: "Evil2", kind: "agent-chat", node: "pc-2", port: 5900, chatRef: "calc.exe", pinned: false, createdAt: "2026-12-12T09:01:00.000Z" });
        localStorage.setItem("shatter.savedChats", JSON.stringify(all));
      },
      [st0.activeSession!],
    );
    await page.reload();
    await waitHook(page);
    await showLeft(page);
    await sessionsAside(page).getByRole("button", { name: st0.sessions[0].name, exact: true }).click();
    await connectVpn(page);
    // (A) the unsafe entries may be listed (not openable) or dropped; either way opening one does nothing on the helper.
    for (const label of ["Evil", "Evil2"]) {
      const btn = chatList(page).getByRole("button", { name: label, exact: true });
      if (await btn.count()) {
        await btn.click();
        await expect(page.getByRole("alert").filter({ hasText: /chat reference/i })).toBeVisible();
      }
    }
    await page.waitForTimeout(500);
    expect(await requests(page)).toEqual([]);
    expect((await state(page)).vnc.state).toBe("none");
    expect(targets).toEqual([]);
    // the good chat of the same list still works
    await chatList(page).getByRole("button", { name: "Fine", exact: true }).click();
    await expect.poll(() => requests(page)).toEqual([{ node: "pc-2", kind: "claude-code", chatRef: URL1 }]);
  });
});

test.describe("T10 Saved chats (phone 390 × 844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("save and open fit the screen", async ({ page }) => {
    await ready(page);
    await showLeft(page);
    await chatsRegion(page).getByRole("button", { name: "Save chat", exact: true }).click();
    const box = (await dialog(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(391);
    await dialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
    await saveChat(page, { name: "Pump HMI chat", node: "pc-2", ref: URL1 });
    await expect(chatList(page).getByRole("button", { name: "Pump HMI chat", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await chatList(page).getByRole("button", { name: "Pump HMI chat", exact: true }).click();
    await expect.poll(async () => (await state(page)).vnc.state, { timeout: 10_000 }).toBe("connected");
    await expect.poll(() => requests(page)).toEqual([{ node: "pc-2", kind: "claude-code", chatRef: URL1 }]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
});
