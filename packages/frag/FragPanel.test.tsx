// T8a (Lydia, written before the code): the mountable FragPanel of packages/frag (ask box, subject, answers with Seen / Assumed,
// the thumbnail). Imports only "./index". The Frag app's own ChatPanel keeps its tests; FragPanel is the host-mounted panel (A: it
// may share code with ChatPanel; Hrongar's choice).
//
// ===================== THE CONTRACT (for Hrongar) =====================
//   <FragPanel host={PanelHost} ask={AskFn} aiOff?={boolean} onCollapse?={() => void} />        (types: index.test.ts header)
//   - The root is <aside data-testid="frag-panel" aria-label="Frag">. A header with the Frag mark and the word "Frag"; when onCollapse
//     is given, a button named "Collapse chat" that calls it.
//   - The thread (role="log", data-testid="chat-list") shows "Ask Frag about the shot in the viewing area." while empty.
//   - Under it: <select aria-label="Subject"> with General, CAD, PLC/automation, Windows/software, Documents (value = subject id,
//     default general), <textarea aria-label="Message"> and a <button>Send</button> (disabled while the box is empty or an answer is
//     pending). Enter sends, Shift+Enter does not. Text of whitespace only is not sent.
//   - Sending, in this order, for the question q: (1) id = host.activeViewingArea(); (2) shot = await host.capture(id) (exactly ONE
//     argument: the panel never passes a rect, the host decides what the viewing area is); (3) ctx = host.getContext(id);
//     (4) prompt = buildPrompt({ pack: the "frag" pack, subject, context: a one-line text that contains ctx.app, ctx.area and the
//     capture's label, question: q, history: the earlier settled messages of this panel }) ; (5) answer = await ask({ prompt, imagePath:
//     shot.path }). The panel keeps its thread in memory (A: persistence is the host's, later).
//   - Shown: the question; the pending answer ("Thinking…", data-testid="msg-frag"); then the answer text, <section data-testid="msg-seen">
//     (heading "Seen", one <li> each), <section data-testid="msg-assumed"> (heading "Assumed"), each omitted when empty, and
//     <figure data-testid="msg-shot"> with <img src={shot.dataUrl}> and the shot's label as caption (the thumbnail, D14).
//   - capture() rejects: the panel shows the error's message in a Frag message marked error (class "err"), asks NOTHING, and the next
//     question works again. ask() rejects: the same, with the ask's message and no thumbnail.
//   - aiOff: the Message box is disabled, there is no Send button, and data-testid="ai-off" shows AI_OFF_MESSAGE; the subject stays enabled.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AI_OFF_MESSAGE, FragPanel, getSubject, HISTORY_START, type PanelHost } from "./index";

afterEach(cleanup);

const SHOT = { path: "/ud/Frag/Local/captures/collide-1.png", dataUrl: "data:image/png;base64,AAAA", width: 800, height: 600, label: "Collide" };
const ANSWER = { answer: "That is a snip with one callout.", seen: ["a snip", "one callout"], assumed: ["the callout is a note"] };

function setup(over: { capture?: PanelHost["capture"]; ask?: ReturnType<typeof vi.fn>; aiOff?: boolean; onCollapse?: () => void } = {}) {
  const capture = vi.fn(over.capture ?? (async () => SHOT));
  const host: PanelHost = {
    listViewingAreas: () => [{ id: "collide", label: "Collide", webContentsId: 1, rect: { x: 200, y: 0, width: 800, height: 600 } }],
    activeViewingArea: () => "collide",
    capture: capture as PanelHost["capture"],
    getContext: () => ({ app: "Collide", area: "Collide", title: "snip-1" }),
  };
  const ask = over.ask ?? vi.fn(async () => ANSWER);
  render(<FragPanel host={host} ask={ask as never} aiOff={over.aiOff} onCollapse={over.onCollapse} />);
  return { host, capture, ask };
}

const type = (text: string) => fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: text } });
const send = () => fireEvent.click(screen.getByRole("button", { name: "Send" }));

