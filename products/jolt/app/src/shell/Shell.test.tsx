// SPDX-License-Identifier: AGPL-3.0-only
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Shell } from "./Shell";
import type { RefStateV1 } from "./refState";

const state = () => (window as unknown as { __jolt: { state(): RefStateV1 } }).__jolt.state();

describe("Shell (T1 frame)", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => cleanup());

  it("shows the title bar with the mark, Jolt, the Shared tab and +", () => {
    render(<Shell />);
    const bar = screen.getByTestId("titlebar");
    expect(bar.querySelector('svg[data-testid="jolt-mark"]')?.getAttribute("fill")).toBe("currentColor");
    expect(bar.textContent).toContain("Jolt");
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(1);
    expect(tabs[0].textContent).toBe("Shared");
    expect(screen.getByRole("button", { name: "New tab" })).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });

  it("has the four columns in order, the address bar and a text status bar", () => {
    render(<Shell />);
    expect([...document.querySelectorAll("[data-col]")].map((e) => [e.getAttribute("data-col"), e.getAttribute("data-testid")])).toEqual([
      ["open", "col-open"],
      ["sidebar", "col-sidebar"],
      ["files", "col-files"],
      ["clipboard", "col-clipboard"],
    ]);
    for (const name of ["Back", "Forward", "Up one level", "Refresh"]) expect(screen.getByRole("button", { name })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Search" })).toBeTruthy();
    expect(screen.getByTestId("statusbar").textContent).toBe("0 items");
  });

  it("collapses and expands Open and Clipboard; state() follows", () => {
    render(<Shell />);
    expect(state().columns).toEqual({ open: "expanded", clipboard: "expanded" });
    const open = screen.getByTestId("collapse-open");
    const clip = screen.getByTestId("collapse-clipboard");
    expect(screen.getByTestId("col-open").contains(open)).toBe(true);
    expect(screen.getByTestId("col-clipboard").contains(clip)).toBe(true);
    act(() => fireEvent.click(open));
    expect(open.getAttribute("aria-expanded")).toBe("false");
    expect(open.getAttribute("aria-label")).toBe("Expand Open");
    expect(screen.getByTestId("col-open").className).toContain("col");
    expect(state().columns).toEqual({ open: "collapsed", clipboard: "expanded" });
    act(() => fireEvent.click(clip));
    expect(state().columns).toEqual({ open: "collapsed", clipboard: "collapsed" });
    act(() => fireEvent.click(open));
    act(() => fireEvent.click(clip));
    expect(state().columns).toEqual({ open: "expanded", clipboard: "expanded" });
  });

  it("defaults to Aura Lichen with the flame accent and one Shared tab", () => {
    render(<Shell />);
    expect(state()).toMatchObject({ version: 1, theme: "aura", aura: "lichen", accent: "#E25822", activeTab: 0 });
    expect(state().tabs).toEqual([{ id: "tab-1", title: "Shared", path: "netting://shared/" }]);
    expect(document.documentElement.dataset.appTheme).toBe("aura");
    expect(document.documentElement.dataset.auraTheme).toBe("lichen");
  });

  it("Appearance switches the theme and the ground and remembers them", () => {
    render(<Shell />);
    fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    const dialog = screen.getByRole("dialog", { name: "Appearance" });
    fireEvent.click(dialog.querySelector('button[aria-pressed]:not(.sw)') as HTMLElement); // System
    expect(state().theme).toBe("system");
    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(state().theme).toBe("dark");
    expect(document.documentElement.dataset.appTheme).toBe("dark");
    expect(localStorage.getItem("jolt.theme")).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: "Moss" }));
    expect([state().theme, state().aura]).toEqual(["aura", "moss"]);
    expect(localStorage.getItem("jolt.aura")).toBe("moss");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Appearance" })).toBeNull();
  });

  it("reads the saved theme on start", () => {
    localStorage.setItem("jolt.theme", "light");
    render(<Shell />);
    expect(state().theme).toBe("light");
    expect(document.documentElement.dataset.appTheme).toBe("light");
  });
});
