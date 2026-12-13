// T11 (Lydia): the Settings cards. Acceptance tests, written before the code.
//
// CONTRACT (for Hrongar). Settings tab (Settings button in the header) = cards, each a <section class="card" data-section=ID
// aria-labelledby=heading> with an <h3> heading, in this order:
//   1. data-section="engine",   heading "Engine":   the status line <p data-testid="settings-engine-status"> with exactly the status bar's
//        text ("Engine: Netting core" | "Engine: Claude (this PC)" | "AI off" | "Engine: checking…"); <span data-testid="settings-engine-detail">
//        with the status detail (browser build: "AI off" + BROWSER_OFF_DETAIL); inputs "Netting host" and "Claude Code path" (moved, same
//        labels, placeholders and behaviour); a button "Check again" that calls window.frag.engine.status() once more (no bridge: no call, no error).
//   2. data-section="shortcut", heading "Shortcut": the text "Ctrl+Shift+F" (focus the message box), READ-ONLY in Run 1 (A): no input, no textbox.
//   3. data-section="shots",    heading "Shots":    "Keep shots (days)" (moved, same label) and the captures folder path as read-only text
//        <span data-testid="settings-captures-path">.
//   4. data-section="location", heading "Save location": the user data folder as read-only text <span data-testid="settings-save-location">
//        (Run 1 (A): = the user data folder).
//   5. data-section="host",     heading "Host":     mode radios ("Frag host" / "Connected PC"), "Host address" (Connected only), "Host port",
//        "Access password" + "Set password" (desktop only) - moved, labels and behaviour unchanged. The mode pill opens Settings at this card.
//   then the existing Appearance and About cards (unchanged). The old "This computer" card is gone.
//   Paths come from a NEW bridge method window.frag.settings.paths(): Promise<{ saveLocation: string; capturesDir: string }>
//   (channel "settings.paths" = "frag:settings-paths"; main answers app.getPath("userData") and <userData>/Local/captures). Without the
//   bridge (browser) both testids read "Shown in the desktop app". Neither is ever an input.
//   Save stays the one button of the Settings bar: it saves every card's changed fields together, exactly as before.
// UPDATED existing tests (mechanical): src/shell/t9-threads-retention.test.tsx (Keep shots now sits in data-section "shots", not "computer");
//   src/native/preload.test.ts (settings keys now get, paths, save).
// The mark's colour is tested in e2e/t11-settings.spec.ts (real themes); here only that the mark follows its parent's colour.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { FragMark } from "../ds";

const SETTINGS = { mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "" };
type Status = { route: "netting" | "claude" | "off"; detail: string };
const PATHS = { saveLocation: "C:\\Users\\x\\AppData\\Roaming\\Frag", capturesDir: "C:\\Users\\x\\AppData\\Roaming\\Frag\\Local\\captures" };

