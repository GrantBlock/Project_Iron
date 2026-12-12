// T8b (Lydia, written before the code): Frag in Shatter's right sidebar, as parts (D-A12), in jsdom.
//
// ===================== THE CONTRACT (for Hrongar) =====================
// 1. packages/frag: FragPanel gets a "parts" mode (its own tests: packages/frag/FragPanel-parts.test.tsx). In that mode it renders the three pieces of the
//    panel (header, thread, composer) into the three elements of `parts` (createPortal; HostApi PanelParts), all three of ONE panel with ONE state. This is how
//    Shatter "mounts parts" (HOST_API_OPTIONAL mountPanelParts): the host owns where the three elements sit.
// 2. src/frag/FragAdapter.tsx exports
//      FragSidebarParts({ host, ask, aiOff, sessionId, paused, onTogglePaused, onPin, children })
//        host: ShatterHost (host.ts)   ask: AskFn   aiOff: boolean   sessionId: string | null (the session in front)
//        paused / onTogglePaused: the Pause capture toggle's state (kept by useFragAdapter, which also feeds host.paused)
//        onPin(sessionId, text): called by Pin to Clipboard; may return a promise (rejection = a failure shown next to the button, not thrown)
//        children: Shatter's own sidebar sections (Clipboard and Copies)
//      It renders, as siblings in this order (so a parent's Clipboard and Copies sit between them):
//        <div data-testid="frag-header">   the Frag mark (inline svg, the design system's, never an <img>), the word "Frag", and the Pause capture toggle:
//                                           <button type="button" aria-pressed={paused}>Pause capture</button>  (name exactly "Pause capture"; no Collapse button)
//        {children}
//        <div data-testid="frag-thread">   role="log" data-testid="chat-list" of FragPanel inside it (newest message LAST, just above the message box);
//                                           empty: "Ask Frag about the shot in the viewing area."
//        <div data-testid="frag-composer"> Subject picker, textbox "Message", Send (FragPanel's composer)
//      and these are the LAST three siblings of the parent, the composer last (CSS keeps it fixed at the bottom of the sidebar; the thread scrolls between).
//      Per session: each session that has been in front keeps its own FragPanel (its own thread, in memory, A: Run 1) mounted with its own three DETACHED
//      elements; the front session's three elements are the ones in the sidebar. Switching sessionId swaps the chat; switching back brings the old chat back.
//      No session in front (null): the header is shown; the thread slot shows <p data-testid="frag-nosession"> "Open a session to ask Frag."; there is no
//      textbox "Message" and no Send (the composer slot is empty).
//      Asking: FragPanel is given host, ask, aiOff and
//        noPicture={() => host.noPictureReason()}   -> a non-null reason: no host.capture call, ask({ prompt }) WITHOUT imagePath, the answer has no
//                                                      thumbnail, and shows <p data-testid="msg-nopicture"> with the reason (packages/frag test)
//        headerExtra=<the Pause capture button>       answerActions={(a) => <button>Pin to Clipboard</button>} -> onPin(sessionId, a.text)
// 3. useFragAdapter(...) -> null without window.fragHost (the browser build and every existing test), else { host, ask, aiOff, paused, togglePaused, pin };
//    Shell passes RightSidebar a render prop `fragParts?: (inner: ReactNode) => ReactNode` (src/shell/ClipList.tsx) that wraps Clipboard and Copies in
//    <FragSidebarParts> inside the existing <aside aria-label="Clipboard">; the right sidebar's own hide/show hides Frag with it.
//    Existing Shatter tests (Shell.test.tsx's exact hook state, ClipList tests) stay green: the hook's state shape does not change.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { AI_OFF_MESSAGE, type AskFn } from "../../../../../packages/frag";
import { FragSidebarParts } from "./FragAdapter";
import type { ShatterHost } from "./host";

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { fragHost?: unknown }).fragHost;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const SHOT = { path: "/ud/Frag/Local/captures/shatter-20261212-101500.png", dataUrl: "data:image/png;base64,AAAA", width: 800, height: 560, label: "Shatter · pc-2:5900" };
const ANSWER = { answer: "Fake Claude: the shot shows the Frag window.", seen: ["the Frag window"], assumed: ["a test run"] };
const ANSWER_2 = { answer: "A second answer.", seen: [], assumed: [] };

