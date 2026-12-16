// S16 (Lydia, written before the code): Frag keeps one panel (thread) per thread key, not per session; the capture is the view in front.
// Contract: products/shatter/tickets/S16-CONTRACT.md (sections 2 and 3). Existing tests (FragAdapter-review, FragSidebarParts) stay green:
// threadKey defaults to sessionId, KeptPanel.sessionId stays as an alias of key.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFragKeeper, FragSidebarParts, useFragAdapter, type FragAdapter, type FragShellState } from "./FragAdapter";

afterEach(() => {
  cleanup();
  delete (window as unknown as { fragHost?: unknown }).fragHost;
});

const SHOT = { path: "/ud/Frag/Local/captures/shatter-1.png", dataUrl: "data:image/png;base64,AAAA", width: 300, height: 665 };
const ANSWER = { answer: "An answer.", seen: [], assumed: [] };
const BUILDS = [
  { name: "hoard", port: 4401 },
  { name: "frag", port: 4402 },
];
const HOARD = { kind: "web" as const, url: "http://localhost:4401/hoard/" };
const HOARD_2 = { kind: "web" as const, url: "http://localhost:4401/hoard/items/7?x=1" };
const FRAG = { kind: "web" as const, url: "http://localhost:4402/" };
const KEY_HOARD = "http://localhost:4401/hoard";
const KEY_FRAG = "http://localhost:4402";
const S1 = { id: "s1", name: "Project Iron demos" };
const S2 = { id: "s2", name: "Line 3" };
const state = (over: Partial<FragShellState>): FragShellState => ({ session: S1, view: HOARD, stale: false, builds: BUILDS, ...over });

// The frame (S14) is what Frag captures: its on-screen rect, not the ground around it.
const FRAME_RECT = { x: 420.4, y: 60.2, width: 206.3, height: 457.6 };
const rectOf = (r: { x: number; y: number; width: number; height: number }) => ({ ...r, top: r.y, left: r.x, right: r.x + r.width, bottom: r.y + r.height, toJSON: () => ({}) });

let adapter: FragAdapter | null = null;
function Shell({ s, onPin }: { s: FragShellState; onPin?: (sessionId: string, text: string) => void }) {
  const frag = useFragAdapter(s);
  adapter = frag;
  if (!frag) return null;
  return (
    <>
      <div data-testid="web-ground" ref={(el) => el && (el.getBoundingClientRect = () => rectOf({ x: 300, y: 48, width: 800, height: 560 }))}>
        <div data-testid="web-frame" data-frame="phone" data-frag-capture="web" ref={(el) => el && (el.getBoundingClientRect = () => rectOf(FRAME_RECT))} />
      </div>
      <aside aria-label="Clipboard">
        <FragSidebarParts host={frag.host} ask={frag.ask} aiOff={frag.aiOff} sessionId={s.session?.id ?? null} threadKey={frag.threadKey} paused={frag.paused} onTogglePaused={frag.togglePaused} onPin={(sid, t) => onPin?.(sid, t) ?? frag.pin(sid, t)} keeper={frag.keeper} />
      </aside>
    </>
  );
}

function install() {
  const bridge = { capture: vi.fn(async () => SHOT), ask: vi.fn(async (...args: unknown[]) => (args.length >= 0 ? ANSWER : ANSWER)), status: vi.fn(async () => ({ route: "claude" as const, detail: "x" })), pin: vi.fn(async () => ({ id: "c", name: "n" })) };
  (window as unknown as { fragHost: unknown }).fragHost = bridge;
  return bridge;
}
async function ask(q: string, answers = 1) {
  const composer = screen.getByTestId("frag-composer");
  fireEvent.change(await within(composer).findByRole("textbox", { name: "Message" }), { target: { value: q } });
  fireEvent.click(within(composer).getByRole("button", { name: "Send" }));
  await waitFor(() => expect(within(screen.getByTestId("frag-thread")).getAllByText(ANSWER.answer)).toHaveLength(answers));
}
const thread = () => screen.getByTestId("frag-thread");

describe("createFragKeeper keyed by a thread key", () => {
  it("get(key) is one panel per key (any string), with key set; sessionId stays as an alias of key", () => {
    const keeper = createFragKeeper();
    const a = keeper.get(KEY_HOARD);
    expect(keeper.get(KEY_HOARD)).toBe(a);
    expect(a.key).toBe(KEY_HOARD);
    expect(a.sessionId).toBe(KEY_HOARD);
    const b = keeper.get("s1");
    expect(b).not.toBe(a);
    expect(keeper.all().map((k) => k.key)).toEqual([KEY_HOARD, "s1"]);
    keeper.drop(KEY_HOARD);
    expect(keeper.all().map((k) => k.key)).toEqual(["s1"]);
    keeper.dispose();
  });

  it("keepOnly(ids) drops session-keyed panels that are gone but never an app-keyed (http) thread (A)", () => {
    const keeper = createFragKeeper();
    keeper.get("s1");
    keeper.get("s2");
    keeper.get(KEY_HOARD);
    keeper.keepOnly(["s1"]);
    expect(keeper.all().map((k) => k.key)).toEqual(["s1", KEY_HOARD]);
    keeper.dispose();
  });
});