function desktop(status: () => Promise<Status> = async () => ({ route: "claude", detail: "Claude Code 2.0 on this PC" })) {
  const save = vi.fn(async (s: unknown) => s);
  const statusFn = vi.fn(status);
  (window as unknown as { frag: unknown }).frag = {
    settings: { get: async () => SETTINGS, save, paths: async () => PATHS },
    snap: { take: vi.fn(), onTaken: () => () => undefined },
    engine: { status: statusFn, ask: vi.fn() },
    sync: { status: async () => ({ route: "off", detail: "" }), onChanged: () => () => undefined, list: async () => [], setPassword: async () => true },
  };
  return { save, status: statusFn };
}
const openSettings = () => {
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  return screen.getByTestId("settings");
};
const card = (s: HTMLElement, id: string) => s.querySelector<HTMLElement>(`[data-section="${id}"]`)!;
const save = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
  });
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("the cards", () => {
  it("are Engine, Shortcut, Shots, Save location, Host, then Appearance and About, each with its heading", () => {
    render(<App />);
    const s = openSettings();
    const ids = [...s.querySelectorAll("section.card")].map((c) => c.getAttribute("data-section"));
    expect(ids).toEqual(["engine", "shortcut", "shots", "location", "host", "appearance", "about"]);
    const heads = [...s.querySelectorAll("section.card")].map((c) => c.querySelector("h3")?.textContent?.trim());
    expect(heads).toEqual(["Engine", "Shortcut", "Shots", "Save location", "Host", "Appearance", "About"]);
    for (const c of s.querySelectorAll("section.card")) expect(within(c as HTMLElement).getByRole("heading")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "This computer" })).toBeNull();
  });

  it("keep the moved fields in their new cards, with their old labels", () => {
    render(<App />);
    const s = openSettings();
    const eng = within(card(s, "engine"));
    expect(eng.getByLabelText("Netting host")).toBeTruthy();
    expect(eng.getByLabelText("Claude Code path")).toBeTruthy();
    expect(within(card(s, "shots")).getByLabelText("Keep shots (days)")).toBeTruthy();
    const host = within(card(s, "host"));
    expect(host.getByRole("radio", { name: /^Frag host/ })).toBeTruthy();
    expect(host.getByRole("radio", { name: /^Connected PC/ })).toBeTruthy();
    expect(host.getByLabelText("Host port")).toBeTruthy();
    fireEvent.click(host.getByRole("radio", { name: /^Connected PC/ }));
    expect(host.getByLabelText("Host address")).toBeTruthy();
  });

  it("the mode pill opens Settings at the Host card", () => {
    render(<App />);
    fireEvent.click(screen.getByTestId("mode-pill"));
    expect(screen.getByTestId("settings")).toBeTruthy();
    expect(card(screen.getByTestId("settings"), "host")).not.toBeNull();
  });
});

describe("Engine card", () => {
  it("shows the status line and its detail, the same text as the status bar", async () => {
    desktop();
    render(<App />);
    const s = openSettings();
    await waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
    expect(within(card(s, "engine")).getByTestId("settings-engine-status").textContent).toBe("Engine: Claude (this PC)");
    expect(within(card(s, "engine")).getByTestId("settings-engine-detail").textContent).toBe("Claude Code 2.0 on this PC");
  });

  it("the browser build says AI off and why", () => {
    render(<App />);
    const e = within(card(openSettings(), "engine"));
    expect(e.getByTestId("settings-engine-status").textContent).toBe("AI off");
    expect(e.getByTestId("settings-engine-detail").textContent).toBe(screen.getByTestId("status-engine").getAttribute("title"));
    fireEvent.click(e.getByRole("button", { name: "Check again" })); // no bridge: no call, no error
    expect(e.getByTestId("settings-engine-status").textContent).toBe("AI off");
  });

  it("Check again runs the status check once more and shows the new answer", async () => {
    let n = 0;
    const d = desktop(async () => (++n === 1 ? { route: "off", detail: "claude not signed in" } : { route: "netting", detail: "Netting core is up" }));
    render(<App />);
    const e = within(card(openSettings(), "engine"));
    await waitFor(() => expect(e.getByTestId("settings-engine-status").textContent).toBe("AI off"));
    const before = d.status.mock.calls.length;
    await act(async () => {
      fireEvent.click(e.getByRole("button", { name: "Check again" }));
    });
    await waitFor(() => expect(e.getByTestId("settings-engine-status").textContent).toBe("Engine: Netting core"));
    expect(d.status.mock.calls.length).toBe(before + 1);
    expect(e.getByTestId("settings-engine-detail").textContent).toBe("Netting core is up");
    expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Netting core");
  });

  it("Save sends Netting host and Claude Code path (this card's save)", async () => {
    const d = desktop();
    render(<App />);
    const e = within(card(openSettings(), "engine"));
    fireEvent.change(e.getByLabelText("Netting host"), { target: { value: "http://netting.test:8080" } });
    fireEvent.change(e.getByLabelText("Claude Code path"), { target: { value: "C:\\Tools\\claude.exe" } });
    await save();
    expect(d.save).toHaveBeenCalledWith({ mode: "host", port: 3700, host: "", nettingHost: "http://netting.test:8080", claudePath: "C:\\Tools\\claude.exe" });
  });
});

