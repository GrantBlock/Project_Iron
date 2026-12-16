// T8b review round 1 (Hrongar, Coder's own tests; Lydia's are FragSidebarParts.test.tsx and host.test.ts): a VNC view that is
// not connected gives no capture and the question says why (fragStale), and createFragKeeper drops a session's thread.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFragKeeper, FragSidebarParts, fragStale, useFragAdapter, type FragShellState } from "./FragAdapter";

afterEach(() => {
  cleanup();
  delete (window as unknown as { fragHost?: unknown }).fragHost;
});

const SHOT = { path: "/ud/Frag/Local/captures/shatter-1.png", dataUrl: "data:image/png;base64,AAAA", width: 800, height: 560 };
const ANSWER = { answer: "An answer.", seen: [], assumed: [] };

describe("fragStale", () => {
  it("is the shell's stale, or a VNC view that is not connected", () => {
    expect(fragStale(false, null)).toBe(false);
    expect(fragStale(true, null)).toBe(true);
    expect(fragStale(false, "connected")).toBe(false);
    expect(fragStale(false, "connecting")).toBe(true);
    expect(fragStale(false, "disconnected")).toBe(true);
    expect(fragStale(true, "connected")).toBe(true);
  });
});

/** The hook and the sidebar parts, over a capture element of a real size (jsdom has no layout). */
function Shell({ state }: { state: FragShellState }) {
  const frag = useFragAdapter(state);
  if (!frag) return null;
  return (
    <>
      <div data-frag-capture="vnc" ref={(el) => el && (el.getBoundingClientRect = () => ({ x: 300, y: 48, width: 800, height: 560, top: 48, left: 300, right: 1100, bottom: 608, toJSON: () => ({}) }))} />
      <aside aria-label="Clipboard">
        <FragSidebarParts host={frag.host} ask={frag.ask} aiOff={frag.aiOff} sessionId={state.session?.id ?? null} paused={frag.paused} onTogglePaused={frag.togglePaused} onPin={frag.pin} keeper={frag.keeper} />
      </aside>
    </>
  );
}

function install() {
  const bridge = { capture: vi.fn(async () => SHOT), ask: vi.fn(async () => ANSWER), status: vi.fn(async () => ({ route: "claude" as const, detail: "x" })), pin: vi.fn(async () => ({ id: "c", name: "n" })) };
  (window as unknown as { fragHost: unknown }).fragHost = bridge;
  return bridge;
}

async function ask(q: string) {
  const composer = screen.getByTestId("frag-composer");
  // S6: AI is hidden until the status answers; wait for the Message box first.
  fireEvent.change(await within(composer).findByRole("textbox", { name: "Message" }), { target: { value: q } });
  fireEvent.click(within(composer).getByRole("button", { name: "Send" }));
  await screen.findAllByText(ANSWER.answer);
}

describe("a VNC view that is not connected: no capture, the question goes without a picture", () => {
  const vnc = { kind: "vnc" as const, url: "pc-2:5900", title: "Line 3 PC" };
  const session = { id: "s1", name: "Line 3" };

  it.each(["connecting", "disconnected"] as const)("%s: no capture, the stale reason is shown", async (state) => {
    const bridge = install();
    render(<Shell state={{ session, view: vnc, stale: fragStale(false, state) }} />);
    await ask("Is it running?");
    expect(bridge.capture).not.toHaveBeenCalled();
    expect((bridge.ask.mock.calls[0] as unknown as [{ imagePath?: string }])[0].imagePath).toBeUndefined();
    expect(screen.getByTestId("msg-nopicture").textContent).toMatch(/stale/i);
  });

  it("connected: the view's rect is captured and labelled with node:port", async () => {
    const bridge = install();
    render(<Shell state={{ session, view: vnc, stale: fragStale(false, "connected") }} />);
    await ask("Is it running?");
    expect(bridge.capture).toHaveBeenCalledWith({ x: 300, y: 48, width: 800, height: 560 });
    expect(screen.getByTestId("msg-shot").textContent).toContain("Shatter · pc-2:5900");
  });

  it("a session that left the sessions list loses its kept thread", async () => {
    install();
    const s2 = { id: "s2", name: "Other" };
    const ui = render(<Shell state={{ sessionIds: ["s1", "s2"], session, view: vnc, stale: false }} />);
    await ask("first");
    ui.rerender(<Shell state={{ sessionIds: ["s1", "s2"], session: s2, view: vnc, stale: false }} />);
    ui.rerender(<Shell state={{ sessionIds: ["s1", "s2"], session, view: vnc, stale: false }} />);
    expect(screen.getByTestId("frag-thread").textContent).toContain("first");
    // s1 is deleted (another session in front), then a new session reuses nothing of it.
    ui.rerender(<Shell state={{ sessionIds: ["s2"], session: s2, view: vnc, stale: false }} />);
    ui.rerender(<Shell state={{ sessionIds: ["s1", "s2"], session, view: vnc, stale: false }} />);
    await act(async () => undefined);
    expect(screen.getByTestId("frag-thread").textContent).not.toContain("first");
  });
});

describe("createFragKeeper", () => {
  it("drop forgets one session's panel and unmounts its root after the commit; keepOnly drops the rest", async () => {
    const keeper = createFragKeeper();
    const a = keeper.get("a");
    const b = keeper.get("b");
    keeper.get("c");
    const unmountA = vi.spyOn(a.root, "unmount");
    document.body.append(a.parts.thread);
    keeper.drop("a");
    expect(keeper.all().map((k) => k.sessionId)).toEqual(["b", "c"]);
    expect(a.parts.thread.isConnected).toBe(false);
    expect(unmountA).not.toHaveBeenCalled();
    await waitFor(() => expect(unmountA).toHaveBeenCalledTimes(1));
    expect(keeper.get("a")).not.toBe(a);
    keeper.drop("nope");
    const unmountB = vi.spyOn(b.root, "unmount");
    keeper.keepOnly(["a"]);
    expect(keeper.all().map((k) => k.sessionId)).toEqual(["a"]);
    await waitFor(() => expect(unmountB).toHaveBeenCalledTimes(1));
    keeper.dispose();
  });
});
