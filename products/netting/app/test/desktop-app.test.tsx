// @vitest-environment jsdom
// SPDX-License-Identifier: AGPL-3.0-only
// NT13 (Lydia, tests first). Contract: TEST-CONTRACT.md "NT13". Roles and test ids only, no styling.
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, within, fireEvent, cleanup, waitFor } from "@testing-library/react";
import App from "../src/App";
import { makeClient } from "./fake-client";

const ORDER = ["Netting", "Shatter", "Collide", "Frag", "Jolt", "Distill", "Burst"];
const HUB_TABS = ["Devices", "Services", "Storage", "AI", "Remote", "Users", "This PC"];
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

const mount = (mode: "ok" | "network" | "revoked" = "ok") => {
  const client = makeClient(mode);
  render(<App client={client as never} />);
  return client;
};
const click = (el: HTMLElement) => fireEvent.click(el);
const taskbar = () => screen.getByTestId("netting-taskbar");
const tabs = () => within(screen.getByTestId("tab-bar")).getAllByRole("tab");

describe("taskbar", () => {
  it("shows exactly Netting, Shatter, Collide, Frag, Jolt, Distill, Burst in order, no Hoard", async () => {
    mount();
    const names = within(taskbar()).getAllByRole("button").map((b) => b.textContent?.trim());
    expect(names).toEqual(ORDER);
    expect(within(taskbar()).queryByText(/hoard/i)).toBeNull();
    expect(taskbar().getAttribute("role")).toBe("toolbar");
  });
  it("Netting is active at start", async () => {
    mount();
    expect(screen.getByTestId("taskbar-app-netting").getAttribute("aria-current")).toBe("true");
  });
  it("clicking an app makes it the only active one", async () => {
    mount();
    click(screen.getByTestId("taskbar-app-jolt"));
    expect(screen.getByTestId("taskbar-app-jolt").getAttribute("aria-current")).toBe("true");
    expect(screen.getByTestId("taskbar-app-netting").getAttribute("aria-current")).not.toBe("true");
    expect(taskbar().querySelectorAll('[aria-current="true"]').length).toBe(1);
  });
  it("arrow keys, Home and End move focus; Enter activates", async () => {
    mount();
    screen.getByTestId("taskbar-app-netting").focus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByTestId("taskbar-app-shatter"));
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(screen.getByTestId("taskbar-app-burst"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByTestId("taskbar-app-netting"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(screen.getByTestId("taskbar-app-burst"));
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement).toBe(screen.getByTestId("taskbar-app-netting"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(screen.getByTestId("taskbar-app-shatter").getAttribute("aria-current")).toBe("true");
  });
});

describe("upper tab bar", () => {
  it("Netting shows the hub tabs in order, Devices selected", async () => {
    mount();
    expect(tabs().map((t) => t.textContent?.trim())).toEqual(HUB_TABS);
    expect(screen.getByRole("tab", { name: "Devices" }).getAttribute("aria-selected")).toBe("true");
  });
  it.each(ORDER.slice(1))("%s shows the placeholder tab 'Not built here yet'", async (name) => {
    mount();
    click(screen.getByTestId(`taskbar-app-${name.toLowerCase()}`));
    expect(tabs().map((t) => t.textContent?.trim())).toEqual(["Not built here yet"]);
    expect(screen.queryByRole("tab", { name: "Devices" })).toBeNull();
  });
  it("going back to Netting restores the hub tabs", async () => {
    mount();
    click(screen.getByTestId("taskbar-app-frag"));
    click(screen.getByTestId("taskbar-app-netting"));
    expect(tabs().length).toBe(HUB_TABS.length);
  });
});

describe("hub screens from the fake client", () => {
  it("Devices: GET /nodes, online and offline as text", async () => {
    const c = mount();
    expect(await screen.findByTestId("device-node-42")).toBeTruthy();
    expect(c.count("/nodes")).toBeGreaterThan(0);
    expect(screen.getByTestId("device-status-node-42").textContent).toMatch(/online/i);
    expect(screen.getByTestId("device-status-node-42").textContent).not.toMatch(/offline/i);
    expect(screen.getByTestId("device-status-node-43").textContent).toMatch(/offline/i);
    expect(screen.getByTestId("device-node-42").textContent).toContain("[pc-1]");
  });
  it("Services: GET /admin/services, degraded mirror red with text", async () => {
    const c = mount();
    click(screen.getByRole("tab", { name: "Services" }));
    const mirror = await screen.findByTestId("service-mirror");
    expect(c.count("/admin/services")).toBeGreaterThan(0);
    expect(mirror.getAttribute("data-severity")).toBe("red");
    expect(mirror.textContent).toMatch(/degraded/i);
    expect(screen.getByTestId("service-core").getAttribute("data-severity")).toBe("green");
    expect(screen.getByTestId("service-core").textContent).toMatch(/ok/i);
  });
  it("Users: names, roles, quota", async () => {
    mount();
    click(screen.getByRole("tab", { name: "Users" }));
    const u2 = await screen.findByTestId("user-member-2");
    expect(u2.textContent).toContain("[member-2]");
    expect(u2.textContent).toMatch(/member/);
    expect(u2.textContent).toMatch(/5\s*GB/);
    expect(screen.getByTestId("user-member-1").textContent).toMatch(/admin/);
  });
  it("AI: service kind, model and where data goes", async () => {
    mount();
    click(screen.getByRole("tab", { name: "AI" }));
    expect((await screen.findByTestId("ai-service-kind")).textContent).toMatch(/claude/i);
    expect(screen.getByTestId("ai-model").textContent).toContain("[model-1]");
    expect(screen.getByTestId("ai-data-destination").textContent).toMatch(/leaves your network/i);
    expect(screen.getByTestId("ai-test-button")).toBeTruthy();
  });
  it("Storage: used and limit from GET /quota", async () => {
    const c = mount();
    click(screen.getByRole("tab", { name: "Storage" }));
    const q = await screen.findByTestId("storage-quota");
    expect(c.count("/quota")).toBeGreaterThan(0);
    expect(q.textContent).toMatch(/1\.5\s*GB/);
    expect(q.textContent).toMatch(/10\s*GB/);
  });
  it("the selected tab follows clicks", async () => {
    mount();
    click(screen.getByRole("tab", { name: "Users" }));
    expect(screen.getByRole("tab", { name: "Users" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Devices" }).getAttribute("aria-selected")).toBe("false");
  });
});

describe("unreachable and revoked", () => {
  it("network failure: banner with Retry, AI actions hidden", async () => {
    const c = mount("network");
    const banner = await screen.findByTestId("unreachable-banner");
    expect(banner.textContent).toContain("Netting core is unreachable");
    expect(within(banner).getByRole("button", { name: "Retry" })).toBeTruthy();
    click(screen.getByRole("tab", { name: "AI" }));
    expect(screen.queryByTestId("ai-test-button")).toBeNull();
    expect(screen.queryByTestId("ai-action")).toBeNull();
    expect(screen.queryByTestId("pairing-screen")).toBeNull();
    expect(c.count("/nodes")).toBeGreaterThan(0);
  });
  it("Retry refetches and the banner clears when core is back", async () => {
    const c = mount("network");
    const banner = await screen.findByTestId("unreachable-banner");
    const before = c.calls.length;
    c.setMode("ok");
    click(within(banner).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByTestId("unreachable-banner")).toBeNull());
    expect(c.calls.length).toBeGreaterThan(before);
    expect(await screen.findByTestId("device-node-42")).toBeTruthy();
  });
  it("reachable: no banner", async () => {
    mount();
    await screen.findByTestId("device-node-42");
    expect(screen.queryByTestId("unreachable-banner")).toBeNull();
  });
  it("401 shows the pairing screen, not the banner", async () => {
    mount("revoked");
    const p = await screen.findByTestId("pairing-screen");
    expect(within(p).getByRole("textbox", { name: /pairing code/i })).toBeTruthy();
    expect(screen.queryByTestId("unreachable-banner")).toBeNull();
    expect(screen.queryByTestId("netting-taskbar")).toBeNull();
  });
});

describe("test hook", () => {
  it("window.__netting exists when MODE is not production", async () => {
    mount();
    expect(typeof (window as never as Record<string, unknown>).__netting).toBe("object");
  });
  it("window.__netting is absent when MODE is production", async () => {
    delete (window as never as Record<string, unknown>).__netting;
    vi.stubEnv("MODE", "production");
    mount();
    await screen.findByTestId("device-node-42");
    expect((window as never as Record<string, unknown>).__netting).toBeUndefined();
  });
});
