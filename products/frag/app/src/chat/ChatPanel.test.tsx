// The Frag chat in the right panel: send, answer, error, Enter / Shift+Enter, and the stand-in engine.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addMessage, cleanQuestion, NO_ENGINE, placeholderEngine, settle } from "./chat";
import { ChatPanel } from "./ChatPanel";

afterEach(cleanup);

const box = () => screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
const send = () => screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;

describe("chat model", () => {
  it("adds, settles and trims", () => {
    const a = addMessage([], "grant", "hi");
    const b = addMessage(a, "frag", "", { pending: true });
    expect(b.map((m) => m.role)).toEqual(["grant", "frag"]);
    expect(settle(b, b[1].id, { text: "ok", pending: false })[1]).toMatchObject({ text: "ok", pending: false });
    expect([cleanQuestion("  x "), cleanQuestion("   ")]).toEqual(["x", null]);
  });

  it("the stand-in engine says no engine is connected", async () => {
    await expect(placeholderEngine("q", [])).rejects.toThrow(NO_ENGINE);
  });
});

describe("ChatPanel", () => {
  it("is the right panel: the Frag header, an empty history, a message box and a disabled Send", () => {
    render(<ChatPanel />);
    expect(screen.getByRole("complementary", { name: "Chat" })).toBeTruthy();
    expect(screen.getByText("Frag")).toBeTruthy();
    expect(screen.getByText(/Ask Frag about/)).toBeTruthy();
    expect(send().disabled).toBe(true);
  });

  it("sends the question with the history and shows the answer below it", async () => {
    const engine = vi.fn().mockResolvedValueOnce("first answer").mockResolvedValueOnce("second answer");
    render(<ChatPanel engine={engine} />);
    fireEvent.change(box(), { target: { value: "  What is open? " } });
    fireEvent.click(send());
    expect(box().value).toBe("");
    await screen.findByText("first answer");
    // T6 (UPDATED): the engine gets a 4th argument, the options { subjectId, characterId } (t6-ask.test.tsx).
    expect(engine.mock.calls[0].slice(0, 3)).toEqual(["What is open?", [], undefined]);
    fireEvent.change(box(), { target: { value: "And then?" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await screen.findByText("second answer");
    expect(engine.mock.calls[1][1].map((m: { text: string }) => m.text)).toEqual(["What is open?", "first answer"]);
    const order = [...screen.getByTestId("chat-list").querySelectorAll("p")].map((p) => p.textContent);
    expect(order).toEqual(["What is open?", "first answer", "And then?", "second answer"]);
  });

  it("Shift+Enter does not send", () => {
    const engine = vi.fn();
    render(<ChatPanel engine={engine} />);
    fireEvent.change(box(), { target: { value: "line" } });
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    expect(engine).not.toHaveBeenCalled();
  });

  it("with no engine, the reply says so and is marked as an error", async () => {
    render(<ChatPanel />);
    fireEvent.change(box(), { target: { value: "hello" } });
    fireEvent.click(send());
    await waitFor(() => expect(screen.getByText(NO_ENGINE)).toBeTruthy());
    expect(screen.getByTestId("msg-frag").className).toContain("err");
  });
});

describe("collapse", () => {
  it("the header's Collapse button calls onCollapse; ChatBubble shows the mark and opens", async () => {
    const { ChatBubble } = await import("./ChatPanel");
    const onCollapse = vi.fn();
    render(<ChatPanel onCollapse={onCollapse} />);
    fireEvent.click(screen.getByRole("button", { name: "Collapse chat" }));
    expect(onCollapse).toHaveBeenCalledOnce();
    cleanup();
    const onOpen = vi.fn();
    render(<ChatBubble onOpen={onOpen} />);
    const b = screen.getByRole("button", { name: "Open Frag chat" });
    expect(b.querySelector('[data-testid="frag-mark"]')).toBeTruthy();
    fireEvent.click(b);
    expect(onOpen).toHaveBeenCalledOnce();
  });
});

// T4 (Lydia): when AI is off the chat has no Send button and says why. ChatPanel's new optional prop `aiOff` (default false);
// the message box shows <p data-testid="ai-off">AI is off: no Netting host is reachable and this PC is not connected to Claude.</p>.
describe("ChatPanel when AI is off (T4)", () => {
  const OFF = "AI is off: no Netting host is reachable and this PC is not connected to Claude.";

  it("hides Send and shows the reason; the panel itself stays", () => {
    render(<ChatPanel aiOff />);
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(screen.getByTestId("ai-off").textContent).toBe(OFF);
    expect(screen.getByRole("complementary", { name: "Chat" })).toBeTruthy();
  });

  it("with AI on there is a Send button and no reason", () => {
    render(<ChatPanel aiOff={false} />);
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
    expect(screen.queryByTestId("ai-off")).toBeNull();
  });

  it("Enter in the message box sends nothing while AI is off", async () => {
    const engine = vi.fn().mockResolvedValue("x");
    render(<ChatPanel aiOff engine={engine} />);
    const m = screen.queryByRole("textbox", { name: "Message" });
    if (m) {
      fireEvent.change(m, { target: { value: "hello" } });
      fireEvent.keyDown(m, { key: "Enter" });
    }
    await Promise.resolve();
    expect(engine).not.toHaveBeenCalled();
  });
});