function fakeHost(reason: () => string | null = () => null) {
  const capture = vi.fn(async () => SHOT);
  const host = {
    apiVersion: "1.0",
    listViewingAreas: () => [{ id: "shatter", label: SHOT.label, webContentsId: 0, rect: { x: 300, y: 48, width: 800, height: 560 } }],
    activeViewingArea: () => "shatter",
    capture,
    getContext: () => ({ app: "Shatter", area: SHOT.label, detail: "VNC desktop" }),
    mountPanel: () => undefined,
    unmountPanel: () => undefined,
    mountPanelParts: () => undefined,
    addToolbarButton: () => () => undefined,
    registerHotkey: () => () => undefined,
    scope: () => null,
    noPictureReason: vi.fn(reason),
  } as unknown as ShatterHost;
  return { host, capture };
}

interface Opts {
  sessionId?: string | null;
  aiOff?: boolean;
  reason?: () => string | null;
  ask?: ReturnType<typeof vi.fn>;
  onPin?: (sessionId: string, text: string) => unknown;
}

/** The sidebar around the parts: Shatter's own Clipboard and Copies as children, with the session and Pause capture state held by the test. */
function Harness({ opts, hostOf, askOf }: { opts: Opts; hostOf: ShatterHost; askOf: AskFn }) {
  const [paused, setPaused] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(opts.sessionId === undefined ? "s1" : opts.sessionId);
  return (
    <>
      <button type="button" onClick={() => setSessionId("s1")}>
        go s1
      </button>
      <button type="button" onClick={() => setSessionId("s2")}>
        go s2
      </button>
      <button type="button" onClick={() => setSessionId(null)}>
        go none
      </button>
      <aside data-testid="sidebar-under-test" aria-label="Clipboard">
        <FragSidebarParts host={hostOf} ask={askOf} aiOff={!!opts.aiOff} sessionId={sessionId} paused={paused} onTogglePaused={() => setPaused((p) => !p)} onPin={(s, t) => opts.onPin?.(s, t) as Promise<void>}>
          <section aria-label="Clipboard list">Clipboard</section>
          <section aria-label="Copies list">Copies</section>
        </FragSidebarParts>
      </aside>
    </>
  );
}

function setup(opts: Opts = {}) {
  const { host, capture } = fakeHost(opts.reason);
  const ask = opts.ask ?? vi.fn(async () => ANSWER);
  render(<Harness opts={opts} hostOf={host} askOf={ask as unknown as AskFn} />);
  return { host, capture, ask };
}

