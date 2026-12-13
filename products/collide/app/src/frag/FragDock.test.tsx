// T8a (Lydia, written before the code): Collide's Frag button and docked right panel, in the real App (jsdom, window.fragHost faked).
//
// ===================== THE CONTRACT (for Hrongar) =====================
// New file src/frag/FragAdapter.tsx exports:
//   FragButton({ open, onToggle })   <button type="button" data-testid="frag-button" aria-pressed={open} title="Frag"> with the Frag mark
//                                    (the design system's mark, never an <img>) and the visible text "Frag"; accessible name "Frag".
//   FragDock({ open, host, ask, aiOff, onClose })
//                                    <aside data-testid="frag-dock" aria-label="Frag dock" hidden={!open}> holding <FragPanel host ask aiOff
//                                    onCollapse={onClose} /> from packages/frag. Mounted the first time `open` is true and then only
//                                    hidden when closed, so the conversation survives Collapse and reopening.
//   useFragAdapter(viewingArea: RefObject<HTMLElement | null>): null | { open, toggle, close, host, ask, aiOff }
//                                    null when window.fragHost is missing (the browser build, every existing test): then Collide shows
//                                    no Frag button and no dock and behaves exactly as before. Otherwise host = createCollideHost({ bridge:
//                                    window.fragHost, viewingRect: () => the element's getBoundingClientRect() or null when not
//                                    attached / hidden, tab: () => the front tab's { title } }), ask = window.fragHost.ask,
//                                    aiOff = true once window.fragHost.status() has answered route "off" (asked when the dock first opens
//                                    and again each time it opens; until it answers, Send stays available).
// Wiring lines in existing Collide files (the only edits allowed outside src/frag/ and electron/frag-preload.cjs):
//   src/shell/Shell.tsx   const wsRef = useRef<HTMLElement>(null); const frag = useFragAdapter(wsRef); the `<section className="ws"
//                         aria-label="Workspace" ...>` gets ref={wsRef} and data-testid="viewing-area" (also without Frag); after that
//                         section: {frag && <FragDock .../>}; the Sidebar gets the FragButton (below).
//   src/shell/Sidebar.tsx a `fragButton?: ReactNode` prop shown in the top block (data-testid="compact-block") next to New snip,
//                         so it is always reachable, also with no tab open (A: the header toolbars exist only per tab).
//   src/shell/shell.css   .app gets a third column while the dock is open (the dock ~320px, collapsible); the viewing area keeps the rest.
//   src/native/index.ts   the export line named in main.test.ts.
//   electron/main.cjs     create the engine and main (createFragEngine/createFragMain with Electron's modules: the editor window's
//                         webContents.capturePage, win.getContentSize(), fs, spawn wrapper as in products/frag/app/electron/main.cjs, so a
//                         FRAG_CLAUDE_BIN that is a .mjs runs with Electron's Node), registerFragIpc with isTrusted: isAppUrl, and the preload.
//   electron/frag-preload.cjs (new, preload.test.ts).
// The Frag panel's styles ship with packages/frag (a stylesheet it imports) and use the design-system tokens Collide already has.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { AI_OFF_MESSAGE } from "../../../../../packages/frag";

const AREA = { x: 240, y: 0, width: 800, height: 560, top: 0, left: 240, right: 1040, bottom: 560, toJSON: () => ({}) };
const SHOT = { path: "/ud/Frag/Local/captures/collide-20261212-101500.png", dataUrl: "data:image/png;base64,AAAA", width: 800, height: 560 };
const ANSWER = { answer: "Fake Claude: the shot shows the Frag window.", seen: ["the Frag window"], assumed: ["a test run"] };

interface FakeBridge {
  capture: ReturnType<typeof vi.fn>;
  ask: ReturnType<typeof vi.fn>;
  status: ReturnType<typeof vi.fn>;
}
const bridge = (route: "claude" | "off" = "claude"): FakeBridge => ({
  capture: vi.fn(async () => SHOT),
  ask: vi.fn(async () => ANSWER),
  status: vi.fn(async () => ({ route, detail: route })),
});
const install = (b: FakeBridge | undefined) => {
  if (b) (window as unknown as { fragHost?: FakeBridge }).fragHost = b;
  else delete (window as unknown as { fragHost?: FakeBridge }).fragHost;
};

