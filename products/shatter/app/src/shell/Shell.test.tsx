// T1: the Shatter shell in jsdom: panels, the hook, Settings (mode, port, Appearance, About) and the desktop bridge.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { checkDraft } from "./parts";
import type { RefStateV1 } from "./refState";

const hook = () => (window as unknown as { __shatter: { state(): RefStateV1 } }).__shatter;

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { shatter?: unknown }).shatter;
  vi.unstubAllGlobals();
});

describe("the Shatter shell", () => {
  it("opens with both panels, Aura Lichen, Shatter host on port 3600, and the hook", () => {
    render(<App />);
    expect(hook().state()).toEqual({ version: 1, view: "empty", tabs: [], theme: "aura", aura: "lichen", sidebar: { left: true, right: true }, mode: "host", port: 3600, sessions: [], activeSession: null, vpn: { state: "off", self: null, nodes: [] }, transfers: [], clipboard: [], copies: [], rightSidebar: { open: true, clipboardCollapsed: false, copiesCollapsed: false }, summaries: [], inbox: { unsorted: [] }, shortcuts: [], viewer: { mode: "none", shortcut: null, stale: false, staleSince: null, frame: "fit" }, vnc: { state: "none", target: null, viewOnly: true, fit: true, fullscreen: false, frames: 0, barHidden: false }, savedPorts: {}, portConnections: [], openPort: { open: false, scanning: null, scanned: [] }, savedChats: [], builds: { online: false, apps: [] } });
    expect(screen.getByRole("complementary", { name: "Clipboard" })).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Sessions" })).toBeTruthy();
    expect(document.documentElement.dataset).toMatchObject({ appTheme: "aura", auraTheme: "lichen" });
    expect(screen.getByTestId("status-mode").textContent).toBe("Shatter host · port 3600");
  });

  it("the panel buttons hide and show each panel, with aria-pressed and the hook following", () => {
    render(<App />);
    const left = screen.getByRole("button", { name: "Show or hide left panel" });
    const right = screen.getByRole("button", { name: "Show or hide clipboard" });
    fireEvent.click(left);
    expect(left.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("complementary", { name: "Sessions" })).toBeNull();
    expect(hook().state().sidebar).toEqual({ left: false, right: true });
    fireEvent.click(right);
    expect(right.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("complementary", { name: "Clipboard" })).toBeNull();
    expect(hook().state().sidebar).toEqual({ left: false, right: false });
  });

  it("every mark is the inline ShatterMark: header, left panel, empty area", () => {
    const { container } = render(<App />);
    const marks = [...container.querySelectorAll('[data-testid="shatter-mark"]')];
    expect(marks.length).toBe(3);
    for (const m of marks) expect([m.localName, m.getAttribute("fill"), m.getAttribute("viewBox")]).toEqual(["svg", "currentColor", "0 0 64 64"]);
    expect(container.querySelector("img")).toBeNull();
  });

  it("reads the theme from shatter.theme and shatter.aura; Settings → Appearance writes them", () => {
    localStorage.setItem("shatter.theme", "dark");
    render(<App />);
    expect(hook().state().theme).toBe("dark");
    expect(document.documentElement.dataset.appTheme).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    expect(hook().state().view).toBe("settings");
    fireEvent.click(screen.getByRole("button", { name: "Cobalt" }));
    expect(hook().state()).toMatchObject({ theme: "aura", aura: "cobalt" });
    expect([localStorage.getItem("shatter.theme"), localStorage.getItem("shatter.aura")]).toEqual(["aura", "cobalt"]);
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(localStorage.getItem("shatter.theme")).toBe("light");
    expect(document.documentElement.dataset.appTheme).toBe("light");
  });

  it("Settings: mode and port are saved and shown; a bad port cannot be saved; About shows the mark and version", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByTestId("version").textContent).toBe("Version 0.0.0-test");
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /^Connected PC/ }));
    fireEvent.change(screen.getByLabelText("Host port"), { target: { value: "70000" } });
    expect(screen.getByRole("alert").textContent).toMatch(/1 to 65535/);
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Host port"), { target: { value: "3611" } });
    fireEvent.click(save);
    expect(hook().state()).toMatchObject({ mode: "connected", port: 3611 });
    expect(JSON.parse(localStorage.getItem("shatter.settings")!)).toEqual({ mode: "connected", port: 3611, host: "", saveLocation: "", headscaleUrl: "" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(hook().state().view).toBe("empty");
  });

  it("in the desktop app, settings.json (window.shatter) wins and Save goes through it", async () => {
    const save = vi.fn(async (s: unknown) => s);
    (window as unknown as { shatter: unknown }).shatter = { settings: { get: async () => ({ mode: "connected", port: 3605, host: "[host-pc]" }), save } };
    render(<App />);
    await waitFor(() => expect(hook().state()).toMatchObject({ mode: "connected", port: 3605 }));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("radio", { name: /^Shatter host/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(save).toHaveBeenCalledWith({ mode: "host", port: 3605, host: "[host-pc]", saveLocation: "", headscaleUrl: "" });
    expect(hook().state().mode).toBe("host");
  });

  it("on a phone the side panels start hidden (A)", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width"), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
    render(<App />);
    expect(hook().state().sidebar).toEqual({ left: false, right: false });
  });

  it("checkDraft", () => {
    expect(checkDraft({ mode: "host", port: "3600", host: " x ", saveLocation: " /data/sessions ", headscaleUrl: "" })).toEqual({ settings: { mode: "host", port: 3600, host: "x", saveLocation: "/data/sessions", headscaleUrl: "" } });
    expect(checkDraft({ mode: "host", port: "0", host: "", saveLocation: "", headscaleUrl: "" })).toHaveProperty("error");
  });
});
