// T1: the Frag shell in jsdom: panels, the hook, Settings (mode, port, Appearance, About) and the desktop bridge.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { checkDraft } from "./parts";
import type { RefStateV1 } from "./refState";

// T6 (UPDATED existing tests, 4 expectations): a session tab now also holds the Local/Shared badge, so the tests read the title
// from the tab's `.tn` element (the title stays there) instead of the whole tab text.
const tabTitle = (t: HTMLElement) => t.querySelector(".tn")!.textContent;
const hook = () => (window as unknown as { __frag: { state(): RefStateV1 } }).__frag;

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { frag?: unknown }).frag;
  vi.unstubAllGlobals();
});

describe("the Frag shell", () => {
  it("opens with both panels, Aura Lichen, Frag host on port 3700, and the hook", () => {
    render(<App />);
    expect(hook().state()).toEqual({ version: 1, view: "empty", tabs: [], theme: "aura", aura: "lichen", sidebar: { left: false, right: true }, mode: "host", port: 3700 });
    expect(screen.getByRole("complementary", { name: "Chat" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Threads" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show or hide left panel" })).toBeNull();
    expect(document.documentElement.dataset).toMatchObject({ appTheme: "aura", auraTheme: "lichen" });
    expect(screen.getByTestId("status-mode").textContent).toBe("Frag host · port 3700");
  });

  it("the top bar holds Appearance, Settings and the chat button, in that order after the mode pill", () => {
    render(<App />);
    const end = screen.getByTestId("mode-pill").parentElement!;
    expect([...end.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? "mode")).toEqual(["mode", "Appearance", "Settings", "Show or hide chat"]);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(hook().state().view).toBe("settings");
  });

  it("Collapse turns the chat into the Frag circle; the circle opens it again", () => {
    render(<App />);
    expect(screen.queryByTestId("chat-bubble")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Collapse chat" }));
    expect(screen.queryByRole("complementary", { name: "Chat" })).toBeNull();
    expect(hook().state().sidebar.right).toBe(false);
    expect(screen.getByRole("button", { name: "Show or hide chat" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByTestId("chat-bubble"));
    expect(screen.getByRole("complementary", { name: "Chat" })).toBeTruthy();
    expect(screen.queryByTestId("chat-bubble")).toBeNull();
  });

  it("the chat button hides and shows the chat, with aria-pressed and the hook following", () => {
    render(<App />);
    const right = screen.getByRole("button", { name: "Show or hide chat" });
    fireEvent.click(right);
    expect(right.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("complementary", { name: "Chat" })).toBeNull();
    expect(hook().state().sidebar).toEqual({ left: false, right: false });
  });

  it("every mark is the inline FragMark: header, empty area, chat", () => {
    const { container } = render(<App />);
    const marks = [...container.querySelectorAll('[data-testid="frag-mark"]')];
    expect(marks.length).toBe(3);
    for (const m of marks) expect([m.localName, m.getAttribute("fill"), m.getAttribute("viewBox")]).toEqual(["svg", "currentColor", "0 0 48 48"]);
    expect(container.querySelector("img")).toBeNull();
  });

  it("reads the theme from frag.theme and frag.aura; Settings → Appearance writes them", () => {
    localStorage.setItem("frag.theme", "dark");
    render(<App />);
    expect(hook().state().theme).toBe("dark");
    expect(document.documentElement.dataset.appTheme).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    expect(hook().state().view).toBe("settings");
    fireEvent.click(screen.getByRole("button", { name: "Cobalt" }));
    expect(hook().state()).toMatchObject({ theme: "aura", aura: "cobalt" });
    expect([localStorage.getItem("frag.theme"), localStorage.getItem("frag.aura")]).toEqual(["aura", "cobalt"]);
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(localStorage.getItem("frag.theme")).toBe("light");
    expect(document.documentElement.dataset.appTheme).toBe("light");
  });

  it("Settings: mode and port are saved and shown; a bad port cannot be saved; About shows the mark and version", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByTestId("version").textContent).toBe("Version 0.0.0-test");
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /^Connected PC/ }));
    fireEvent.change(screen.getByLabelText("Host port"), { target: { value: "70000" } });
    expect(screen.getByRole("alert").textContent).toMatch(/1 to 65535/);
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Host port"), { target: { value: "3611" } });
    fireEvent.click(save);
    expect(hook().state()).toMatchObject({ mode: "connected", port: 3611 });
    expect(JSON.parse(localStorage.getItem("frag.settings")!)).toEqual({ mode: "connected", port: 3611, host: "", nettingHost: "", claudePath: "" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(hook().state().view).toBe("empty");
  });

  it("in the desktop app, settings.json (window.frag) wins and Save goes through it", async () => {
    const save = vi.fn(async (s: unknown) => s);
    (window as unknown as { frag: unknown }).frag = { settings: { get: async () => ({ mode: "connected", port: 3605, host: "[host-pc]" }), save } };
    render(<App />);
    await waitFor(() => expect(hook().state()).toMatchObject({ mode: "connected", port: 3605 }));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("radio", { name: /^Frag host/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(save).toHaveBeenCalledWith({ mode: "host", port: 3605, host: "[host-pc]", nettingHost: "", claudePath: "" });
    expect(hook().state().mode).toBe("host");
  });

  it("on a phone the chat starts hidden (A)", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width"), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
    render(<App />);
    expect(hook().state().sidebar).toEqual({ left: false, right: false });
  });

  it("checkDraft", () => {
    expect(checkDraft({ mode: "host", port: "3700", host: " x ", nettingHost: "", claudePath: "" })).toEqual({ settings: { mode: "host", port: 3700, host: "x", nettingHost: "", claudePath: "" } });
    expect(checkDraft({ mode: "host", port: "0", host: "", nettingHost: "", claudePath: "" })).toHaveProperty("error");
  });
});

describe("the session: shots in the viewing area (Grant 2026-12-11)", () => {
  const shot = (sec: number) => ({ path: `/ud/Local/captures/snap-${sec}.png`, dataUrl: `data:image/png;base64,S${sec}`, width: 1, height: 1, takenAt: `2026-12-11T16:09:0${sec}.000Z`, minimized: true });
  const desktop = () => {
    let fire: ((s: unknown) => void) | undefined;
    const take = vi.fn(async () => {
      fire?.(shot(1));
      return shot(1);
    });
    (window as unknown as { frag: unknown }).frag = {
      settings: { get: async () => ({ mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "" }), save: async (s: unknown) => s },
      // T4: the Send button exists only when an engine is on (updated for T4: these tests send questions)
      engine: { status: async () => ({ route: "claude", detail: "Claude Code (claude)" }), ask: async () => ({ answer: "ok", seen: [], assumed: [] }) },
      snap: { take, onTaken: (l: (s: unknown) => void) => ((fire = l), () => (fire = undefined)) },
    };
    return { take, fire: (s: unknown) => act(() => fire!(s)) };
  };

  it("opens with one tab, Session 1, empty: No shots yet; Take shot disabled outside the desktop app", () => {
    render(<App />);
    expect(screen.getAllByRole("tab").map(tabTitle)).toEqual(["Session 1"]);
    expect(screen.getByText("No shots yet")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Take shot" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("sees").textContent).toBe("Nothing in the viewing area");
  });

  it("Take shot asks the desktop app; the shot is shown in the session in front and the chat sees it", async () => {
    const { take } = desktop();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Collapse chat" }));
    fireEvent.click(screen.getByRole("button", { name: "Take shot" }));
    await waitFor(() => expect(take).toHaveBeenCalledOnce());
    await screen.findByTestId("stage");
    expect(screen.getByTestId("stage").querySelector("img")!.getAttribute("src")).toBe("data:image/png;base64,S1");
    expect(screen.getByRole("complementary", { name: "Chat" })).toBeTruthy();
    expect(screen.getByTestId("sees").textContent).toMatch(/^Frag sees: Shot 1 · /);
    expect(screen.getByTestId("status-view").textContent).toMatch(/^Session 1 · Shot 1 · /);
    expect(screen.queryByTestId("msg-grant")).toBeNull();
  });

  it("keeps every shot of the session; the strip shows any of them; Send carries the shown one", async () => {
    const d = desktop();
    render(<App />);
    d.fire(shot(1));
    d.fire(shot(2));
    const thumbs = screen.getAllByRole("listitem");
    expect(thumbs.map((t) => t.textContent)).toEqual([expect.stringMatching(/^Shot 2/), expect.stringMatching(/^Shot 1/)]);
    fireEvent.click(thumbs[1]);
    expect(screen.getByTestId("sees").textContent).toMatch(/^Frag sees: Shot 1/);
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "What's on screen?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.getByRole("complementary", { name: "Chat" }).querySelector('[data-testid="msg-grant"] img')?.getAttribute("src")).toBe("data:image/png;base64,S1"));
  });

  it("each tab is a session with its own shots and chat; + starts one; closing a tab ends it", async () => {
    const d = desktop();
    render(<App />);
    d.fire(shot(1));
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "first" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const chat = () => within(screen.getByRole("complementary", { name: "Chat" }));
    await chat().findByText("first");
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    expect(screen.getAllByRole("tab").map(tabTitle)).toEqual(["Session 1", "Session 2"]);
    expect(screen.getByText("No shots yet")).toBeTruthy();
    expect(chat().queryByText("first")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Session 1/ }));
    expect(chat().getByText("first")).toBeTruthy();
    expect(screen.getByTestId("stage")).toBeTruthy();
    // collapsing and reopening the chat keeps the conversation
    fireEvent.click(screen.getByRole("button", { name: "Collapse chat" }));
    fireEvent.click(screen.getByRole("button", { name: "Show or hide chat" }));
    expect(chat().getByText("first")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close Session 1" }));
    expect(screen.getAllByRole("tab").map(tabTitle)).toEqual(["Session 2"]);
    fireEvent.click(screen.getByRole("button", { name: "Close Session 2" }));
    expect(screen.getAllByRole("tab").map(tabTitle)).toEqual(["Session 3"]);
  });
});