describe("FragPanel: the layout", () => {
  it("shows the header, an empty thread, the subject picker, the message box and Send", () => {
    setup();
    const panel = screen.getByTestId("frag-panel");
    expect(panel.getAttribute("aria-label")).toBe("Frag");
    expect(within(panel).getByText("Frag")).toBeTruthy();
    expect(within(panel).getByTestId("chat-list").textContent).toContain("Ask Frag about the shot in the viewing area.");
    const subject = screen.getByRole("combobox", { name: "Subject" }) as HTMLSelectElement;
    expect([...subject.options].map((o) => o.textContent)).toEqual(["General", "CAD", "PLC/automation", "Windows/software", "Documents"]);
    expect(subject.value).toBe("general");
    expect(screen.getByRole("textbox", { name: "Message" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("Collapse chat calls onCollapse, and is absent without it", () => {
    const onCollapse = vi.fn();
    setup({ onCollapse });
    fireEvent.click(screen.getByRole("button", { name: "Collapse chat" }));
    expect(onCollapse).toHaveBeenCalledTimes(1);
    cleanup();
    setup();
    expect(screen.queryByRole("button", { name: "Collapse chat" })).toBeNull();
  });
});

describe("FragPanel: asking with the host's capture", () => {
  it("captures the active viewing area (one argument), then asks with the prompt and the capture's path", async () => {
    const { capture, ask } = setup();
    type("What is this snip?");
    send();
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0]).toEqual(["collide"]);
    const req = ask.mock.calls[0][0] as { prompt: string; imagePath?: string };
    expect(req.imagePath).toBe(SHOT.path);
    expect(req.prompt).toContain("What is this snip?");
    expect(req.prompt).toContain(getSubject("general").promptNotes);
    expect(req.prompt).toContain("Collide");
    expect(req.prompt.trimEnd().endsWith("What is this snip?")).toBe(true);
  });

  it("shows the question, the answer, Seen, Assumed and the thumbnail with the host's label", async () => {
    setup();
    type("What is this snip?");
    send();
    const msg = await screen.findByText("That is a snip with one callout.");
    expect(msg.closest('[data-testid="msg-frag"]')).toBeTruthy();
    expect(screen.getByText("What is this snip?")).toBeTruthy();
    const seen = screen.getByTestId("msg-seen");
    expect(within(seen).getByText("Seen")).toBeTruthy();
    expect(within(seen).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["a snip", "one callout"]);
    const assumed = screen.getByTestId("msg-assumed");
    expect(within(assumed).getByText("Assumed")).toBeTruthy();
    expect(within(assumed).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["the callout is a note"]);
    const shot = screen.getByTestId("msg-shot");
    expect(within(shot).getByRole("img").getAttribute("src")).toBe(SHOT.dataUrl);
    expect(shot.textContent).toContain("Collide");
    // The box is cleared and ready again.
    expect((screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("");
  });

  it("omits Seen and Assumed when the answer has none", async () => {
    setup({ ask: vi.fn(async () => ({ answer: "Plain.", seen: [], assumed: [] })) });
    type("Hi");
    send();
    await screen.findByText("Plain.");
    expect(screen.queryByTestId("msg-seen")).toBeNull();
    expect(screen.queryByTestId("msg-assumed")).toBeNull();
  });

  it("shows Thinking… while pending and disables Send meanwhile", async () => {
    let finish: (a: typeof ANSWER) => void = () => undefined;
    setup({ ask: vi.fn(() => new Promise<typeof ANSWER>((r) => (finish = r))) });
    type("Slow one");
    send();
    await screen.findByText("Thinking…");
    type("Another");
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    finish(ANSWER);
    await screen.findByText(ANSWER.answer);
    expect(screen.queryByText("Thinking…")).toBeNull();
  });

  it("the chosen subject goes into the prompt", async () => {
    const { ask } = setup();
    fireEvent.change(screen.getByRole("combobox", { name: "Subject" }), { target: { value: "cad" } });
    type("Which layer?");
    send();
    await waitFor(() => expect(ask).toHaveBeenCalled());
    const prompt = (ask.mock.calls[0][0] as { prompt: string }).prompt;
    expect(prompt).toContain(getSubject("cad").promptNotes);
    expect(prompt).not.toContain(getSubject("general").promptNotes);
  });

  it("a follow-up carries the earlier question and answer as quoted history, and captures again", async () => {
    const { ask, capture } = setup();
    type("First?");
    send();
    await screen.findByText(ANSWER.answer);
    type("Second?");
    send();
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    const second = (ask.mock.calls[1][0] as { prompt: string }).prompt;
    expect(second).toContain(HISTORY_START);
    expect(second).toContain("First?");
    expect(second).toContain(ANSWER.answer);
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("Enter sends, Shift+Enter does not, and a blank message is never sent", async () => {
    const { ask } = setup();
    const box = screen.getByRole("textbox", { name: "Message" });
    type("   ");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(ask).not.toHaveBeenCalled();
    type("Real question");
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(ask).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
  });
});

describe("FragPanel: failures", () => {
  it("a failed capture shows its message, asks nothing, and the next question works", async () => {
    let fail = true;
    const { ask } = setup({
      capture: async () => {
        if (fail) throw new Error("Collide's viewing area is not showing. Open a file, then ask again.");
        return SHOT;
      },
    });
    type("Q1");
    send();
    const err = await screen.findByText("Collide's viewing area is not showing. Open a file, then ask again.");
    expect(err.closest('[data-testid="msg-frag"]')?.className).toContain("err");
    expect(ask).not.toHaveBeenCalled();
    fail = false;
    type("Q2");
    send();
    await screen.findByText(ANSWER.answer);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("a failed ask shows its message and no thumbnail", async () => {
    setup({
      ask: vi.fn(async () => {
        throw new Error("Claude Code timed out after 60 seconds.");
      }),
    });
    type("Q");
    send();
    const err = await screen.findByText("Claude Code timed out after 60 seconds.");
    expect(err.closest('[data-testid="msg-frag"]')?.className).toContain("err");
    expect(screen.queryByTestId("msg-shot")).toBeNull();
  });

  it("aiOff: no Send, the box is disabled, the reason is shown, the subject still works", () => {
    setup({ aiOff: true });
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect((screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.getByTestId("ai-off").textContent).toBe(AI_OFF_MESSAGE);
    expect((screen.getByRole("combobox", { name: "Subject" }) as HTMLSelectElement).disabled).toBe(false);
  });
});
