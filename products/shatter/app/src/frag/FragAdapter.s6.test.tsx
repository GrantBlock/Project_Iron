// S6 acceptance (Lydia, written before the code): the AI rule in the page. Contract: products/shatter/tickets/S6-CONTRACT.md section 3.
//   useFragAdapter(state) -> FragAdapter gains
//     route: "netting" | "claude" | "off" | null    null = no answer yet (unknown)
//     refresh(): void                               asks the engine's status again now (after a Settings -> Frag save)
//   aiOff is true until a status answer says route "netting" or "claude"; any other answer, a rejection or no answer keeps (or puts it back to) true.
//   FragShellState.sidebarShown?: boolean (default true): the status is asked again every FRAG_STATUS_REFRESH_MS (30 000, exported) only while it is true.
//   FragSidebarParts with aiOff: the composer holds only the AI-off line (data-testid="ai-off", AI_OFF_MESSAGE): no textbox "Message", no Subject
//   picker, no Send. The header (Frag, Pause capture), the thread with earlier answers and their Pin to Clipboard stay.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_OFF_MESSAGE } from "../../../../../packages/frag";
import { FRAG_STATUS_REFRESH_MS, FragSidebarParts, useFragAdapter, type FragAdapter, type FragShellState } from "./FragAdapter";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (window as unknown as { fragHost?: unknown }).fragHost;
});

const SHOT = { path: "/ud/Frag/Local/captures/shatter-1.png", dataUrl: "data:image/png;base64,AAAA", width: 300, height: 200 };
const ANSWER = { answer: "An answer.", seen: [], assumed: [] };
type Route = "netting" | "claude" | "off";
const S1 = { id: "s1", name: "Line 3" };
const base: FragShellState = { session: S1, view: null, stale: false };

function install(first: Route | "reject" | "garbage" = "off") {
  let next: () => Promise<unknown> = () => Promise.resolve({ route: first, detail: first });
  if (first === "reject") next = () => Promise.reject(new Error("no answer"));
  if (first === "garbage") next = () => Promise.resolve({ nothing: true });
  const status = vi.fn(() => next());
  const bridge = { capture: vi.fn(async () => SHOT), ask: vi.fn(async () => ANSWER), status, pin: vi.fn(async () => ({ id: "c", name: "n" })) };
  (window as unknown as { fragHost: unknown }).fragHost = bridge;
  return { bridge, status, answer: (v: () => Promise<unknown>) => void (next = v), route: (r: Route) => void (next = () => Promise.resolve({ route: r, detail: r })) };
}

let adapter: FragAdapter | null = null;
function Shell({ s = base, onPin }: { s?: FragShellState; onPin?: (sid: string, t: string) => unknown }) {
  const frag = useFragAdapter(s);
  adapter = frag;
  if (!frag) return null;
  return (
    <>
      <output data-testid="probe">{`${frag.aiOff ? "off" : "on"}:${frag.route ?? "unknown"}`}</output>
      <aside aria-label="Clipboard">
        <FragSidebarParts host={frag.host} ask={frag.ask} aiOff={frag.aiOff} sessionId={s.session?.id ?? null} threadKey={frag.threadKey} paused={frag.paused} onTogglePaused={frag.togglePaused} onPin={(sid, t) => onPin?.(sid, t) ?? frag.pin(sid, t)} keeper={frag.keeper} />
      </aside>
    </>
  );
}
const probe = () => screen.getByTestId("probe").textContent;
const composer = () => screen.getByTestId("frag-composer");

