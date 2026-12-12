// T4 (Lydia, written before the code): the Engine in the shell. The status bar shows the route; the chat follows it.
//
// Contract for Hrongar:
//   - Shell asks `window.frag.engine.status()` on start, after each successful Settings save, and every 60 s (A).
//   - Status bar: <span data-testid="status-engine"> text exactly "Engine: Netting core" | "Engine: Claude (this PC)" | "AI off";
//     "Engine: checking…" while the first answer is awaited (the chat still has Send then). The title attribute is the detail.
//   - No window.frag (browser build): "AI off" from the first render, no calls anywhere.
//   - route "off" (or a status call that rejects): ChatPanel gets aiOff (no Send, <p data-testid="ai-off"> with the message).
//   - Send calls `window.frag.engine.ask({ prompt, imagePath })`: prompt = the question; imagePath = the shown item's `path` (a shot
//     saved in captures) and the key absent/undefined for a photo or nothing shown (A: photos have no path). The answer text is shown
//     as Frag's message; a rejection shows its message as the error message.
//   - Settings (This computer): labelled inputs "Netting host" (placeholder "[netting-host]") and "Claude Code path", shown in both modes; Save sends them.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";

const OFF_MESSAGE = "AI is off: no Netting host is reachable and this PC is not connected to Claude.";
type Status = { route: "netting" | "claude" | "off"; detail: string };

const SETTINGS = { mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "" };
const shot = { path: "/ud/Local/captures/snap-1.png", dataUrl: "data:image/png;base64,S1", width: 1, height: 1, takenAt: "2026-12-12T10:00:00.000Z", minimized: false };

function desktop(status: () => Promise<Status>, ask = vi.fn(async (...args: unknown[]) => (void args, { answer: "The recorded answer.", seen: ["a window"], assumed: [] as string[] }))) {
  let fire: ((s: unknown) => void) | undefined;
  const save = vi.fn(async (s: unknown) => s);
  const statusFn = vi.fn(status);
  (window as unknown as { frag: unknown }).frag = {
    settings: { get: async () => SETTINGS, save },
    snap: { take: vi.fn(), onTaken: (l: (s: unknown) => void) => ((fire = l), () => (fire = undefined)) },
    engine: { status: statusFn, ask },
  };
  return { status: statusFn, ask, save, shoot: () => act(() => fire!(shot)) };
}
const route = (r: Status["route"]) => async (): Promise<Status> => ({ route: r, detail: `detail of ${r}` });
const bar = () => screen.getByTestId("status-engine");
const chat = () => within(screen.getByRole("complementary", { name: "Chat" }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { frag?: unknown }).frag;
  vi.useRealTimers();
});

describe("status bar", () => {
  it.each([
    ["netting", "Engine: Netting core"],
    ["claude", "Engine: Claude (this PC)"],
    ["off", "AI off"],
  ] as const)("route %s -> %s", async (r, text) => {
    desktop(route(r));
    render(<App />);
    await waitFor(() => expect(bar().textContent).toBe(text));
    expect(bar().getAttribute("title")).toBe(`detail of ${r}`);
  });

  it("the browser build: AI off from the first render, with no bridge", () => {
    render(<App />);
    expect(bar().textContent).toBe("AI off");
  });

  it("a status call that rejects reads as AI off", async () => {
    desktop(async () => {
      throw new Error("no answer");
    });
    render(<App />);
    await waitFor(() => expect(bar().textContent).toBe("AI off"));
  });
});

