// T8b (Lydia, written before the code): FragPanel's additions for Shatter's right sidebar (D-A12, HOST_API_OPTIONAL mountPanelParts), in packages/frag.
// FragPanel.test.tsx (T8a) stays as it is: every new prop is optional and a panel without them behaves exactly as before.
//
// ===================== THE CONTRACT (for Hrongar) =====================
// FragPanelProps gains four optional props (packages/frag/FragPanel.tsx; no new Host API function, HOST_API_OPTIONAL stays ["mountPanelParts"]):
//   parts?: PanelParts          PARTS MODE. The panel renders its three pieces with createPortal into parts.header, parts.thread and parts.composer (the
//                               HostApi's PanelParts, three elements the host placed where it wants) and renders nothing of its own where it is mounted.
//                               ONE panel, ONE state: the question typed in the composer part shows in the thread part. The pieces are exactly those of the
//                               whole panel: header = the Frag mark (FragMark) and the word "Frag" (+ headerExtra; the Collapse chat button only when onCollapse is
//                               given); thread = the role="log" data-testid="chat-list" list with the empty text; composer = the Subject picker, the message box,
//                               Send and the AI-off line. The pieces carry the same classes as in the whole panel (fragp-head, fragp-list, fragp-composer) so
//                               FragPanel.css styles them; no data-testid="frag-panel" wrapper in parts mode (the host's own elements have their own test ids).
//   headerExtra?: ReactNode     rendered in the header after the word "Frag" (Shatter's Pause capture button), in both modes.
//   answerActions?: (answer: { text: string }) => ReactNode
//                               rendered inside each ANSWERED Frag message (not a question, not a pending or failed one), under the text and the shot, in both modes.
//   noPicture?: () => string | null
//                               read at each send, right after the question is accepted. A string: the question goes WITHOUT a picture: host.capture is not called,
//                               the prompt (buildPrompt's context) says there is no picture and contains that reason, ask({ prompt }) has no imagePath, and the answer
//                               shows <p data-testid="msg-nopicture"> with the reason and no thumbnail (no msg-shot). null: as today (capture, thumbnail).
//                               host.getContext(id) is still used for the context line.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FragPanel, type PanelHost, type PanelParts } from "./index";

afterEach(cleanup);

const SHOT = { path: "/ud/Frag/Local/captures/shatter-1.png", dataUrl: "data:image/png;base64,AAAA", width: 800, height: 600, label: "Shatter · pc-2:5900" };
const ANSWER = { answer: "That is a PLC screen.", seen: ["a PLC screen"], assumed: [] };

function setup(props: Record<string, unknown> = {}, over: { ask?: ReturnType<typeof vi.fn> } = {}) {
  const capture = vi.fn(async () => SHOT);
  const host: PanelHost = {
    listViewingAreas: () => [{ id: "shatter", label: SHOT.label, webContentsId: 0, rect: { x: 0, y: 0, width: 800, height: 600 } }],
    activeViewingArea: () => "shatter",
    capture: capture as PanelHost["capture"],
    getContext: () => ({ app: "Shatter", area: SHOT.label }),
  };
  const ask = over.ask ?? vi.fn(async () => ANSWER);
  const ui = render(<FragPanel host={host} ask={ask as never} {...props} />);
  return { host, capture, ask, ui };
}
const type = (text: string) => fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: text } });
const send = () => fireEvent.click(screen.getByRole("button", { name: "Send" }));

function makeParts() {
  const root = document.createElement("div");
  root.setAttribute("data-testid", "parts-root");
  const parts: PanelParts = { header: document.createElement("div"), thread: document.createElement("div"), composer: document.createElement("div") };
  // The host's order, not the panel's: thread before header on purpose.
  root.append(parts.thread, parts.composer, parts.header);
  document.body.append(root);
  return { parts, root };
}
afterEach(() => document.querySelectorAll('[data-testid="parts-root"]').forEach((e) => e.remove()));