describe("S6 aiOff starts true and flips only on a netting or claude answer", () => {
  it("first render: AI off and no Send, before any answer", () => {
    const m = install("claude");
    m.answer(() => new Promise(() => undefined)); // never answers
    render(<Shell />);
    expect(probe()).toBe("off:unknown");
    expect(within(composer()).queryByRole("button", { name: "Send" })).toBeNull();
    expect(within(composer()).queryByRole("textbox", { name: "Message" })).toBeNull();
    expect(within(composer()).getByTestId("ai-off").textContent).toBe(AI_OFF_MESSAGE);
  });

  it.each(["netting", "claude"] as const)("an answer of %s turns AI on and shows Send", async (route) => {
    install(route);
    render(<Shell />);
    await waitFor(() => expect(probe()).toBe(`on:${route}`));
    expect(within(composer()).getByRole("button", { name: "Send" })).toBeTruthy();
    expect(within(composer()).queryByTestId("ai-off")).toBeNull();
  });

  it("route off keeps AI off, and says route off", async () => {
    const m = install("off");
    render(<Shell />);
    await waitFor(() => expect(m.status).toHaveBeenCalled());
    await act(async () => undefined);
    expect(probe()).toBe("off:off");
  });

  it("a rejected status, or an answer that is not a route, keeps AI off", async () => {
    for (const first of ["reject", "garbage"] as const) {
      const m = install(first);
      render(<Shell />);
      await waitFor(() => expect(m.status).toHaveBeenCalled());
      await act(async () => undefined);
      expect(probe()).toBe("off:unknown");
      expect(within(composer()).queryByRole("button", { name: "Send" })).toBeNull();
      cleanup();
    }
  });

  it("the Send button is absent in the first render of a session that has no answer yet, not just disabled (no button of any name 'Send')", () => {
    const m = install("claude");
    m.answer(() => new Promise(() => undefined));
    render(<Shell />);
    expect(screen.queryAllByRole("button", { name: /send/i })).toHaveLength(0);
  });
});

