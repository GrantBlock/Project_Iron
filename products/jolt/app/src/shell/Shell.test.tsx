// SPDX-License-Identifier: AGPL-3.0-only
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Shell } from "./Shell";
import type { NettingSource, NettingState } from "./netting";
import { browserAgentUrl } from "./netting";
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
    expect(screen.getByTestId("statusbar").textContent).toBe("0 itemsNetting host [netting-host] · tailnet [tailnet]connecting");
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
    expect(state().tabs).toEqual([{ id: "tab-1", title: "Shared", path: "netting://shared/", back: [], forward: [] }]);
    expect(state()).toMatchObject({ activePath: "netting://shared/", selection: [], view: "list", frequent: [], history: [] });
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

/** A Netting source the test drives. */
function source(first: NettingState) {
  let cb: ((s: NettingState) => void) | null = null;
  const src: NettingSource = {
    status: async () => first,
    onStatus: (fn) => {
      cb = fn;
      return () => (cb = null);
    },
  };
  return { src, push: (s: NettingState) => act(() => cb?.(s)), subscribed: () => cb !== null };
}

describe("Shell (T2 Netting status)", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => cleanup());
  const pill = () => screen.getByTestId("netting-pill");
  const offline = (id: string) => screen.getByTestId(id).getAttribute("data-offline");

  it("shows connecting with no source, and state().netting agrees", () => {
    render(<Shell />);
    expect(pill().textContent).toBe("connecting");
    expect(pill().getAttribute("data-state")).toBe("connecting");
    expect(state().netting).toBe("connecting");
    expect(offline("sidebar-shared")).toBe("false");
  });

  it("follows the source: connected, then unreachable (Shared and Other devices offline), then connected", async () => {
    const s = source({ state: "connected", coreReachable: true });
    render(<Shell netting={s.src} />);
    await act(async () => undefined);
    expect(pill().getAttribute("data-state")).toBe("connected");
    expect(state().netting).toBe("connected");
    expect(screen.getByTestId("location-suffix").textContent).toBe("Netting");
    s.push({ state: "unreachable", coreReachable: false });
    expect(pill().textContent).toBe("unreachable");
    expect(state().netting).toBe("unreachable");
    expect([offline("sidebar-shared"), offline("sidebar-devices"), offline("sidebar-pc")]).toEqual(["true", "true", "false"]);
    // T4: greyed but not aria-disabled: its rows still take a drop, answered with the offline alert (test/T4-CONTRACT.md section 7).
    expect(screen.getByTestId("sidebar-shared").getAttribute("aria-disabled")).toBeNull();
    expect(screen.getByTestId("location-suffix").textContent).toBe("offline");
    s.push({ state: "connected", coreReachable: true });
    expect([offline("sidebar-shared"), offline("sidebar-devices")]).toEqual(["false", "false"]);
    expect(screen.getByTestId("location-suffix").textContent).toBe("Netting");
  });

  it("unsubscribes on unmount", async () => {
    const s = source({ state: "connected", coreReachable: true });
    const r = render(<Shell netting={s.src} />);
    await act(async () => undefined);
    expect(s.subscribed()).toBe(true);
    r.unmount();
    expect(s.subscribed()).toBe(false);
  });
});

describe("browserAgentUrl", () => {
  it("takes ?agent=, then VITE_JOLT_AGENT, then the default; loopback http only", () => {
    expect(browserAgentUrl("?agent=" + encodeURIComponent("http://127.0.0.1:17811"), "http://127.0.0.1:9")).toBe("http://127.0.0.1:17811");
    expect(browserAgentUrl("", "http://localhost:4000/")).toBe("http://localhost:4000");
    expect(browserAgentUrl("?agent=" + encodeURIComponent("https://example.com"), undefined)).toBe("http://127.0.0.1:3800");
    expect(browserAgentUrl("", undefined)).toBe("http://127.0.0.1:3800");
  });
});