describe("the chat follows the engine", () => {
  it("off: no Send button and the reason is shown", async () => {
    desktop(route("off"));
    render(<App />);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Send" })).toBeNull());
    expect(screen.getByTestId("ai-off").textContent).toBe(OFF_MESSAGE);
  });

  it("the browser build: no Send button and the reason", () => {
    render(<App />);
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(screen.getByTestId("ai-off").textContent).toBe(OFF_MESSAGE);
  });

  it("on: Send is there, no reason is shown", async () => {
    desktop(route("claude"));
    render(<App />);
    await waitFor(() => expect(bar().textContent).toBe("Engine: Claude (this PC)"));
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
    expect(screen.queryByTestId("ai-off")).toBeNull();
  });

  it("Send asks the engine with the prompt and the shown shot's path, and the answer appears", async () => {
    const d = desktop(route("claude"));
    render(<App />);
    await waitFor(() => expect(bar().textContent).toBe("Engine: Claude (this PC)"));
    d.shoot();
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "What is open?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await chat().findByText("The recorded answer.");
    expect(d.ask).toHaveBeenCalledOnce();
    const req = d.ask.mock.calls[0][0] as { prompt: string; imagePath?: string };
    expect(req.imagePath).toBe(shot.path);
    expect(req.prompt.trimEnd().endsWith("What is open?")).toBe(true); // T5: the prompt is buildPrompt's output, the question last
  });

  it("with nothing in the viewing area there is no imagePath", async () => {
    const d = desktop(route("netting"));
    render(<App />);
    await waitFor(() => expect(bar().textContent).toBe("Engine: Netting core"));
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await chat().findByText("The recorded answer.");
    const req = d.ask.mock.calls[0][0] as { prompt: string; imagePath?: string };
    expect(req.prompt.trimEnd().endsWith("Hello")).toBe(true); // T5: buildPrompt output
    expect(req.imagePath).toBeUndefined();
  });

  it("an engine error is shown as Frag's message, in the engine's own words", async () => {
    const ask = vi.fn(async () => {
      throw new Error("Claude is over the limit for now. Try again later.");
    });
    desktop(route("claude"), ask as never);
    render(<App />);
    await waitFor(() => expect(bar().textContent).toBe("Engine: Claude (this PC)"));
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "q" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await chat().findByText("Claude is over the limit for now. Try again later.");
  });
});

describe("re-checking", () => {
  it("checks on start, after a Settings save, and every 60 s", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const d = desktop(route("off"));
    render(<App />);
    await waitFor(() => expect(d.status).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.change(screen.getByLabelText("Netting host"), { target: { value: "http://netting.test" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    await waitFor(() => expect(d.status).toHaveBeenCalledTimes(2));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(d.status.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it("a PC that gets signed in is noticed: off becomes Claude at the next check", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let r: Status["route"] = "off";
    desktop(async () => ({ route: r, detail: "d" }));
    render(<App />);
    await waitFor(() => expect(bar().textContent).toBe("AI off"));
    r = "claude";
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await waitFor(() => expect(bar().textContent).toBe("Engine: Claude (this PC)"));
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  });
});

describe("Settings: This computer", () => {
  it("shows Netting host (placeholder [netting-host], empty) and Claude Code path, in both modes", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const host = screen.getByLabelText("Netting host") as HTMLInputElement;
    expect([host.value, host.placeholder]).toEqual(["", "[netting-host]"]);
    const claude = screen.getByLabelText("Claude Code path") as HTMLInputElement;
    expect(claude.value).toBe("");
    fireEvent.click(screen.getByRole("radio", { name: /^Connected PC/ }));
    expect(screen.getByLabelText("Netting host")).toBeTruthy();
    expect(screen.getByLabelText("Claude Code path")).toBeTruthy();
  });

  it("Save sends both through the desktop bridge (trimmed by settings.ts) and they are remembered in the browser copy", async () => {
    const d = desktop(route("off"));
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true));
    fireEvent.change(screen.getByLabelText("Netting host"), { target: { value: "http://netting.test:8080" } });
    fireEvent.change(screen.getByLabelText("Claude Code path"), { target: { value: "C:\\Tools\\claude.exe" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(d.save).toHaveBeenCalledWith({ mode: "host", port: 3700, host: "", nettingHost: "http://netting.test:8080", claudePath: "C:\\Tools\\claude.exe" });
    expect(JSON.parse(localStorage.getItem("frag.settings")!)).toMatchObject({ nettingHost: "http://netting.test:8080", claudePath: "C:\\Tools\\claude.exe" });
  });

  it("changing only the Claude Code path makes Save available", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Claude Code path"), { target: { value: "D:\\claude.exe" } });
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
