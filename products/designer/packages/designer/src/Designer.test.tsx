import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeHost, meshStub } from "../test/fake-host";
import { DEMO_REPLY_MS, Designer } from "./Designer";
import { isDemo } from "./host";

const panel = () => screen.getByRole("complementary", { name: "Designer" });
const tab = (name: "Chat" | "Parts" | "Details") => within(screen.getByRole("group", { name: "Panel" })).getByRole("button", { name });
const composer = () => within(panel()).getByRole("textbox", { name: "Describe a change" });
const panelSend = () => within(panel()).getByRole("button", { name: "Send" });
const partRow = (name: string) => within(panel()).getByRole("button", { name: new RegExp(`^${name}\\b`) });
const chip = (name: string) => within(screen.getByRole("group", { name: "Versions" })).getByRole("button", { name: new RegExp(`^${name}\\b`) });
const state = () => window.__designer!.state();

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Designer layout shell", () => {
  it("renders the sidebar with the main navigation, Design current", () => {
    render(<Designer host={fakeHost()} />);
    const nav = within(screen.getByRole("complementary", { name: "Sidebar" })).getByRole("navigation", { name: "Main" });
    for (const n of ["New", "Search", "Dashboard", "Design", "Vault", "Uploads"]) expect(within(nav).getByText(n)).toBeTruthy();
    expect(within(nav).getByRole("button", { name: "Design" }).getAttribute("aria-current")).toBe("page");
  });

  it("renders the top bar breadcrumb and Share", () => {
    render(<Designer host={fakeHost()} />);
    expect(screen.getByText("Design / 3D designer / Palletizer frame")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
  });

  it("renders the 3D view with its tools and hint, Iso and Shaded pressed", () => {
    render(<Designer host={fakeHost()} />);
    const view = screen.getByRole("img", { name: /^3D model of the palletizer frame/ });
    expect(view.getAttribute("tabindex")).toBe("0");
    expect(within(screen.getByRole("group", { name: "Standard views" })).getByRole("button", { name: "Iso" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(screen.getByRole("group", { name: "Display" })).getByRole("button", { name: "Shaded" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Fit to view" })).toBeTruthy();
    expect(screen.getByText("Drag to rotate · Scroll to zoom · Shift-drag to pan")).toBeTruthy();
  });

  it("renders the version strip: three versions with notes, Original current", () => {
    render(<Designer host={fakeHost()} />);
    expect(within(screen.getByRole("group", { name: "Versions" })).getAllByRole("button")).toHaveLength(3);
    expect(chip("Original").textContent).toContain("Vault v1");
    expect(chip("Alternative A").textContent).toContain("1,000 mm wide");
    expect(chip("Original").getAttribute("aria-pressed")).toBe("true");
    expect(chip("Alternative B").getAttribute("aria-pressed")).toBe("false");
  });

  it("renders the panel's header card and opens on the Chat tab with the sample thread", () => {
    render(<Designer host={fakeHost()} />);
    const p = within(panel());
    expect(p.getByRole("heading", { level: 1, name: "Palletizer frame" })).toBeTruthy();
    expect(p.getByText("Extension")).toBeTruthy();
    expect(p.getByText("In Vault")).toBeTruthy();
    expect(tab("Chat").getAttribute("aria-pressed")).toBe("true");
    const log = screen.getByRole("log", { name: "Design chat" });
    expect(within(log).getAllByText("You")).toHaveLength(2);
    expect(within(log).getByText("palletizer-frame.step · Vault")).toBeTruthy();
    expect(composer().getAttribute("placeholder")).toBe("Describe a change or an alternative");
    expect((panelSend() as HTMLButtonElement).disabled).toBe(true);
    expect(state()).toMatchObject({ tab: "chat", version: "Original", versions: ["Original", "Alternative A", "Alternative B"], busy: false });
    expect(state().messages).toHaveLength(4);
  });

  it("switches tabs: Parts lists the parts, Details the rows; chat and composer only on Chat", () => {
    render(<Designer host={fakeHost()} />);
    fireEvent.click(tab("Parts"));
    expect(tab("Parts").getAttribute("aria-pressed")).toBe("true");
    expect(within(panel()).getByText("6 parts")).toBeTruthy();
    expect(partRow("Roller bed").textContent).toContain("14 bodies");
    expect(partRow("Gearbox").textContent).toContain("1 body");
    expect(screen.queryByRole("log", { name: "Design chat" })).toBeNull();
    expect(within(panel()).queryByRole("textbox", { name: "Describe a change" })).toBeNull();
    expect(state().tab).toBe("parts");

    fireEvent.click(tab("Details"));
    const terms = within(panel()).getAllByRole("term").map((t) => t.textContent);
    expect(terms).toEqual(["Parts", "Bodies", "Size L × W × H", "Units"]);
    expect(within(panel()).getByText("2,925 × 985 × 885 mm")).toBeTruthy();
    expect(within(panel()).getByText("6 parts").closest("[hidden]")).not.toBeNull();

    fireEvent.click(tab("Chat"));
    expect(screen.getByRole("log", { name: "Design chat" })).toBeTruthy();
    expect(composer()).toBeTruthy();
  });

  it("selects a part from its row (click or Enter); the composers and details name it", () => {
    render(<Designer host={fakeHost()} />);
    fireEvent.click(tab("Parts"));
    fireEvent.click(partRow("Gearbox"));
    expect(partRow("Gearbox").getAttribute("aria-pressed")).toBe("true");
    expect(state().selected).toBe("Gearbox");
    expect(state().details).toEqual({ title: "Gearbox", rows: { Bodies: "1", "Size L × W × H": "230 × 250 × 250 mm", Material: "Cast iron (A)" } });
    expect(screen.getByRole("textbox", { name: "Ask about this model" }).getAttribute("placeholder")).toBe("Change the gearbox");
    fireEvent.keyDown(partRow("Drive motor"), { key: "Enter" });
    expect(state().selected).toBe("Drive motor");
    fireEvent.click(tab("Chat"));
    expect(composer().getAttribute("placeholder")).toBe("Describe a change to the drive motor");
  });

  it("hides and shows a part with its eye, without selecting the row", () => {
    render(<Designer host={fakeHost()} />);
    fireEvent.click(tab("Parts"));
    fireEvent.click(within(panel()).getByRole("button", { name: "Hide Guard rails" }));
    expect(state().hidden).toEqual(["Guard rails"]);
    expect(state().selected).toBeNull();
    fireEvent.click(within(panel()).getByRole("button", { name: "Show Guard rails" }));
    expect(state().hidden).toEqual([]);
  });

  it("switches versions from the strip; the header card and details follow", () => {
    render(<Designer host={fakeHost()} />);
    fireEvent.click(chip("Alternative B"));
    expect(chip("Alternative B").getAttribute("aria-pressed")).toBe("true");
    expect(chip("Original").getAttribute("aria-pressed")).toBe("false");
    expect(within(panel()).getAllByText("Alternative B").length).toBeGreaterThan(0);
    expect(state().version).toBe("Alternative B");
    expect(state().details.rows).toMatchObject({ Bodies: "39", "Size L × W × H": "3,525 × 985 × 885 mm" });
  });

  it("sends from the composer: your message, busy, then the recorded reply adds Alternative C", () => {
    vi.useFakeTimers();
    render(<Designer host={fakeHost()} />);
    fireEvent.change(composer(), { target: { value: "  <b>Make it wider</b>  " } });
    expect((panelSend() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.keyDown(composer(), { key: "Enter", shiftKey: true });
    expect(state().messages).toHaveLength(4);
    fireEvent.keyDown(composer(), { key: "Enter" });
    expect(state().messages[4]).toEqual({ role: "user", text: "<b>Make it wider</b>" });
    expect(state().busy).toBe(true);
    expect((composer() as HTMLTextAreaElement).value).toBe("");
    expect(screen.getByText("<b>Make it wider</b>")).toBeTruthy();

    // A second message waits: not sent, and the draft is kept.
    fireEvent.change(composer(), { target: { value: "And paint it blue" } });
    fireEvent.click(panelSend());
    expect(state().messages).toHaveLength(5);
    expect((composer() as HTMLTextAreaElement).value).toBe("And paint it blue");

    act(() => vi.advanceTimersByTime(DEMO_REPLY_MS));
    expect(state().busy).toBe(false);
    expect(state().messages[5].role).toBe("assistant");
    expect(state().messages[5].text).toContain("Alternative C");
    expect(state().versions).toEqual(["Original", "Alternative A", "Alternative B", "Alternative C"]);
    expect(chip("Alternative C").textContent).toContain("From Original");
  });

  it("sends from the phone dock on the Parts tab and opens Chat", () => {
    render(<Designer host={fakeHost()} />);
    fireEvent.click(tab("Parts"));
    const dock = screen.getByRole("textbox", { name: "Ask about this model" });
    expect(dock.getAttribute("placeholder")).toBe("Describe a change");
    fireEvent.change(dock, { target: { value: "Make the legs 100 mm taller" } });
    fireEvent.keyDown(dock, { key: "Enter" });
    expect(state().tab).toBe("chat");
    expect(state().busy).toBe(true);
    expect((dock as HTMLInputElement).value).toBe("");
  });

  it("presses a standard view and turns the camera to it", () => {
    render(<Designer host={fakeHost()} />);
    const views = within(screen.getByRole("group", { name: "Standard views" }));
    fireEvent.click(views.getByRole("button", { name: "Top" }));
    expect(views.getByRole("button", { name: "Top" }).getAttribute("aria-pressed")).toBe("true");
    expect(views.getByRole("button", { name: "Iso" }).getAttribute("aria-pressed")).toBe("false");
    expect(state()).toMatchObject({ view: "top", camera: { yaw: 0, pitch: 90 } });
    fireEvent.click(within(screen.getByRole("group", { name: "Display" })).getByRole("button", { name: "Wire" }));
    expect(state().display).toBe("wire");
  });

  it("reports the phone layout when the phone media query matches", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 760px)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    render(<Designer host={fakeHost()} />);
    expect(state().phone).toBe(true);
    expect(screen.getByText("3D designer")).toBeTruthy();
  });

  it("reports the desktop layout without a matching media query", () => {
    render(<Designer host={fakeHost()} />);
    expect(state().phone).toBe(false);
  });

  it("shows the Demo mode note when a provider is the demo one", () => {
    render(<Designer host={fakeHost({ demo: true })} />);
    expect(screen.getAllByText("Demo mode").length).toBeGreaterThan(0);
  });

  it("hides the Demo mode note when both providers are real", () => {
    render(<Designer host={fakeHost({ demo: false })} />);
    expect(screen.queryByText("Demo mode")).toBeNull();
  });

  it("shows the host's current user in the sidebar", async () => {
    render(<Designer host={fakeHost({ user: "Local user" })} />);
    expect(await screen.findByRole("button", { name: "Account: Local user" })).toBeTruthy();
  });

  it("shows no user when nobody is signed in", async () => {
    const host = fakeHost({ user: null });
    render(<Designer host={host} />);
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Account" })).toBeTruthy();
    expect(screen.getByText("Not signed in")).toBeTruthy();
  });

  it("stops the pending reply on unmount", () => {
    vi.useFakeTimers();
    const { unmount } = render(<Designer host={fakeHost()} />);
    fireEvent.change(composer(), { target: { value: "Taller" } });
    fireEvent.click(panelSend());
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("isDemo", () => {
  it("is true when either provider is the demo one", () => {
    const host = fakeHost({ demo: false });
    expect(isDemo(host)).toBe(false);
    expect(isDemo({ ...host, getChatClient: () => ({ name: "recorded", demo: true }) })).toBe(true);
    expect(isDemo({ ...host, getMeshProvider: () => meshStub(true) })).toBe(true);
  });
});