describe("useFragAdapter: threadKey and the label", () => {
  it("threadKey is the app key for a web view, the session id for a VNC view or no view, null with no session", () => {
    install();
    const { rerender } = render(<Shell s={state({})} />);
    expect(adapter!.threadKey).toBe(KEY_HOARD);
    rerender(<Shell s={state({ view: HOARD_2 })} />);
    expect(adapter!.threadKey).toBe(KEY_HOARD);
    rerender(<Shell s={state({ view: FRAG })} />);
    expect(adapter!.threadKey).toBe(KEY_FRAG);
    rerender(<Shell s={state({ session: S2, view: { kind: "vnc", url: "pc-2:5900" } })} />);
    expect(adapter!.threadKey).toBe("s2");
    rerender(<Shell s={state({ session: S2, view: null })} />);
    expect(adapter!.threadKey).toBe("s2");
    rerender(<Shell s={state({ session: null, view: null })} />);
    expect(adapter!.threadKey).toBeNull();
  });

  it("the picture is labelled Shatter · <app name> with a Builds row, Shatter · localhost:<port> without", async () => {
    install();
    const { rerender } = render(<Shell s={state({})} />);
    await ask("one");
    expect(within(screen.getByTestId("msg-shot")).getByText(/Shatter · hoard/)).toBeTruthy();
    rerender(<Shell s={state({ view: { kind: "web", url: "http://localhost:4777/" }, builds: BUILDS })} />);
    await ask("two");
    expect(within(thread()).getByTestId("msg-shot").textContent).toContain("Shatter · localhost:4777");
    rerender(<Shell s={state({ view: HOARD, builds: [] })} />);
    await ask("three");
    expect(within(thread()).getAllByTestId("msg-shot").some((e) => e.textContent?.includes("Shatter · localhost:4401"))).toBe(true);
  });
});

describe("one thread per app, whatever the session", () => {
  it("opening Hoard, then Frag, then Hoard again in the SAME session gives two threads, and Hoard's history returns", async () => {
    install();
    const { rerender } = render(<Shell s={state({ view: HOARD })} />);
    await ask("hoard question");
    expect(thread().textContent).toContain("hoard question");

    rerender(<Shell s={state({ view: FRAG })} />);
    expect(thread().textContent).not.toContain("hoard question");
    expect(within(thread()).queryByText(ANSWER.answer)).toBeNull();
    await ask("frag question");
    expect(thread().textContent).toContain("frag question");
    expect(thread().textContent).not.toContain("hoard question");

    rerender(<Shell s={state({ view: HOARD_2 })} />);
    expect(thread().textContent).toContain("hoard question");
    expect(thread().textContent).not.toContain("frag question");
    expect(adapter!.keeper.all().map((k) => k.key).sort()).toEqual([KEY_FRAG, KEY_HOARD].sort());
  });

  it("the same app in another session is the same thread; a VNC view keeps its per-session thread", async () => {
    install();
    const { rerender } = render(<Shell s={state({ session: S1, view: HOARD })} />);
    await ask("hoard question");
    rerender(<Shell s={state({ session: S2, view: HOARD })} />);
    expect(thread().textContent).toContain("hoard question");
    rerender(<Shell s={state({ session: S2, view: { kind: "vnc", url: "pc-2:5900" } })} />);
    expect(thread().textContent).not.toContain("hoard question");
    await ask("vnc question");
    rerender(<Shell s={state({ session: S1, view: { kind: "vnc", url: "pc-9:5900" } })} />);
    expect(thread().textContent).not.toContain("vnc question");
    rerender(<Shell s={state({ session: S2, view: { kind: "vnc", url: "pc-2:5900" } })} />);
    expect(thread().textContent).toContain("vnc question");
  });

  it("Pin to Clipboard pins to the session in front when it is clicked, not to the thread key", async () => {
    install();
    const onPin = vi.fn();
    const { rerender } = render(<Shell s={state({ session: S1, view: HOARD })} onPin={onPin} />);
    await ask("hoard question");
    rerender(<Shell s={state({ session: S2, view: HOARD })} onPin={onPin} />);
    fireEvent.click(within(thread()).getByRole("button", { name: "Pin to Clipboard" }));
    expect(onPin).toHaveBeenCalledWith("s2", ANSWER.answer);
  });
});

describe("capture: the view in front", () => {
  it("captures the on-screen rect of the capture element (the Phone frame), rounded outward, not the ground", async () => {
    const bridge = install();
    render(<Shell s={state({})} />);
    await ask("what is this?");
    expect(bridge.capture).toHaveBeenCalledTimes(1);
    expect(bridge.capture).toHaveBeenCalledWith({ x: 420, y: 60, width: 207, height: 458 });
    expect(screen.getAllByTestId("web-frame")).toHaveLength(1);
  });

  it("a stale web view: no capture, the question goes without a picture and says it is stale", async () => {
    const bridge = install();
    render(<Shell s={state({ stale: true })} />);
    await ask("still there?");
    expect(bridge.capture).not.toHaveBeenCalled();
    expect(bridge.ask.mock.calls[0][0]).not.toHaveProperty("imagePath");
    expect(within(thread()).getByTestId("msg-nopicture").textContent).toMatch(/stale/i);
  });
});