describe("Shortcut card", () => {
  it("shows Ctrl+Shift+F and is read-only", () => {
    render(<App />);
    const c = card(openSettings(), "shortcut");
    expect(c.textContent).toContain("Ctrl+Shift+F");
    expect(within(c).queryAllByRole("textbox")).toHaveLength(0);
    expect(c.querySelectorAll("input, select, textarea")).toHaveLength(0);
  });
});

describe("Shots card", () => {
  it("Keep shots (days) saves with the days; the captures folder is shown, read-only", async () => {
    const d = desktop();
    render(<App />);
    const c = within(card(openSettings(), "shots"));
    await waitFor(() => expect(c.getByTestId("settings-captures-path").textContent).toBe(PATHS.capturesDir));
    expect(c.getByTestId("settings-captures-path").closest("input")).toBeNull();
    expect(screen.queryByDisplayValue(PATHS.capturesDir)).toBeNull();
    fireEvent.change(c.getByLabelText("Keep shots (days)"), { target: { value: "14" } });
    await save();
    expect(d.save).toHaveBeenCalledWith({ mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "", retentionDays: 14 });
  });

  it("a bad number of days blocks Save with the message", () => {
    render(<App />);
    const s = openSettings();
    fireEvent.change(within(card(s, "shots")).getByLabelText("Keep shots (days)"), { target: { value: "0" } });
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(card(s, "shots")).getByRole("alert").textContent).toMatch(/1 to 365/);
  });

  it("the browser build says the folder is shown in the desktop app", () => {
    render(<App />);
    expect(within(card(openSettings(), "shots")).getByTestId("settings-captures-path").textContent).toBe("Shown in the desktop app");
  });
});

describe("Save location card", () => {
  it("shows the user data folder, read-only", async () => {
    desktop();
    render(<App />);
    const c = within(card(openSettings(), "location"));
    await waitFor(() => expect(c.getByTestId("settings-save-location").textContent).toBe(PATHS.saveLocation));
    expect(screen.queryByDisplayValue(PATHS.saveLocation)).toBeNull();
    expect(card(screen.getByTestId("settings"), "location").querySelectorAll("input")).toHaveLength(0);
  });

  it("the browser build says it is shown in the desktop app", () => {
    render(<App />);
    expect(within(card(openSettings(), "location")).getByTestId("settings-save-location").textContent).toBe("Shown in the desktop app");
  });
});

describe("Host card", () => {
  it("Save sends mode, host address and port", async () => {
    const d = desktop();
    render(<App />);
    const h = within(card(openSettings(), "host"));
    fireEvent.click(h.getByRole("radio", { name: /^Connected PC/ }));
    fireEvent.change(h.getByLabelText("Host address"), { target: { value: "host-pc" } });
    fireEvent.change(h.getByLabelText("Host port"), { target: { value: "3800" } });
    await save();
    expect(d.save).toHaveBeenCalledWith({ mode: "connected", port: 3800, host: "host-pc", nettingHost: "", claudePath: "" });
  });

  it("a bad port blocks Save with the message", () => {
    render(<App />);
    const s = openSettings();
    fireEvent.change(within(card(s, "host")).getByLabelText("Host port"), { target: { value: "99999" } });
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(card(s, "host")).getByRole("alert").textContent).toMatch(/1 to 65535/);
  });

  it("the access password and Set password are in this card on the desktop", () => {
    desktop();
    render(<App />);
    const h = within(card(openSettings(), "host"));
    expect(h.getByLabelText("Access password")).toBeTruthy();
    expect(h.getByRole("button", { name: "Set password" })).toBeTruthy();
  });
});

describe("the mark", () => {
  it("is a currentColor fill that takes its parent's colour", () => {
    render(
      <div style={{ color: "rgb(10, 20, 30)" }}>
        <FragMark />
      </div>,
    );
    const m = screen.getByTestId("frag-mark");
    expect(m.getAttribute("fill")).toBe("currentColor");
    expect(getComputedStyle(m).color).toBe("rgb(10, 20, 30)");
  });
});
