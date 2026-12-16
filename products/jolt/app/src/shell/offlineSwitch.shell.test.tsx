// SPDX-License-Identifier: AGPL-3.0-only
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Shell } from "./Shell";
import type { NettingSource, NettingState } from "./netting";
import type { CoreControl } from "./offlineSwitch";

// R2-7 (Lydia, written before the code): the switch in the Shell. Contract: test/R2-7-CONTRACT.md sections 1, 4, 6.
function source(first: NettingState) {
  let cb: ((s: NettingState) => void) | null = null;
  const src: NettingSource = { status: async () => first, onStatus: (f) => ((cb = f), () => (cb = null)) };
  return { src, push: (s: NettingState) => act(() => cb?.(s)) };
}
const control = (online = true) => {
  let now = online;
  const c: CoreControl = { online: vi.fn(async () => now), setOnline: vi.fn(async (v: boolean) => ((now = v), now)) };
  return c;
};
const sw = () => screen.getByTestId("netting-offline-switch") as HTMLInputElement;

describe("Netting offline switch (Shell)", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => cleanup());

  it("is absent by default (no demo, no bridge) and with coreControl null", async () => {
    render(<Shell netting={source({ state: "connected", coreReachable: true }).src} />);
    await act(async () => undefined);
    expect(screen.queryByTestId("netting-offline-switch")).toBeNull();
    cleanup();
    render(<Shell coreControl={null} netting={source({ state: "connected", coreReachable: true }).src} />);
    await act(async () => undefined);
    expect(screen.queryByTestId("netting-offline-switch")).toBeNull();
  });

  it("with a control: a checkbox labelled Netting offline, unchecked while the core is online", async () => {
    render(<Shell coreControl={control(true)} netting={source({ state: "connected", coreReachable: true }).src} />);
    await act(async () => undefined);
    expect(sw().type).toBe("checkbox");
    expect(screen.getByLabelText("Netting offline")).toBe(sw());
    expect(sw().checked).toBe(false);
  });

  it("starts checked when the core is already held offline", async () => {
    render(<Shell coreControl={control(false)} netting={source({ state: "unreachable", coreReachable: false }).src} />);
    await act(async () => undefined);
    expect(sw().checked).toBe(true);
  });

  it("turning it on calls setOnline(false); off calls setOnline(true)", async () => {
    const c = control(true);
    render(<Shell coreControl={c} netting={source({ state: "connected", coreReachable: true }).src} />);
    await act(async () => undefined);
    await act(async () => void fireEvent.click(sw()));
    expect(c.setOnline).toHaveBeenLastCalledWith(false);
    expect(sw().checked).toBe(true);
    await act(async () => void fireEvent.click(sw()));
    expect(c.setOnline).toHaveBeenLastCalledWith(true);
    expect(sw().checked).toBe(false);
  });

  it("a failed call leaves the switch showing the real state (unchecked)", async () => {
    const c = control(true);
    c.setOnline = vi.fn(async () => Promise.reject(new Error("agent gone")));
    render(<Shell coreControl={c} netting={source({ state: "connected", coreReachable: true }).src} />);
    await act(async () => undefined);
    await act(async () => void fireEvent.click(sw()));
    expect(sw().checked).toBe(false);
  });
});

describe("status bar Netting text", () => {
  afterEach(() => cleanup());
  it("net-status says the offline text while unreachable and the usual text otherwise", async () => {
    const s = source({ state: "connected", coreReachable: true });
    render(<Shell netting={s.src} />);
    await act(async () => undefined);
    expect(screen.getByTestId("net-status").textContent).toBe("Netting host [netting-host] · tailnet [tailnet]");
    s.push({ state: "unreachable", coreReachable: false });
    expect(screen.getByTestId("net-status").textContent).toBe("Netting unreachable · This PC and its clips still work");
    s.push({ state: "connected", coreReachable: true });
    expect(screen.getByTestId("net-status").textContent).toBe("Netting host [netting-host] · tailnet [tailnet]");
  });
});