describe("FragPanel in parts mode", () => {
  it("renders the header, the thread and the composer into the three elements, and nothing where it is mounted", () => {
    const { parts } = makeParts();
    const { ui } = setup({ parts });
    expect(ui.container.textContent).toBe("");
    expect(screen.queryByTestId("frag-panel")).toBeNull();
    expect(parts.header.textContent).toContain("Frag");
    expect(parts.header.querySelector("svg")).toBeTruthy();
    expect(within(parts.header).queryByRole("button", { name: "Collapse chat" })).toBeNull();
    expect(within(parts.thread).getByRole("log").getAttribute("data-testid")).toBe("chat-list");
    expect(parts.thread.textContent).toContain("Ask Frag about the shot in the viewing area.");
    expect(within(parts.composer).getByRole("combobox", { name: "Subject" })).toBeTruthy();
    expect(within(parts.composer).getByRole("textbox", { name: "Message" })).toBeTruthy();
    expect(within(parts.composer).getByRole("button", { name: "Send" })).toBeTruthy();
    expect(parts.header.querySelector(".fragp-head") ?? parts.header.classList.contains("fragp-head")).toBeTruthy();
  });

  it("the Collapse chat button is in the header part when onCollapse is given", () => {
    const { parts } = makeParts();
    const onCollapse = vi.fn();
    setup({ parts, onCollapse });
    fireEvent.click(within(parts.header).getByRole("button", { name: "Collapse chat" }));
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it("one state: a question typed in the composer is answered in the thread, with the thumbnail and Seen", async () => {
    const { parts } = makeParts();
    const { capture, ask } = setup({ parts });
    type("What is this?");
    send();
    await within(parts.thread).findByText(ANSWER.answer);
    expect(capture).toHaveBeenCalledTimes(1);
    expect((ask.mock.calls[0][0] as { imagePath: string }).imagePath).toBe(SHOT.path);
    expect(within(parts.thread).getByTestId("msg-seen").textContent).toContain("a PLC screen");
    expect(within(parts.thread).getByTestId("msg-shot").textContent).toContain(SHOT.label);
  });

  it("AI off: the AI-off line is in the composer part and there is no Send", () => {
    const { parts } = makeParts();
    setup({ parts, aiOff: true });
    expect(within(parts.composer).getByTestId("ai-off")).toBeTruthy();
    expect(within(parts.composer).queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("unmounting removes what it put into the parts, and leaves the host's three elements in place", () => {
    const { parts, root } = makeParts();
    const { ui } = setup({ parts });
    ui.unmount();
    expect([parts.header, parts.thread, parts.composer].map((e) => e.textContent)).toEqual(["", "", ""]);
    expect(parts.header.parentElement).toBe(root);
  });
});

describe("headerExtra, answerActions and noPicture", () => {
  it.each([["the whole panel", false], ["parts mode", true]])("headerExtra shows in the header, in %s", (_n, withParts) => {
    const extra = <button type="button">Pause capture</button>;
    if (withParts) {
      const { parts } = makeParts();
      setup({ parts, headerExtra: extra });
      expect(within(parts.header).getByRole("button", { name: "Pause capture" })).toBeTruthy();
    } else {
      setup({ headerExtra: extra });
      expect(within(screen.getByTestId("frag-panel")).getByRole("button", { name: "Pause capture" })).toBeTruthy();
    }
  });

  it("answerActions is rendered inside each answered Frag message only, with the answer's text", async () => {
    const actions = vi.fn((a: { text: string }) => <button type="button">Pin to Clipboard {a.text.length}</button>);
    const ask = vi.fn().mockResolvedValueOnce(ANSWER).mockRejectedValueOnce(new Error("Frag could not ask."));
    setup({ answerActions: actions }, { ask });
    type("one");
    send();
    await screen.findByText(ANSWER.answer);
    const msg = screen.getAllByTestId("msg-frag")[0];
    expect(within(msg).getByRole("button", { name: `Pin to Clipboard ${ANSWER.answer.length}` })).toBeTruthy();
    expect(actions.mock.calls.every((c) => c[0].text === ANSWER.answer)).toBe(true);
    expect(within(screen.getByTestId("msg-grant")).queryByRole("button")).toBeNull();
    type("two");
    send();
    await screen.findByText("Frag could not ask.");
    const failed = screen.getAllByTestId("msg-frag")[1];
    expect(within(failed).queryByRole("button")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Pin to Clipboard/ })).toHaveLength(1);
  });

  it("noPicture with a reason: no capture, no imagePath, the reason in the prompt and under the answer, no thumbnail", async () => {
    const reason = "Capture is paused, so Frag answered without a picture.";
    const { capture, ask } = setup({ noPicture: () => reason });
    type("What now?");
    send();
    await screen.findByText(ANSWER.answer);
    expect(capture).not.toHaveBeenCalled();
    const req = ask.mock.calls[0][0] as { prompt: string; imagePath?: string };
    expect("imagePath" in req && req.imagePath !== undefined).toBe(false);
    expect(req.prompt).toContain("What now?");
    expect(req.prompt).toContain(reason);
    expect(req.prompt).toMatch(/no picture/i);
    expect(screen.getByTestId("msg-nopicture").textContent).toContain(reason);
    expect(screen.queryByTestId("msg-shot")).toBeNull();
    expect(screen.getByTestId("msg-seen").textContent).toContain("a PLC screen");
  });

  it("noPicture is read at each question: null means a picture again, and the earlier answer keeps its note", async () => {
    let reason: string | null = "Capture is paused.";
    const { capture, ask } = setup({ noPicture: () => reason });
    type("one");
    send();
    await screen.findAllByTestId("msg-nopicture");
    reason = null;
    type("two");
    send();
    await screen.findByTestId("msg-shot");
    expect(capture).toHaveBeenCalledTimes(1);
    expect((ask.mock.calls[1][0] as { imagePath: string }).imagePath).toBe(SHOT.path);
    expect(screen.getAllByTestId("msg-nopicture")).toHaveLength(1);
  });

  it("without the new props the panel is as before: capture first, thumbnail, no note", async () => {
    const { capture } = setup();
    type("q");
    send();
    await screen.findByTestId("msg-shot");
    expect(capture).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("msg-nopicture")).toBeNull();
  });
});