beforeEach(() => {
  // jsdom has no layout: the viewing area is where the real window puts it (the sidebar is at its left).
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this.getAttribute("data-testid") === "viewing-area" ? (AREA as DOMRect) : ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) } as DOMRect);
  });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("dark"), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  install(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

/** The dock counts as shown when it is mounted and not hidden. */
const dockShown = () => {
  const dock = screen.queryByTestId("frag-dock");
  return !!dock && !dock.hidden && !dock.closest("[hidden]");
};

describe("without window.fragHost (the browser build, Collide 0.1.2's behaviour)", () => {
  it("shows no Frag button and no dock, but the viewing area is marked", () => {
    install(undefined);
    render(<App />);
    expect(screen.queryByTestId("frag-button")).toBeNull();
    expect(screen.queryByTestId("frag-dock")).toBeNull();
    const area = screen.getByTestId("viewing-area");
    expect(area.getAttribute("aria-label")).toBe("Workspace");
    expect(area.tagName).toBe("SECTION");
  });
});

describe("with window.fragHost: the Frag button and the docked panel", () => {
  it("shows a Frag button in the sidebar's top block; the dock is closed until it is clicked", () => {
    install(bridge());
    render(<App />);
    const button = screen.getByTestId("frag-button");
    expect(button.textContent).toContain("Frag");
    expect(screen.getByRole("button", { name: "Frag" })).toBe(button);
    expect(button.closest('[data-testid="compact-block"]')).toBeTruthy();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(dockShown()).toBe(false);
    // The Frag mark, inline (the design system's rule), not a picture.
    expect(button.querySelector("img")).toBeNull();
    expect(button.querySelector("svg")).toBeTruthy();
  });

  it("click opens the dock on the right of the viewing area with the Frag panel; click again closes it", async () => {
    install(bridge());
    render(<App />);
    const button = screen.getByTestId("frag-button");
    fireEvent.click(button);
    await waitFor(() => expect(dockShown()).toBe(true));
    expect(button.getAttribute("aria-pressed")).toBe("true");
    const dock = screen.getByTestId("frag-dock");
    expect(within(dock).getByTestId("frag-panel")).toBeTruthy();
    expect(within(dock).getByRole("textbox", { name: "Message" })).toBeTruthy();
    // On the right: the dock follows the viewing area in the page, and is not inside it.
    const area = screen.getByTestId("viewing-area");
    expect(area.contains(dock)).toBe(false);
    expect(area.compareDocumentPosition(dock) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(button);
    expect(dockShown()).toBe(false);
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("Collapse chat in the panel closes the dock, and the conversation is still there when it opens again", async () => {
    install(bridge());
    render(<App />);
    fireEvent.click(screen.getByTestId("frag-button"));
    const dock = await screen.findByTestId("frag-dock");
    fireEvent.change(within(dock).getByRole("textbox", { name: "Message" }), { target: { value: "What is this?" } });
    fireEvent.click(within(dock).getByRole("button", { name: "Send" }));
    await within(dock).findByText(ANSWER.answer);
    fireEvent.click(within(dock).getByRole("button", { name: "Collapse chat" }));
    expect(dockShown()).toBe(false);
    fireEvent.click(screen.getByTestId("frag-button"));
    await waitFor(() => expect(dockShown()).toBe(true));
    expect(within(screen.getByTestId("frag-dock")).getByText(ANSWER.answer)).toBeTruthy();
    expect(within(screen.getByTestId("frag-dock")).getByText("What is this?")).toBeTruthy();
  });

  it("a question captures only the viewing area (its rect, rounded) and asks with that capture's file", async () => {
    const b = bridge();
    install(b);
    render(<App />);
    fireEvent.click(screen.getByTestId("frag-button"));
    const dock = await screen.findByTestId("frag-dock");
    fireEvent.change(within(dock).getByRole("textbox", { name: "Message" }), { target: { value: "What is this?" } });
    fireEvent.click(within(dock).getByRole("button", { name: "Send" }));
    await within(dock).findByText(ANSWER.answer);
    expect(b.capture).toHaveBeenCalledTimes(1);
    // Not the window (1280 wide with the sidebar), not the dock: the area the page reports for the viewing area.
    expect(b.capture.mock.calls[0]).toEqual([{ x: 240, y: 0, width: 800, height: 560 }]);
    expect(b.ask).toHaveBeenCalledTimes(1);
    const req = b.ask.mock.calls[0][0] as { prompt: string; imagePath: string };
    expect(req.imagePath).toBe(SHOT.path);
    expect(req.prompt).toContain("What is this?");
    expect(req.prompt).toContain("Collide");
    expect(within(dock).getByTestId("msg-seen").textContent).toContain("the Frag window");
    expect(within(dock).getByTestId("msg-assumed").textContent).toContain("a test run");
    const thumb = within(dock).getByTestId("msg-shot");
    expect(within(thumb).getByRole("img").getAttribute("src")).toBe(SHOT.dataUrl);
    expect(thumb.textContent).toContain("Collide");
  });

  it("when the engine is off the panel says why and offers no Send", async () => {
    const b = bridge("off");
    install(b);
    render(<App />);
    fireEvent.click(screen.getByTestId("frag-button"));
    await waitFor(() => expect(b.status).toHaveBeenCalled());
    const dock = screen.getByTestId("frag-dock");
    expect((await within(dock).findByTestId("ai-off")).textContent).toBe(AI_OFF_MESSAGE);
    expect(within(dock).queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("the other Collide controls are unchanged with Frag present", async () => {
    install(bridge());
    render(<App />);
    expect(screen.getByTestId("new-snip")).toBeTruthy();
    expect(screen.getByTestId("open-markup")).toBeTruthy();
    expect(screen.getByTestId("canvas")).toBeTruthy();
    await act(async () => undefined);
  });
});