describe("S6 status refresh: after a save and every 30 s while the sidebar is shown", () => {
  beforeEach(() => vi.useFakeTimers());

  it("exports the interval as 30 000 ms", () => {
    expect(FRAG_STATUS_REFRESH_MS).toBe(30_000);
  });

  it("asks again every 30 s: a Netting host coming up turns AI on; going away turns it off again", async () => {
    const m = install("off");
    render(<Shell />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect(m.status).toHaveBeenCalledTimes(1);
    expect(probe()).toBe("off:off");
    m.route("netting");
    await act(async () => void (await vi.advanceTimersByTimeAsync(29_000)));
    expect(m.status).toHaveBeenCalledTimes(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
    expect(m.status).toHaveBeenCalledTimes(2);
    expect(probe()).toBe("on:netting");
    expect(within(composer()).getByRole("button", { name: "Send" })).toBeTruthy();
    m.route("off");
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
    expect(m.status).toHaveBeenCalledTimes(3);
    expect(probe()).toBe("off:off");
    expect(within(composer()).queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("a status that fails on a refresh puts AI back to off (unknown = hidden) (A)", async () => {
    const m = install("claude");
    render(<Shell />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect(probe()).toBe("on:claude");
    m.answer(() => Promise.reject(new Error("gone")));
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
    expect(probe()).toBe("off:unknown");
  });

  it("not while the sidebar is hidden (sidebarShown false); showing it asks again at once (A) and the 30 s clock runs again", async () => {
    const m = install("claude");
    const { rerender } = render(<Shell s={{ ...base, sidebarShown: false }} />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    const first = m.status.mock.calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    expect(m.status).toHaveBeenCalledTimes(first);
    rerender(<Shell s={{ ...base, sidebarShown: true }} />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect(m.status.mock.calls.length).toBeGreaterThan(first);
    const shown = m.status.mock.calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
    expect(m.status.mock.calls.length).toBe(shown + 1);
  });

  it("stops when Shatter's page unmounts", async () => {
    const m = install("claude");
    const { unmount } = render(<Shell />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    const n = m.status.mock.calls.length;
    unmount();
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    expect(m.status).toHaveBeenCalledTimes(n);
  });

  it("refresh() asks at once (this is what Shell calls after a Settings -> Frag save)", async () => {
    const m = install("off");
    render(<Shell />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect(probe()).toBe("off:off");
    m.route("claude");
    await act(async () => adapter!.refresh());
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect(m.status).toHaveBeenCalledTimes(2);
    expect(probe()).toBe("on:claude");
  });

  it("an older answer that arrives after a newer one does not win", async () => {
    const m = install("off");
    render(<Shell />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    let late!: (v: unknown) => void;
    m.answer(() => new Promise((r) => (late = r)));
    await act(async () => adapter!.refresh()); // slow, answers "off" last
    m.route("claude");
    await act(async () => adapter!.refresh()); // fast, answers claude
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect(probe()).toBe("on:claude");
    await act(async () => late({ route: "off", detail: "stale answer" }));
    expect(probe()).toBe("on:claude");
  });
});

describe("S6 in route off the AI actions are absent, not disabled; the rest stays", () => {
  function Toggle({ onPin }: { onPin: (sid: string, t: string) => unknown }) {
    const [aiOff, setAiOff] = useState(false);
    const frag = useFragAdapter(base);
    if (!frag) return null;
    return (
      <>
        <button type="button" onClick={() => setAiOff((v) => !v)}>
          flip
        </button>
        <aside aria-label="Clipboard">
          <FragSidebarParts host={frag.host} ask={frag.ask} aiOff={aiOff} sessionId="s1" threadKey={frag.threadKey} paused={frag.paused} onTogglePaused={frag.togglePaused} onPin={onPin} keeper={frag.keeper} />
        </aside>
      </>
    );
  }

  it("composer: no Send, no textbox Message, no Subject picker, no form to submit with Enter; just the line that says why", async () => {
    install("off");
    render(<Toggle onPin={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "flip" }));
    const c = composer();
    expect(within(c).queryByRole("button")).toBeNull();
    expect(within(c).queryByRole("textbox")).toBeNull();
    expect(within(c).queryByRole("combobox")).toBeNull();
    expect(c.querySelector("textarea, input, select, form, button")).toBeNull();
    expect(within(c).getByTestId("ai-off").textContent).toBe(AI_OFF_MESSAGE);
  });

  it("Pause capture and the thread's earlier answers with their Pin to Clipboard stay; the answer can still be pinned", async () => {
    const { bridge } = install("claude");
    const onPin = vi.fn(async () => undefined);
    render(<Toggle onPin={onPin} />);
    await waitFor(() => expect(within(composer()).getByRole("textbox", { name: "Message" })).toBeTruthy());
    fireEvent.change(within(composer()).getByRole("textbox", { name: "Message" }), { target: { value: "Q1" } });
    fireEvent.click(within(composer()).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(within(screen.getByTestId("frag-thread")).getByText(ANSWER.answer)).toBeTruthy());
    expect(bridge.ask).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "flip" })); // route goes off
    const header = screen.getByTestId("frag-header");
    expect(within(header).getByRole("button", { name: "Pause capture" })).toBeTruthy();
    const thread = screen.getByTestId("frag-thread");
    expect(within(thread).getByText(ANSWER.answer)).toBeTruthy();
    expect(within(thread).getByText("Q1")).toBeTruthy();
    fireEvent.click(within(thread).getByRole("button", { name: "Pin to Clipboard" }));
    await waitFor(() => expect(onPin).toHaveBeenCalledWith("s1", ANSWER.answer));
    expect(within(composer()).queryByRole("button", { name: "Send" })).toBeNull();
    expect(within(composer()).queryByRole("textbox")).toBeNull();
    expect(bridge.ask).toHaveBeenCalledTimes(1);
  });

  it("no session in front: still no AI action; the line that says why is shown once, and 'Open a session' says what to do", () => {
    install("off");
    render(<Shell s={{ session: null, view: null, stale: false }} />);
    expect(screen.queryAllByRole("button", { name: /send/i })).toHaveLength(0);
    expect(screen.getAllByTestId("ai-off")).toHaveLength(1);
    expect(screen.getByTestId("frag-nosession")).toBeTruthy();
  });
});