const box = () => within(screen.getByTestId("frag-composer")).getByRole("textbox", { name: "Message" });
async function ask(q: string) {
  fireEvent.change(box(), { target: { value: q } });
  fireEvent.click(within(screen.getByTestId("frag-composer")).getByRole("button", { name: "Send" }));
}
const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("the parts in Shatter's right sidebar (D-A12)", () => {
  it("top to bottom: Frag header, Clipboard, Copies, chat history, message box; the message box is the last one", () => {
    setup();
    const side = screen.getByTestId("sidebar-under-test");
    const header = screen.getByTestId("frag-header");
    const clipboard = screen.getByLabelText("Clipboard list");
    const copies = screen.getByLabelText("Copies list");
    const thread = screen.getByTestId("frag-thread");
    const composer = screen.getByTestId("frag-composer");
    const order = [header, clipboard, copies, thread, composer];
    for (let i = 0; i < order.length - 1; i++) expect(follows(order[i], order[i + 1])).toBe(true);
    for (const el of order) expect(el.parentElement).toBe(side);
    expect(side.lastElementChild).toBe(composer);
    expect(composer.previousElementSibling).toBe(thread);
  });

  it("the header has the Frag mark (inline) and name; the thread is the log, empty at first; the composer has the message box", () => {
    setup();
    const header = screen.getByTestId("frag-header");
    expect(header.textContent).toContain("Frag");
    expect(header.querySelector("svg")).toBeTruthy();
    expect(header.querySelector("img")).toBeNull();
    expect(within(header).queryByRole("button", { name: "Collapse chat" })).toBeNull();
    const thread = screen.getByTestId("frag-thread");
    expect(within(thread).getByRole("log")).toBe(within(thread).getByTestId("chat-list"));
    expect(thread.textContent).toContain("Ask Frag about the shot in the viewing area.");
    const composer = screen.getByTestId("frag-composer");
    expect(within(composer).getByRole("textbox", { name: "Message" })).toBeTruthy();
    expect(within(composer).getByRole("button", { name: "Send" })).toBeTruthy();
    expect(within(composer).getByRole("combobox", { name: "Subject" })).toBeTruthy();
  });

  it("a question captures the active viewing area and asks with that picture; the answer lands in the thread just above the message box", async () => {
    const { capture, ask: askFn } = setup();
    await ask("What is on screen?");
    const thread = screen.getByTestId("frag-thread");
    await within(thread).findByText(ANSWER.answer);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0]).toEqual(["shatter"]);
    const req = askFn.mock.calls[0][0] as { prompt: string; imagePath?: string };
    expect(req.imagePath).toBe(SHOT.path);
    expect(req.prompt).toContain("What is on screen?");
    expect(req.prompt).toContain("Shatter");
    expect(within(thread).getByTestId("msg-seen").textContent).toContain("the Frag window");
    const thumb = within(thread).getByTestId("msg-shot");
    expect(within(thumb).getByRole("img").getAttribute("src")).toBe(SHOT.dataUrl);
    expect(thumb.textContent).toContain("Shatter · pc-2:5900");
    // Newest at the bottom: the answer is the last message of the log.
    const messages = within(thread).getByRole("log").querySelectorAll('[data-testid="msg-grant"], [data-testid="msg-frag"]');
    expect(messages[messages.length - 1].textContent).toContain(ANSWER.answer);
    expect(follows(thread, screen.getByTestId("frag-composer"))).toBe(true);
  });

  it("AI off: the message box says why and there is no Send", () => {
    setup({ aiOff: true });
    const composer = screen.getByTestId("frag-composer");
    expect(within(composer).getByTestId("ai-off").textContent).toBe(AI_OFF_MESSAGE);
    expect(within(composer).queryByRole("button", { name: "Send" })).toBeNull();
  });
});

describe("Pause capture, and no capture while stale (the question goes without a picture and says why)", () => {
  it("the toggle is in the header, off at first, and flips aria-pressed", () => {
    setup();
    const toggle = within(screen.getByTestId("frag-header")).getByRole("button", { name: "Pause capture" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });

  it("while the host gives a reason (paused): no capture, ask without a picture, no thumbnail, the reason shown with the answer", async () => {
    const { capture, ask: askFn } = setup({ reason: () => "Capture is paused, so Frag answered without a picture." });
    await ask("What is on screen?");
    const thread = screen.getByTestId("frag-thread");
    await within(thread).findByText(ANSWER.answer);
    expect(capture).not.toHaveBeenCalled();
    expect(askFn).toHaveBeenCalledTimes(1);
    const req = askFn.mock.calls[0][0] as { prompt: string; imagePath?: string };
    expect(req.imagePath).toBeUndefined();
    expect(req.prompt).toContain("What is on screen?");
    expect(within(thread).queryByTestId("msg-shot")).toBeNull();
    expect(within(thread).getByTestId("msg-nopicture").textContent).toContain("paused");
  });

  it("stale view: the same, and the reason is the host's (stale)", async () => {
    const { capture, ask: askFn } = setup({ reason: () => "The stream is stale (the stale banner is showing), so Frag answered without a picture." });
    await ask("Is it running?");
    const thread = screen.getByTestId("frag-thread");
    await within(thread).findByText(ANSWER.answer);
    expect(capture).not.toHaveBeenCalled();
    expect((askFn.mock.calls[0][0] as { imagePath?: string }).imagePath).toBeUndefined();
    expect(within(thread).getByTestId("msg-nopicture").textContent).toMatch(/stale/);
  });

  it("the reason is asked again at each question: a picture is taken as soon as it is gone", async () => {
    let reason: string | null = "Capture is paused.";
    const { capture, ask: askFn } = setup({ reason: () => reason });
    await ask("one");
    await screen.findByText(ANSWER.answer);
    reason = null;
    await ask("two");
    await waitFor(() => expect(askFn).toHaveBeenCalledTimes(2));
    expect(capture).toHaveBeenCalledTimes(1);
    expect((askFn.mock.calls[1][0] as { imagePath?: string }).imagePath).toBe(SHOT.path);
  });
});

describe("Pin to Clipboard", () => {
  it("each answer has the button; it hands the answer text and the session in front to onPin", async () => {
    const onPin = vi.fn(async () => undefined);
    setup({ onPin });
    const thread = screen.getByTestId("frag-thread");
    expect(within(thread).queryByRole("button", { name: "Pin to Clipboard" })).toBeNull();
    await ask("Q");
    await within(thread).findByText(ANSWER.answer);
    const pin = within(thread).getByRole("button", { name: "Pin to Clipboard" });
    expect(within(thread).getAllByRole("button", { name: "Pin to Clipboard" })).toHaveLength(1);
    fireEvent.click(pin);
    await waitFor(() => expect(onPin).toHaveBeenCalledTimes(1));
    expect(onPin).toHaveBeenCalledWith("s1", ANSWER.answer);
  });

  it("a pending answer and a failed one have no Pin button; a refused pin is shown, not thrown", async () => {
    const onPin = vi.fn(async () => {
      throw new Error("That session is not on the Shatter host any more.");
    });
    const failing = vi.fn(async () => {
      throw new Error("Frag could not ask.");
    });
    setup({ onPin, ask: failing });
    await ask("Q");
    const thread = screen.getByTestId("frag-thread");
    await within(thread).findByText("Frag could not ask.");
    expect(within(thread).queryByRole("button", { name: "Pin to Clipboard" })).toBeNull();
    cleanup();
    setup({ onPin });
    await ask("Q2");
    await screen.findByText(ANSWER.answer);
    fireEvent.click(screen.getByRole("button", { name: "Pin to Clipboard" }));
    expect((await screen.findByText(/not on the Shatter host any more/)).textContent).toBeTruthy();
  });
});

describe("threads per Shatter session", () => {
  it("switching the session swaps the chat; switching back brings the first one back", async () => {
    const ask2 = vi.fn().mockResolvedValueOnce(ANSWER).mockResolvedValueOnce(ANSWER_2);
    setup({ ask: ask2 });
    await ask("first question");
    await screen.findByText(ANSWER.answer);

    fireEvent.click(screen.getByRole("button", { name: "go s2" }));
    const thread = () => screen.getByTestId("frag-thread");
    expect(thread().textContent).toContain("Ask Frag about the shot in the viewing area.");
    expect(thread().textContent).not.toContain("first question");
    expect(thread().textContent).not.toContain(ANSWER.answer);
    await ask("second session question");
    await within(thread()).findByText(ANSWER_2.answer);
    expect(thread().textContent).not.toContain(ANSWER.answer);

    fireEvent.click(screen.getByRole("button", { name: "go s1" }));
    expect(within(thread()).getByText(ANSWER.answer)).toBeTruthy();
    expect(thread().textContent).toContain("first question");
    expect(thread().textContent).not.toContain("second session question");
    // The parts are still in place after the swap: the message box is last.
    const side = screen.getByTestId("sidebar-under-test");
    expect(side.lastElementChild).toBe(screen.getByTestId("frag-composer"));
  });

  it("Pin goes to the session the answer belongs to, not the one in front now", async () => {
    const onPin = vi.fn(async () => undefined);
    setup({ onPin });
    await ask("Q");
    await screen.findByText(ANSWER.answer);
    fireEvent.click(screen.getByRole("button", { name: "go s2" }));
    fireEvent.click(screen.getByRole("button", { name: "go s1" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pin to Clipboard" }));
    await waitFor(() => expect(onPin).toHaveBeenCalledWith("s1", ANSWER.answer));
  });

  it("with no session in front the header stays, the thread says to open one, and nothing can be asked", async () => {
    const { capture } = setup({ sessionId: null });
    expect(screen.getByTestId("frag-header").textContent).toContain("Frag");
    expect(screen.getByTestId("frag-nosession").textContent).toMatch(/session/i);
    expect(within(screen.getByTestId("frag-composer")).queryByRole("textbox", { name: "Message" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(capture).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "go s1" }));
    expect(screen.queryByTestId("frag-nosession")).toBeNull();
    expect(box()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "go none" }));
    await act(async () => undefined);
    expect(screen.getByTestId("frag-nosession")).toBeTruthy();
  });
});

describe("in the whole Shatter shell (App)", () => {
  const status = vi.fn(async () => ({ route: "claude" as const, detail: "Claude Code" }));
  beforeEach(() => status.mockClear());
  const install = () => {
    (window as unknown as { fragHost: unknown }).fragHost = { capture: vi.fn(async () => SHOT), ask: vi.fn(async () => ANSWER), pin: vi.fn(async () => ({ id: "c1", name: "n" })), status };
  };

  it("without window.fragHost (the browser build): no Frag anywhere, the right sidebar is as it was", () => {
    render(<App />);
    expect(screen.queryByTestId("frag-header")).toBeNull();
    expect(screen.queryByTestId("frag-thread")).toBeNull();
    expect(screen.queryByTestId("frag-composer")).toBeNull();
    expect(screen.getByRole("complementary", { name: "Clipboard" })).toBeTruthy();
  });

  it("with window.fragHost: inside the Clipboard aside, the header is first, then Clipboard and Copies, then the thread and the message box last", async () => {
    install();
    render(<App />);
    const aside = screen.getByRole("complementary", { name: "Clipboard" });
    const header = within(aside).getByTestId("frag-header");
    const clipboardHead = within(aside).getByRole("heading", { name: "Clipboard" });
    const copiesHead = within(aside).getByRole("heading", { name: "Copies" });
    const thread = within(aside).getByTestId("frag-thread");
    const composer = within(aside).getByTestId("frag-composer");
    const order = [header, clipboardHead, copiesHead, thread, composer];
    for (let i = 0; i < order.length - 1; i++) expect(follows(order[i], order[i + 1])).toBe(true);
    expect(aside.firstElementChild).toBe(header);
    expect(aside.lastElementChild).toBe(composer);
    // No session open in a fresh shell.
    expect(within(thread).getByTestId("frag-nosession")).toBeTruthy();
    await waitFor(() => expect(status).toHaveBeenCalled());
  });

  it("the sidebar's own hide button hides Frag with it, and showing it again brings Frag back", () => {
    install();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Show or hide clipboard" }));
    expect(screen.queryByTestId("frag-header")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show or hide clipboard" }));
    expect(screen.getByTestId("frag-header")).toBeTruthy();
  });
});
